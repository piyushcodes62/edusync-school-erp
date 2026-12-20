import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
import {
  assertTeacherClassAccess,
  authorizationErrorResponse,
  isAuthorizationError,
} from "@/lib/rbac";
import { sanitizeText } from "@/lib/sanitize";
import { idParamSchema, timeSlotSchema } from "@/lib/validators";

const updateTimetableSchema = z
  .object({
    subjectId: idParamSchema.optional(),
    dayOfWeek: z.number().int().min(1).max(6).optional(),
    startTime: timeSlotSchema.optional(),
    endTime: timeSlotSchema.optional(),
    room: z.string().trim().max(100).optional().nullable(),
  })
  .strict();

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfErr = assertSameOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const existing = await prisma.timetableEntry.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: "Timetable entry not found" },
        { status: 404 }
      );
    }

    await assertTeacherClassAccess(auth.user.id, existing.classId);

    const rawBody: unknown = await req.json().catch(() => null);
    const parsed = updateTimetableSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const nextStart = data.startTime ?? existing.startTime;
    const nextEnd = data.endTime ?? existing.endTime;
    if (nextEnd <= nextStart) {
      return NextResponse.json(
        { error: "endTime must be after startTime" },
        { status: 400 }
      );
    }

    let teacherId = existing.teacherId;
    if (data.subjectId !== undefined) {
      const subject = await prisma.subject.findUnique({
        where: { id: data.subjectId },
      });
      if (!subject || subject.classId !== existing.classId) {
        return NextResponse.json(
          { error: "Subject does not belong to this class" },
          { status: 400 }
        );
      }
      const assigned = await prisma.teacherAssignment.findFirst({
        where: { classId: existing.classId, subjectId: data.subjectId },
        select: { teacherId: true },
      });
      teacherId = assigned?.teacherId ?? auth.user.id;
    }

    const entry = await prisma.timetableEntry.update({
      where: { id: existing.id },
      data: {
        ...(data.subjectId !== undefined
          ? { subjectId: data.subjectId, teacherId }
          : {}),
        ...(data.dayOfWeek !== undefined ? { dayOfWeek: data.dayOfWeek } : {}),
        ...(data.startTime !== undefined ? { startTime: data.startTime } : {}),
        ...(data.endTime !== undefined ? { endTime: data.endTime } : {}),
        ...(data.room !== undefined
          ? { room: data.room ? sanitizeText(data.room) : null }
          : {}),
      },
      include: {
        schoolClass: { select: { id: true, displayName: true } },
        subject: { select: { id: true, name: true, code: true } },
        teacher: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({ entry });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("PATCH /api/teacher/timetable/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to update timetable entry" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfErr = assertSameOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const existing = await prisma.timetableEntry.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: "Timetable entry not found" },
        { status: 404 }
      );
    }

    await assertTeacherClassAccess(auth.user.id, existing.classId);

    await prisma.timetableEntry.delete({ where: { id: existing.id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("DELETE /api/teacher/timetable/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to delete timetable entry" },
      { status: 500 }
    );
  }
}
