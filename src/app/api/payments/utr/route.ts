import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getSessionUserFromRequest,
  requireAuth,
  verifyAdmissionAccessCookie,
} from "@/lib/auth";
import { PAYMENT_TARGET_TYPES, ROLES } from "@/lib/constants";
import { convexInternal, convexQuery } from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { isPaymentError, submitUtrForTransaction } from "@/lib/payments";
import {
  getClientIp,
  paymentLimiter,
  rateLimitResponse,
} from "@/lib/rate-limit";
import { idParamSchema, utrSchema } from "@/lib/validators";

const submitUtrSchema = z
  .object({
    transactionId: idParamSchema.optional(),
    targetType: z
      .enum([PAYMENT_TARGET_TYPES.ADMISSION, PAYMENT_TARGET_TYPES.FEE_INVOICE])
      .optional(),
    feeInvoiceId: idParamSchema.optional(),
    admissionId: idParamSchema.optional(),
    utrNumber: utrSchema,
    proofFileId: idParamSchema.optional().nullable(),
  })
  .strict();

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const limit = await paymentLimiter.check(getClientIp(req));
  if (!limit.allowed) {
    return rateLimitResponse(limit);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = submitUtrSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid UTR submission" },
      { status: 400 }
    );
  }

  const {
    transactionId,
    targetType,
    feeInvoiceId,
    admissionId,
    utrNumber,
    proofFileId,
  } = parsed.data;

  let requiresParentAuth =
    targetType === PAYMENT_TARGET_TYPES.FEE_INVOICE || Boolean(feeInvoiceId);

  let resolvedAdmissionId: string | null = admissionId ?? null;

  if (!requiresParentAuth && transactionId) {
    const details = await convexQuery(
      convexInternal.dataAdmissionsPayments.getTransactionDetails,
      { transactionId }
    );
    if (!details) {
      return NextResponse.json(
        { error: "Payment transaction not found" },
        { status: 404 }
      );
    }
    if (details.transaction.targetType === PAYMENT_TARGET_TYPES.FEE_INVOICE) {
      requiresParentAuth = true;
    } else {
      resolvedAdmissionId = details.transaction.admissionId ?? resolvedAdmissionId;
    }
  }

  let parentUserId: string | null = null;
  if (requiresParentAuth) {
    const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
    if (!auth.ok) return auth.response;
    parentUserId = auth.user.id;
  } else {
    if (!resolvedAdmissionId) {
      return NextResponse.json(
        { error: "Admission reference is required" },
        { status: 400 }
      );
    }
    const hasCookie = await verifyAdmissionAccessCookie(
      req,
      resolvedAdmissionId
    );
    if (!hasCookie) {
      const sessionUser = await getSessionUserFromRequest(req);
      if (!sessionUser) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      if (sessionUser.role !== ROLES.ADMIN) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }
  }

  try {
    const transaction = await submitUtrForTransaction({
      transactionId,
      targetType,
      feeInvoiceId,
      admissionId,
      utrNumber,
      proofFileId,
      parentUserId,
      req,
    });

    return NextResponse.json({
      transaction: {
        id: transaction.id,
        targetType: transaction.targetType,
        amountInr: transaction.amountInr,
        method: transaction.method,
        status: transaction.status,
        utrNumber: transaction.utrNumber,
        proofFileId: transaction.proofFileId,
        admissionId: transaction.admissionId,
        feeInvoiceId: transaction.feeInvoiceId,
      },
    });
  } catch (err) {
    if (isPaymentError(err)) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/payments/utr error:", err);
    return NextResponse.json(
      { error: "Failed to submit UTR reference" },
      { status: 500 }
    );
  }
}
