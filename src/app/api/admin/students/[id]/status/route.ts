import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth, revokeAllUserSessions } from "@/lib/auth";
import { ROLES, STUDENT_STATUSES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { adminMutationLimiter, rateLimitResponse } from "@/lib/rate-limit";
import { idParamSchema } from "@/lib/validators";

const statusSchema = z
  .object({
    status: z.enum([
      STUDENT_STATUSES.ACTIVE,
      STUDENT_STATUSES.WITHDRAWN,
      STUDENT_STATUSES.ALUMNI,
    ]),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.status === STUDENT_STATUSES.ACTIVE ||
      (data.reason !== undefined && data.reason.trim().length >= 3),
    "A withdrawal/alumni reason (min 3 characters) is required"
  );

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-stu-status:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

  const rawParams = await context.params;
  const parsedId = idParamSchema.safeParse(rawParams.id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid student ID" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = statusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid status payload" },
      { status: 400 }
    );
  }

  try {
    const result = await convexMutation(
      convexInternal.dataStudentLifecycle.changeStudentStatusTx,
      {
        actorUserId: auth.user.id,
        studentId: parsedId.data,
        status: parsed.data.status,
        reason: parsed.data.reason,
      }
    );

    if (result.parentUserIdToRevoke) {
      await revokeAllUserSessions(result.parentUserIdToRevoke);
    }

    return NextResponse.json(
      {
        student: result.student,
        parentAccountAction: result.parentAccountAction,
        activeSiblingCount: result.activeSiblingCount,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
