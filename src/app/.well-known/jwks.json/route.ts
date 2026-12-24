import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const PRIVATE_JWK_FIELDS = new Set(["d", "p", "q", "dp", "dq", "qi", "oth", "k"]);

function toPublicRsaJwk(candidate: unknown): Record<string, unknown> | null {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return null;
  }
  const obj = candidate as Record<string, unknown>;
  if (obj.kty !== "RSA" || typeof obj.n !== "string" || typeof obj.e !== "string") {
    return null;
  }

  // Strictly refuse/strip any private key parameters so private keys can never leak.
  const sanitized: Record<string, unknown> = {
    kty: "RSA",
    n: obj.n,
    e: obj.e,
    use: typeof obj.use === "string" ? obj.use : "sig",
    alg: "RS256",
  };
  if (typeof obj.kid === "string" && obj.kid.trim()) {
    sanitized.kid = obj.kid.trim();
  }
  for (const field of PRIVATE_JWK_FIELDS) {
    if (field in obj) {
      // Never copy private parameters; refuse keys accidentally configured as private JWK
      return null;
    }
  }
  return sanitized;
}

export async function GET() {
  const rawPublicJwk = process.env.CONVEX_JWT_PUBLIC_JWK?.trim();
  if (!rawPublicJwk) {
    return NextResponse.json(
      { keys: [] },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  }

  try {
    const parsed = JSON.parse(rawPublicJwk) as Record<string, unknown>;
    const rawKeys = Array.isArray(parsed.keys) ? parsed.keys : [parsed];
    const keys = rawKeys
      .map(toPublicRsaJwk)
      .filter((k): k is Record<string, unknown> => k !== null);

    return NextResponse.json(
      { keys },
      {
        status: 200,
        headers: {
          "Cache-Control": keys.length > 0 ? "public, max-age=300" : "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  } catch {
    return NextResponse.json(
      { keys: [] },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  }
}
