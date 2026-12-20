import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import {
  QUIZ_ATTEMPT_STATUSES,
  QUIZ_SUBMIT_GRACE_MS,
  ROLES,
} from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma, withSqliteRetry } from "@/lib/prisma";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";
import { idParamSchema } from "@/lib/validators";

const submitTestBodySchema = z
  .object({
    attemptId: idParamSchema,
    studentId: idParamSchema.optional(),
    answers: z.record(z.string(), z.number().int().min(0).max(3)),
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

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfErr = assertSameOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const { id: testId } = await context.params;
    const rawBody: unknown = await req.json().catch(() => null);
    const parsed = submitTestBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const { attemptId, studentId, answers } = parsed.data;
    const student = await getOwnedStudentOrThrow(auth.user, studentId);

    const attempt = await prisma.quizAttempt.findUnique({
      where: { id: attemptId },
      include: {
        test: {
          include: {
            questions: { orderBy: { sortOrder: "asc" } },
          },
        },
      },
    });

    if (!attempt || attempt.testId !== testId) {
      return NextResponse.json(
        { error: "Test attempt not found" },
        { status: 404 }
      );
    }

    if (attempt.studentId !== student.id) {
      return NextResponse.json(
        { error: "Forbidden: attempt access denied" },
        { status: 403 }
      );
    }

    if (attempt.status !== QUIZ_ATTEMPT_STATUSES.IN_PROGRESS) {
      return NextResponse.json(
        { error: "Test attempt has already been submitted" },
        { status: 409 }
      );
    }

    const now = new Date();
    if (now.getTime() > attempt.expiresAt.getTime() + QUIZ_SUBMIT_GRACE_MS) {
      return NextResponse.json(
        { error: "TIME_EXPIRED", message: "Submission window has expired" },
        { status: 400 }
      );
    }

    // Server-side grading strictly against QuizQuestion.correctOption
    let totalMarks = 0;
    let score = 0;
    const review = attempt.test.questions.map((q) => {
      const selected =
        Object.prototype.hasOwnProperty.call(answers, q.id)
          ? answers[q.id]!
          : null;
      const isCorrect = selected !== null && selected === q.correctOption;
      const earnedMarks = isCorrect ? q.marks : 0;
      totalMarks += q.marks;
      score += earnedMarks;

      return {
        questionId: q.id,
        prompt: q.prompt,
        options: parseOptionsJson(q.optionsJson),
        selectedOption: selected,
        correctOption: q.correctOption,
        isCorrect,
        marks: q.marks,
        earnedMarks,
        explanation: q.explanation,
      };
    });

    const percentage =
      totalMarks > 0 ? Math.round((score / totalMarks) * 10000) / 100 : 0;
    const passed = percentage >= attempt.test.passingScorePct;

    const updateRes = await withSqliteRetry(() =>
      prisma.quizAttempt.updateMany({
        where: {
          id: attempt.id,
          status: QUIZ_ATTEMPT_STATUSES.IN_PROGRESS,
        },
        data: {
          status: QUIZ_ATTEMPT_STATUSES.SUBMITTED,
          submittedAt: now,
          answersJson: JSON.stringify(answers),
          score,
          totalMarks,
          percentage,
          passed,
        },
      })
    );

    if (updateRes.count === 0) {
      return NextResponse.json(
        { error: "Test attempt has already been submitted" },
        { status: 409 }
      );
    }

    return NextResponse.json({
      attemptId: attempt.id,
      status: QUIZ_ATTEMPT_STATUSES.SUBMITTED,
      submittedAt: now,
      score,
      totalMarks,
      percentage,
      passed,
      passingScorePct: attempt.test.passingScorePct,
      tabSwitchCount: attempt.tabSwitchCount,
      review,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("POST /api/tests/[id]/submit error:", err);
    return NextResponse.json(
      { error: "Failed to submit test" },
      { status: 500 }
    );
  }
}
