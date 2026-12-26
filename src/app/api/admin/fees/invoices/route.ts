import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { INVOICE_STATUSES, ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { computeSchoolDueDateForMonth } from "@/lib/dates";
import { billingMonthSchema } from "@/lib/validators";

const VALID_INVOICE_STATUSES = new Set<string>(Object.values(INVOICE_STATUSES));

const generateInvoicesSchema = z
  .object({
    billingMonth: billingMonthSchema,
  })
  .strict();

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const billingMonth = url.searchParams.get("billingMonth")?.trim();
  const status = url.searchParams.get("status")?.trim();
  const cursor = url.searchParams.get("cursor")?.trim() || undefined;
  const rawLimit = url.searchParams.get("limit")?.trim();
  let limit: number | undefined;
  if (rawLimit) {
    const parsedLimit = Number(rawLimit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      return NextResponse.json(
        { error: "limit must be an integer between 1 and 100" },
        { status: 400 }
      );
    }
    limit = parsedLimit;
  }

  if (billingMonth && !billingMonthSchema.safeParse(billingMonth).success) {
    return NextResponse.json(
      { error: "Invalid billingMonth format (expected YYYY-MM)" },
      { status: 400 }
    );
  }
  if (status && !VALID_INVOICE_STATUSES.has(status)) {
    return NextResponse.json(
      { error: "Invalid invoice status filter" },
      { status: 400 }
    );
  }

  try {
    const page = await convexQuery(
      convexInternal.dataAdmin.listAdminInvoices,
      {
        billingMonth: billingMonth || undefined,
        status: status || undefined,
        cursor,
        limit,
      }
    );

    return NextResponse.json({
      invoices: page.invoices,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = generateInvoicesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Invalid billingMonth payload",
      },
      { status: 400 }
    );
  }

  const { billingMonth } = parsed.data;
  const ctxData = await convexQuery(
    convexInternal.dataCore.getPublicContextData,
    {}
  );
  const monthlyDueDay = ctxData.settings?.monthlyDueDay ?? 10;
  const dueDate = computeSchoolDueDateForMonth(billingMonth, monthlyDueDay);

  const res = await convexMutation(
    convexInternal.dataAdmin.generateMonthlyInvoices,
    {
      actorUserId: auth.user.id,
      billingMonth,
      dueDateMs: dueDate.getTime(),
      monthTitle: billingMonth,
    }
  );

  return NextResponse.json(
    {
      billingMonth,
      createdCount: res.created,
      skippedCount: res.skipped,
      totalActiveStudents: res.totalActiveStudents,
    },
    { status: 201 }
  );
}
