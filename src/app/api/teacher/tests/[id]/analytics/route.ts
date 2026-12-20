import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { QUIZ_ATTEMPT_STATUSES, ROLES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import {
  assertTeacherSubjectAccess,
  authorizationErrorResponse,
  isAuthorizationError,
} from "@/lib/rbac";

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
        questions: {
          orderBy: { sortOrder: "asc" },
          select: {
            id: true,
            prompt: true,
            correctOption: true,
            marks: true,
            sortOrder: true,
          },
        },
        attempts: {
          include: {
            student: {
              select: {
                id: true,
                schoolId: true,
                name: true,
              },
            },
          },
          orderBy: [{ submittedAt: "desc" }, { createdAt: "desc" }],
        },
      },
    });

    if (!test) {
      return NextResponse.json({ error: "Test not found" }, { status: 404 });
    }

    await assertTeacherSubjectAccess(auth.user.id, test.classId, test.subjectId);

    const submitted = test.attempts.filter(
      (a) => a.status === QUIZ_ATTEMPT_STATUSES.SUBMITTED
    );
    const inProgressCount = test.attempts.filter(
      (a) => a.status === QUIZ_ATTEMPT_STATUSES.IN_PROGRESS
    ).length;

    const passCount = submitted.filter((a) => a.passed).length;
    const failCount = submitted.length - passCount;
    const averageScore =
      submitted.length > 0
        ? Math.round(
            (submitted.reduce((sum, a) => sum + a.score, 0) / submitted.length) *
              100
          ) / 100
        : 0;
    const averagePercentage =
      submitted.length > 0
        ? Math.round(
            (submitted.reduce((sum, a) => sum + a.percentage, 0) /
              submitted.length) *
              100
          ) / 100
        : 0;
    const highestPercentage =
      submitted.length > 0
        ? Math.max(...submitted.map((a) => a.percentage))
        : 0;
    const lowestPercentage =
      submitted.length > 0
        ? Math.min(...submitted.map((a) => a.percentage))
        : 0;

    return NextResponse.json({
      test: {
        id: test.id,
        title: test.title,
        durationMinutes: test.durationMinutes,
        passingScorePct: test.passingScorePct,
        maxAttempts: test.maxAttempts,
        isPublished: test.isPublished,
        schoolClass: test.schoolClass,
        subject: test.subject,
        questionCount: test.questions.length,
        totalMarks: test.questions.reduce((s, q) => s + q.marks, 0),
      },
      analytics: {
        totalAttempts: test.attempts.length,
        submittedCount: submitted.length,
        inProgressCount,
        passCount,
        failCount,
        passRatePct:
          submitted.length > 0
            ? Math.round((passCount / submitted.length) * 10000) / 100
            : 0,
        averageScore,
        averagePercentage,
        highestPercentage,
        lowestPercentage,
      },
      attempts: test.attempts.map((a) => ({
        id: a.id,
        studentId: a.studentId,
        schoolId: a.student.schoolId,
        studentName: a.student.name,
        status: a.status,
        startedAt: a.startedAt,
        expiresAt: a.expiresAt,
        submittedAt: a.submittedAt,
        score: a.score,
        totalMarks: a.totalMarks,
        percentage: a.percentage,
        passed: a.passed,
        tabSwitchCount: a.tabSwitchCount,
      })),
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/teacher/tests/[id]/analytics error:", err);
    return NextResponse.json(
      { error: "Failed to load test analytics" },
      { status: 500 }
    );
  }
}
