import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { LEAVE_STATUSES, ROLES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import {
  assertTeacherClassAccess,
  authorizationErrorResponse,
  isAuthorizationError,
} from "@/lib/rbac";
import { idParamSchema } from "@/lib/validators";

const leavesQuerySchema = z
  .object({
    classId: idParamSchema.optional(),
    status: z
      .enum([
        LEAVE_STATUSES.PENDING,
        LEAVE_STATUSES.APPROVED,
        LEAVE_STATUSES.REJECTED,
      ])
      .optional(),
  })
  .strict();

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const parsed = leavesQuerySchema.safeParse({
      classId: url.searchParams.get("classId") || undefined,
      status: url.searchParams.get("status") || undefined,
    });
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid query parameters" },
        { status: 400 }
      );
    }

    const { classId, status } = parsed.data;
    if (classId) {
      await assertTeacherClassAccess(auth.user.id, classId);
    }

    const assignments = await prisma.teacherAssignment.findMany({
      where: {
        teacherId: auth.user.id,
        ...(classId ? { classId } : {}),
      },
      select: { classId: true },
    });

    const assignedClassIds = Array.from(
      new Set(assignments.map((a) => a.classId))
    );

    if (assignedClassIds.length === 0) {
      return NextResponse.json({ leaves: [] });
    }

    const leaves = await prisma.leaveApplication.findMany({
      where: {
        classId: { in: assignedClassIds },
        ...(status ? { status } : {}),
      },
      include: {
        student: {
          select: {
            id: true,
            schoolId: true,
            name: true,
            parentName: true,
            parentWhatsapp: true,
          },
        },
        schoolClass: {
          select: { id: true, displayName: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ leaves });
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
