import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth, revokeAllUserSessions } from "@/lib/auth";
import { AUDIT_ACTIONS, ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { adminMutationLimiter, rateLimitResponse } from "@/lib/rate-limit";
import { idParamSchema } from "@/lib/validators";

const lockUserSchema = z
  .object({
    locked: z.boolean(),
  })
  .strict();

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-lock:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

  const rawParams = await context.params;
  const parsedId = idParamSchema.safeParse(rawParams.id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });
  }
  const targetUserId = parsedId.data;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = lockUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid lock payload" },
      { status: 400 }
    );
  }

  try {
    const res = await convexMutation(
      convexInternal.dataAdmin.toggleUserLockRecord,
      {
        actorUserId: auth.user.id,
        targetUserId,
        action: parsed.data.locked ? "LOCK" : "UNLOCK",
        durationMinutes: 24 * 60,
      }
    );

    if (parsed.data.locked) {
      await revokeAllUserSessions(res.user.id);
    }

    await recordAuditLog({
      actorUserId: auth.user.id,
      actorRole: auth.user.role,
      action: AUDIT_ACTIONS.USER_LOCK_UPDATED,
      targetEntity: "User",
      targetId: res.user.id,
      details: {
        targetEmail: res.user.email,
        locked: parsed.data.locked,
        lockedUntil: res.user.lockedUntil,
      },
      req,
    });

    return NextResponse.json({ user: res.user });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
