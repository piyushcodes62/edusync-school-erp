import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";

export async function GET() {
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
    requireDobForResults: settings?.requireDobForResults ?? false,
    classes,
  });
}
