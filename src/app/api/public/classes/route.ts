import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";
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
  const [settings, classes] = await Promise.all([
    prisma.schoolSettings.findUnique({ where: { id: "default" } }),
    prisma.schoolClass.findMany({
      orderBy: [{ name: "asc" }, { section: "asc" }],
      select: {
        id: true,
        name: true,
        section: true,
        displayName: true,
        academicYear: true,
        admissionFeeInr: true,
        monthlyFeeInr: true,
      },
    }),
  ]);

  return NextResponse.json({
    schoolName: settings?.schoolName ?? env.SCHOOL_NAME,
    requireDobForResults: true,
    classes,
  });
}
