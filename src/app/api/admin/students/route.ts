import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES, STUDENT_STATUSES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const classId = url.searchParams.get("classId")?.trim();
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

  const rows = await prisma.student.findMany({
    take: 500,
    where: {
      ...(classId ? { classId } : {}),
      ...(effectiveStatus ? { status: effectiveStatus } : {}),
    },
    orderBy: [{ schoolId: "asc" }],
    include: {
      schoolClass: {
        select: {
          id: true,
          name: true,
          section: true,
          displayName: true,
          academicYear: true,
        },
      },
    },
  });

  const students = rows.map((s) => ({
    ...s,
    idCardUrl: `/api/admin/students/${s.id}/id-card`,
  }));

  return NextResponse.json({ students });
}
