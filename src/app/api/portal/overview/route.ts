import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  ATTENDANCE_STATUSES,
  INVOICE_STATUSES,
  LEAVE_STATUSES,
  NOTICE_AUDIENCES,
  ROLES,
} from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") || undefined;
    const student = await getOwnedStudentOrThrow(auth.user, studentId);
    const today = getTodayIsoDate();

    const [
      settings,
      siblings,
      todayAttendanceRecord,
      todayApprovedLeave,
      pendingInvoices,
      upcomingHomework,
      publishedTests,
      notices,
    ] = await Promise.all([
      prisma.schoolSettings.findUnique({ where: { id: "default" } }),
      prisma.student.findMany({
        where: { parentUserId: auth.user.id },
        include: { schoolClass: { select: { displayName: true } } },
        orderBy: { createdAt: "asc" },
      }),
      prisma.attendanceRecord.findUnique({
        where: { studentId_date: { studentId: student.id, date: today } },
      }),
      prisma.leaveApplication.findFirst({
        where: {
          studentId: student.id,
          status: LEAVE_STATUSES.APPROVED,
          startDate: { lte: today },
          endDate: { gte: today },
        },
      }),
      prisma.feeInvoice.findMany({
        where: {
          studentId: student.id,
          status: { not: INVOICE_STATUSES.PAID },
        },
        orderBy: { dueDate: "asc" },
      }),
      prisma.homework.findMany({
        where: {
          classId: student.classId,
          dueDate: { gte: today },
        },
        include: {
          subject: { select: { id: true, name: true, code: true } },
          teacher: { select: { id: true, name: true } },
        },
        orderBy: { dueDate: "asc" },
        take: 5,
      }),
      prisma.quizTest.findMany({
        where: {
          classId: student.classId,
          isPublished: true,
        },
        select: {
          id: true,
          title: true,
          description: true,
          durationMinutes: true,
          passingScorePct: true,
          maxAttempts: true,
          subject: { select: { id: true, name: true, code: true } },
          _count: { select: { questions: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
      prisma.notice.findMany({
        where: {
          audience: { in: [NOTICE_AUDIENCES.ALL, NOTICE_AUDIENCES.PARENTS] },
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
    ]);

    const todayAttendance = todayAttendanceRecord
      ? {
          date: today,
          status: todayAttendanceRecord.status,
          remarks: todayAttendanceRecord.remarks,
          marked: true,
        }
      : todayApprovedLeave
      ? {
          date: today,
          status: ATTENDANCE_STATUSES.ON_LEAVE,
          remarks: todayApprovedLeave.reason,
          marked: false,
        }
      : {
          date: today,
          status: null,
          remarks: null,
          marked: false,
        };

    const totalPendingInr = pendingInvoices.reduce(
      (sum, inv) => sum + inv.totalAmountInr,
      0
    );

    return NextResponse.json({
      schoolName: settings?.schoolName ?? getEnv().SCHOOL_NAME,
      student: {
        id: student.id,
        schoolId: student.schoolId,
        name: student.name,
        dob: student.dob,
        gender: student.gender,
        classId: student.classId,
        classDisplayName: student.schoolClass.displayName,
        academicYear: student.schoolClass.academicYear,
        parentName: student.parentName,
        parentWhatsapp: student.parentWhatsapp,
        status: student.status,
      },
      siblings: siblings.map((s) => ({
        id: s.id,
        schoolId: s.schoolId,
        name: s.name,
        classDisplayName: s.schoolClass.displayName,
        status: s.status,
      })),
      todayAttendance,
      feesSummary: {
        pendingCount: pendingInvoices.length,
        totalPendingInr,
        invoices: pendingInvoices.map((inv) => ({
          id: inv.id,
          invoiceRef: inv.invoiceRef,
          billingMonth: inv.billingMonth,
          title: inv.title,
          totalAmountInr: inv.totalAmountInr,
          dueDate: inv.dueDate,
          status: inv.status,
        })),
      },
      upcomingHomework,
      availableTests: publishedTests.map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description,
        durationMinutes: t.durationMinutes,
        passingScorePct: t.passingScorePct,
        maxAttempts: t.maxAttempts,
        questionCount: t._count.questions,
        subject: t.subject,
      })),
      notices,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/portal/overview error:", err);
    return NextResponse.json(
      { error: "Failed to load portal overview" },
      { status: 500 }
    );
  }
}
