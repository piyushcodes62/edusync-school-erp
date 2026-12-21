import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ATTENDANCE_STATUSES, LEAVE_STATUSES, ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { getSchoolBillingMonth } from "@/lib/dates";
import { billingMonthSchema, idParamSchema } from "@/lib/validators";

const attendanceQuerySchema = z
  .object({
    month: billingMonthSchema.optional(),
    studentId: idParamSchema.optional(),
  })
  .strict();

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

    const month = parsed.data.month ?? getSchoolBillingMonth();
    const data = await convexQuery(
      convexInternal.dataPortal.getPortalAttendanceData,
      {
        userId: auth.user.id,
        studentId: parsed.data.studentId,
        month,
      }
    );

    let present = 0;
    let absent = 0;
    let late = 0;
    let onLeave = 0;
    for (const r of data.records) {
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

    const monthStart = `${month}-01`;
    const monthEnd = `${month}-31`;
    const approvedLeaves = data.leaves.filter(
      (l) =>
        l.status === LEAVE_STATUSES.APPROVED &&
        l.startDate <= monthEnd &&
        l.endDate >= monthStart
    );

    return NextResponse.json({
      student: data.student,
      month: data.month,
      records: data.records,
      approvedLeaves,
      summary: {
        present,
        absent,
        late,
        onLeave,
        totalMarked: data.records.length,
        attendancePct,
      },
    });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
