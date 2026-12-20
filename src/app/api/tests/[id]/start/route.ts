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

const startTestBodySchema = z
  .object({
    studentId: idParamSchema.optional(),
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
    const rawText = await req.text();
    let bodyData: z.infer<typeof startTestBodySchema> = {};

    if (rawText.trim().length > 0) {
      let jsonVal: unknown;
      try {
        jsonVal = JSON.parse(rawText);
      } catch {
        return NextResponse.json(
          { error: "Invalid JSON body" },
          { status: 400 }
        );
      }
      const parsed = startTestBodySchema.safeParse(jsonVal);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
          { status: 400 }
        );
      }
      bodyData = parsed.data;
    }

    const student = await getOwnedStudentOrThrow(auth.user, bodyData.studentId);

    const test = await prisma.quizTest.findUnique({
      where: { id: testId },
      select: {
        id: true,
        classId: true,
        title: true,
        description: true,
        durationMinutes: true,
        passingScorePct: true,
        maxAttempts: true,
        isPublished: true,
        questions: {
          orderBy: { sortOrder: "asc" },
          select: {
            id: true,
            prompt: true,
            optionsJson: true,
            marks: true,
            sortOrder: true,
          },
        },
      },
    });

    if (!test) {
      return NextResponse.json({ error: "Test not found" }, { status: 404 });
    }

    if (!test.isPublished || test.classId !== student.classId) {
      return NextResponse.json(
        { error: "Forbidden: test is not available for this student" },
        { status: 403 }
      );
    }

    if (test.questions.length === 0) {
      return NextResponse.json(
        { error: "Test has no questions configured" },
        { status: 400 }
      );
    }

    const totalMarks = test.questions.reduce((sum, q) => sum + q.marks, 0);

    const attemptOutcome = await withSqliteRetry(() =>
      prisma.$transaction(async (tx) => {
        const now = new Date();
        const nowMs = now.getTime();

        const existingAttempts = await tx.quizAttempt.findMany({
          where: {
            testId: test.id,
            studentId: student.id,
          },
          orderBy: { createdAt: "desc" },
        });

        for (const att of existingAttempts) {
          if (att.status === QUIZ_ATTEMPT_STATUSES.IN_PROGRESS) {
            if (nowMs <= att.expiresAt.getTime() + QUIZ_SUBMIT_GRACE_MS) {
              return { kind: "RESUME" as const, attempt: att };
            }
            // Finalize stale expired IN_PROGRESS attempt as SUBMITTED (0 score)
            await tx.quizAttempt.updateMany({
              where: {
                id: att.id,
                status: QUIZ_ATTEMPT_STATUSES.IN_PROGRESS,
              },
              data: {
                status: QUIZ_ATTEMPT_STATUSES.SUBMITTED,
                submittedAt: att.expiresAt,
                totalMarks,
              },
            });
          }
        }

        const submittedCount = await tx.quizAttempt.count({
          where: {
            testId: test.id,
            studentId: student.id,
            status: QUIZ_ATTEMPT_STATUSES.SUBMITTED,
          },
        });

        if (submittedCount >= test.maxAttempts) {
          return { kind: "MAX_ATTEMPTS" as const };
        }

        const expiresAt = new Date(nowMs + test.durationMinutes * 60_000);
        const created = await tx.quizAttempt.create({
          data: {
            testId: test.id,
            studentId: student.id,
            status: QUIZ_ATTEMPT_STATUSES.IN_PROGRESS,
            startedAt: now,
            expiresAt,
            totalMarks,
          },
        });

        return { kind: "CREATED" as const, attempt: created };
      })
    );

    if (attemptOutcome.kind === "MAX_ATTEMPTS") {
      return NextResponse.json(
        { error: "Maximum attempts reached for this test" },
        { status: 409 }
      );
    }

    const attempt = attemptOutcome.attempt;

    // Strictly omit correctOption and explanation from test-taking payload
    const sanitizedQuestions = test.questions.map((q) => ({
      id: q.id,
      prompt: q.prompt,
      options: parseOptionsJson(q.optionsJson),
      marks: q.marks,
      sortOrder: q.sortOrder,
    }));

    return NextResponse.json({
      attemptId: attempt.id,
      resumed: attemptOutcome.kind === "RESUME",
      startedAt: attempt.startedAt,
      expiresAt: attempt.expiresAt,
      durationMinutes: test.durationMinutes,
      passingScorePct: test.passingScorePct,
      title: test.title,
      description: test.description,
      tabSwitchCount: attempt.tabSwitchCount,
      questions: sanitizedQuestions,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("POST /api/tests/[id]/start error:", err);
    return NextResponse.json(
      { error: "Failed to start test" },
      { status: 500 }
    );
  }
}
