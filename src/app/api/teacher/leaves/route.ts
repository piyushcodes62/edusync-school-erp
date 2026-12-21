import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { convexInternal, convexQuery } from "@/lib/convex-server";
import {
  assertTeacherClassAccess,
  authorizationErrorResponse,
  isAuthorizationError,
} from "@/lib/rbac";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const classId = url.searchParams.get("classId")?.trim() || undefined;
    const status = url.searchParams.get("status")?.trim() || undefined;

    let resolvedClassId: string | undefined;
    if (classId) {
      const access = await assertTeacherClassAccess(auth.user.id, classId);
      resolvedClassId = access.classId ?? undefined;
    }

    const leaves = await convexQuery(
      convexInternal.dataTeacher.listTeacherLeaves,
      {
        teacherId: auth.user.id,
        status,
      }
    );
    const filtered = resolvedClassId
      ? leaves.filter((l) => l.classId === resolvedClassId)
      : leaves;
    return NextResponse.json({ leaves: filtered });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/teacher/leaves error:", err);
    return NextResponse.json(
      { error: "Failed to load leave applications" },
      { status: 500 }
    );
  }
}
