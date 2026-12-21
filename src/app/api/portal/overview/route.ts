import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { getSchoolTodayIsoDate } from "@/lib/dates";
import { getEnv } from "@/lib/env";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") || undefined;
    const today = getSchoolTodayIsoDate();

    const data = await convexQuery(
      convexInternal.dataPortal.getPortalOverviewData,
      {
        userId: auth.user.id,
        studentId,
        todayDate: today,
      }
    );

    return NextResponse.json({
      schoolName: data.schoolName || getEnv().SCHOOL_NAME,
      student: data.student,
      siblings: data.siblings,
      todayAttendance: data.todayAttendance,
      feesSummary: {
        pendingCount: data.pendingFees.count,
        totalPendingInr: data.pendingFees.totalDueInr,
        invoices: data.pendingFees.invoices,
      },
      upcomingHomework: data.upcomingHomework,
      availableTests: data.publishedTests.map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description,
        durationMinutes: t.durationMinutes,
        passingScorePct: t.passingScorePct,
        maxAttempts: t.maxAttempts,
        questionCount: t._count.questions,
        subject: t.subject,
      })),
      notices: data.notices,
    });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
