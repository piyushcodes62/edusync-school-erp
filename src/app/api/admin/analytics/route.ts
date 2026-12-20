import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  ATTENDANCE_STATUSES,
  INVOICE_STATUSES,
  PAYMENT_STATUSES,
  ROLES,
  STUDENT_STATUSES,
} from "@/lib/constants";
import { getSchoolBillingMonth, getSchoolTodayIsoDate } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const now = new Date();
  const todayStr = getSchoolTodayIsoDate(now);
  const currentMonth = getSchoolBillingMonth(now);

  const [
    activeStudentsCount,
    todayRecords,
    invoiceGroups,
    recentAdmissions,
    defaulterInvoices,
    pendingVerificationsCount,
  ] = await Promise.all([
    prisma.student.count({
      where: { status: STUDENT_STATUSES.ACTIVE },
    }),
    prisma.attendanceRecord.findMany({
      where: { date: todayStr },
      select: { status: true },
    }),
    prisma.feeInvoice.groupBy({
      by: ["billingMonth", "status"],
      _sum: { totalAmountInr: true },
      _count: { _all: true },
      orderBy: { billingMonth: "asc" },
    }),
    prisma.admissionApplication.findMany({
      take: 10,
      orderBy: { createdAt: "desc" },
      include: {
        schoolClass: {
          select: { id: true, displayName: true },
        },
        transactions: {
          take: 1,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            status: true,
            method: true,
            utrNumber: true,
            proofFileId: true,
          },
        },
      },
    }),
    prisma.feeInvoice.findMany({
      take: 200,
      where: {
        status: {
          in: [
            INVOICE_STATUSES.PENDING,
            INVOICE_STATUSES.OVERDUE,
            INVOICE_STATUSES.UNDER_REVIEW,
          ],
        },
      },
      orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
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
          take: 1,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            status: true,
            method: true,
            utrNumber: true,
            proofFileId: true,
          },
        },
      },
    }),
    prisma.paymentTransaction.count({
      where: { status: PAYMENT_STATUSES.UNDER_REVIEW },
    }),
  ]);

  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  let onLeaveCount = 0;
  for (const rec of todayRecords) {
    if (rec.status === ATTENDANCE_STATUSES.PRESENT) presentCount += 1;
    else if (rec.status === ATTENDANCE_STATUSES.LATE) lateCount += 1;
    else if (rec.status === ATTENDANCE_STATUSES.ABSENT) absentCount += 1;
    else if (rec.status === ATTENDANCE_STATUSES.ON_LEAVE) onLeaveCount += 1;
  }
  const totalMarkedToday = todayRecords.length;
  const todayAttendancePct =
    totalMarkedToday > 0
      ? Math.round(((presentCount + lateCount) / totalMarkedToday) * 1000) / 10
      : 0;

  let currentMonthCollectedInr = 0;
  let currentMonthPendingInr = 0;
  const monthlyMap = new Map<
    string,
    {
      billingMonth: string;
      collectedInr: number;
      pendingInr: number;
      paidCount: number;
      unpaidCount: number;
    }
  >();

  for (const grp of invoiceGroups) {
    const entry = monthlyMap.get(grp.billingMonth) ?? {
      billingMonth: grp.billingMonth,
      collectedInr: 0,
      pendingInr: 0,
      paidCount: 0,
      unpaidCount: 0,
    };

    const amount = grp._sum.totalAmountInr ?? 0;
    const count = grp._count._all;

    if (grp.status === INVOICE_STATUSES.PAID) {
      entry.collectedInr += amount;
      entry.paidCount += count;
      if (grp.billingMonth === currentMonth) {
        currentMonthCollectedInr += amount;
      }
    } else {
      entry.pendingInr += amount;
      entry.unpaidCount += count;
      if (grp.billingMonth === currentMonth) {
        currentMonthPendingInr += amount;
      }
    }
    monthlyMap.set(grp.billingMonth, entry);
  }

  const monthlySeries = Array.from(monthlyMap.values()).sort((a, b) =>
    a.billingMonth.localeCompare(b.billingMonth)
  );

  return NextResponse.json({
    activeStudentsCount,
    pendingVerificationsCount,
    todayAttendance: {
      date: todayStr,
      totalMarked: totalMarkedToday,
      presentCount,
      lateCount,
      absentCount,
      onLeaveCount,
      attendancePct: todayAttendancePct,
    },
    feesSummary: {
      billingMonth: currentMonth,
      collectedInr: currentMonthCollectedInr,
      pendingInr: currentMonthPendingInr,
      totalInr: currentMonthCollectedInr + currentMonthPendingInr,
    },
    monthlySeries,
    recentAdmissions,
    defaulters: defaulterInvoices,
  });
}
