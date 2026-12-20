import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import {
  createSessionToken,
  hashPassword,
  requireAuth,
  revokeAllUserSessions,
  setSessionCookie,
  verifyPassword,
} from "@/lib/auth";
import {
  AUDIT_ACTIONS,
  LOCKOUT_DURATION_MS,
  MAX_FAILED_LOGIN_ATTEMPTS,
} from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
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

  const dbUser = await prisma.user.findUnique({
    where: { id: auth.user.id },
    select: {
      id: true,
      email: true,
      passwordHash: true,
      role: true,
      failedLoginAttempts: true,
      lockedUntil: true,
    },
  });

  if (!dbUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (dbUser.lockedUntil && dbUser.lockedUntil > new Date()) {
    return NextResponse.json(
      { error: "Account is temporarily locked due to failed attempts." },
      { status: 423 }
    );
  }

  const currentMatches = await verifyPassword(
    parsed.data.currentPassword,
    dbUser.passwordHash
  );
  if (!currentMatches) {
    const nextFailures = dbUser.failedLoginAttempts + 1;
    const shouldLock = nextFailures >= MAX_FAILED_LOGIN_ATTEMPTS;
    const lockUntil = shouldLock
      ? new Date(Date.now() + LOCKOUT_DURATION_MS)
      : null;

    await prisma.user.update({
      where: { id: dbUser.id },
      data: {
        failedLoginAttempts: nextFailures,
        lockedUntil: lockUntil,
      },
    });

    await recordAuditLog({
      actorUserId: dbUser.id,
      actorRole: dbUser.role,
      action: shouldLock
        ? AUDIT_ACTIONS.AUTH_LOCKOUT
        : AUDIT_ACTIONS.AUTH_FAILURE,
      targetEntity: "User",
      targetId: dbUser.id,
      details: {
        context: "change_password",
        email: dbUser.email,
        failedAttempts: nextFailures,
      },
      req,
    });

    if (shouldLock) {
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
  await prisma.user.update({
    where: { id: dbUser.id },
    data: {
      passwordHash: newHash,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntil: null,
    },
  });

  await revokeAllUserSessions(dbUser.id);

  const auditRecord = await prisma.auditLog.create({
    data: {
      actorUserId: dbUser.id,
      actorRole: dbUser.role,
      action: AUDIT_ACTIONS.PASSWORD_CHANGED,
      targetEntity: "User",
      targetId: dbUser.id,
      ipAddress: getClientIp(req),
      userAgent: req.headers.get("user-agent")?.slice(0, 300) ?? null,
    },
    select: { createdAt: true },
  });

  // Rotate session cookie after password change with timestamp strictly newer than revocation
  const rotatedToken = await createSessionToken({
    sub: dbUser.id,
    role: dbUser.role as "ADMIN" | "TEACHER" | "PARENT_STUDENT",
    iatMs: Math.max(Date.now(), auditRecord.createdAt.getTime() + 10),
  });

  const res = NextResponse.json({ ok: true });
  setSessionCookie(res, rotatedToken);
  return res;
}
