import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES, STUDENT_STATUSES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request) {
  const auth = await requireAuth(req, undefined, {
    allowPasswordChangeRequired: true,
  });
  if (!auth.ok) return auth.response;

  const { user } = auth;
  let student = null;

  if (user.role === ROLES.PARENT_STUDENT) {
    const owned = await prisma.student.findMany({
      where: { parentUserId: user.id },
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
      orderBy: { createdAt: "asc" },
    });

    const primary =
      owned.find((s) => s.status === STUDENT_STATUSES.ACTIVE) ?? owned[0] ?? null;

    if (primary) {
      student = {
        id: primary.id,
        schoolId: primary.schoolId,
        name: primary.name,
        dob: primary.dob,
        gender: primary.gender,
        classId: primary.classId,
        status: primary.status,
        schoolClass: primary.schoolClass,
      };
    }
  }

  return NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      phone: user.phone,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    },
    student,
  });
}
