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

const createTimetableSchema = z
  .object({
    classId: idParamSchema,
    subjectId: idParamSchema,
    dayOfWeek: z.number().int().min(1).max(6),
    startTime: timeSlotSchema,
    endTime: timeSlotSchema,
    room: z.string().trim().max(100).optional().nullable(),
  })
  .strict();

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const classId = url.searchParams.get("classId") || undefined;

    if (classId) {
      await assertTeacherClassAccess(auth.user.id, classId);
    }

    const assignments = await prisma.teacherAssignment.findMany({
      where: {
        teacherId: auth.user.id,
        ...(classId ? { classId } : {}),
      },
      select: { classId: true },
    });

    const assignedClassIds = Array.from(
      new Set(assignments.map((a) => a.classId))
    );

    if (assignedClassIds.length === 0) {
      return NextResponse.json({ entries: [] });
    }

    const entries = await prisma.timetableEntry.findMany({
      where: { classId: { in: assignedClassIds } },
      include: {
        schoolClass: { select: { id: true, displayName: true } },
        subject: { select: { id: true, name: true, code: true } },
        teacher: { select: { id: true, name: true } },
      },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
    });

    return NextResponse.json({ entries });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/teacher/timetable error:", err);
    return NextResponse.json(
      { error: "Failed to load timetable" },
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
    const parsed = createTimetableSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (data.endTime <= data.startTime) {
      return NextResponse.json(
        { error: "endTime must be after startTime" },
        { status: 400 }
      );
    }

    await assertTeacherClassAccess(auth.user.id, data.classId);

    const subject = await prisma.subject.findUnique({
      where: { id: data.subjectId },
    });
    if (!subject || subject.classId !== data.classId) {
      return NextResponse.json(
        { error: "Subject does not belong to the specified class" },
        { status: 400 }
      );
    }

    const assignedSubjectTeacher = await prisma.teacherAssignment.findFirst({
      where: { classId: data.classId, subjectId: data.subjectId },
      select: { teacherId: true },
    });

    const entry = await prisma.timetableEntry.create({
      data: {
        classId: data.classId,
        subjectId: data.subjectId,
        teacherId: assignedSubjectTeacher?.teacherId ?? auth.user.id,
        dayOfWeek: data.dayOfWeek,
        startTime: data.startTime,
        endTime: data.endTime,
        room: data.room ? sanitizeText(data.room) : null,
      },
      include: {
        schoolClass: { select: { id: true, displayName: true } },
        subject: { select: { id: true, name: true, code: true } },
        teacher: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("POST /api/teacher/timetable error:", err);
    return NextResponse.json(
      { error: "Failed to create timetable entry" },
      { status: 500 }
    );
  }
}
