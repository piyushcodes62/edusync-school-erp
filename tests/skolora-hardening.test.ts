import { beforeEach, describe, expect, it } from "vitest";
import { GET as healthGet } from "../src/app/api/health/route";
import { POST as resetPasswordPost } from "../src/app/api/admin/users/[id]/reset-password/route";
import { SESSION_COOKIE_NAME, ADMISSION_ACCESS_COOKIE_NAME } from "../src/lib/constants";
import { pdfLimiter, resetRateLimiter } from "../src/lib/rate-limit";
import { WhatsAppRetryNotAllowedError } from "../src/lib/whatsapp";

describe("Skolora Rebrand & Hardening Suite", () => {
  beforeEach(() => {
    resetRateLimiter();
  });

  it("uses Skolora session and admission cookie names", () => {
    expect(SESSION_COOKIE_NAME).toBe("skolora_session");
    expect(ADMISSION_ACCESS_COOKIE_NAME).toBe("skolora_admission_token");
  });

  it("returns safe non-sensitive status and no-store headers from GET /api/health", async () => {
    const res = await healthGet();
    expect([200, 503]).toContain(res.status);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const json = (await res.json()) as {
      status: string;
      checks: { convex: string; redis: string };
      timestamp: string;
    };
    expect(["ok", "degraded"]).toContain(json.status);
    expect(["ok", "unconfigured", "error"]).toContain(json.checks.convex);
    expect(["ok", "unconfigured", "degraded"]).toContain(json.checks.redis);
    expect(typeof json.timestamp).toBe("string");
  });

  it("enforces CSRF and authentication on POST /api/admin/users/[id]/reset-password", async () => {
    const csrfReq = new Request(
      "http://localhost:3000/api/admin/users/usr_target/reset-password",
      {
        method: "POST",
        headers: {
          origin: "https://evil.example",
          host: "localhost:3000",
        },
      }
    );
    const csrfRes = await resetPasswordPost(csrfReq, {
      params: Promise.resolve({ id: "usr_target" }),
    });
    expect(csrfRes.status).toBe(403);

    const unauthReq = new Request(
      "http://localhost:3000/api/admin/users/usr_target/reset-password",
      {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
      }
    );
    const unauthRes = await resetPasswordPost(unauthReq, {
      params: Promise.resolve({ id: "usr_target" }),
    });
    expect(unauthRes.status).toBe(401);
  });

  it("rate-limits CPU-heavy PDF/QR routes via pdfLimiter after 20 requests", async () => {
    const key = "pdf-unit-test-user";
    for (let i = 0; i < 20; i++) {
      const r = await pdfLimiter.check(key);
      expect(r.allowed).toBe(true);
    }
    const blocked = await pdfLimiter.check(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });

  it("exposes WhatsAppRetryNotAllowedError with HTTP 400 status", () => {
    const err = new WhatsAppRetryNotAllowedError();
    expect(err.status).toBe(400);
    expect(err.message).toMatch(/sensitive credentials/i);
  });
});
