import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma, withSqliteRetry } from "@/lib/prisma";
import {
  assertTeacherSubjectAccess,
  authorizationErrorResponse,
  isAuthorizationError,
} from "@/lib/rbac";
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

function parseOptionsJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.map((x) => String(x));
    }
  } catch {
    // ignore malformed json
  }
  return [];
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const test = await prisma.quizTest.findUnique({
      where: { id },
      include: {
        schoolClass: { select: { id: true, displayName: true } },
        subject: { select: { id: true, name: true, code: true } },
        questions: { orderBy: { sortOrder: "asc" } },
        _count: { select: { attempts: true } },
      },
    });

    if (!test) {
      return NextResponse.json({ error: "Test not found" }, { status: 404 });
    }

    await assertTeacherSubjectAccess(auth.user.id, test.classId, test.subjectId);

    return NextResponse.json({
      test: {
        ...test,
        attemptCount: test._count.attempts,
        questions: test.questions.map((q) => ({
          id: q.id,
          testId: q.testId,
          prompt: q.prompt,
          options: parseOptionsJson(q.optionsJson),
          correctOption: q.correctOption,
          explanation: q.explanation,
          marks: q.marks,
          sortOrder: q.sortOrder,
        })),
      },
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/teacher/tests/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to load test" },
      { status: 500 }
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
    const existing = await prisma.quizTest.findUnique({
      where: { id },
      include: { _count: { select: { attempts: true } } },
    });

    if (!existing) {
      return NextResponse.json({ error: "Test not found" }, { status: 404 });
    }

    await assertTeacherSubjectAccess(
      auth.user.id,
      existing.classId,
      existing.subjectId
    );

    const rawBody: unknown = await req.json().catch(() => null);
    const parsed = updateTestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (data.questions && existing._count.attempts > 0) {
      return NextResponse.json(
        {
          error:
            "Cannot modify questions after students have started or submitted attempts",
        },
        { status: 409 }
      );
    }

    const updatedTest = await withSqliteRetry(() =>
      prisma.$transaction(async (tx) => {
        if (data.questions) {
          await tx.quizQuestion.deleteMany({ where: { testId: existing.id } });
        }

        return tx.quizTest.update({
          where: { id: existing.id },
          data: {
            ...(data.title !== undefined
              ? { title: sanitizeText(data.title) }
              : {}),
            ...(data.description !== undefined
              ? {
                  description: data.description
                    ? sanitizeText(data.description)
                    : null,
                }
              : {}),
            ...(data.durationMinutes !== undefined
              ? { durationMinutes: data.durationMinutes }
              : {}),
            ...(data.passingScorePct !== undefined
              ? { passingScorePct: data.passingScorePct }
              : {}),
            ...(data.maxAttempts !== undefined
              ? { maxAttempts: data.maxAttempts }
              : {}),
            ...(data.isPublished !== undefined
              ? { isPublished: data.isPublished }
              : {}),
            ...(data.questions
              ? {
                  questions: {
                    create: data.questions.map((q, idx) => ({
                      prompt: sanitizeText(q.prompt),
                      optionsJson: JSON.stringify(
                        q.options.map((opt) => sanitizeText(opt))
                      ),
                      correctOption: q.correctOption,
                      explanation: sanitizeText(q.explanation),
                      marks: q.marks,
                      sortOrder: q.sortOrder ?? idx + 1,
                    })),
                  },
                }
              : {}),
          },
          include: {
            schoolClass: { select: { id: true, displayName: true } },
            subject: { select: { id: true, name: true, code: true } },
            questions: { orderBy: { sortOrder: "asc" } },
          },
        });
      })
    );

    return NextResponse.json({
      test: {
        ...updatedTest,
        questions: updatedTest.questions.map((q) => ({
          id: q.id,
          testId: q.testId,
          prompt: q.prompt,
          options: parseOptionsJson(q.optionsJson),
          correctOption: q.correctOption,
          explanation: q.explanation,
          marks: q.marks,
          sortOrder: q.sortOrder,
        })),
      },
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("PATCH /api/teacher/tests/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to update test" },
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
    const existing = await prisma.quizTest.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Test not found" }, { status: 404 });
    }

    await assertTeacherSubjectAccess(
      auth.user.id,
      existing.classId,
      existing.subjectId
    );

    await prisma.quizTest.delete({ where: { id: existing.id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("DELETE /api/teacher/tests/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to delete test" },
      { status: 500 }
    );
  }
}
