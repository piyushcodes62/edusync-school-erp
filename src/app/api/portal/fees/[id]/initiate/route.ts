import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { PAYMENT_METHODS, ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { initiateFeeInvoicePayment, isPaymentError } from "@/lib/payments";
import { prisma } from "@/lib/prisma";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";
import { idParamSchema } from "@/lib/validators";

const initiateBodySchema = z
  .object({
    method: z
      .enum([
        PAYMENT_METHODS.UPI_UTR,
        PAYMENT_METHODS.RAZORPAY,
        PAYMENT_METHODS.CASHFREE,
        PAYMENT_METHODS.DEMO,
      ])
      .optional(),
    studentId: idParamSchema.optional(),
  })
  .strict();

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfErr = assertSameOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const rawText = await req.text();
    let bodyData: z.infer<typeof initiateBodySchema> = {};

    if (rawText.trim().length > 0) {
      let jsonVal: unknown;
      try {
        jsonVal = JSON.parse(rawText);
      } catch {
        return NextResponse.json(
          { error: "Invalid JSON body" },
          { status: 400 }
        );
      }
      const parsed = initiateBodySchema.safeParse(jsonVal);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
          { status: 400 }
        );
      }
      bodyData = parsed.data;
    }

    const student = await getOwnedStudentOrThrow(auth.user, bodyData.studentId);

    const invoice = await prisma.feeInvoice.findUnique({
      where: { id },
      select: { id: true, studentId: true },
    });
    if (!invoice) {
      return NextResponse.json(
        { error: "Fee invoice not found" },
        { status: 404 }
      );
    }
    if (invoice.studentId !== student.id) {
      return NextResponse.json(
        { error: "Forbidden: invoice access denied" },
        { status: 403 }
      );
    }

    const { transaction, upi } = await initiateFeeInvoicePayment({
      feeInvoiceId: invoice.id,
      parentUserId: auth.user.id,
      method: bodyData.method,
    });

    return NextResponse.json({
      transaction,
      upi: {
        upiUri: upi.upiUri,
        upiDeepLink: upi.upiDeepLink,
        qrDataUrl: upi.qrDataUrl,
        qrImageDataUrl: upi.qrImageDataUrl,
      },
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    if (isPaymentError(err)) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }
    console.error("POST /api/portal/fees/[id]/initiate error:", err);
    return NextResponse.json(
      { error: "Failed to initiate fee payment" },
      { status: 500 }
    );
  }
}
