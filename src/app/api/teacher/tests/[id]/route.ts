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
import { nonEmptyStringSchema } from "@/lib/validators";

const questionInputSchema = z
  .object({
    prompt: z.string().trim().min(1).max(2000),
    options: z
      .array(z.string().trim().min(1).max(500))
      .length(4, "Each question must have exactly 4 options"),
    correctOption: z.number().int().min(0).max(3),
    explanation: z.string().trim().min(1).max(2000),
    marks: z.number().int().min(1).max(100).default(1),
    sortOrder: z.number().int().min(0).max(1000).optional(),
  })
  .strict();

const updateTestSchema = z
  .object({
    title: nonEmptyStringSchema.max(200).optional(),
    description: z.string().trim().max(2000).optional().nullable(),
    durationMinutes: z.number().int().min(1).max(300).optional(),
    passingScorePct: z.number().int().min(0).max(100).optional(),
    maxAttempts: z.number().int().min(1).max(10).optional(),
    isPublished: z.boolean().optional(),
    questions: z.array(questionInputSchema).min(1).max(100).optional(),
  })
  .strict();

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const test = await convexQuery(
      convexInternal.dataTeacher.getTeacherTestById,
      { teacherId: auth.user.id, testId: id }
    );

    if (!test) {
      return NextResponse.json({ error: "Test not found" }, { status: 404 });
    }

    return NextResponse.json({ test });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}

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
    const parsed = updateTestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const updatedTest = await convexMutation(
      convexInternal.dataTeacher.updateTeacherTest,
      {
        teacherId: auth.user.id,
        testId: id,
        title: data.title !== undefined ? sanitizeText(data.title) : undefined,
        description:
          data.description === undefined
            ? undefined
            : data.description
            ? sanitizeText(data.description)
            : null,
        durationMinutes: data.durationMinutes,
        passingScorePct: data.passingScorePct,
        maxAttempts: data.maxAttempts,
        isPublished: data.isPublished,
        questions: data.questions?.map((q, idx) => ({
          prompt: sanitizeText(q.prompt),
          options: q.options.map((opt) => sanitizeText(opt)),
          correctOption: q.correctOption,
          explanation: sanitizeText(q.explanation),
          marks: q.marks,
          sortOrder: q.sortOrder ?? idx + 1,
        })),
      }
    );

    return NextResponse.json({ test: updatedTest });
  } catch (err) {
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
    await convexMutation(convexInternal.dataTeacher.deleteTeacherTest, {
      teacherId: auth.user.id,
      testId: id,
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
