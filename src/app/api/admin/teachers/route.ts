import { NextResponse } from "next/server";
import { z } from "zod";
import { generateTempPassword, hashPassword, requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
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

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-teacher:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

  const teachers = await convexQuery(
    convexInternal.dataAdmin.listAdminTeachers,
    {}
  );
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

  const rawPassword = password ?? generateTempPassword(12);
  const passwordHash = await hashPassword(rawPassword);

  try {
    const teacher = await convexMutation(
      convexInternal.dataAdmin.createAdminTeacher,
      {
        actorUserId: auth.user.id,
        name,
        email,
        phone: phone ?? undefined,
        passwordHash,
        assignments: Array.from(dedupedAssignments.values()),
      }
    );

    return NextResponse.json(
      {
        teacher,
        tempPassword: password ? undefined : rawPassword,
      },
      { status: 201 }
    );
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
