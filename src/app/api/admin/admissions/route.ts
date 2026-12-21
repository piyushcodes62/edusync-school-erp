import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ADMISSION_STATUSES, ROLES } from "@/lib/constants";
import { convexInternal, convexQuery } from "@/lib/convex-server";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const statusParam = url.searchParams.get("status")?.trim();

  if (
    statusParam &&
    !Object.values(ADMISSION_STATUSES).includes(
      statusParam as (typeof ADMISSION_STATUSES)[keyof typeof ADMISSION_STATUSES]
    )
  ) {
    return NextResponse.json(
      { error: "Invalid admission status filter" },
      { status: 400 }
    );
  }

  const admissions = await convexQuery(
    convexInternal.dataAdmissionsPayments.listAdminAdmissions,
    {
      status: statusParam || undefined,
      limit: 100,
    }
  );

  return NextResponse.json({ applications: admissions, admissions });
}
