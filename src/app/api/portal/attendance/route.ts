import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import {
  ATTENDANCE_STATUSES,
  LEAVE_STATUSES,
  ROLES,
} from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";
import { billingMonthSchema, idParamSchema } from "@/lib/validators";

const attendanceQuerySchema = z
  .object({
    month: billingMonthSchema.optional(),
    studentId: idParamSchema.optional(),
  })
  .strict();

function getCurrentBillingMonth(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const parsed = attendanceQuerySchema.safeParse({
      month: url.searchParams.get("month") || undefined,
      studentId: url.searchParams.get("studentId") || undefined,
    });
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid query parameters" },
        { status: 400 }
      );
    }

    const month = parsed.data.month ?? getCurrentBillingMonth();
    const student = await getOwnedStudentOrThrow(
      auth.user,
      parsed.data.studentId
    );

    const monthStart = `${month}-01`;
    const monthEnd = `${month}-31`;

    const [records, approvedLeaves] = await Promise.all([
      prisma.attendanceRecord.findMany({
        where: {
          studentId: student.id,
          date: { gte: monthStart, lte: monthEnd },
        },
        orderBy: { date: "asc" },
      }),
      prisma.leaveApplication.findMany({
        where: {
          studentId: student.id,
          status: LEAVE_STATUSES.APPROVED,
          startDate: { lte: monthEnd },
          endDate: { gte: monthStart },
        },
        orderBy: { startDate: "asc" },
      }),
    ]);

    let present = 0;
    let absent = 0;
    let late = 0;
    let onLeave = 0;

    for (const r of records) {
      if (r.status === ATTENDANCE_STATUSES.PRESENT) present += 1;
      else if (r.status === ATTENDANCE_STATUSES.ABSENT) absent += 1;
      else if (r.status === ATTENDANCE_STATUSES.LATE) late += 1;
      else if (r.status === ATTENDANCE_STATUSES.ON_LEAVE) onLeave += 1;
    }

    const workingDays = present + absent + late;
    const attendancePct =
      workingDays > 0
        ? Math.round(((present + late) / workingDays) * 10000) / 100
        : onLeave > 0
        ? 100
        : 0;

    return NextResponse.json({
      student: {
        id: student.id,
        schoolId: student.schoolId,
        name: student.name,
        classDisplayName: student.schoolClass.displayName,
      },
      month,
      records,
      approvedLeaves,
      summary: {
        present,
        absent,
        late,
        onLeave,
        totalMarked: records.length,
        attendancePct,
      },
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/portal/attendance error:", err);
    return NextResponse.json(
      { error: "Failed to load attendance" },
      { status: 500 }
    );
  }
}
