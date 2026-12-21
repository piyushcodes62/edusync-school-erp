import { recordAuditLog } from "@/lib/audit";
import {
  AUDIT_ACTIONS,
  INVOICE_STATUSES,
  ROLES,
  STUDENT_STATUSES,
} from "@/lib/constants";
import {
  computeSchoolDueDateForMonth,
  getSchoolBillingMonth,
  getSchoolDayStartUtc,
  isSchoolLastDayOfMonth,
} from "@/lib/dates";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { buildUpiPaymentData } from "@/lib/upi";
import { billingMonthSchema } from "@/lib/validators";
import { FeeBreakdownItem, sendMonthlyFeeNotice } from "@/lib/whatsapp";

export function isLastDayOfMonth(date = new Date()): boolean {
  return isSchoolLastDayOfMonth(date);
}

function getCurrentBillingMonth(date = new Date()): string {
  return getSchoolBillingMonth(date);
}

function computeDueDateForMonth(billingMonth: string, monthlyDueDay: number): Date {
  return computeSchoolDueDateForMonth(billingMonth, monthlyDueDay);
}

function parseBreakdownItems(rawJson: string): FeeBreakdownItem[] {
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FeeBreakdownItem =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as { label?: unknown }).label === "string" &&
        typeof (item as { amountInr?: unknown }).amountInr === "number"
    );
  } catch {
    return [];
  }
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
  const settings = await prisma.schoolSettings.findUnique({
    where: { id: "default" },
  });

  const schoolName = settings?.schoolName ?? env.SCHOOL_NAME;
  const upiId = settings?.upiId ?? env.SCHOOL_UPI_ID;
  const payeeName = settings?.payeeName ?? env.SCHOOL_PAYEE_NAME;
  const lateFeePerDay = settings?.lateFeePerDay ?? 20;
  const monthlyDueDay = settings?.monthlyDueDay ?? 10;
  const defaultDueDate = computeDueDateForMonth(billingMonth, monthlyDueDay);

  // 1. Ensure every ACTIVE student has a FeeInvoice for billingMonth
  const activeStudents = await prisma.student.findMany({
    where: { status: STUDENT_STATUSES.ACTIVE },
    include: { schoolClass: true },
  });

  const existingInvoices = await prisma.feeInvoice.findMany({
    where: { billingMonth },
    select: { studentId: true },
  });
  const existingStudentIds = new Set(existingInvoices.map((i) => i.studentId));

  let createdInvoices = 0;
  const compactMonth = billingMonth.replace("-", "");

  for (const student of activeStudents) {
    if (existingStudentIds.has(student.id)) continue;

    const baseAmountInr = student.schoolClass.monthlyFeeInr;
    const breakdown: FeeBreakdownItem[] = [
      {
        label: `Tuition Fee (${student.schoolClass.displayName})`,
        amountInr: baseAmountInr,
      },
    ];
    const invoiceRef = `FEE-${compactMonth}-${student.schoolId}`;

    try {
      await prisma.feeInvoice.create({
        data: {
          invoiceRef,
          studentId: student.id,
          billingMonth,
          title: `Monthly Tuition Fee (${billingMonth})`,
          breakdownJson: JSON.stringify(breakdown),
          baseAmountInr,
          lateFeeInr: 0,
          totalAmountInr: baseAmountInr,
          dueDate: defaultDueDate,
          status:
            now > defaultDueDate
              ? INVOICE_STATUSES.OVERDUE
              : INVOICE_STATUSES.PENDING,
        },
      });
      createdInvoices += 1;
    } catch {
      // Ignore unique constraint race if concurrent run created it
    }
  }

  // 2. Apply overdue status & late fees on unpaid PENDING/OVERDUE invoices past dueDate
  const candidateInvoices = await prisma.feeInvoice.findMany({
    where: {
      billingMonth,
      status: { in: [INVOICE_STATUSES.PENDING, INVOICE_STATUSES.OVERDUE] },
    },
    include: {
      student: true,
    },
  });

  let updatedOverdue = 0;

  for (const inv of candidateInvoices) {
    if (now > inv.dueDate) {
      const daysOverdue = Math.max(
        1,
        Math.floor((now.getTime() - inv.dueDate.getTime()) / 86_400_000)
      );
      const computedLateFee = daysOverdue * Math.max(0, lateFeePerDay);
      const computedTotal = inv.baseAmountInr + computedLateFee;

      if (
        inv.status !== INVOICE_STATUSES.OVERDUE ||
        inv.lateFeeInr !== computedLateFee ||
        inv.totalAmountInr !== computedTotal
      ) {
        const baseItems = parseBreakdownItems(inv.breakdownJson).filter(
          (item) => item.label !== "Late Fee"
        );
        if (computedLateFee > 0) {
          baseItems.push({ label: "Late Fee", amountInr: computedLateFee });
        }

        await prisma.feeInvoice.update({
          where: { id: inv.id },
          data: {
            status: INVOICE_STATUSES.OVERDUE,
            lateFeeInr: computedLateFee,
            totalAmountInr: computedTotal,
            breakdownJson: JSON.stringify(baseItems),
          },
        });
        updatedOverdue += 1;
      }
    }
  }

  // 3. Re-fetch all PENDING / OVERDUE invoices for billingMonth and dispatch WhatsApp notices
  const unpaidInvoices = await prisma.feeInvoice.findMany({
    where: {
      billingMonth,
      status: { in: [INVOICE_STATUSES.PENDING, INVOICE_STATUSES.OVERDUE] },
    },
    include: {
      student: true,
    },
  });

  let dispatched = 0;
  let skipped = 0;
  const istDayStart = getSchoolDayStartUtc(now);

  for (const invoice of unpaidInvoices) {
    if (invoice.student.status !== STUDENT_STATUSES.ACTIVE) {
      skipped += 1;
      continue;
    }

    if (!input.force) {
      // Idempotent same-day cron claim prevents duplicate notices on retries/concurrent runs
      const claimed = await prisma.feeInvoice.updateMany({
        where: {
          id: invoice.id,
          status: { in: [INVOICE_STATUSES.PENDING, INVOICE_STATUSES.OVERDUE] },
          OR: [
            { lastReminderAt: null },
            { lastReminderAt: { lt: istDayStart } },
          ],
        },
        data: { lastReminderAt: now },
      });
      if (claimed.count === 0) {
        skipped += 1;
        continue;
      }
    } else {
      await prisma.feeInvoice.update({
        where: { id: invoice.id },
        data: { lastReminderAt: now },
      });
    }

    const upi = await buildUpiPaymentData({
      upiId,
      payeeName,
      amountInr: invoice.totalAmountInr,
      reference: invoice.invoiceRef,
    });

    await sendMonthlyFeeNotice({
      parentWhatsapp: invoice.student.parentWhatsapp,
      parentName: invoice.student.parentName,
      studentName: invoice.student.name,
      schoolId: invoice.student.schoolId,
      billingMonth,
      breakdown: invoice.breakdownJson,
      totalAmountInr: invoice.totalAmountInr,
      dueDate: invoice.dueDate,
      qrImageDataUrl: upi.qrDataUrl,
      upiDeepLink: upi.upiUri,
      schoolName,
      feeInvoiceId: invoice.id,
    });

    dispatched += 1;
  }

  await recordAuditLog({
    actorUserId: input.actorUserId ?? null,
    actorRole: input.actorUserId ? ROLES.ADMIN : "CRON",
    action: AUDIT_ACTIONS.WHATSAPP_BROADCAST,
    targetEntity: "FeeInvoice",
    targetId: billingMonth,
    details: {
      billingMonth,
      force: Boolean(input.force),
      createdInvoices,
      updatedOverdue,
      dispatched,
      skipped,
    },
    req: input.req ?? null,
  });

  return {
    ran: true,
    isLastDayOfMonth: lastDay,
    billingMonth,
    createdInvoices,
    updatedOverdue,
    dispatched,
    skipped,
  };
}
