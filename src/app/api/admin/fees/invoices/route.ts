import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { INVOICE_STATUSES, ROLES, STUDENT_STATUSES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { computeSchoolDueDateForMonth } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { billingMonthSchema } from "@/lib/validators";

const VALID_INVOICE_STATUSES = new Set<string>(Object.values(INVOICE_STATUSES));

const generateInvoicesSchema = z
  .object({
    billingMonth: billingMonthSchema,
  })
  .strict();

function computeDueDateForMonth(
  billingMonth: string,
  monthlyDueDay: number
): Date {
  return computeSchoolDueDateForMonth(billingMonth, monthlyDueDay);
}

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const billingMonth = url.searchParams.get("billingMonth")?.trim();
  const status = url.searchParams.get("status")?.trim();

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

  const invoices = await prisma.feeInvoice.findMany({
    take: 200,
    where: {
      ...(billingMonth ? { billingMonth } : {}),
      ...(status ? { status } : {}),
    },
    orderBy: [{ billingMonth: "desc" }, { createdAt: "desc" }],
    include: {
      student: {
        select: {
          id: true,
          schoolId: true,
          name: true,
          parentName: true,
          parentWhatsapp: true,
          parentEmail: true,
          schoolClass: {
            select: { id: true, displayName: true },
          },
        },
      },
      transactions: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          amountInr: true,
          method: true,
          status: true,
          utrNumber: true,
          proofFileId: true,
          rejectionReason: true,
          verifiedAt: true,
          createdAt: true,
        },
      },
    },
  });

  return NextResponse.json({ invoices });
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
  const now = new Date();

  const settings = await prisma.schoolSettings.findUnique({
    where: { id: "default" },
  });
  const monthlyDueDay = settings?.monthlyDueDay ?? 10;
  const dueDate = computeDueDateForMonth(billingMonth, monthlyDueDay);

  const [activeStudents, existingInvoices] = await Promise.all([
    prisma.student.findMany({
      where: { status: STUDENT_STATUSES.ACTIVE },
      include: { schoolClass: true },
    }),
    prisma.feeInvoice.findMany({
      where: { billingMonth },
      select: { studentId: true },
    }),
  ]);

  const existingIds = new Set(existingInvoices.map((i) => i.studentId));
  const compactMonth = billingMonth.replace("-", "");
  const toCreate = activeStudents
    .filter((s) => !existingIds.has(s.id))
    .map((student) => {
      const baseAmountInr = student.schoolClass.monthlyFeeInr;
      const breakdown = [
        {
          label: `Tuition Fee (${student.schoolClass.displayName})`,
          amountInr: baseAmountInr,
        },
      ];
      return {
        invoiceRef: `FEE-${compactMonth}-${student.schoolId}`,
        studentId: student.id,
        billingMonth,
        title: `Monthly Tuition Fee (${billingMonth})`,
        breakdownJson: JSON.stringify(breakdown),
        baseAmountInr,
        lateFeeInr: 0,
        totalAmountInr: baseAmountInr,
        dueDate,
        status:
          now > dueDate ? INVOICE_STATUSES.OVERDUE : INVOICE_STATUSES.PENDING,
      };
    });

  let createdCount = 0;
  if (toCreate.length > 0) {
    try {
      const batch = await prisma.feeInvoice.createMany({
        data: toCreate,
      });
      createdCount = batch.count;
    } catch {
      // Fallback for concurrent duplicate inserts across SQLite/PostgreSQL
      for (const row of toCreate) {
        try {
          await prisma.feeInvoice.create({ data: row });
          createdCount += 1;
        } catch {
          // skip duplicate
        }
      }
    }
  }
  const skippedCount = activeStudents.length - createdCount;

  return NextResponse.json(
    {
      billingMonth,
      createdCount,
      skippedCount,
      totalActiveStudents: activeStudents.length,
    },
    { status: 201 }
  );
}
