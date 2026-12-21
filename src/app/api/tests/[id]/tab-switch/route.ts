import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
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

    const res = await convexMutation(
      convexInternal.dataPortal.recordPortalTabSwitchTx,
      {
        userId: auth.user.id,
        testId,
        attemptId: parsed.data.attemptId,
        studentId: parsed.data.studentId,
      }
    );

    return NextResponse.json({
      ok: true,
      tabSwitchCount: res.tabSwitchCount,
    });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
