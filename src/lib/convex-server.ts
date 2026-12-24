import fs from "node:fs";
import path from "node:path";
import { SignJWT, importPKCS8 } from "jose";
import { ConvexHttpClient } from "convex/browser";
import type { FunctionReference } from "convex/server";
import type { Role } from "@/lib/constants";
export { internal as convexInternal } from "../../convex/_generated/api";

let localEnvLoaded = false;

export function ensureConvexEnvLoaded(): void {
  if (localEnvLoaded) return;
  localEnvLoaded = true;
  if (process.env.NEXT_PUBLIC_CONVEX_URL && process.env.CONVEX_DEPLOY_KEY) {
    return;
  }
  for (const filename of [".env.local", ".env"]) {
    const filePath = path.resolve(process.cwd(), filename);
    if (!fs.existsSync(filePath)) continue;
    try {
      const content = fs.readFileSync(filePath, "utf8");
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const eqIdx = line.indexOf("=");
        if (eqIdx === -1) continue;
        const k = line.slice(0, eqIdx).trim();
        let v = line.slice(eqIdx + 1).trim();
        if (
          (v.startsWith('"') && v.endsWith('"')) ||
          (v.startsWith("'") && v.endsWith("'"))
        ) {
          v = v.slice(1, -1);
        }
        if (process.env[k] === undefined || process.env[k] === "") {
          process.env[k] = v;
        }
      }
    } catch {
      // Ignore file system errors on edge/serverless bundles
    }
  }
}

export function hasConvexConfig(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_CONVEX_URL?.trim() &&
      process.env.CONVEX_DEPLOY_KEY?.trim()
  );
}

let cachedAdminClient: {
  url: string;
  deployKey: string;
  client: ConvexHttpClient;
} | null = null;

export function createConvexAdminClient(): ConvexHttpClient {
  ensureConvexEnvLoaded();
  const url = process.env.NEXT_PUBLIC_CONVEX_URL?.trim();
  const deployKey = process.env.CONVEX_DEPLOY_KEY?.trim();
  if (!url || !deployKey) {
    throw new Error(
      "NEXT_PUBLIC_CONVEX_URL and CONVEX_DEPLOY_KEY must be configured"
    );
  }
  if (
    cachedAdminClient &&
    cachedAdminClient.url === url &&
    cachedAdminClient.deployKey === deployKey
  ) {
    return cachedAdminClient.client;
  }
  const client = new ConvexHttpClient(url);
  (client as unknown as { setAdminAuth: (token: string) => void }).setAdminAuth(
    deployKey
  );
  cachedAdminClient = { url, deployKey, client };
  return client;
}

export async function convexQuery<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Ref extends FunctionReference<"query", any, any, any>
>(
  fnRef: Ref,
  args: Ref["_args"]
): Promise<Ref["_returnType"]> {
  const client = createConvexAdminClient();
  return (client as unknown as {
    query: (ref: unknown, a: unknown) => Promise<Ref["_returnType"]>;
  }).query(fnRef, args);
}

export async function convexMutation<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Ref extends FunctionReference<"mutation", any, any, any>
>(
  fnRef: Ref,
  args: Ref["_args"]
): Promise<Ref["_returnType"]> {
  const client = createConvexAdminClient();
  return (client as unknown as {
    mutation: (ref: unknown, a: unknown) => Promise<Ref["_returnType"]>;
  }).mutation(fnRef, args);
}

export interface MappedConvexError {
  status: number;
  message: string;
  code?: string;
}

export function mapConvexError(err: unknown): MappedConvexError {
  const data = (err as { data?: unknown })?.data;
  if (data && typeof data === "object") {
    const code = String((data as { code?: unknown }).code ?? "");
    const message = String(
      (data as { message?: unknown }).message ?? "Request failed"
    );
    const status =
      code === "BAD_REQUEST"
        ? 400
        : code === "UNAUTHORIZED"
        ? 401
        : code === "FORBIDDEN"
        ? 403
        : code === "NOT_FOUND"
        ? 404
        : code === "CONFLICT"
        ? 409
        : 500;
    return { status, message, code };
  }
  const msg = err instanceof Error ? err.message : "Operation failed";
  return { status: 500, message: msg };
}

/**
 * Mints a short-lived RS256 token for authenticated browser ConvexProviderWithAuth
 * real-time subscriptions when CONVEX_JWT_PRIVATE_KEY (PKCS8) is configured.
 *
 * Security invariants:
 * - Private signing key stays strictly server-side (never exported or logged).
 * - Matches convex/auth.config.ts issuer, audience ("skolora-convex"), and RS256 alg.
 */
export async function mintConvexClientJwt(input: {
  userId: string;
  email: string;
  role: Role;
  sessionJti?: string;
}): Promise<string | null> {
  ensureConvexEnvLoaded();
  const pem = process.env.CONVEX_JWT_PRIVATE_KEY?.trim();
  if (!pem) return null;

  const issuer =
    process.env.CONVEX_JWT_ISSUER?.trim() ||
    process.env.APP_URL?.trim() ||
    "https://skolora-portal.vercel.app";
  const kid = process.env.CONVEX_JWT_KEY_ID?.trim() || "skolora-rs256-1";
  const privateKey = await importPKCS8(pem.replace(/\\n/g, "\n"), "RS256");

  const payload: Record<string, unknown> = {
    email: input.email,
    role: input.role,
    aud: "skolora-convex",
  };

  const builder = new SignJWT(payload)
    .setProtectedHeader({ alg: "RS256", typ: "JWT", kid })
    .setIssuer(issuer.replace(/\/+$/, ""))
    .setSubject(input.userId)
    .setIssuedAt()
    .setExpirationTime("15m");

  if (input.sessionJti) {
    builder.setJti(input.sessionJti);
  }

  return builder.sign(privateKey);
}

export function hasConvexJwtSigningConfig(): boolean {
  ensureConvexEnvLoaded();
  return Boolean(process.env.CONVEX_JWT_PRIVATE_KEY?.trim());
}
