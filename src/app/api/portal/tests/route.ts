import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  QUIZ_ATTEMPT_STATUSES,
  QUIZ_SUBMIT_GRACE_MS,
  ROLES,
} from "@/lib/constants";
import {
  convexInternal,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") || undefined;

    const data = await convexQuery(
      convexInternal.dataPortal.getPortalTestsData,
      {
        userId: auth.user.id,
        studentId,
      }
    );

    const nowMs = Date.now();
    const allAttempts = data.tests.flatMap((t) => t.attempts);

    const enrichedTests = data.tests.map((t) => {
      const activeInProgress = t.attempts.find(
        (a) =>
          a.status === QUIZ_ATTEMPT_STATUSES.IN_PROGRESS &&
          nowMs <= new Date(a.expiresAt).getTime() + QUIZ_SUBMIT_GRACE_MS
      );
      const completedOrExpiredCount = t.attempts.filter(
        (a) =>
          a.status === QUIZ_ATTEMPT_STATUSES.SUBMITTED ||
          nowMs > new Date(a.expiresAt).getTime() + QUIZ_SUBMIT_GRACE_MS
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
        questionCount: t.questionCount,
        totalMarks: t.totalMarks,
        attemptsUsed: completedOrExpiredCount,
        hasActiveAttempt: Boolean(activeInProgress),
        activeAttemptId: activeInProgress?.id ?? null,
        canStart:
          Boolean(activeInProgress) || completedOrExpiredCount < t.maxAttempts,
      };
    });

    return NextResponse.json({
      student: data.student,
      tests: enrichedTests,
      attempts: allAttempts,
    });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
