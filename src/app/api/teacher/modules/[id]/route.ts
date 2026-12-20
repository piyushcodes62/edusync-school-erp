import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES, UPLOAD_PURPOSES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma, withSqliteRetry } from "@/lib/prisma";
import {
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

const updateModuleSchema = z
  .object({
    title: nonEmptyStringSchema.max(200).optional(),
    chapter: nonEmptyStringSchema.max(150).optional(),
    description: z.string().trim().min(1).max(2000).optional(),
    notesContent: z.string().trim().min(1).max(20000).optional(),
    pdfFileId: idParamSchema.optional().nullable(),
    videoUrl: z.string().trim().max(500).optional().nullable(),
    isPublished: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(10000).optional(),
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
    const existing = await prisma.studyModule.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Module not found" }, { status: 404 });
    }

    await assertTeacherSubjectAccess(
      auth.user.id,
      existing.classId,
      existing.subjectId
    );

    const rawBody: unknown = await req.json().catch(() => null);
    const parsed = updateModuleSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    let normalizedVideoUrl: string | null | undefined = undefined;
    if (data.videoUrl !== undefined) {
      if (data.videoUrl && data.videoUrl.trim().length > 0) {
        normalizedVideoUrl = validateVideoUrl(data.videoUrl);
      } else {
        normalizedVideoUrl = null;
      }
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
      if (
        file.uploadedByUserId !== auth.user.id &&
        existing.pdfFileId !== data.pdfFileId
      ) {
        return NextResponse.json(
          { error: "Forbidden: you do not own this uploaded PDF" },
          { status: 403 }
        );
      }
    }

    const updated = await withSqliteRetry(() =>
      prisma.$transaction(async (tx) => {
        if (data.pdfFileId) {
          await tx.uploadedFile.update({
            where: { id: data.pdfFileId },
            data: { ownerClassId: existing.classId },
          });
        }

        return tx.studyModule.update({
          where: { id: existing.id },
          data: {
            ...(data.title !== undefined
              ? { title: sanitizeText(data.title) }
              : {}),
            ...(data.chapter !== undefined
              ? { chapter: sanitizeText(data.chapter) }
              : {}),
            ...(data.description !== undefined
              ? { description: sanitizeText(data.description) }
              : {}),
            ...(data.notesContent !== undefined
              ? { notesContent: sanitizeText(data.notesContent) }
              : {}),
            ...(data.pdfFileId !== undefined
              ? { pdfFileId: data.pdfFileId }
              : {}),
            ...(normalizedVideoUrl !== undefined
              ? { videoUrl: normalizedVideoUrl }
              : {}),
            ...(data.isPublished !== undefined
              ? { isPublished: data.isPublished }
              : {}),
            ...(data.sortOrder !== undefined
              ? { sortOrder: data.sortOrder }
              : {}),
          },
          include: {
            schoolClass: { select: { id: true, displayName: true } },
            subject: { select: { id: true, name: true, code: true } },
          },
        });
      })
    );

    return NextResponse.json({ module: updated });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    if (err instanceof InvalidVideoUrlError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("PATCH /api/teacher/modules/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to update module" },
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
    const existing = await prisma.studyModule.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Module not found" }, { status: 404 });
    }

    await assertTeacherSubjectAccess(
      auth.user.id,
      existing.classId,
      existing.subjectId
    );

    await prisma.studyModule.delete({ where: { id: existing.id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("DELETE /api/teacher/modules/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to delete module" },
      { status: 500 }
    );
  }
}
