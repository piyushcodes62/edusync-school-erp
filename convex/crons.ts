import { cronJobs, makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import { internalMutation } from "./lib/server";
import { INVOICE_STATUSES } from "./constants";

function getIstParts(now = new Date()): {
  year: number;
  month: number;
  day: number;
  billingMonth: string;
  istDayStartMs: number;
} {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  const day = Number(parts.find((p) => p.type === "day")?.value);
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return {
    year,
    month,
    day,
    billingMonth: `${year}-${mm}`,
    istDayStartMs: new Date(`${year}-${mm}-${dd}T00:00:00+05:30`).getTime(),
  };
}

export const runMonthEndFeeSweepInternal = internalMutation({
  args: { force: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const now = Date.now();
    const { year, month, day, billingMonth, istDayStartMs } = getIstParts(new Date(now));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const isLastDay = day === daysInMonth;

    if (!args.force && !isLastDay) {
      return { ran: false, billingMonth, queued: 0 };
    }

    const pending = await ctx.db
      .query("feeInvoices")
      .withIndex("by_status_month", (q) =>
        q.eq("status", INVOICE_STATUSES.PENDING).eq("billingMonth", billingMonth)
      )
      .take(100);

    const overdue = await ctx.db
      .query("feeInvoices")
      .withIndex("by_status_month", (q) =>
        q.eq("status", INVOICE_STATUSES.OVERDUE).eq("billingMonth", billingMonth)
      )
      .take(100);

    let queued = 0;
    for (const inv of [...pending, ...overdue]) {
      if (!args.force && inv.lastReminderAt !== undefined && inv.lastReminderAt >= istDayStartMs) {
        continue;
      }
      await ctx.db.patch(inv._id, { lastReminderAt: now, updatedAt: now });
      queued += 1;
    }

    await ctx.db.insert("auditLogs", {
      actorRole: "CRON",
      action: "WHATSAPP_BROADCAST",
      targetEntity: "FeeInvoice",
      targetId: billingMonth,
      detailsJson: JSON.stringify({ billingMonth, queued, force: Boolean(args.force) }),
      createdAt: now,
    });

    return { ran: true, billingMonth, queued };
  },
});

const crons = cronJobs();

const monthEndSweepRef = makeFunctionReference<
  "mutation",
  { force?: boolean },
  { ran: boolean; billingMonth: string; queued: number }
>("crons:runMonthEndFeeSweepInternal");

// Runs once daily at 18:15 UTC (23:45 IST); executes sweep only on the last day of the IST month
crons.daily(
  "month-end-fee-dispatch",
  { hourUTC: 18, minuteUTC: 15 },
  monthEndSweepRef,
  { force: false }
);

export default crons;
