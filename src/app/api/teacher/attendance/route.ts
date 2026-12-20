import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import {
  ATTENDANCE_STATUSES,
  AUDIT_ACTIONS,
  LEAVE_STATUSES,
  ROLES,
  STUDENT_STATUSES,
} from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { getEnv } from "@/lib/env";
import { prisma, withSqliteRetry } from "@/lib/prisma";
import {
  assertTeacherClassAccess,
  authorizationErrorResponse,
  isAuthorizationError,
} from "@/lib/rbac";
import { sanitizeText } from "@/lib/sanitize";
import { idParamSchema, isoDateSchema } from "@/lib/validators";
import { sendAttendanceUpdate } from "@/lib/whatsapp";

const getAttendanceQuerySchema = z
  .object({
    classId: idParamSchema,
    date: isoDateSchema.optional(),
  })
  .strict();

const attendanceRecordItemSchema = z
  .object({
    studentId: idParamSchema,
    status: z.enum([
      ATTENDANCE_STATUSES.PRESENT,
      ATTENDANCE_STATUSES.ABSENT,
      ATTENDANCE_STATUSES.LATE,
      ATTENDANCE_STATUSES.ON_LEAVE,
    ]),
    remarks: z.string().trim().max(300).optional().nullable(),
  })
  .strict();

const saveAttendanceBodySchema = z
  .object({
    classId: idParamSchema,
    date: isoDateSchema,
    notifyParents: z.boolean().default(false),
    records: z.array(attendanceRecordItemSchema).min(1).max(200),
  })
  .strict();

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const parsed = getAttendanceQuerySchema.safeParse({
      classId: url.searchParams.get("classId") ?? "",
      date: url.searchParams.get("date") || undefined,
    });
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid query parameters" },
        { status: 400 }
      );
    }

    const { classId } = parsed.data;
    const date = parsed.data.date ?? getTodayIsoDate();

    await assertTeacherClassAccess(auth.user.id, classId);

    const [students, existingRecords, approvedLeaves] = await Promise.all([
      prisma.student.findMany({
        where: { classId, status: STUDENT_STATUSES.ACTIVE },
        orderBy: { schoolId: "asc" },
        select: {
          id: true,
          schoolId: true,
          name: true,
          parentName: true,
          parentWhatsapp: true,
        },
      }),
      prisma.attendanceRecord.findMany({
        where: { classId, date },
      }),
      prisma.leaveApplication.findMany({
        where: {
          classId,
          status: LEAVE_STATUSES.APPROVED,
          startDate: { lte: date },
          endDate: { gte: date },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const recordByStudent = new Map(
      existingRecords.map((r) => [r.studentId, r])
    );
    const leaveByStudent = new Map<string, (typeof approvedLeaves)[number]>();
    for (const leave of approvedLeaves) {
      if (!leaveByStudent.has(leave.studentId)) {
        leaveByStudent.set(leave.studentId, leave);
      }
    }

    const rows = students.map((student) => {
      const existing = recordByStudent.get(student.id);
      const approvedLeave = leaveByStudent.get(student.id);
      const status = existing
        ? existing.status
        : approvedLeave
        ? ATTENDANCE_STATUSES.ON_LEAVE
        : null;

      return {
        studentId: student.id,
        schoolId: student.schoolId,
        studentName: student.name,
        parentName: student.parentName,
        parentWhatsapp: student.parentWhatsapp,
        status,
        remarks: existing?.remarks ?? (approvedLeave ? `Approved leave: ${approvedLeave.reason}` : null),
        marked: Boolean(existing),
        notifiedAt: existing?.notifiedAt ?? null,
        approvedLeave: Boolean(approvedLeave),
        leaveReason: approvedLeave?.reason ?? null,
      };
    });

    return NextResponse.json({
      classId,
      date,
      students: rows,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/teacher/attendance error:", err);
    return NextResponse.json(
      { error: "Failed to load attendance" },
      { status: 500 }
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

    await assertTeacherClassAccess(auth.user.id, classId);

    const uniqueStudentIds = Array.from(
      new Set(records.map((r) => r.studentId))
    );
    if (uniqueStudentIds.length !== records.length) {
      return NextResponse.json(
        { error: "Duplicate studentId entries in attendance records" },
        { status: 400 }
      );
    }

    const students = await prisma.student.findMany({
      where: { id: { in: uniqueStudentIds } },
      select: {
        id: true,
        classId: true,
        schoolId: true,
        name: true,
        parentName: true,
        parentWhatsapp: true,
        status: true,
      },
    });

    const studentMap = new Map(students.map((s) => [s.id, s]));
    for (const rec of records) {
      const st = studentMap.get(rec.studentId);
      if (!st) {
        return NextResponse.json(
          { error: `Invalid studentId: ${rec.studentId}` },
          { status: 400 }
        );
      }
      if (st.classId !== classId) {
        return NextResponse.json(
          { error: "Forbidden: student does not belong to this class" },
          { status: 403 }
        );
      }
    }

    const savedRecords = await withSqliteRetry(() =>
      prisma.$transaction(async (tx) => {
        const saved = [];
        for (const rec of records) {
          const cleanRemarks = rec.remarks ? sanitizeText(rec.remarks) : null;
          const upserted = await tx.attendanceRecord.upsert({
            where: {
              studentId_date: {
                studentId: rec.studentId,
                date,
              },
            },
            create: {
              studentId: rec.studentId,
              classId,
              date,
              status: rec.status,
              markedByUserId: auth.user.id,
              remarks: cleanRemarks,
            },
            update: {
              classId,
              status: rec.status,
              markedByUserId: auth.user.id,
              remarks: cleanRemarks,
            },
          });
          saved.push(upserted);
        }
        return saved;
      })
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
        count: savedRecords.length,
        notifyParents,
      },
      req,
    });

    let notifiedCount = 0;
    let skippedOnLeaveCount = 0;

    if (notifyParents) {
      const settings = await prisma.schoolSettings.findUnique({
        where: { id: "default" },
      });
      const schoolName = settings?.schoolName ?? getEnv().SCHOOL_NAME;

      for (const saved of savedRecords) {
        if (saved.status === ATTENDANCE_STATUSES.ON_LEAVE) {
          skippedOnLeaveCount += 1;
          continue;
        }
        const st = studentMap.get(saved.studentId);
        if (!st) continue;

        try {
          const log = await sendAttendanceUpdate({
            parentWhatsapp: st.parentWhatsapp,
            parentName: st.parentName,
            studentName: st.name,
            schoolId: st.schoolId,
            date,
            status: saved.status,
            schoolName,
            studentId: st.id,
          });
          if (log) {
            notifiedCount += 1;
            await prisma.attendanceRecord.update({
              where: { id: saved.id },
              data: { notifiedAt: new Date() },
            });
          }
        } catch (waErr) {
          console.error("Attendance WhatsApp notify failed:", waErr);
        }
      }
    }

    return NextResponse.json({
      ok: true,
      savedCount: savedRecords.length,
      notifiedCount,
      skippedOnLeaveCount,
      records: savedRecords,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("POST /api/teacher/attendance error:", err);
    return NextResponse.json(
      { error: "Failed to save attendance" },
      { status: 500 }
    );
  }
}
