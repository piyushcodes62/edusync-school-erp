import { SignJWT, importPKCS8 } from "jose";
import { ConvexHttpClient } from "convex/browser";
import type { Role } from "@/lib/constants";

export function hasConvexConfig(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_CONVEX_URL?.trim() &&
      process.env.CONVEX_DEPLOY_KEY?.trim()
  );
}

export function createConvexAdminClient(): ConvexHttpClient {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL?.trim();
  const deployKey = process.env.CONVEX_DEPLOY_KEY?.trim();
  if (!url || !deployKey) {
    throw new Error(
      "NEXT_PUBLIC_CONVEX_URL and CONVEX_DEPLOY_KEY must be configured"
    );
  }
  const client = new ConvexHttpClient(url);
  (client as unknown as { setAdminAuth: (token: string) => void }).setAdminAuth(
    deployKey
  );
  return client;
}

/**
 * Mints a short-lived RS256 token for browser ConvexProvider real-time subscriptions
 * when CONVEX_JWT_PRIVATE_KEY (PKCS8) is configured.
 */
export async function mintConvexClientJwt(input: {
  userId: string;
  email: string;
  role: Role;
}): Promise<string | null> {
  const pem = process.env.CONVEX_JWT_PRIVATE_KEY?.trim();
  if (!pem) return null;

  const issuer =
    process.env.CONVEX_JWT_ISSUER?.trim() ||
    process.env.APP_URL?.trim() ||
    "https://edusync-academy-portal.vercel.app";
  const kid = process.env.CONVEX_JWT_KEY_ID?.trim() || "edusync-rs256-1";
  const privateKey = await importPKCS8(pem.replace(/\\n/g, "\n"), "RS256");

  return new SignJWT({
    email: input.email,
    role: input.role,
    aud: "edusync-convex",
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT", kid })
    .setIssuer(issuer)
    .setSubject(input.userId)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(privateKey);
}
