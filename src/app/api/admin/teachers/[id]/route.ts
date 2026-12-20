import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import { AUDIT_ACTIONS, ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma, withSqliteRetry } from "@/lib/prisma";
import { e164PhoneSchema, idParamSchema } from "@/lib/validators";

const assignmentInputSchema = z
  .object({
    classId: idParamSchema,
    subjectId: idParamSchema,
    isClassTeacher: z.boolean().optional().default(false),
  })
  .strict();

const updateTeacherSchema = z
  .object({
    isActive: z.boolean().optional(),
    name: z.string().trim().min(1).max(120).optional(),
    phone: e164PhoneSchema.nullable().optional(),
    assignments: z.array(assignmentInputSchema).max(50).optional(),
  })
  .strict()
  .refine(
    (data) => Object.values(data).some((v) => v !== undefined),
    "At least one field is required to update"
  );

const TEACHER_SELECT = {
  id: true,
  email: true,
  name: true,
  phone: true,
  role: true,
  isActive: true,
  mustChangePassword: true,
  lockedUntil: true,
  lastLoginAt: true,
  createdAt: true,
  teacherAssignments: {
    include: {
      schoolClass: {
        select: { id: true, displayName: true, academicYear: true },
      },
      subject: {
        select: { id: true, name: true, code: true },
      },
    },
  },
} as const;

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const rawParams = await context.params;
  const parsedId = idParamSchema.safeParse(rawParams.id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid teacher ID" }, { status: 400 });
  }
  const teacherId = parsedId.data;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = updateTeacherSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid teacher update" },
      { status: 400 }
    );
  }

  const existing = await prisma.user.findUnique({
    where: { id: teacherId },
    select: { id: true, role: true },
  });
  if (!existing || existing.role !== ROLES.TEACHER) {
    return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
  }

  let uniqueAssignments:
    | Array<{ classId: string; subjectId: string; isClassTeacher: boolean }>
    | undefined;

  if (parsed.data.assignments !== undefined) {
    const deduped = new Map<
      string,
      { classId: string; subjectId: string; isClassTeacher: boolean }
    >();
    for (const item of parsed.data.assignments) {
      const key = `${item.classId}:${item.subjectId}`;
      const prev = deduped.get(key);
      deduped.set(key, {
        classId: item.classId,
        subjectId: item.subjectId,
        isClassTeacher:
          Boolean(item.isClassTeacher) || Boolean(prev?.isClassTeacher),
      });
    }
    uniqueAssignments = Array.from(deduped.values());

    if (uniqueAssignments.length > 0) {
      const subjectIds = Array.from(
        new Set(uniqueAssignments.map((a) => a.subjectId))
      );
      const dbSubjects = await prisma.subject.findMany({
        where: { id: { in: subjectIds } },
        select: { id: true, classId: true },
      });
      const subjectMap = new Map(dbSubjects.map((s) => [s.id, s.classId]));

      for (const a of uniqueAssignments) {
        const subjectClassId = subjectMap.get(a.subjectId);
        if (!subjectClassId || subjectClassId !== a.classId) {
          return NextResponse.json(
            { error: "Invalid classId/subjectId assignment pair" },
            { status: 400 }
          );
        }
      }
    }
  }

  const teacher = await withSqliteRetry(() =>
    prisma.$transaction(async (txClient) => {
      if (
        parsed.data.isActive !== undefined ||
        parsed.data.name !== undefined ||
        parsed.data.phone !== undefined
      ) {
        await txClient.user.update({
          where: { id: teacherId },
          data: {
            ...(parsed.data.isActive !== undefined
              ? { isActive: parsed.data.isActive }
              : {}),
            ...(parsed.data.name !== undefined
              ? { name: parsed.data.name }
              : {}),
            ...(parsed.data.phone !== undefined
              ? { phone: parsed.data.phone }
              : {}),
          },
        });
      }

      if (uniqueAssignments !== undefined) {
        await txClient.teacherAssignment.deleteMany({
          where: { teacherId },
        });
        if (uniqueAssignments.length > 0) {
          await txClient.teacherAssignment.createMany({
            data: uniqueAssignments.map((a) => ({
              teacherId,
              classId: a.classId,
              subjectId: a.subjectId,
              isClassTeacher: a.isClassTeacher,
            })),
          });
        }
      }

      return txClient.user.findUniqueOrThrow({
        where: { id: teacherId },
        select: TEACHER_SELECT,
      });
    })
  );

  await recordAuditLog({
    actorUserId: auth.user.id,
    actorRole: auth.user.role,
    action: AUDIT_ACTIONS.TEACHER_UPDATED,
    targetEntity: "User",
    targetId: teacherId,
    details: {
      isActive: parsed.data.isActive,
      assignmentCount:
        uniqueAssignments !== undefined ? uniqueAssignments.length : undefined,
    },
    req,
  });

  return NextResponse.json({ teacher });
}
