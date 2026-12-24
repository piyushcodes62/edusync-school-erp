import { NextResponse } from "next/server";
import { convexInternal, convexQuery, hasConvexConfig } from "@/lib/convex-server";
import { upstashGet } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Non-sensitive health endpoint checking Convex & Upstash Redis reachability.
 * Never leaks secrets, URLs, or internal stack traces.
 */
export async function GET() {
  const checks: {
    convex: "ok" | "unconfigured" | "error";
    redis: "ok" | "unconfigured" | "degraded";
  } = {
    convex: "unconfigured",
    redis: "unconfigured",
  };

  if (hasConvexConfig()) {
    try {
      await convexQuery(convexInternal.dataCore.getPublicContextData, {});
      checks.convex = "ok";
    } catch {
      checks.convex = "error";
    }
  }

  const hasRedisEnv = Boolean(
    (process.env.UPSTASH_REDIS_REST_URL?.trim() ||
      process.env.KV_REST_API_URL?.trim()) &&
      (process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
        process.env.KV_REST_API_TOKEN?.trim())
  );
  if (hasRedisEnv) {
    try {
      await upstashGet("health:ping");
      checks.redis = "ok";
    } catch {
      checks.redis = "degraded";
    }
  }

  const healthy = checks.convex === "ok";
  return NextResponse.json(
    {
      status: healthy ? "ok" : "degraded",
      checks,
      timestamp: new Date().toISOString(),
    },
    {
      status: healthy ? 200 : 503,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    }
  );
}
