import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import {
  createSessionToken,
  setSessionCookie,
  verifyPassword,
} from "@/lib/auth";
import {
  LOCKOUT_DURATION_MS,
  MAX_FAILED_LOGIN_ATTEMPTS,
} from "@/lib/constants";
import { convexInternal, convexMutation, convexQuery } from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { isProductionDeployment } from "@/lib/env";
import { isDemoSeedEmail } from "@/lib/seed-safety";
import {
  getClientIp,
  loginLimiter,
  rateLimitResponse,
} from "@/lib/rate-limit";

const UNIFORM_LOGIN_ERROR = "Invalid email/School ID or password";
// Cost-12 bcrypt hash for constant-time comparison when identifier is unknown
const DUMMY_BCRYPT_HASH =
  "$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW";

const loginBodySchema = z
  .object({
    identifier: z.string().trim().min(1, "Email or School ID is required").max(254),
    password: z.string().min(1, "Password is required").max(128),
  })
  .strict();

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const limit = await loginLimiter.check(getClientIp(req));
  if (!limit.allowed) {
    return rateLimitResponse(limit);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = loginBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid login payload" },
      { status: 400 }
    );
  }

  const { identifier, password } = parsed.data;
  const now = new Date();
  const ipAddress = getClientIp(req);
  const userAgent = req.headers.get("user-agent")?.slice(0, 512) ?? undefined;

  const user = await convexQuery(convexInternal.dataCore.findLoginUser, {
    identifier,
  });

  if (!user) {
    // Run dummy bcrypt comparison to prevent username enumeration timing attacks
    await verifyPassword(password, DUMMY_BCRYPT_HASH);
    await convexMutation(convexInternal.dataCore.recordLoginAttemptRecord, {
      identifier,
      success: false,
      reason: "USER_NOT_FOUND",
      maxAttempts: MAX_FAILED_LOGIN_ATTEMPTS,
      lockoutDurationMs: LOCKOUT_DURATION_MS,
      ipAddress,
      userAgent,
    });
    return NextResponse.json({ error: UNIFORM_LOGIN_ERROR }, { status: 401 });
  }

  if (isProductionDeployment() && isDemoSeedEmail(user.email)) {
    await verifyPassword(password, DUMMY_BCRYPT_HASH);
    await recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      action: "AUTH_FAILURE",
      targetEntity: "User",
      targetId: user.id,
      details: { reason: "DEMO_ACCOUNT_BLOCKED_IN_PRODUCTION" },
      req,
    });
    return NextResponse.json({ error: UNIFORM_LOGIN_ERROR }, { status: 401 });
  }

  if (!user.isActive) {
    await verifyPassword(password, DUMMY_BCRYPT_HASH);
    await recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      action: "AUTH_FAILURE",
      targetEntity: "User",
      targetId: user.id,
      details: { reason: "ACCOUNT_DEACTIVATED" },
      req,
    });
    return NextResponse.json({ error: UNIFORM_LOGIN_ERROR }, { status: 401 });
  }

  const lockedUntil = user.lockedUntil ? new Date(user.lockedUntil) : null;
  if (lockedUntil && lockedUntil > now) {
    await verifyPassword(password, DUMMY_BCRYPT_HASH);
    await recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      action: "AUTH_FAILURE",
      targetEntity: "User",
      targetId: user.id,
      details: {
        reason: "ACCOUNT_LOCKED",
        lockedUntil: lockedUntil.toISOString(),
      },
      req,
    });
    return NextResponse.json({ error: UNIFORM_LOGIN_ERROR }, { status: 401 });
  }

  const passwordValid = await verifyPassword(password, user.passwordHash);
  if (!passwordValid) {
    await convexMutation(convexInternal.dataCore.recordLoginAttemptRecord, {
      userId: user.id,
      identifier,
      success: false,
      reason: "INVALID_PASSWORD",
      maxAttempts: MAX_FAILED_LOGIN_ATTEMPTS,
      lockoutDurationMs: LOCKOUT_DURATION_MS,
      ipAddress,
      userAgent,
    });

    return NextResponse.json({ error: UNIFORM_LOGIN_ERROR }, { status: 401 });
  }

  await convexMutation(convexInternal.dataCore.recordLoginAttemptRecord, {
    userId: user.id,
    identifier,
    success: true,
    maxAttempts: MAX_FAILED_LOGIN_ATTEMPTS,
    lockoutDurationMs: LOCKOUT_DURATION_MS,
    ipAddress,
    userAgent,
  });

  const token = await createSessionToken({
    sub: user.id,
    role: user.role as "ADMIN" | "TEACHER" | "PARENT_STUDENT",
  });

  const res = NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      phone: user.phone,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    },
    mustChangePassword: user.mustChangePassword,
  });
  setSessionCookie(res, token);
  return res;
}
