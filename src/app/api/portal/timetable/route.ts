import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") || undefined;
    const student = await getOwnedStudentOrThrow(auth.user, studentId);

    const entries = await prisma.timetableEntry.findMany({
      where: { classId: student.classId },
      include: {
        subject: { select: { id: true, name: true, code: true } },
        teacher: { select: { id: true, name: true } },
      },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
    });

    return NextResponse.json({
      student: {
        id: student.id,
        schoolId: student.schoolId,
        name: student.name,
        classDisplayName: student.schoolClass.displayName,
      },
      entries,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/portal/timetable error:", err);
    return NextResponse.json(
      { error: "Failed to load timetable" },
      { status: 500 }
    );
  }
}
