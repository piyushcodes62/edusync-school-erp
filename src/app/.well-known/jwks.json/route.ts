import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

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
    const keys = Array.isArray(parsed.keys) ? parsed.keys : [parsed];
    return NextResponse.json(
      { keys },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, max-age=300",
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
