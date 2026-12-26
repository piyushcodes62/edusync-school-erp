import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as adminStudentsGet } from "../src/app/api/admin/students/route";
import { GET as adminInvoicesGet } from "../src/app/api/admin/fees/invoices/route";
import {
  convexInternal,
  convexMutation,
  convexQuery,
} from "../src/lib/convex-server";
import { resetRateLimiter } from "../src/lib/rate-limit";
import { verifyTurnstileIfConfigured } from "../src/lib/turnstile";
import { sendAdmissionConfirmed } from "../src/lib/whatsapp";
import { buildRequest, loginAs, resetSeedBaselineState } from "./helpers/test-utils";

let adminCookie = "";

describe("Skolora Remaining Fixes Regression Suite", () => {
  beforeAll(async () => {
    await resetSeedBaselineState();
    adminCookie = (await loginAs("admin@skolora.school", "Admin@123456")).cookie;
  });

  beforeEach(() => {
    resetRateLimiter();
  });

  afterAll(async () => {
    resetRateLimiter();
    await resetSeedBaselineState();
  });

  it("uses real internal FunctionReferences and durable queue table in convex/whatsappQueue.ts", async () => {
    const src = await fs.readFile(
      path.resolve(process.cwd(), "convex", "whatsappQueue.ts"),
      "utf8"
    );
    expect(src).not.toContain("as never");
    expect(src).not.toContain('"whatsappQueue:processWhatsAppBatch"');
    expect(src).not.toContain('"dataCore:createWhatsAppLogRecord"');
    expect(src).not.toContain('"dataAdmin:markInvoiceReminded"');
    expect(src).toContain('import { internal } from "./_generated/api"');
    expect(src).toContain("internal.whatsappQueue.processWhatsAppBatch");
    expect(src).toContain("internal.dataCore.createWhatsAppLogRecord");
    expect(src).toContain("internal.dataAdmin.markInvoiceReminded");
    expect(src).toContain("whatsappQueueItems");

    const cleanupSrc = await fs.readFile(
      path.resolve(process.cwd(), "convex", "orphanCleanup.ts"),
      "utf8"
    );
    expect(cleanupSrc).toContain('"use node"');
    expect(cleanupSrc).toContain("@vercel/blob");
    expect(cleanupSrc).toContain("internal.dataCore.findOrphanAdmissionFiles");
    expect(cleanupSrc).toContain("internal.dataCore.deleteUploadedFileMetadata");
  });

  it("does not stamp lastReminderAt upfront inside prepareMonthEndSweep", async () => {
    const src = await fs.readFile(
      path.resolve(process.cwd(), "convex", "dataAdmin.ts"),
      "utf8"
    );
    const startIdx = src.indexOf("export const prepareMonthEndSweep");
    expect(startIdx).toBeGreaterThan(-1);
    const block = src.slice(startIdx, src.indexOf("export const listAdminNotices", startIdx));
    expect(block).toContain('!s.status || s.status === "ACTIVE"');
    expect(block).not.toContain("lastReminderAt: now");

    const schedSrc = await fs.readFile(
      path.resolve(process.cwd(), "src", "lib", "scheduler.ts"),
      "utf8"
    );
    expect(schedSrc).toContain("markInvoiceReminded");
    expect(schedSrc).toContain('log.status !== "FAILED"');
  });

  it("redacts plaintext tempPassword from whatsAppLogs inside sendAdmissionConfirmed", async () => {
    const secretTempPassword = `Tmp-${Date.now()}-Zx9!`;
    const log = await sendAdmissionConfirmed({
      parentWhatsapp: "+919899990001",
      parentName: "Test Parent",
      studentName: "Test Child",
      schoolId: "SCH-2026-9999",
      classDisplayName: "Grade 5 - A",
      portalUrl: "https://skolora-portal.vercel.app/login",
      tempPassword: secretTempPassword,
      schoolName: "Skolora Academy",
      admissionId: "adm_redact_test",
    });

    expect(log.renderedMessage).toContain("[REDACTED]");
    expect(log.renderedMessage).not.toContain(secretTempPassword);

    const persisted = await convexQuery(convexInternal.dataCore.getWhatsAppLogById, {
      id: log.id,
    });
    expect(persisted).not.toBeNull();
    expect(persisted?.renderedMessage).toContain("[REDACTED]");
    expect(persisted?.renderedMessage).not.toContain(secretTempPassword);
    expect(persisted?.isRetryable).toBe(false);
    expect(persisted?.templateParams).toBeNull();
  });

  it("validateSessionAndLoadUser rejects revoked jti and pre-sessionValidAfterMs tokens", async () => {
    const now = Date.now();
    const userRes = await convexQuery(
      convexInternal.dataCore.validateSessionAndLoadUser,
      { userId: "user_parent_1" }
    );
    expect(userRes.valid).toBe(true);
    expect(userRes.user).not.toBeNull();

    const jti = `revoked-jti-${now}`;
    await convexMutation(convexInternal.dataCore.recordRevokedToken, {
      jti,
      userId: "user_parent_1",
      expiresAtMs: now + 60_000,
    });

    const revokedByJti = await convexQuery(
      convexInternal.dataCore.validateSessionAndLoadUser,
      { userId: "user_parent_1", jti, iatMs: now }
    );
    expect(revokedByJti.valid).toBe(false);
    expect(revokedByJti.reason).toBe("REVOKED");

    const cutoff = now + 5_000;
    await convexMutation(convexInternal.dataCore.bumpUserSessionValidAfter, {
      userId: "user_parent_1",
      validAfterMs: cutoff,
    });

    const preCutoff = await convexQuery(
      convexInternal.dataCore.validateSessionAndLoadUser,
      { userId: "user_parent_1", iatMs: cutoff - 1 }
    );
    expect(preCutoff.valid).toBe(false);
    expect(preCutoff.reason).toBe("REVOKED");

    const postCutoff = await convexQuery(
      convexInternal.dataCore.validateSessionAndLoadUser,
      { userId: "user_parent_1", iatMs: cutoff + 1 }
    );
    expect(postCutoff.valid).toBe(true);
  });

  it("paginates listAdminStudents and listAdminInvoices with non-overlapping cursors", async () => {
    const sPage1Res = await adminStudentsGet(
      buildRequest("/api/admin/students?status=ACTIVE&limit=2", {
        method: "GET",
        cookie: adminCookie,
      })
    );
    expect(sPage1Res.status).toBe(200);
    const sPage1 = (await sPage1Res.json()) as {
      students: Array<{ id: string; status: string }>;
      nextCursor: string | null;
      hasMore: boolean;
    };
    expect(sPage1.students.length).toBe(2);
    expect(sPage1.hasMore).toBe(true);
    expect(typeof sPage1.nextCursor).toBe("string");
    for (const s of sPage1.students) {
      expect(s.status).toBe("ACTIVE");
    }

    const sPage2Res = await adminStudentsGet(
      buildRequest(
        `/api/admin/students?status=ACTIVE&limit=2&cursor=${encodeURIComponent(sPage1.nextCursor!)}`,
        {
          method: "GET",
          cookie: adminCookie,
        }
      )
    );
    expect(sPage2Res.status).toBe(200);
    const sPage2 = (await sPage2Res.json()) as {
      students: Array<{ id: string }>;
      hasMore: boolean;
    };
    const sPage1Ids = new Set(sPage1.students.map((s) => s.id));
    expect(sPage2.students.length).toBeGreaterThanOrEqual(1);
    for (const s of sPage2.students) {
      expect(sPage1Ids.has(s.id)).toBe(false);
    }

    const iPage1Res = await adminInvoicesGet(
      buildRequest("/api/admin/fees/invoices?limit=2", {
        method: "GET",
        cookie: adminCookie,
      })
    );
    expect(iPage1Res.status).toBe(200);
    const iPage1 = (await iPage1Res.json()) as {
      invoices: Array<{ id: string }>;
      nextCursor: string | null;
      hasMore: boolean;
    };
    expect(iPage1.invoices.length).toBe(2);
    expect(iPage1.hasMore).toBe(true);
    expect(typeof iPage1.nextCursor).toBe("string");

    const iPage2Res = await adminInvoicesGet(
      buildRequest(
        `/api/admin/fees/invoices?limit=2&cursor=${encodeURIComponent(iPage1.nextCursor!)}`,
        {
          method: "GET",
          cookie: adminCookie,
        }
      )
    );
    expect(iPage2Res.status).toBe(200);
    const iPage2 = (await iPage2Res.json()) as {
      invoices: Array<{ id: string }>;
    };
    const iPage1Ids = new Set(iPage1.invoices.map((i) => i.id));
    expect(iPage2.invoices.length).toBeGreaterThanOrEqual(1);
    for (const inv of iPage2.invoices) {
      expect(iPage1Ids.has(inv.id)).toBe(false);
    }
  });

  it("skips Turnstile when unconfigured and requires token in production when configured", async () => {
    const prevSecret = process.env.TURNSTILE_SECRET_KEY;
    const prevVercelEnv = process.env.VERCEL_ENV;
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      delete process.env.TURNSTILE_SECRET_KEY;
      const skipped = await verifyTurnstileIfConfigured(null, "1.2.3.4");
      expect(skipped.ok).toBe(true);

      process.env.TURNSTILE_SECRET_KEY = "test-turnstile-secret";
      process.env.VERCEL_ENV = "production";
      Object.assign(process.env, { NODE_ENV: "production" });
      const rejected = await verifyTurnstileIfConfigured("", "1.2.3.4");
      expect(rejected.ok).toBe(false);
    } finally {
      if (prevSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
      else process.env.TURNSTILE_SECRET_KEY = prevSecret;
      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;
      Object.assign(process.env, { NODE_ENV: prevNodeEnv });
    }
  });
});
