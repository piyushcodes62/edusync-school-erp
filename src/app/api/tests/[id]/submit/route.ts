import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { QUIZ_SUBMIT_GRACE_MS, ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { idParamSchema } from "@/lib/validators";

const submitTestBodySchema = z
  .object({
    attemptId: idParamSchema,
    studentId: idParamSchema.optional(),
    answers: z.record(z.string(), z.number().int().min(0).max(3)),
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
    const parsed = submitTestBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const result = await convexMutation(
      convexInternal.dataPortal.submitPortalQuizAttemptTx,
      {
        userId: auth.user.id,
        testId,
        attemptId: parsed.data.attemptId,
        studentId: parsed.data.studentId,
        answersJson: JSON.stringify(parsed.data.answers),
        graceMs: QUIZ_SUBMIT_GRACE_MS,
      }
    );

    return NextResponse.json(result);
  } catch (err) {
    const mapped = mapConvexError(err);
    if (mapped.message.startsWith("TIME_EXPIRED:")) {
      return NextResponse.json(
        { error: "TIME_EXPIRED", message: "Submission window has expired" },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
