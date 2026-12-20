import { NextResponse } from "next/server";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSec: number;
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

export function resetRateLimiter(): void {
  if (process.env.NODE_ENV === "test" || Boolean(process.env.VITEST)) {
    for (const store of allInMemoryStores) {
      store.clear();
    }
  }
}

export function getClientIp(req: Request): string {
  // Prefer Vercel edge-set client IP header over spoofable X-Forwarded-For
  const vercelIp = req.headers.get("x-vercel-forwarded-for");
  if (vercelIp) {
    const first = vercelIp.split(",")[0]?.trim();
    if (first) return first;
  }

  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}

export function rateLimitResponse(result: RateLimitResult): NextResponse {
  return NextResponse.json(
    { error: "Too many requests. Please try again later." },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSec),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
      },
    }
  );
}

const WINDOW_MS = 60_000;

export const loginLimiter = new InMemoryRateLimiter(10, WINDOW_MS);
export const resultsLimiter = new InMemoryRateLimiter(20, WINDOW_MS);
export const admissionLimiter = new InMemoryRateLimiter(10, WINDOW_MS);
export const uploadLimiter = new InMemoryRateLimiter(15, WINDOW_MS);
export const paymentLimiter = new InMemoryRateLimiter(15, WINDOW_MS);
export const whatsappBlastLimiter = new InMemoryRateLimiter(10, WINDOW_MS);
