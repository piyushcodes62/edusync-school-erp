import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  ADMISSION_ACCESS_COOKIE_NAME,
  Role,
  ROLE_VALUES,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/constants";
import { convexInternal, convexMutation, convexQuery } from "@/lib/convex-server";
import { getEnv } from "@/lib/env";
import { upstashGet, upstashSetEx } from "@/lib/rate-limit";
import { passwordSchema } from "@/lib/validators";

const BCRYPT_COST = 12;

const revokedJtisMemory = new Map<string, number>();
const revokedUsersBeforeMemory = new Map<string, number>();

export function resetAuthRevocationStores(): void {
  if (process.env.NODE_ENV === "test" || Boolean(process.env.VITEST)) {
    revokedJtisMemory.clear();
    revokedUsersBeforeMemory.clear();
  }
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  role: Role;
  isActive: boolean;
  mustChangePassword: boolean;
  lockedUntil: Date | null;
}

export interface SessionPayload {
  sub: string;
  role: Role;
  jti?: string;
  iatMs?: number;
}

function getSecretKey(): Uint8Array {
  return new TextEncoder().encode(getEnv().SESSION_SECRET);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function validatePasswordComplexity(password: string): {
  valid: boolean;
  message?: string;
} {
  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) {
    return {
      valid: false,
      message: parsed.error.issues[0]?.message ?? "Invalid password",
    };
  }
  return { valid: true };
}

export function generateTempPassword(length = 12): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const special = "@#$%&*!?";
  const all = upper + lower + digits + special;

  const pick = (charset: string): string => {
    const idx = crypto.randomInt(0, charset.length);
    return charset.charAt(idx);
  };

  const chars: string[] = [
    pick(upper),
    pick(lower),
    pick(digits),
    pick(special),
  ];

  const targetLen = Math.max(12, length);
  while (chars.length < targetLen) {
    chars.push(pick(all));
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }

  return chars.join("");
}

export async function createSessionToken(
  payload: SessionPayload
): Promise<string> {
  const jti = payload.jti ?? crypto.randomUUID();
  const iatMs = payload.iatMs ?? Date.now();
  return new SignJWT({ role: payload.role, iatMs })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getSecretKey());
}

export async function verifySessionToken(
  token: string
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), {
      algorithms: ["HS256"],
    });
    if (payload.purpose !== undefined) {
      return null;
    }
    const sub = typeof payload.sub === "string" ? payload.sub : null;
    const role = typeof payload.role === "string" ? payload.role : null;
    if (!sub || !role || !ROLE_VALUES.includes(role as Role)) {
      return null;
    }
    const jti = typeof payload.jti === "string" ? payload.jti : undefined;
    const iatMs =
      typeof payload.iatMs === "number"
        ? payload.iatMs
        : typeof payload.iat === "number"
        ? payload.iat * 1000
        : undefined;
    return { sub, role: role as Role, jti, iatMs };
  } catch {
    return null;
  }
}

export async function revokeSessionToken(payload: SessionPayload): Promise<void> {
  const expiresAt = Date.now() + SESSION_MAX_AGE_SECONDS * 1000;
  if (payload.jti) {
    revokedJtisMemory.set(payload.jti, expiresAt);
    await Promise.all([
      upstashSetEx(`revoked_jti:${payload.jti}`, "1", SESSION_MAX_AGE_SECONDS),
      convexMutation(convexInternal.dataCore.recordRevokedToken, {
        jti: payload.jti,
        userId: payload.sub,
        expiresAtMs: expiresAt,
      }).catch(() => undefined),
    ]);
  }
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  const nowMs = Date.now();
  revokedUsersBeforeMemory.set(userId, nowMs);
  await Promise.all([
    upstashSetEx(
      `revoked_user_before:${userId}`,
      String(nowMs),
      SESSION_MAX_AGE_SECONDS
    ),
    convexMutation(convexInternal.dataCore.bumpUserSessionValidAfter, {
      userId,
      validAfterMs: nowMs,
    }).catch(() => undefined),
  ]);
}

async function isRevokedInFastCache(payload: SessionPayload): Promise<boolean> {
  const now = Date.now();

  if (payload.jti) {
    const memExp = revokedJtisMemory.get(payload.jti);
    if (memExp !== undefined) {
      if (memExp > now) return true;
      revokedJtisMemory.delete(payload.jti);
    }

    const redisJti = await upstashGet(`revoked_jti:${payload.jti}`);
    if (redisJti === "1") return true;
  }

  if (payload.iatMs !== undefined) {
    const memBefore = revokedUsersBeforeMemory.get(payload.sub);
    if (memBefore !== undefined && payload.iatMs < memBefore) {
      return true;
    }
    const redisBeforeRaw = await upstashGet(`revoked_user_before:${payload.sub}`);
    if (redisBeforeRaw) {
      const redisBefore = Number(redisBeforeRaw);
      if (Number.isFinite(redisBefore) && payload.iatMs < redisBefore) {
        return true;
      }
    }
  }

  return false;
}

export async function createReceiptToken(admissionId: string): Promise<string> {
  return new SignJWT({ purpose: "admission_receipt", admissionId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(getSecretKey());
}

export async function verifyReceiptToken(
  token: string,
  admissionId: string
): Promise<boolean> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), {
      algorithms: ["HS256"],
    });
    return (
      payload.purpose === "admission_receipt" &&
      payload.admissionId === admissionId
    );
  } catch {
    return false;
  }
}

export async function createAdmissionAccessToken(
  admissionId: string
): Promise<string> {
  return new SignJWT({ purpose: "admission_access", admissionId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(getSecretKey());
}

export async function verifyAdmissionAccessToken(
  token: string,
  admissionId: string
): Promise<boolean> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), {
      algorithms: ["HS256"],
    });
    return (
      payload.purpose === "admission_access" &&
      payload.admissionId === admissionId
    );
  } catch {
    return false;
  }
}

export function setAdmissionAccessCookie(res: NextResponse, token: string): void {
  res.cookies.set(ADMISSION_ACCESS_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookies(),
    path: "/",
    maxAge: 24 * 60 * 60,
  });
}

export async function verifyAdmissionAccessCookie(
  req: Request,
  admissionId: string
): Promise<boolean> {
  const token = parseCookieHeader(
    req.headers.get("cookie"),
    ADMISSION_ACCESS_COOKIE_NAME
  );
  if (!token) return false;
  return verifyAdmissionAccessToken(token, admissionId);
}

function shouldUseSecureCookies(): boolean {
  if (process.env.VERCEL_ENV === "production") {
    return true;
  }
  if (process.env.NODE_ENV !== "production") {
    return false;
  }
  const appUrl = process.env.APP_URL?.trim() ?? "";
  if (appUrl.startsWith("http://")) {
    return false;
  }
  return true;
}

export function setSessionCookie(res: NextResponse, token: string): void {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookies(),
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookies(),
    path: "/",
    maxAge: 0,
  });
}

function parseCookieHeader(
  cookieHeader: string | null,
  name: string
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      const val = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}

async function extractSessionToken(req?: Request): Promise<string | null> {
  if (req) {
    const fromHeader = parseCookieHeader(
      req.headers.get("cookie"),
      SESSION_COOKIE_NAME
    );
    if (fromHeader) return fromHeader;
  }
  try {
    const store = await cookies();
    return store.get(SESSION_COOKIE_NAME)?.value ?? null;
  } catch {
    return null;
  }
}

async function validateAndLoadActiveUser(payload: SessionPayload): Promise<{
  user: AuthUser | null;
  inactiveOrLocked: boolean;
  reason?: string;
}> {
  if (await isRevokedInFastCache(payload)) {
    return { user: null, inactiveOrLocked: false, reason: "Unauthorized" };
  }

  // Single combined Convex round-trip: checks revokedTokens, sessionValidAfterMs, active, locked
  const result = await convexQuery(
    convexInternal.dataCore.validateSessionAndLoadUser,
    {
      userId: payload.sub,
      jti: payload.jti,
      iatMs: payload.iatMs,
    }
  );

  if (!result.valid || !result.user) {
    if (result.reason === "DEACTIVATED") {
      return {
        user: null,
        inactiveOrLocked: true,
        reason: "Account is deactivated",
      };
    }
    if (result.reason === "LOCKED") {
      return {
        user: null,
        inactiveOrLocked: true,
        reason: "Account is temporarily locked",
      };
    }
    return { user: null, inactiveOrLocked: false };
  }

  const row = result.user;
  if (!ROLE_VALUES.includes(row.role as Role)) {
    return { user: null, inactiveOrLocked: true, reason: "Invalid role" };
  }

  return {
    user: {
      id: row.id,
      email: row.email,
      name: row.name,
      phone: row.phone,
      role: row.role as Role,
      isActive: row.isActive,
      mustChangePassword: row.mustChangePassword,
      lockedUntil: row.lockedUntil ? new Date(row.lockedUntil) : null,
    },
    inactiveOrLocked: false,
  };
}

export async function getSessionFromCookies(): Promise<AuthUser | null> {
  const token = await extractSessionToken();
  if (!token) return null;
  const payload = await verifySessionToken(token);
  if (!payload) return null;
  const { user } = await validateAndLoadActiveUser(payload);
  return user;
}

export async function getSessionUserFromRequest(
  req: Request
): Promise<AuthUser | null> {
  const token = await extractSessionToken(req);
  if (!token) return null;
  const payload = await verifySessionToken(token);
  if (!payload) return null;
  const { user } = await validateAndLoadActiveUser(payload);
  return user;
}

export async function getSessionPayloadFromRequest(
  req: Request
): Promise<SessionPayload | null> {
  const token = await extractSessionToken(req);
  if (!token) return null;
  return verifySessionToken(token);
}

export type RequireAuthResult =
  | { ok: true; user: AuthUser }
  | { ok: false; response: NextResponse };

export async function requireAuth(
  req: Request,
  allowedRoles?: readonly Role[],
  opts?: { allowPasswordChangeRequired?: boolean }
): Promise<RequireAuthResult> {
  const token = await extractSessionToken(req);
  if (!token) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  const payload = await verifySessionToken(token);
  if (!payload) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  const { user, inactiveOrLocked, reason } = await validateAndLoadActiveUser(payload);
  if (inactiveOrLocked) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: reason ?? "Forbidden" },
        { status: 403 }
      ),
    };
  }
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }

  if (user.mustChangePassword && !opts?.allowPasswordChangeRequired) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "PASSWORD_CHANGE_REQUIRED" },
        { status: 403 }
      ),
    };
  }

  return { ok: true, user };
}
