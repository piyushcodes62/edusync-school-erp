import { NextResponse } from "next/server";
import { recordAuditLog } from "@/lib/audit";
import {
  generateTempPassword,
  hashPassword,
  requireAuth,
  revokeAllUserSessions,
} from "@/lib/auth";
import { AUDIT_ACTIONS, ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { adminMutationLimiter, rateLimitResponse } from "@/lib/rate-limit";
import { idParamSchema } from "@/lib/validators";

/**
 * Admin-only password reset endpoint.
 * - Generates a cryptographically secure one-time temporary password (12+ chars).
 * - Hashes with bcrypt cost 12, sets mustChangePassword=true, clears lockout, revokes all active sessions.
 * - Returns tempPassword ONLY in this immediate response (never logged or written to whatsAppLogs).
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-reset-pw:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

  const rawParams = await context.params;
  const parsedId = idParamSchema.safeParse(rawParams.id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });
  }
  const targetUserId = parsedId.data;

  try {
    const tempPassword = generateTempPassword(14);
    const newPasswordHash = await hashPassword(tempPassword);

    const res = await convexMutation(
      convexInternal.dataAdmin.adminResetUserPasswordRecord,
      {
        actorUserId: auth.user.id,
        targetUserId,
        newPasswordHash,
      }
    );

    await revokeAllUserSessions(res.user.id);

    await recordAuditLog({
      actorUserId: auth.user.id,
      actorRole: auth.user.role,
      action: AUDIT_ACTIONS.USER_PASSWORD_RESET,
      targetEntity: "User",
      targetId: res.user.id,
      details: {
        targetEmail: res.user.email,
        targetRole: res.user.role,
      },
      req,
    });

    return NextResponse.json(
      {
        user: res.user,
        tempPassword,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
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
