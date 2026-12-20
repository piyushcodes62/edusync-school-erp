import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES, UPLOAD_PURPOSES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma, withSqliteRetry } from "@/lib/prisma";
import {
  assertTeacherClassAccess,
  assertTeacherSubjectAccess,
  authorizationErrorResponse,
  isAuthorizationError,
} from "@/lib/rbac";
import {
  InvalidVideoUrlError,
  sanitizeText,
  validateVideoUrl,
} from "@/lib/sanitize";
import { idParamSchema, nonEmptyStringSchema } from "@/lib/validators";

const createModuleSchema = z
  .object({
    classId: idParamSchema,
    subjectId: idParamSchema,
    title: nonEmptyStringSchema.max(200),
    chapter: nonEmptyStringSchema.max(150),
    description: z.string().trim().min(1).max(2000),
    notesContent: z.string().trim().min(1).max(20000),
    pdfFileId: idParamSchema.optional().nullable(),
    videoUrl: z.string().trim().max(500).optional().nullable(),
    isPublished: z.boolean().default(false),
    sortOrder: z.number().int().min(0).max(10000).default(0),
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
      return NextResponse.json({ modules: [] });
    }

    const modules = await prisma.studyModule.findMany({
      where: {
        OR: assignments.map((a) => ({
          classId: a.classId,
          subjectId: a.subjectId,
        })),
      },
      include: {
        schoolClass: { select: { id: true, displayName: true } },
        subject: { select: { id: true, name: true, code: true } },
        _count: {
          select: {
            progress: { where: { completed: true } },
          },
        },
      },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
    });

    return NextResponse.json({
      modules: modules.map((m) => ({
        ...m,
        completedCount: m._count.progress,
      })),
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/teacher/modules error:", err);
    return NextResponse.json(
      { error: "Failed to load modules" },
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
    const parsed = createModuleSchema.safeParse(rawBody);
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

    let normalizedVideoUrl: string | null = null;
    if (data.videoUrl && data.videoUrl.trim().length > 0) {
      normalizedVideoUrl = validateVideoUrl(data.videoUrl);
    }

    if (data.pdfFileId) {
      const file = await prisma.uploadedFile.findUnique({
        where: { id: data.pdfFileId },
      });
      if (!file) {
        return NextResponse.json(
          { error: "Invalid pdfFileId: file not found" },
          { status: 400 }
        );
      }
      if (file.purpose !== UPLOAD_PURPOSES.MODULE_PDF) {
        return NextResponse.json(
          { error: "Uploaded file must have purpose MODULE_PDF" },
          { status: 400 }
        );
      }
      if (file.uploadedByUserId !== auth.user.id) {
        return NextResponse.json(
          { error: "Forbidden: you do not own this uploaded PDF" },
          { status: 403 }
        );
      }
    }

    const createdModule = await withSqliteRetry(() =>
      prisma.$transaction(async (tx) => {
        if (data.pdfFileId) {
          await tx.uploadedFile.update({
            where: { id: data.pdfFileId },
            data: { ownerClassId: data.classId },
          });
        }

        return tx.studyModule.create({
          data: {
            classId: data.classId,
            subjectId: data.subjectId,
            teacherId: auth.user.id,
            title: sanitizeText(data.title),
            chapter: sanitizeText(data.chapter),
            description: sanitizeText(data.description),
            notesContent: sanitizeText(data.notesContent),
            pdfFileId: data.pdfFileId ?? null,
            videoUrl: normalizedVideoUrl,
            isPublished: data.isPublished,
            sortOrder: data.sortOrder,
          },
          include: {
            schoolClass: { select: { id: true, displayName: true } },
            subject: { select: { id: true, name: true, code: true } },
          },
        });
      })
    );

    return NextResponse.json({ module: createdModule }, { status: 201 });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    if (err instanceof InvalidVideoUrlError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("POST /api/teacher/modules error:", err);
    return NextResponse.json(
      { error: "Failed to create module" },
      { status: 500 }
    );
  }
}
