import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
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
    isPublished: z.boolean().default(true),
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

    const modules = await convexQuery(
      convexInternal.dataTeacher.listTeacherModules,
      {
        teacherId: auth.user.id,
        classId,
        subjectId,
      }
    );

    return NextResponse.json({ modules });
  } catch (err) {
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
    const parsed = createModuleSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    let normalizedVideoUrl: string | undefined = undefined;
    if (data.videoUrl && data.videoUrl.trim().length > 0) {
      normalizedVideoUrl = validateVideoUrl(data.videoUrl);
    }

    const createdModule = await convexMutation(
      convexInternal.dataTeacher.createTeacherModule,
      {
        teacherId: auth.user.id,
        classId: data.classId,
        subjectId: data.subjectId,
        title: sanitizeText(data.title),
        chapter: sanitizeText(data.chapter),
        description: sanitizeText(data.description),
        notesContent: sanitizeText(data.notesContent),
        pdfFileId: data.pdfFileId ?? undefined,
        videoUrl: normalizedVideoUrl,
        isPublished: data.isPublished,
        sortOrder: data.sortOrder,
      }
    );

    return NextResponse.json({ module: createdModule }, { status: 201 });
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
