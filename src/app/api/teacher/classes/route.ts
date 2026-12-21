import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { convexInternal, convexQuery } from "@/lib/convex-server";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const data = await convexQuery(
      convexInternal.dataTeacher.getTeacherClassesAndTerms,
      { teacherId: auth.user.id }
    );
    return NextResponse.json(data);
  } catch (err) {
    console.error("GET /api/teacher/classes error:", err);
    return NextResponse.json(
      { error: "Failed to load teacher classes" },
      { status: 500 }
    );
  }
}
