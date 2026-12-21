import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createSessionToken,
  hashPassword,
  requireAuth,
  revokeAllUserSessions,
  setSessionCookie,
  verifyPassword,
} from "@/lib/auth";
import {
  LOCKOUT_DURATION_MS,
  MAX_FAILED_LOGIN_ATTEMPTS,
} from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import {
  getClientIp,
  loginLimiter,
  rateLimitResponse,
} from "@/lib/rate-limit";
import { passwordSchema } from "@/lib/validators";

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required").max(128),
    newPassword: passwordSchema,
  })
  .strict();

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, undefined, {
    allowPasswordChangeRequired: true,
  });
  if (!auth.ok) return auth.response;

  const limit = await loginLimiter.check(
    `change-pw:${auth.user.id}:${getClientIp(req)}`
  );
  if (!limit.allowed) {
    return rateLimitResponse(limit);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid password payload" },
      { status: 400 }
    );
  }

  const dbUser = await convexQuery(convexInternal.dataCore.findLoginUser, {
    identifier: auth.user.email,
  });

  if (!dbUser || dbUser.id !== auth.user.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (dbUser.lockedUntil && new Date(dbUser.lockedUntil) > new Date()) {
    return NextResponse.json(
      { error: "Account is temporarily locked due to failed attempts." },
      { status: 423 }
    );
  }

  const ipAddress = getClientIp(req);
  const userAgent = req.headers.get("user-agent")?.slice(0, 300) ?? undefined;

  const currentMatches = await verifyPassword(
    parsed.data.currentPassword,
    dbUser.passwordHash
  );
  if (!currentMatches) {
    const attemptRes = await convexMutation(
      convexInternal.dataCore.recordLoginAttemptRecord,
      {
        userId: dbUser.id,
        identifier: dbUser.email,
        success: false,
        reason: "change_password_mismatch",
        maxAttempts: MAX_FAILED_LOGIN_ATTEMPTS,
        lockoutDurationMs: LOCKOUT_DURATION_MS,
        ipAddress,
        userAgent,
      }
    );

    if (attemptRes.locked) {
      return NextResponse.json(
        {
          error:
            "Too many incorrect password attempts. Account locked for 15 minutes.",
        },
        { status: 423 }
      );
    }

    return NextResponse.json(
      { error: "Current password is incorrect" },
      { status: 401 }
    );
  }

  if (parsed.data.newPassword === parsed.data.currentPassword) {
    return NextResponse.json(
      { error: "New password must be different from your current password" },
      { status: 400 }
    );
  }

  const newHash = await hashPassword(parsed.data.newPassword);
  const changed = await convexMutation(
    convexInternal.dataCore.changePasswordRecord,
    {
      userId: dbUser.id,
      newPasswordHash: newHash,
      ipAddress,
      userAgent,
    }
  );

  await revokeAllUserSessions(dbUser.id);

  const rotatedToken = await createSessionToken({
    sub: dbUser.id,
    role: dbUser.role as "ADMIN" | "TEACHER" | "PARENT_STUDENT",
    iatMs: Math.max(Date.now(), changed.changedAtMs + 10),
  });

  const res = NextResponse.json({ ok: true });
  setSessionCookie(res, rotatedToken);
  return res;
}
