import { NextResponse } from "next/server";
import { getSessionPayloadFromRequest, requireAuth } from "@/lib/auth";
import {
  hasConvexJwtSigningConfig,
  mintConvexClientJwt,
} from "@/lib/convex-server";
import {
  getClientIp,
  publicReadLimiter,
  rateLimitResponse,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Issues a short-lived RS256 JWT for authenticated browser ConvexProviderWithAuth
 * real-time subscriptions using the server-verified HttpOnly session cookie.
 */
export async function GET(req: Request) {
  const limit = await publicReadLimiter.check(`convex_token:${getClientIp(req)}`);
  if (!limit.allowed) {
    return rateLimitResponse(limit);
  }

  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  if (!hasConvexJwtSigningConfig()) {
    return NextResponse.json(
      {
        token: null,
        configured: false,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  }

  try {
    const payload = await getSessionPayloadFromRequest(req);
    const token = await mintConvexClientJwt({
      userId: auth.user.id,
      email: auth.user.email,
      role: auth.user.role,
      sessionJti: payload?.jti,
    });

    if (!token) {
      return NextResponse.json(
        { token: null, configured: false },
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
        }
      );
    }

    return NextResponse.json(
      {
        token,
        configured: true,
        expiresInSeconds: 900,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  } catch (err) {
    console.error(
      "GET /api/auth/convex-token error:",
      err instanceof Error ? err.message : "signing failure"
    );
    return NextResponse.json(
      { error: "Unable to mint authentication token" },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  }
}
