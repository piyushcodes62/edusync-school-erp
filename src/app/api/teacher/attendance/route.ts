import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import {
  ATTENDANCE_STATUSES,
  AUDIT_ACTIONS,
  ROLES,
} from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { getEnv } from "@/lib/env";
import {
  assertTeacherClassAccess,
  authorizationErrorResponse,
  isAuthorizationError,
} from "@/lib/rbac";
import { sanitizeText } from "@/lib/sanitize";
import { idParamSchema, isoDateSchema } from "@/lib/validators";
import { sendAttendanceUpdate } from "@/lib/whatsapp";

const saveAttendanceRecordSchema = z
  .object({
    studentId: idParamSchema,
    status: z.enum([
      ATTENDANCE_STATUSES.PRESENT,
      ATTENDANCE_STATUSES.ABSENT,
      ATTENDANCE_STATUSES.LATE,
      ATTENDANCE_STATUSES.ON_LEAVE,
    ]),
    remarks: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

const saveAttendanceBodySchema = z
  .object({
    classId: idParamSchema,
    date: isoDateSchema,
    notifyParents: z.boolean().default(true),
    records: z.array(saveAttendanceRecordSchema).min(1).max(200),
  })
  .strict();

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const classId = url.searchParams.get("classId") ?? "";
    const date = url.searchParams.get("date") ?? "";

    const parsedClass = idParamSchema.safeParse(classId);
    if (parsedClass.success) {
      await assertTeacherClassAccess(auth.user.id, parsedClass.data);
    }

    const parsedDate = isoDateSchema.safeParse(date);
    if (!parsedClass.success || !parsedDate.success) {
      return NextResponse.json(
        { error: "Valid classId and date (YYYY-MM-DD) are required" },
        { status: 400 }
      );
    }

    const data = await convexQuery(convexInternal.dataTeacher.getAttendanceGrid, {
      teacherId: auth.user.id,
      classId: parsedClass.data,
      date: parsedDate.data,
    });

    return NextResponse.json(data);
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}

export async function POST(req: Request) {
  const csrfErr = assertSameOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const rawBody: unknown = await req.json().catch(() => null);
    const parsed = saveAttendanceBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const { classId, date, notifyParents, records } = parsed.data;
    const uniqueStudentIds = Array.from(new Set(records.map((r) => r.studentId)));
    if (uniqueStudentIds.length !== records.length) {
      return NextResponse.json(
        { error: "Duplicate studentId entries in attendance records" },
        { status: 400 }
      );
    }

    const outcome = await convexMutation(
      convexInternal.dataTeacher.saveAttendanceBatchTx,
      {
        teacherId: auth.user.id,
        classId,
        date,
        markNotified: notifyParents,
        entries: records.map((r) => ({
          studentId: r.studentId,
          status: r.status,
          remarks: r.remarks ? sanitizeText(r.remarks) : null,
        })),
      }
    );

    await recordAuditLog({
      actorUserId: auth.user.id,
      actorRole: auth.user.role,
      action: AUDIT_ACTIONS.ATTENDANCE_SAVED,
      targetEntity: "AttendanceRecord",
      targetId: `${classId}:${date}`,
      details: {
        classId,
        date,
        count: outcome.savedCount,
        notifyParents,
      },
      req,
    });

    let notifiedCount = 0;
    let skippedOnLeaveCount = 0;

    if (notifyParents) {
      const schoolName = outcome.schoolName || getEnv().SCHOOL_NAME;
      for (const item of outcome.notifications) {
        if (item.status === ATTENDANCE_STATUSES.ON_LEAVE) {
          skippedOnLeaveCount += 1;
          continue;
        }
        try {
          const log = await sendAttendanceUpdate({
            parentWhatsapp: item.parentWhatsapp,
            parentName: item.parentName,
            studentName: item.studentName,
            schoolId: item.schoolId,
            date,
            status: item.status,
            schoolName,
            studentId: item.studentId,
          });
          if (log) notifiedCount += 1;
        } catch (waErr) {
          console.error("Attendance WhatsApp notify failed:", waErr);
        }
      }
    }

    return NextResponse.json({
      ok: true,
      savedCount: outcome.savedCount,
      notifiedCount,
      skippedOnLeaveCount,
      records: outcome.notifications,
    });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
