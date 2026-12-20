import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { INVOICE_STATUSES, PAYMENT_STATUSES, ROLES } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { generateFeeReceiptPdf } from "@/lib/pdf";
import { prisma } from "@/lib/prisma";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") || undefined;
    const student = await getOwnedStudentOrThrow(auth.user, studentId);

    const [invoice, settings] = await Promise.all([
      prisma.feeInvoice.findUnique({
        where: { id },
        include: {
          transactions: {
            where: { status: PAYMENT_STATUSES.PAID },
            orderBy: { verifiedAt: "desc" },
            take: 1,
          },
        },
      }),
      prisma.schoolSettings.findUnique({ where: { id: "default" } }),
    ]);

    if (!invoice) {
      return NextResponse.json(
        { error: "Fee invoice not found" },
        { status: 404 }
      );
    }

    if (invoice.studentId !== student.id) {
      return NextResponse.json(
        { error: "Forbidden: receipt access denied" },
        { status: 403 }
      );
    }

    if (invoice.status !== INVOICE_STATUSES.PAID) {
      return NextResponse.json(
        { error: "Receipt is only available for paid invoices" },
        { status: 400 }
      );
    }

    const pdfBytes = await generateFeeReceiptPdf(
      invoice,
      student,
      invoice.transactions[0] ?? null,
      {
        schoolName: settings?.schoolName ?? getEnv().SCHOOL_NAME,
        schoolCode: settings?.schoolCode ?? "SCH",
      }
    );

    const safeRef = invoice.invoiceRef.replace(/[^A-Za-z0-9_-]/g, "");

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="fee-receipt-${safeRef}.pdf"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/portal/fees/[id]/receipt error:", err);
    return NextResponse.json(
      { error: "Failed to generate fee receipt" },
      { status: 500 }
    );
  }
}
