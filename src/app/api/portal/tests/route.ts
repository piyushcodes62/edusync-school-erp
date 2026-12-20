import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  QUIZ_ATTEMPT_STATUSES,
  QUIZ_SUBMIT_GRACE_MS,
  ROLES,
} from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") || undefined;
    const student = await getOwnedStudentOrThrow(auth.user, studentId);

    const [tests, attempts] = await Promise.all([
      prisma.quizTest.findMany({
        where: {
          classId: student.classId,
          isPublished: true,
        },
        select: {
          id: true,
          classId: true,
          subjectId: true,
          title: true,
          description: true,
          durationMinutes: true,
          passingScorePct: true,
          maxAttempts: true,
          createdAt: true,
          subject: { select: { id: true, name: true, code: true } },
          teacher: { select: { id: true, name: true } },
          questions: {
            select: {
              id: true,
              marks: true,
              sortOrder: true,
            },
            orderBy: { sortOrder: "asc" },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.quizAttempt.findMany({
        where: { studentId: student.id },
        select: {
          id: true,
          testId: true,
          status: true,
          startedAt: true,
          expiresAt: true,
          submittedAt: true,
          score: true,
          totalMarks: true,
          percentage: true,
          passed: true,
          tabSwitchCount: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const nowMs = Date.now();
    const attemptsByTest = new Map<string, typeof attempts>();
    for (const att of attempts) {
      const list = attemptsByTest.get(att.testId) ?? [];
      list.push(att);
      attemptsByTest.set(att.testId, list);
    }

    const enrichedTests = tests.map((t) => {
      const testAttempts = attemptsByTest.get(t.id) ?? [];
      const activeInProgress = testAttempts.find(
        (a) =>
          a.status === QUIZ_ATTEMPT_STATUSES.IN_PROGRESS &&
          nowMs <= a.expiresAt.getTime() + QUIZ_SUBMIT_GRACE_MS
      );
      const completedOrExpiredCount = testAttempts.filter(
        (a) =>
          a.status === QUIZ_ATTEMPT_STATUSES.SUBMITTED ||
          nowMs > a.expiresAt.getTime() + QUIZ_SUBMIT_GRACE_MS
      ).length;

      return {
        id: t.id,
        classId: t.classId,
        subjectId: t.subjectId,
        title: t.title,
        description: t.description,
        durationMinutes: t.durationMinutes,
        passingScorePct: t.passingScorePct,
        maxAttempts: t.maxAttempts,
        createdAt: t.createdAt,
        subject: t.subject,
        teacher: t.teacher,
        questionCount: t.questions.length,
        totalMarks: t.questions.reduce((s, q) => s + q.marks, 0),
        attemptsUsed: completedOrExpiredCount,
        hasActiveAttempt: Boolean(activeInProgress),
        activeAttemptId: activeInProgress?.id ?? null,
        canStart:
          Boolean(activeInProgress) || completedOrExpiredCount < t.maxAttempts,
      };
    });

    return NextResponse.json({
      student: {
        id: student.id,
        schoolId: student.schoolId,
        name: student.name,
        classDisplayName: student.schoolClass.displayName,
      },
      tests: enrichedTests,
      attempts,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/portal/tests error:", err);
    return NextResponse.json(
      { error: "Failed to load tests" },
      { status: 500 }
    );
  }
}
