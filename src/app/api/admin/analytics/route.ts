import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { convexInternal, convexQuery } from "@/lib/convex-server";
import { getSchoolBillingMonth, getSchoolTodayIsoDate } from "@/lib/dates";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const today = getSchoolTodayIsoDate();
  const currentMonth = getSchoolBillingMonth();

  const analytics = await convexQuery(
    convexInternal.dataAdmin.getAnalyticsDashboard,
    {
      todayDate: today,
      billingMonth: currentMonth,
    }
  );

  return NextResponse.json(analytics);
}
