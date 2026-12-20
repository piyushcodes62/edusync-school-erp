import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { QUIZ_ATTEMPT_STATUSES, ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";
import { idParamSchema } from "@/lib/validators";

const tabSwitchBodySchema = z
  .object({
    attemptId: idParamSchema,
    studentId: idParamSchema.optional(),
  })
  .strict();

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
    const parsed = tabSwitchBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const student = await getOwnedStudentOrThrow(
      auth.user,
      parsed.data.studentId
    );

    const attempt = await prisma.quizAttempt.findUnique({
      where: { id: parsed.data.attemptId },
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
        { error: "Attempt has already been submitted" },
        { status: 409 }
      );
    }

    const updated = await prisma.quizAttempt.updateMany({
      where: {
        id: attempt.id,
        status: QUIZ_ATTEMPT_STATUSES.IN_PROGRESS,
      },
      data: {
        tabSwitchCount: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      return NextResponse.json(
        { error: "Attempt has already been submitted" },
        { status: 409 }
      );
    }

    const fresh = await prisma.quizAttempt.findUnique({
      where: { id: attempt.id },
      select: { tabSwitchCount: true },
    });

    return NextResponse.json({
      ok: true,
      tabSwitchCount: fresh?.tabSwitchCount ?? attempt.tabSwitchCount + 1,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("POST /api/tests/[id]/tab-switch error:", err);
    return NextResponse.json(
      { error: "Failed to record tab switch" },
      { status: 500 }
    );
  }
}
