import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { generateTempPassword, hashPassword, requireAuth } from "@/lib/auth";
import { AUDIT_ACTIONS, ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma, withSqliteRetry } from "@/lib/prisma";
import { adminMutationLimiter, rateLimitResponse } from "@/lib/rate-limit";
import {
  e164PhoneSchema,
  emailSchema,
  idParamSchema,
  passwordSchema,
} from "@/lib/validators";

const assignmentInputSchema = z
  .object({
    classId: idParamSchema,
    subjectId: idParamSchema,
    isClassTeacher: z.boolean().optional().default(false),
  })
  .strict();

const createTeacherSchema = z
  .object({
    name: z.string().trim().min(1, "Teacher name is required").max(120),
    email: emailSchema,
    phone: e164PhoneSchema.optional().nullable(),
    password: passwordSchema.optional(),
    assignments: z.array(assignmentInputSchema).max(50).optional().default([]),
  })
  .strict();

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

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-teacher:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

  const teachers = await prisma.user.findMany({
    where: { role: ROLES.TEACHER },
    orderBy: { createdAt: "desc" },
    select: TEACHER_SELECT,
  });

  return NextResponse.json({ teachers });
}

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-teacher:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createTeacherSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid teacher payload" },
      { status: 400 }
    );
  }

  const { name, email, phone, password, assignments } = parsed.data;

  const existingUser = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existingUser) {
    return NextResponse.json(
      { error: "An account with this email already exists" },
      { status: 409 }
    );
  }

  // Deduplicate and validate assignments against DB subjects
  const dedupedAssignments = new Map<
    string,
    { classId: string; subjectId: string; isClassTeacher: boolean }
  >();
  for (const item of assignments) {
    const key = `${item.classId}:${item.subjectId}`;
    const prev = dedupedAssignments.get(key);
    dedupedAssignments.set(key, {
      classId: item.classId,
      subjectId: item.subjectId,
      isClassTeacher: Boolean(item.isClassTeacher) || Boolean(prev?.isClassTeacher),
    });
  }

  const uniqueAssignments = Array.from(dedupedAssignments.values());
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

  const rawPassword = password ?? generateTempPassword(12);
  const passwordHash = await hashPassword(rawPassword);

  const teacher = await withSqliteRetry(() =>
    prisma.$transaction(async (txClient) => {
      const created = await txClient.user.create({
        data: {
          email,
          name,
          phone: phone ?? null,
          passwordHash,
          role: ROLES.TEACHER,
          isActive: true,
          mustChangePassword: true,
        },
      });

      if (uniqueAssignments.length > 0) {
        await txClient.teacherAssignment.createMany({
          data: uniqueAssignments.map((a) => ({
            teacherId: created.id,
            classId: a.classId,
            subjectId: a.subjectId,
            isClassTeacher: a.isClassTeacher,
          })),
        });
      }

      return txClient.user.findUniqueOrThrow({
        where: { id: created.id },
        select: TEACHER_SELECT,
      });
    })
  );

  await recordAuditLog({
    actorUserId: auth.user.id,
    actorRole: auth.user.role,
    action: AUDIT_ACTIONS.TEACHER_CREATED,
    targetEntity: "User",
    targetId: teacher.id,
    details: {
      email: teacher.email,
      name: teacher.name,
      assignmentCount: uniqueAssignments.length,
    },
    req,
  });

  return NextResponse.json(
    {
      teacher,
      tempPassword: password ? undefined : rawPassword,
    },
    { status: 201 }
  );
}
