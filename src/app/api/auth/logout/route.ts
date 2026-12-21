import { NextResponse } from "next/server";
import { recordAuditLog } from "@/lib/audit";
import {
  clearSessionCookie,
  getSessionPayloadFromRequest,
  revokeSessionToken,
} from "@/lib/auth";
import { AUDIT_ACTIONS } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import {
  getClientIp,
  publicReadLimiter,
  rateLimitResponse,
} from "@/lib/rate-limit";

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const limit = await publicReadLimiter.check(`logout:${getClientIp(req)}`);
  if (!limit.allowed) {
    return rateLimitResponse(limit);
  }

  const sessionPayload = await getSessionPayloadFromRequest(req);
  if (sessionPayload) {
    await revokeSessionToken(sessionPayload);
    await recordAuditLog({
      actorUserId: sessionPayload.sub,
      actorRole: sessionPayload.role,
      action: AUDIT_ACTIONS.AUTH_LOGOUT,
      targetEntity: "User",
      targetId: sessionPayload.sub,
      details: sessionPayload.jti ? { jti: sessionPayload.jti } : undefined,
      req,
    });
  }

  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
