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
import { idParamSchema, nonEmptyStringSchema } from "@/lib/validators";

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

const createTestSchema = z
  .object({
    classId: idParamSchema,
    subjectId: idParamSchema,
    title: nonEmptyStringSchema.max(200),
    description: z.string().trim().max(2000).optional().nullable(),
    durationMinutes: z.number().int().min(1).max(300),
    passingScorePct: z.number().int().min(0).max(100).default(40),
    maxAttempts: z.number().int().min(1).max(10).default(1),
    isPublished: z.boolean().default(true),
    questions: z
      .array(questionInputSchema)
      .min(1, "At least one question is required")
      .max(100),
  })
  .strict();

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const classId = url.searchParams.get("classId") || undefined;
    const subjectId = url.searchParams.get("subjectId") || undefined;

    const tests = await convexQuery(
      convexInternal.dataTeacher.listTeacherTests,
      {
        teacherId: auth.user.id,
        classId,
        subjectId,
      }
    );

    return NextResponse.json({
      tests: tests.map((t) => ({
        ...t,
        attemptCount: t._count.attempts,
      })),
    });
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
    const parsed = createTestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const createdTest = await convexMutation(
      convexInternal.dataTeacher.createTeacherTest,
      {
        teacherId: auth.user.id,
        classId: data.classId,
        subjectId: data.subjectId,
        title: sanitizeText(data.title),
        description: data.description ? sanitizeText(data.description) : undefined,
        durationMinutes: data.durationMinutes,
        passingScorePct: data.passingScorePct,
        maxAttempts: data.maxAttempts,
        isPublished: data.isPublished,
        questions: data.questions.map((q) => ({
          prompt: sanitizeText(q.prompt),
          options: q.options.map((opt) => sanitizeText(opt)),
          correctOption: q.correctOption,
          explanation: sanitizeText(q.explanation),
          marks: q.marks,
        })),
      }
    );

    return NextResponse.json({ test: createdTest }, { status: 201 });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
