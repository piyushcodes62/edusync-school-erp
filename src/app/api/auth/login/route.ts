import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import {
  createSessionToken,
  setSessionCookie,
  verifyPassword,
} from "@/lib/auth";
import {
  AUDIT_ACTIONS,
  LOCKOUT_DURATION_MS,
  MAX_FAILED_LOGIN_ATTEMPTS,
} from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { isProductionDeployment } from "@/lib/env";
import { prisma } from "@/lib/prisma";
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

  let user = null;
  if (identifier.includes("@")) {
    const normalizedEmail = identifier.toLowerCase().trim();
    user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
  } else {
    const normalizedSchoolId = identifier.toUpperCase().trim();
    const student = await prisma.student.findUnique({
      where: { schoolId: normalizedSchoolId },
      include: { parentUser: true },
    });
    user = student?.parentUser ?? null;
  }

  if (!user) {
    // Run dummy bcrypt comparison to prevent username enumeration timing attacks
    await verifyPassword(password, DUMMY_BCRYPT_HASH);
    await recordAuditLog({
      action: AUDIT_ACTIONS.AUTH_FAILURE,
      targetEntity: "User",
      details: { identifier, reason: "USER_NOT_FOUND" },
      req,
    });
    return NextResponse.json({ error: UNIFORM_LOGIN_ERROR }, { status: 401 });
  }

  if (isProductionDeployment() && isDemoSeedEmail(user.email)) {
    await verifyPassword(password, DUMMY_BCRYPT_HASH);
    await recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      action: AUDIT_ACTIONS.AUTH_FAILURE,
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
      action: AUDIT_ACTIONS.AUTH_FAILURE,
      targetEntity: "User",
      targetId: user.id,
      details: { reason: "ACCOUNT_DEACTIVATED" },
      req,
    });
    return NextResponse.json({ error: UNIFORM_LOGIN_ERROR }, { status: 401 });
  }

  if (user.lockedUntil && user.lockedUntil > now) {
    await verifyPassword(password, DUMMY_BCRYPT_HASH);
    await recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      action: AUDIT_ACTIONS.AUTH_FAILURE,
      targetEntity: "User",
      targetId: user.id,
      details: {
        reason: "ACCOUNT_LOCKED",
        lockedUntil: user.lockedUntil.toISOString(),
      },
      req,
    });
    return NextResponse.json({ error: UNIFORM_LOGIN_ERROR }, { status: 401 });
  }

  const passwordValid = await verifyPassword(password, user.passwordHash);
  if (!passwordValid) {
    const nextAttempts = user.failedLoginAttempts + 1;
    const shouldLock = nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS;
    const lockedUntil = shouldLock
      ? new Date(now.getTime() + LOCKOUT_DURATION_MS)
      : null;

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: nextAttempts,
        lockedUntil,
      },
    });

    await recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      action: shouldLock ? AUDIT_ACTIONS.AUTH_LOCKOUT : AUDIT_ACTIONS.AUTH_FAILURE,
      targetEntity: "User",
      targetId: user.id,
      details: {
        failedLoginAttempts: nextAttempts,
        lockedUntil: lockedUntil?.toISOString() ?? null,
      },
      req,
    });

    return NextResponse.json({ error: UNIFORM_LOGIN_ERROR }, { status: 401 });
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: now,
    },
  });

  const token = await createSessionToken({
    sub: user.id,
    role: user.role as "ADMIN" | "TEACHER" | "PARENT_STUDENT",
  });

  await recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    action: AUDIT_ACTIONS.AUTH_SUCCESS,
    targetEntity: "User",
    targetId: user.id,
    req,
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
