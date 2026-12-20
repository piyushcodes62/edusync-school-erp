import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { INVOICE_STATUSES, ROLES } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";
import { buildUpiPaymentData } from "@/lib/upi";

function parseBreakdownJson(
  raw: string
): Array<{ label: string; amountInr: number }> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (x): x is { label: string; amountInr: number } =>
          Boolean(x) &&
          typeof x === "object" &&
          typeof (x as { label?: unknown }).label === "string" &&
          typeof (x as { amountInr?: unknown }).amountInr === "number"
      );
    }
  } catch {
    // ignore malformed json
  }
  return [];
}

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") || undefined;
    const student = await getOwnedStudentOrThrow(auth.user, studentId);

    const [settings, invoices] = await Promise.all([
      prisma.schoolSettings.findUnique({ where: { id: "default" } }),
      prisma.feeInvoice.findMany({
        where: { studentId: student.id },
        include: {
          transactions: {
            orderBy: { createdAt: "desc" },
            take: 5,
            select: {
              id: true,
              amountInr: true,
              method: true,
              status: true,
              utrNumber: true,
              gatewayPaymentId: true,
              proofFileId: true,
              rejectionReason: true,
              verifiedAt: true,
              createdAt: true,
            },
          },
        },
        orderBy: [{ billingMonth: "desc" }, { createdAt: "desc" }],
      }),
    ]);

    const env = getEnv();
    const upiId = settings?.upiId ?? env.SCHOOL_UPI_ID;
    const payeeName = settings?.payeeName ?? env.SCHOOL_PAYEE_NAME;

    const enrichedInvoices = await Promise.all(
      invoices.map(async (inv) => {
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
          studentId: inv.studentId,
          billingMonth: inv.billingMonth,
          title: inv.title,
          breakdown: parseBreakdownJson(inv.breakdownJson),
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
      student: {
        id: student.id,
        schoolId: student.schoolId,
        name: student.name,
        classDisplayName: student.schoolClass.displayName,
      },
      upiConfig: {
        upiId,
        payeeName,
      },
      invoices: enrichedInvoices,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/portal/fees error:", err);
    return NextResponse.json(
      { error: "Failed to load fee invoices" },
      { status: 500 }
    );
  }
}
