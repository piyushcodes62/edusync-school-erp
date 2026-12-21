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

    const homework = await convexQuery(
      convexInternal.dataTeacher.listTeacherHomework,
      {
        teacherId: auth.user.id,
        classId,
        subjectId,
      }
    );
    return NextResponse.json({ homework });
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
    const parsed = createHomeworkSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const homework = await convexMutation(
      convexInternal.dataTeacher.createTeacherHomework,
      {
        teacherId: auth.user.id,
        classId: parsed.data.classId,
        subjectId: parsed.data.subjectId,
        title: sanitizeText(parsed.data.title),
        description: sanitizeText(parsed.data.description),
        dueDate: parsed.data.dueDate,
      }
    );

    return NextResponse.json({ homework }, { status: 201 });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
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

    await convexMutation(convexInternal.dataTeacher.deleteTeacherHomework, {
      teacherId: auth.user.id,
      homeworkId: id,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
