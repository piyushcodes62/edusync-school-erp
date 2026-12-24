import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { INVOICE_STATUSES, PAYMENT_STATUSES, ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { getEnv } from "@/lib/env";
import { generateFeeReceiptPdf } from "@/lib/pdf";
import { pdfLimiter, rateLimitResponse } from "@/lib/rate-limit";
import { getOwnedStudentOrThrow } from "@/lib/rbac";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  const pdfLimit = await pdfLimiter.check(`pdf-fee-receipt:${auth.user.id}`);
  if (!pdfLimit.allowed) return rateLimitResponse(pdfLimit);

  try {
    const { id } = await context.params;
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") || undefined;
    if (studentId) {
      await getOwnedStudentOrThrow(auth.user, studentId);
    }

    const receiptData = await convexQuery(
      convexInternal.dataPortal.getPortalFeeReceiptData,
      {
        userId: auth.user.id,
        feeInvoiceId: id,
      }
    );

    if (!receiptData.found) {
      return NextResponse.json(
        { error: "Fee invoice not found" },
        { status: 404 }
      );
    }
    if (receiptData.forbidden) {
      return NextResponse.json(
        { error: "Forbidden: receipt access denied" },
        { status: 403 }
      );
    }

    const { invoice, student, paidTx, settings } = receiptData;
    if (invoice.status !== INVOICE_STATUSES.PAID) {
      return NextResponse.json(
        { error: "Receipt is only available for paid invoices" },
        { status: 400 }
      );
    }

    const pdfBytes = await generateFeeReceiptPdf(
      {
        invoiceRef: invoice.invoiceRef,
        billingMonth: invoice.billingMonth,
        title: invoice.title,
        breakdownJson: JSON.stringify(invoice.breakdownItems),
        baseAmountInr: invoice.baseAmountInr,
        lateFeeInr: invoice.lateFeeInr,
        totalAmountInr: invoice.totalAmountInr,
        paidAt: invoice.paidAt,
      },
      {
        schoolId: student.schoolId,
        name: student.name,
        dob: "",
        gender: "",
        parentName: student.parentName,
        parentWhatsapp: student.parentWhatsapp,
      },
      paidTx
        ? {
            id: paidTx.id,
            amountInr: invoice.totalAmountInr,
            method: paidTx.method,
            status: PAYMENT_STATUSES.PAID,
            utrNumber: paidTx.utrNumber,
            gatewayPaymentId: paidTx.gatewayPaymentId,
            verifiedAt: paidTx.verifiedAt,
          }
        : null,
      {
        schoolName: settings?.schoolName ?? getEnv().SCHOOL_NAME,
        schoolCode: "SCH",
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
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
