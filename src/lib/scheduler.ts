import { recordAuditLog } from "@/lib/audit";
import { AUDIT_ACTIONS, ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
} from "@/lib/convex-server";
import {
  computeSchoolDueDateForMonth,
  getSchoolBillingMonth,
  getSchoolDayStartUtc,
  isSchoolLastDayOfMonth,
} from "@/lib/dates";
import { getEnv } from "@/lib/env";
import { buildUpiPaymentData } from "@/lib/upi";
import { billingMonthSchema } from "@/lib/validators";
import { sendMonthlyFeeNotice } from "@/lib/whatsapp";

export function isLastDayOfMonth(date = new Date()): boolean {
  return isSchoolLastDayOfMonth(date);
}

function getCurrentBillingMonth(date = new Date()): string {
  return getSchoolBillingMonth(date);
}

function computeDueDateForMonth(billingMonth: string, monthlyDueDay: number): Date {
  return computeSchoolDueDateForMonth(billingMonth, monthlyDueDay);
}

export interface RunMonthEndFeeDispatchInput {
  billingMonth?: string;
  force?: boolean;
  actorUserId?: string | null;
  req?: Request | null;
}

export interface RunMonthEndFeeDispatchResult {
  ran: boolean;
  isLastDayOfMonth: boolean;
  billingMonth: string;
  createdInvoices: number;
  updatedOverdue: number;
  dispatched: number;
  skipped: number;
}

export async function runMonthEndFeeDispatch(
  input: RunMonthEndFeeDispatchInput = {}
): Promise<RunMonthEndFeeDispatchResult> {
  const now = new Date();
  const lastDay = isLastDayOfMonth(now);
  const billingMonth = input.billingMonth
    ? billingMonthSchema.parse(input.billingMonth)
    : getCurrentBillingMonth(now);

  if (!input.force && !lastDay) {
    return {
      ran: false,
      isLastDayOfMonth: false,
      billingMonth,
      createdInvoices: 0,
      updatedOverdue: 0,
      dispatched: 0,
      skipped: 0,
    };
  }

  const env = getEnv();
  const currentSettings = await convexQuery(
    convexInternal.dataCore.getPublicContextData,
    {}
  );
  const monthlyDueDay = currentSettings.settings?.monthlyDueDay ?? 10;
  const lateFeePerDay = currentSettings.settings?.lateFeePerDay ?? 20;
  const defaultDueDate = computeDueDateForMonth(billingMonth, monthlyDueDay);
  const istDayStart = getSchoolDayStartUtc(now);

  const sweep = await convexMutation(
    convexInternal.dataAdmin.prepareMonthEndSweep,
    {
      billingMonth,
      monthLabel: billingMonth,
      dueDateMs: defaultDueDate.getTime(),
      dayStartMs: istDayStart.getTime(),
      defaultLateFeePerDay: lateFeePerDay,
      force: Boolean(input.force),
    }
  );

  const schoolName = sweep.settings?.schoolName ?? env.SCHOOL_NAME;
  const upiId = sweep.settings?.upiId ?? env.SCHOOL_UPI_ID;
  const payeeName = sweep.settings?.payeeName ?? env.SCHOOL_PAYEE_NAME;

  let dispatched = 0;
  let queued = 0;

  if (sweep.invoices.length > 15) {
    // Offload large blasts to Convex background queue to avoid serverless timeouts
    const queueItems = [];
    for (const invoice of sweep.invoices) {
      const upi = await buildUpiPaymentData({
        upiId,
        payeeName,
        amountInr: invoice.totalAmountInr,
        reference: invoice.invoiceRef,
      });
      const dueStr = String(invoice.dueDate).slice(0, 10);
      const renderedMessage = `Hello ${invoice.student.parentName}, monthly fee notice for ${invoice.student.name} (ID: ${invoice.student.schoolId}) for ${billingMonth}: Total Due ₹${invoice.totalAmountInr}, due by ${dueStr}. Pay via UPI: ${upi.upiUri} - ${schoolName}`;
      queueItems.push({
        recipientPhone: invoice.student.parentWhatsapp,
        recipientName: invoice.student.parentName,
        templateName: "monthly_fee_upi_notice",
        templateParams: [
          invoice.student.parentName,
          invoice.student.name,
          invoice.student.schoolId,
          billingMonth,
          String(invoice.totalAmountInr),
          dueStr,
          upi.upiUri,
          schoolName,
        ],
        renderedMessage,
        qrImageDataUrl: upi.qrDataUrl,
        upiDeepLink: upi.upiUri,
        relatedEntityType: "FeeInvoice",
        relatedEntityId: invoice.id,
        feeInvoiceIdToMark: invoice.id,
      });
    }
    const chunkSize = 25;
    for (let i = 0; i < queueItems.length; i += chunkSize) {
      const enq = await convexMutation(
        convexInternal.whatsappQueue.enqueueWhatsAppBatch,
        { items: queueItems.slice(i, i + chunkSize) }
      );
      queued += enq.queued;
    }
    dispatched = queued;
  } else {
    for (const invoice of sweep.invoices) {
      const upi = await buildUpiPaymentData({
        upiId,
        payeeName,
        amountInr: invoice.totalAmountInr,
        reference: invoice.invoiceRef,
      });

      const log = await sendMonthlyFeeNotice({
        parentWhatsapp: invoice.student.parentWhatsapp,
        parentName: invoice.student.parentName,
        studentName: invoice.student.name,
        schoolId: invoice.student.schoolId,
        billingMonth,
        breakdown: invoice.breakdownItems,
        totalAmountInr: invoice.totalAmountInr,
        dueDate: invoice.dueDate,
        qrImageDataUrl: upi.qrDataUrl,
        upiDeepLink: upi.upiUri,
        schoolName,
        feeInvoiceId: invoice.id,
      });

      if (log.status !== "FAILED") {
        await convexMutation(convexInternal.dataAdmin.markInvoiceReminded, {
          feeInvoiceId: invoice.id,
        });
      }

      dispatched += 1;
    }
  }
  void queued;

  await recordAuditLog({
    actorUserId: input.actorUserId ?? null,
    actorRole: input.actorUserId ? ROLES.ADMIN : "CRON",
    action: AUDIT_ACTIONS.WHATSAPP_BROADCAST,
    targetEntity: "FeeInvoice",
    targetId: billingMonth,
    details: {
      billingMonth,
      force: Boolean(input.force),
      createdInvoices: sweep.createdInvoices,
      updatedOverdue: sweep.updatedOverdue,
      dispatched,
      skipped: sweep.skipped,
    },
    req: input.req ?? null,
  });

  return {
    ran: true,
    isLastDayOfMonth: lastDay,
    billingMonth,
    createdInvoices: sweep.createdInvoices,
    updatedOverdue: sweep.updatedOverdue,
    dispatched,
    skipped: sweep.skipped,
  };
}
