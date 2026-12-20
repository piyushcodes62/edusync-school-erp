import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { resetAuthRevocationStores } from "@/lib/auth";
import { ADMISSION_ACCESS_COOKIE_NAME } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { resetRateLimiter } from "@/lib/rate-limit";

let ipCounter = 10;

export function nextTestIp(): string {
  ipCounter += 1;
  const a = 10 + Math.floor(ipCounter / 65025);
  const b = Math.floor((ipCounter % 65025) / 255);
  const c = ipCounter % 255;
  return `10.${a}.${b}.${c}`;
}

export function buildRequest(
  path: string,
  options?: {
    method?: string;
    body?: unknown;
    rawBody?: string;
    headers?: Record<string, string>;
    cookie?: string;
    ip?: string;
    origin?: string | null;
  }
): Request {
  const method = options?.method ?? "GET";
  const url = path.startsWith("http") ? path : `http://localhost:3000${path}`;
  const headers = new Headers(options?.headers ?? {});

  if (!headers.has("host")) {
    headers.set("host", "localhost:3000");
  }
  if (!headers.has("x-forwarded-for")) {
    headers.set("x-forwarded-for", options?.ip ?? nextTestIp());
  }
  if (options?.origin !== undefined) {
    if (options.origin === null) {
      headers.delete("origin");
    } else {
      headers.set("origin", options.origin);
    }
  } else if (["POST", "PUT", "PATCH", "DELETE"].includes(method.toUpperCase())) {
    if (!headers.has("origin")) {
      headers.set("origin", "http://localhost:3000");
    }
  }

  if (options?.cookie) {
    headers.set("cookie", options.cookie);
  }

  let body: BodyInit | undefined;
  if (options?.rawBody !== undefined) {
    if (!headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    body = options.rawBody;
  } else if (options?.body !== undefined) {
    if (options.body instanceof FormData) {
      body = options.body;
    } else {
      if (!headers.has("content-type")) {
        headers.set("content-type", "application/json");
      }
      body = JSON.stringify(options.body);
    }
  }

  return new Request(url, {
    method,
    headers,
    body,
  });
}

export function extractSessionCookie(res: Response | NextResponse): string {
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) {
    throw new Error("Expected set-cookie header on login response");
  }
  const match = setCookie.match(/edusync_session=([^;]+)/);
  if (!match) {
    throw new Error(`edusync_session cookie missing in: ${setCookie}`);
  }
  return `edusync_session=${match[1]}`;
}

export function extractAdmissionCookie(res: Response | NextResponse): string {
  const setCookie = res.headers.get("set-cookie") ?? "";
  const match = setCookie.match(
    new RegExp(`${ADMISSION_ACCESS_COOKIE_NAME}=([^;]+)`)
  );
  if (!match) {
    throw new Error(
      `${ADMISSION_ACCESS_COOKIE_NAME} cookie missing in: ${setCookie}`
    );
  }
  return `${ADMISSION_ACCESS_COOKIE_NAME}=${match[1]}`;
}

export async function loginAs(
  identifier: string,
  password: string
): Promise<{ cookie: string; body: Record<string, unknown> }> {
  resetRateLimiter();
  const req = buildRequest("/api/auth/login", {
    method: "POST",
    body: { identifier, password },
  });
  const res = await loginPost(req);
  const json = (await res.json()) as Record<string, unknown>;
  if (res.status !== 200) {
    throw new Error(
      `Login failed for ${identifier} (${res.status}): ${JSON.stringify(json)}`
    );
  }
  return {
    cookie: extractSessionCookie(res),
    body: json,
  };
}

export function createValidPdfBytes(text = "EduSync PDF"): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(`%PDF-1.4\n% ${text}\n%%EOF\n`);
}

export function createValidPngBytes(): Uint8Array<ArrayBuffer> {
  return Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    0x49, 0x48, 0x44, 0x52,
  ]);
}

export function createValidJpegBytes(): Uint8Array<ArrayBuffer> {
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
}

export function signRazorpayPayload(rawBody: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

export function signCashfreePayload(
  rawBody: string,
  timestamp: string,
  secret: string
): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}${rawBody}`, "utf8")
    .digest("base64");
}

export async function resetSeedBaselineState(): Promise<void> {
  resetAuthRevocationStores();
  await prisma.schoolSettings.updateMany({
    where: { id: "default" },
    data: { requireDobForResults: true },
  });
  await prisma.user.updateMany({
    where: {
      email: {
        in: [
          "admin@edusync.school",
          "anita.sharma@edusync.school",
          "rahul.verma@edusync.school",
          "parent.aarav@edusync.school",
          "parent.diya@edusync.school",
          "parent.kabir@edusync.school",
        ],
      },
    },
    data: {
      failedLoginAttempts: 0,
      lockedUntil: null,
      isActive: true,
      mustChangePassword: false,
    },
  });
}
