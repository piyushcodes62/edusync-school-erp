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

const startTestBodySchema = z
  .object({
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

    const result = await convexMutation(
      convexInternal.dataPortal.startPortalQuizAttemptTx,
      {
        userId: auth.user.id,
        testId,
        studentId: bodyData.studentId,
        graceMs: QUIZ_SUBMIT_GRACE_MS,
      }
    );

    return NextResponse.json(result);
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
