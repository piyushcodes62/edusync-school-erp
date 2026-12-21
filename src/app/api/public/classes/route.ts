import { NextResponse } from "next/server";
import { convexInternal, convexQuery } from "@/lib/convex-server";
import { getEnv } from "@/lib/env";
import {
  getClientIp,
  publicReadLimiter,
  rateLimitResponse,
} from "@/lib/rate-limit";

export async function GET(req: Request) {
  const limit = await publicReadLimiter.check(getClientIp(req));
  if (!limit.allowed) {
    return rateLimitResponse(limit);
  }

  const env = getEnv();
  const [ctxData, classes] = await Promise.all([
    convexQuery(convexInternal.dataCore.getPublicContextData, {}),
    convexQuery(convexInternal.dataCore.getPublicClassesList, {}),
  ]);

  return NextResponse.json({
    schoolName: ctxData.settings?.schoolName ?? env.SCHOOL_NAME,
    requireDobForResults: true,
    classes,
  });
}
