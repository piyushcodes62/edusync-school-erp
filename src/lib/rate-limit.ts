import { NextResponse } from "next/server";
import { getEnv, isProductionDeployment } from "@/lib/env";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSec: number;
  unavailable?: boolean;
}

export interface RateLimiter {
  check(key: string): Promise<RateLimitResult>;
}

const allInMemoryStores: Map<string, number[]>[] = [];

export class InMemoryRateLimiter implements RateLimiter {
  private readonly store = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;
  private checkCounter = 0;

  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
    allInMemoryStores.push(this.store);
  }

  async check(key: string): Promise<RateLimitResult> {
    const now = Date.now();
    const cutoff = now - this.windowMs;

    this.checkCounter += 1;
    if (this.checkCounter % 200 === 0) {
      this.pruneExpired(cutoff);
    }

    const existing = this.store.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= this.limit) {
      const oldest = active[0] ?? now;
      const resetAt = oldest + this.windowMs;
      const retryAfterSec = Math.max(1, Math.ceil((resetAt - now) / 1000));
      this.store.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        resetAt,
        retryAfterSec,
      };
    }

    active.push(now);
    this.store.set(key, active);
    const oldest = active[0] ?? now;
    const resetAt = oldest + this.windowMs;

    return {
      allowed: true,
      remaining: Math.max(0, this.limit - active.length),
      resetAt,
      retryAfterSec: 0,
    };
  }

  private pruneExpired(cutoff: number): void {
    for (const [k, timestamps] of this.store.entries()) {
      const valid = timestamps.filter((ts) => ts > cutoff);
      if (valid.length === 0) {
        this.store.delete(k);
      } else {
        this.store.set(k, valid);
      }
    }
  }
}

export function isDistributedRateLimitRequiredInProd(): boolean {
  if (
    (process.env.NODE_ENV === "test" || Boolean(process.env.VITEST)) &&
    process.env.VITEST_USE_UPSTASH !== "true"
  ) {
    return false;
  }
  return isProductionDeployment();
}

function getUpstashConfig(): { url: string; token: string } | null {
  try {
    const env = getEnv();
    const url = env.UPSTASH_REDIS_REST_URL.trim().replace(/\/+$/, "");
    const token = env.UPSTASH_REDIS_REST_TOKEN.trim();
    if (!url || !token) return null;
    if (
      (process.env.NODE_ENV === "test" || Boolean(process.env.VITEST)) &&
      process.env.VITEST_USE_UPSTASH !== "true"
    ) {
      return null;
    }
    return { url, token };
  } catch {
    return null;
  }
}

export async function upstashSetEx(
  key: string,
  value: string,
  ttlSec: number
): Promise<boolean> {
  const cfg = getUpstashConfig();
  if (!cfg) return false;
  try {
    const res = await fetch(`${cfg.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([["SET", key, value, "EX", String(ttlSec)]]),
      signal: AbortSignal.timeout(2500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function upstashGet(key: string): Promise<string | null> {
  const cfg = getUpstashConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(`${cfg.url}/get/${encodeURIComponent(key)}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
      },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: unknown };
    return typeof json.result === "string" ? json.result : null;
  } catch {
    return null;
  }
}

export interface DistributedRateLimiterOptions {
  failClosed?: boolean;
  requireDistributedInProd?: boolean;
  timeoutMs?: number;
}

export class DistributedRateLimiter implements RateLimiter {
  private readonly namespace: string;
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly primaryMemory: InMemoryRateLimiter;
  private readonly degradedMemory: InMemoryRateLimiter;
  private readonly failClosed: boolean;
  private readonly requireDistributedInProd: boolean;
  private readonly timeoutMs: number;

  constructor(
    namespace: string,
    limit: number,
    windowMs: number,
    opts?: DistributedRateLimiterOptions
  ) {
    this.namespace = namespace;
    this.limit = limit;
    this.windowMs = windowMs;
    this.primaryMemory = new InMemoryRateLimiter(limit, windowMs);
    // Conservative half-cap fallback only for explicitly non-critical routes
    this.degradedMemory = new InMemoryRateLimiter(
      Math.max(1, Math.floor(limit / 2)),
      windowMs
    );
    this.failClosed = opts?.failClosed ?? false;
    this.requireDistributedInProd = opts?.requireDistributedInProd ?? false;
    this.timeoutMs = opts?.timeoutMs ?? 2500;
  }

  async check(key: string): Promise<RateLimitResult> {
    const cfg = getUpstashConfig();
    if (!cfg) {
      if (
        this.requireDistributedInProd &&
        isDistributedRateLimitRequiredInProd()
      ) {
        const now = Date.now();
        return {
          allowed: false,
          remaining: 0,
          resetAt: now + this.windowMs,
          retryAfterSec: Math.max(1, Math.ceil(this.windowMs / 1000)),
          unavailable: true,
        };
      }
      return this.primaryMemory.check(key);
    }

    const safeKey = key.slice(0, 128);
    const redisKey = `rl:${this.namespace}:${safeKey}`;
    try {
      const res = await fetch(`${cfg.url}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", redisKey],
          ["PEXPIRE", redisKey, String(this.windowMs), "NX"],
          ["PTTL", redisKey],
        ]),
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!res.ok) {
        throw new Error(`Upstash REST HTTP ${res.status}`);
      }

      const data = (await res.json()) as Array<{ result?: unknown; error?: unknown }>;
      if (!Array.isArray(data) || data.length < 3 || data[0]?.error) {
        throw new Error("Invalid Upstash pipeline response");
      }

      const count = Number(data[0]?.result);
      const rawTtl = Number(data[2]?.result);
      const ttlMs = Number.isFinite(rawTtl) && rawTtl > 0 ? rawTtl : this.windowMs;
      const now = Date.now();
      const resetAt = now + ttlMs;

      if (!Number.isFinite(count) || count < 1) {
        throw new Error("Invalid INCR counter from Upstash");
      }

      if (count > this.limit) {
        return {
          allowed: false,
          remaining: 0,
          resetAt,
          retryAfterSec: Math.max(1, Math.ceil(ttlMs / 1000)),
        };
      }

      return {
        allowed: true,
        remaining: Math.max(0, this.limit - count),
        resetAt,
        retryAfterSec: 0,
      };
    } catch (err) {
      console.error(
        `[rate-limit] Upstash backend failed for ${this.namespace}:`,
        err instanceof Error ? err.message : "unknown"
      );
      if (this.failClosed) {
        const now = Date.now();
        return {
          allowed: false,
          remaining: 0,
          resetAt: now + this.windowMs,
          retryAfterSec: Math.max(1, Math.ceil(this.windowMs / 1000)),
          unavailable: true,
        };
      }
      return this.degradedMemory.check(key);
    }
  }
}

export function resetRateLimiter(): void {
  if (process.env.NODE_ENV === "test" || Boolean(process.env.VITEST)) {
    for (const store of allInMemoryStores) {
      store.clear();
    }
  }
}

function normalizeIpToken(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let candidate = raw.trim();
  if (!candidate || candidate.length > 64) return null;

  // Strip IPv4:port if present (keep IPv6 addresses intact)
  if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
    candidate = candidate.split(":")[0] ?? "";
  }
  // Remove optional bracketed IPv6 host port `[::1]:1234`
  if (candidate.startsWith("[")) {
    const closeIdx = candidate.indexOf("]");
    if (closeIdx > 1) {
      candidate = candidate.slice(1, closeIdx);
    }
  }

  if (/^[0-9a-fA-F:.]{2,45}$/.test(candidate)) {
    return candidate.toLowerCase();
  }
  return null;
}

export function getClientIp(req: Request): string {
  // Prefer Vercel edge-set client IP header over spoofable X-Forwarded-For
  const vercelIpHeader = req.headers.get("x-vercel-forwarded-for");
  if (vercelIpHeader) {
    const parts = vercelIpHeader.split(",");
    const firstValid = normalizeIpToken(parts[0]);
    if (firstValid) return firstValid;
  }

  const realIp = normalizeIpToken(req.headers.get("x-real-ip"));
  if (realIp) return realIp;

  // On Vercel Edge deployments without x-vercel-forwarded-for/x-real-ip, do not trust client XFF
  if (process.env.VERCEL === "1") {
    return "untrusted-proxy";
  }

  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const firstValid = normalizeIpToken(xff.split(",")[0]);
    if (firstValid) return firstValid;
  }
  return "127.0.0.1";
}

export function rateLimitResponse(result: RateLimitResult): NextResponse {
  const headers = {
    "Retry-After": String(result.retryAfterSec),
    "X-RateLimit-Remaining": "0",
    "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
  };

  if (result.unavailable) {
    return NextResponse.json(
      {
        error:
          "Security rate-limiting protection is temporarily unavailable. Please try again shortly.",
      },
      { status: 503, headers }
    );
  }

  return NextResponse.json(
    { error: "Too many requests. Please try again later." },
    { status: 429, headers }
  );
}

const WINDOW_MS = 60_000;

const SENSITIVE_LIMITER_OPTS: DistributedRateLimiterOptions = {
  failClosed: true,
  requireDistributedInProd: true,
};

export const loginLimiter = new DistributedRateLimiter(
  "login",
  10,
  WINDOW_MS,
  SENSITIVE_LIMITER_OPTS
);
export const resultsLimiter = new DistributedRateLimiter(
  "results",
  15,
  WINDOW_MS,
  SENSITIVE_LIMITER_OPTS
);
export const admissionLimiter = new DistributedRateLimiter(
  "admission",
  10,
  WINDOW_MS,
  SENSITIVE_LIMITER_OPTS
);
export const uploadLimiter = new DistributedRateLimiter(
  "upload",
  15,
  WINDOW_MS,
  SENSITIVE_LIMITER_OPTS
);
export const paymentLimiter = new DistributedRateLimiter(
  "payment",
  15,
  WINDOW_MS,
  SENSITIVE_LIMITER_OPTS
);
export const whatsappBlastLimiter = new DistributedRateLimiter(
  "whatsapp",
  10,
  WINDOW_MS,
  SENSITIVE_LIMITER_OPTS
);
export const webhookLimiter = new DistributedRateLimiter(
  "webhook",
  30,
  WINDOW_MS,
  SENSITIVE_LIMITER_OPTS
);
export const adminMutationLimiter = new DistributedRateLimiter(
  "admin_mutation",
  30,
  WINDOW_MS,
  SENSITIVE_LIMITER_OPTS
);
export const pdfLimiter = new DistributedRateLimiter(
  "pdf_export",
  20,
  5 * WINDOW_MS,
  SENSITIVE_LIMITER_OPTS
);
export const publicReadLimiter = new DistributedRateLimiter(
  "public_read",
  60,
  WINDOW_MS
);
