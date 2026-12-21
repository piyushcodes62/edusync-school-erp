import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES, STUDENT_STATUSES } from "@/lib/constants";
import { convexInternal, convexQuery } from "@/lib/convex-server";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const classId = url.searchParams.get("classId")?.trim() || undefined;
  const statusParam = url.searchParams.get("status")?.trim();

  if (
    statusParam &&
    statusParam !== "ALL" &&
    statusParam !== STUDENT_STATUSES.ACTIVE &&
    statusParam !== STUDENT_STATUSES.INACTIVE
  ) {
    return NextResponse.json(
      { error: "Invalid student status filter" },
      { status: 400 }
    );
  }

  const effectiveStatus =
    statusParam === "ALL"
      ? undefined
      : statusParam ?? STUDENT_STATUSES.ACTIVE;

  const students = await convexQuery(
    convexInternal.dataAdmin.listAdminStudents,
    {
      classId,
      status: effectiveStatus,
    }
  );

  return NextResponse.json({ students });
}
