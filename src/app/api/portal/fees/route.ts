import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { INVOICE_STATUSES, ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { getEnv } from "@/lib/env";
import { buildUpiPaymentData } from "@/lib/upi";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") || undefined;

    const data = await convexQuery(convexInternal.dataPortal.getPortalFeesData, {
      userId: auth.user.id,
      studentId,
    });

    const env = getEnv();
    const upiId = data.settings?.upiId ?? env.SCHOOL_UPI_ID;
    const payeeName = data.settings?.payeeName ?? env.SCHOOL_PAYEE_NAME;

    const enrichedInvoices = await Promise.all(
      data.invoices.map(async (inv) => {
        let upi: {
          upiUri: string;
          upiDeepLink: string;
          qrDataUrl: string;
          qrImageDataUrl: string;
        } | null = null;

        if (inv.status !== INVOICE_STATUSES.PAID) {
          const built = await buildUpiPaymentData({
            upiId,
            payeeName,
            amountInr: inv.totalAmountInr,
            reference: inv.invoiceRef,
          });
          upi = {
            upiUri: built.upiUri,
            upiDeepLink: built.upiDeepLink,
            qrDataUrl: built.qrDataUrl,
            qrImageDataUrl: built.qrImageDataUrl,
          };
        }

        const latestTransaction = inv.transactions[0] ?? null;

        return {
          id: inv.id,
          invoiceRef: inv.invoiceRef,
          studentId: data.student.id,
          billingMonth: inv.billingMonth,
          title: inv.title,
          breakdown: inv.breakdownItems,
          baseAmountInr: inv.baseAmountInr,
          lateFeeInr: inv.lateFeeInr,
          totalAmountInr: inv.totalAmountInr,
          dueDate: inv.dueDate,
          status: inv.status,
          paidAt: inv.paidAt,
          latestTransaction,
          transactions: inv.transactions,
          upi,
        };
      })
    );

    return NextResponse.json({
      student: data.student,
      upiConfig: {
        upiId,
        payeeName,
      },
      invoices: enrichedInvoices,
    });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
