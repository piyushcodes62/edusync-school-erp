import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { exportJWK, jwtVerify, createLocalJWKSet } from "jose";
import { describe, expect, it } from "vitest";
import { getEnv } from "../src/lib/env";
import {
  hasConvexJwtSigningConfig,
  mintConvexClientJwt,
} from "../src/lib/convex-server";
import { GET as jwksGet } from "../src/app/.well-known/jwks.json/route";
import { GET as convexTokenGet } from "../src/app/api/auth/convex-token/route";
import {
  analyzeBackupIntegrity,
  validateBackupPayload,
} from "../scripts/migrate-prisma-to-convex";

describe("EduSync Convex Security Remediation Suite", () => {
  it("starts and validates getEnv() without obsolete DATABASE_URL", () => {
    const prevDbUrl = process.env.DATABASE_URL;
    const prevSession = process.env.SESSION_SECRET;
    const prevCron = process.env.CRON_SECRET;
    try {
      delete process.env.DATABASE_URL;
      process.env.SESSION_SECRET = "test-session-secret-with-at-least-32-characters-ok";
      process.env.CRON_SECRET = "test-cron-secret-with-at-least-32-characters-ok";
      const parsed = getEnv();
      expect("DATABASE_URL" in parsed).toBe(false);
      expect(parsed.SESSION_SECRET.length).toBeGreaterThanOrEqual(32);
    } finally {
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      else delete process.env.DATABASE_URL;
      if (prevSession !== undefined) process.env.SESSION_SECRET = prevSession;
      else delete process.env.SESSION_SECRET;
      if (prevCron !== undefined) process.env.CRON_SECRET = prevCron;
      else delete process.env.CRON_SECRET;
    }
  });

  it("rejects unauthenticated GET /api/auth/convex-token with 401", async () => {
    const req = new Request("http://localhost:3000/api/auth/convex-token", {
      method: "GET",
    });
    const res = await convexTokenGet(req);
    expect(res.status).toBe(401);
  });

  it("mints RS256 Convex JWT verifiable via /.well-known/jwks.json and rejects private JWK exposure", async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
    });
    const privatePem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const publicJwk = await exportJWK(publicKey);
    publicJwk.kid = "test-kid-1";
    publicJwk.use = "sig";
    publicJwk.alg = "RS256";

    const privateJwk = await exportJWK(privateKey);
    privateJwk.kid = "leaked-kid";

    const prevPriv = process.env.CONVEX_JWT_PRIVATE_KEY;
    const prevPub = process.env.CONVEX_JWT_PUBLIC_JWK;
    const prevIss = process.env.CONVEX_JWT_ISSUER;
    const prevKid = process.env.CONVEX_JWT_KEY_ID;
    try {
      process.env.CONVEX_JWT_PRIVATE_KEY = privatePem;
      process.env.CONVEX_JWT_ISSUER = "https://edusync.test.local";
      process.env.CONVEX_JWT_KEY_ID = "test-kid-1";

      expect(hasConvexJwtSigningConfig()).toBe(true);

      const token = await mintConvexClientJwt({
        userId: "usr_test_admin",
        email: "admin@school.test",
        role: "ADMIN",
        sessionJti: "jti-123",
      });
      expect(token).toBeTruthy();

      // 1. Public JWK is served cleanly and verifies the RS256 JWT
      process.env.CONVEX_JWT_PUBLIC_JWK = JSON.stringify(publicJwk);
      const jwksRes = await jwksGet();
      expect(jwksRes.status).toBe(200);
      const jwksJson = (await jwksRes.json()) as { keys: Array<Record<string, unknown>> };
      expect(jwksJson.keys.length).toBe(1);
      expect("d" in jwksJson.keys[0]!).toBe(false);

      const jwks = createLocalJWKSet({ keys: jwksJson.keys as never });
      const { payload } = await jwtVerify(token!, jwks, {
        issuer: "https://edusync.test.local",
        audience: "edusync-convex",
        algorithms: ["RS256"],
      });
      expect(payload.sub).toBe("usr_test_admin");
      expect(payload.role).toBe("ADMIN");
      expect(payload.jti).toBe("jti-123");

      // 2. Wrong audience / issuer must fail verification
      await expect(
        jwtVerify(token!, jwks, {
          issuer: "https://attacker.example",
          audience: "edusync-convex",
        })
      ).rejects.toThrow();
      await expect(
        jwtVerify(token!, jwks, {
          issuer: "https://edusync.test.local",
          audience: "wrong-aud",
        })
      ).rejects.toThrow();

      // 3. Private JWK accidentally placed in CONVEX_JWT_PUBLIC_JWK must be refused
      process.env.CONVEX_JWT_PUBLIC_JWK = JSON.stringify(privateJwk);
      const leakedRes = await jwksGet();
      const leakedJson = (await leakedRes.json()) as { keys: unknown[] };
      expect(leakedJson.keys.length).toBe(0);
    } finally {
      if (prevPriv !== undefined) process.env.CONVEX_JWT_PRIVATE_KEY = prevPriv;
      else delete process.env.CONVEX_JWT_PRIVATE_KEY;
      if (prevPub !== undefined) process.env.CONVEX_JWT_PUBLIC_JWK = prevPub;
      else delete process.env.CONVEX_JWT_PUBLIC_JWK;
      if (prevIss !== undefined) process.env.CONVEX_JWT_ISSUER = prevIss;
      else delete process.env.CONVEX_JWT_ISSUER;
      if (prevKid !== undefined) process.env.CONVEX_JWT_KEY_ID = prevKid;
      else delete process.env.CONVEX_JWT_KEY_ID;
    }
  });

  it("analyzes real backup integrity, detects orphans/duplicates/bad timestamps, and reconciles financial totals", async () => {
    const backupDir = path.resolve(process.cwd(), "storage", "backups");
    const files = await fs.readdir(backupDir);
    const jsonBackups = files.filter((f) => f.endsWith(".json")).sort();
    expect(jsonBackups.length).toBeGreaterThanOrEqual(1);

    const raw = await fs.readFile(
      path.join(backupDir, jsonBackups[jsonBackups.length - 1]!),
      "utf8"
    );
    const validated = await validateBackupPayload(raw);
    const report = analyzeBackupIntegrity(validated.data);
    expect(report.valid).toBe(true);
    expect(report.errors).toEqual([]);
    expect(typeof report.financialTotals.totalInvoicesInr).toBe("number");

    const bad = analyzeBackupIntegrity({
      users: [
        { id: "u1", email: "a@school.test", createdAt: "not-a-date" },
        { id: "u2", email: "a@school.test" },
      ],
      students: [{ id: "s1", schoolId: "SCH-1", classId: "missing", parentUserId: "missing" }],
      feeInvoices: [{ id: "inv1", invoiceRef: "INV-1", studentId: "missing", totalAmountInr: 1000, status: "PAID" }],
      paymentTransactions: [{ id: "p1", feeInvoiceId: "missing", amountInr: 1000, status: "VERIFIED" }],
    });
    expect(bad.valid).toBe(false);
    expect(bad.duplicates.userEmails).toBe(1);
    expect(bad.orphans.studentsMissingClass).toBe(1);
    expect(bad.orphans.studentsMissingParent).toBe(1);
    expect(bad.orphans.invoicesMissingStudent).toBe(1);
    expect(bad.orphans.paymentsMissingTarget).toBe(1);
    expect(bad.invalidTimestamps).toBe(1);
  });
});
