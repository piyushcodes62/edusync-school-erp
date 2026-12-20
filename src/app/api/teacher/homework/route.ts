import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
import {
  assertTeacherClassAccess,
  assertTeacherSubjectAccess,
  authorizationErrorResponse,
  isAuthorizationError,
} from "@/lib/rbac";
import { sanitizeText } from "@/lib/sanitize";
import {
  idParamSchema,
  isoDateSchema,
  nonEmptyStringSchema,
} from "@/lib/validators";

const createHomeworkSchema = z
  .object({
    classId: idParamSchema,
    subjectId: idParamSchema,
    title: nonEmptyStringSchema.max(200),
    description: z.string().trim().min(1).max(2000),
    dueDate: isoDateSchema,
  })
  .strict();

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const classId = url.searchParams.get("classId") || undefined;
    const subjectId = url.searchParams.get("subjectId") || undefined;

    if (classId && subjectId) {
      await assertTeacherSubjectAccess(auth.user.id, classId, subjectId);
    } else if (classId) {
      await assertTeacherClassAccess(auth.user.id, classId);
    }

    const assignments = await prisma.teacherAssignment.findMany({
      where: {
        teacherId: auth.user.id,
        ...(classId ? { classId } : {}),
        ...(subjectId ? { subjectId } : {}),
      },
      select: { classId: true, subjectId: true },
    });

    if (assignments.length === 0) {
      return NextResponse.json({ homework: [] });
    }

    const homework = await prisma.homework.findMany({
      where: {
        OR: assignments.map((a) => ({
          classId: a.classId,
          subjectId: a.subjectId,
        })),
      },
      include: {
        schoolClass: { select: { id: true, displayName: true } },
        subject: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ dueDate: "desc" }, { createdAt: "desc" }],
    });

    return NextResponse.json({ homework });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/teacher/homework error:", err);
    return NextResponse.json(
      { error: "Failed to load homework" },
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
    const parsed = createHomeworkSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    await assertTeacherSubjectAccess(auth.user.id, data.classId, data.subjectId);

    const subject = await prisma.subject.findUnique({
      where: { id: data.subjectId },
    });
    if (!subject || subject.classId !== data.classId) {
      return NextResponse.json(
        { error: "Subject does not belong to the specified class" },
        { status: 400 }
      );
    }

    const homework = await prisma.homework.create({
      data: {
        classId: data.classId,
        subjectId: data.subjectId,
        teacherId: auth.user.id,
        title: sanitizeText(data.title),
        description: sanitizeText(data.description),
        dueDate: data.dueDate,
      },
      include: {
        schoolClass: { select: { id: true, displayName: true } },
        subject: { select: { id: true, name: true, code: true } },
      },
    });

    return NextResponse.json({ homework }, { status: 201 });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("POST /api/teacher/homework error:", err);
    return NextResponse.json(
      { error: "Failed to create homework" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const csrfErr = assertSameOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const id = url.searchParams.get("id") ?? "";
    if (!id) {
      return NextResponse.json(
        { error: "Homework id is required" },
        { status: 400 }
      );
    }

    const existing = await prisma.homework.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: "Homework not found" },
        { status: 404 }
      );
    }

    await assertTeacherSubjectAccess(
      auth.user.id,
      existing.classId,
      existing.subjectId
    );

    await prisma.homework.delete({ where: { id: existing.id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("DELETE /api/teacher/homework error:", err);
    return NextResponse.json(
      { error: "Failed to delete homework" },
      { status: 500 }
    );
  }
}
