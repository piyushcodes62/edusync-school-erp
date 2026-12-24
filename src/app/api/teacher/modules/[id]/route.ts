import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { deleteStoredFile } from "@/lib/upload";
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

    const updated = await convexMutation(
      convexInternal.dataTeacher.updateTeacherModule,
      {
        teacherId: auth.user.id,
        moduleId: id,
        title: data.title !== undefined ? sanitizeText(data.title) : undefined,
        chapter:
          data.chapter !== undefined ? sanitizeText(data.chapter) : undefined,
        description:
          data.description !== undefined
            ? sanitizeText(data.description)
            : undefined,
        notesContent:
          data.notesContent !== undefined
            ? sanitizeText(data.notesContent)
            : undefined,
        pdfFileId: data.pdfFileId,
        videoUrl: normalizedVideoUrl,
        isPublished: data.isPublished,
        sortOrder: data.sortOrder,
      }
    );

    return NextResponse.json({ module: updated });
  } catch (err) {
    if (err instanceof InvalidVideoUrlError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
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
    const result = await convexMutation(convexInternal.dataTeacher.deleteTeacherModule, {
      teacherId: auth.user.id,
      moduleId: id,
    });
    if (result?.deletedStorageKey) {
      await deleteStoredFile(result.deletedStorageKey);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
