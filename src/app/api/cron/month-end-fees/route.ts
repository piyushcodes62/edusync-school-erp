import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { runMonthEndFeeDispatch } from "@/lib/scheduler";
import { billingMonthSchema } from "@/lib/validators";

function verifyCronAuthorization(
  authHeader: string | null,
  cronSecret: string
): boolean {
  if (!authHeader || !cronSecret) return false;
  const expected = `Bearer ${cronSecret}`;
  const providedBuf = Buffer.from(authHeader, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

async function handleCron(req: Request) {
  const cronSecret = getEnv().CRON_SECRET;
  const authHeader = req.headers.get("authorization");

  if (!verifyCronAuthorization(authHeader, cronSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const force = url.searchParams.get("force") === "true";
  const rawBillingMonth = url.searchParams.get("billingMonth");

  let billingMonth: string | undefined;
  if (rawBillingMonth) {
    const parsed = billingMonthSchema.safeParse(rawBillingMonth);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid billingMonth" },
        { status: 400 }
      );
    }
    billingMonth = parsed.data;
  }

  const result = await runMonthEndFeeDispatch({
    force,
    billingMonth,
    req,
  });

  return NextResponse.json({
    ran: result.ran,
    isLastDayOfMonth: result.isLastDayOfMonth,
    billingMonth: result.billingMonth,
    createdInvoices: result.createdInvoices,
    updatedOverdue: result.updatedOverdue,
    dispatched: result.dispatched,
    skipped: result.skipped,
  });
}

export async function GET(req: Request) {
  return handleCron(req);
}

export async function POST(req: Request) {
  return handleCron(req);
}
