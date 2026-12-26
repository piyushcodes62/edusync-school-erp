import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth, revokeAllUserSessions } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { normalizePhoneToE164 } from "@/lib/csv";
import { adminMutationLimiter, rateLimitResponse } from "@/lib/rate-limit";
import { emailSchema, idParamSchema } from "@/lib/validators";

const assignmentInputSchema = z
  .object({
    classId: idParamSchema,
    subjectId: idParamSchema,
    isClassTeacher: z.boolean().optional().default(false),
  })
  .strict();

const optionalPhoneSchema = z
  .string()
  .trim()
  .transform((val) => (val === "" ? "" : normalizePhoneToE164(val) ?? ""))
  .refine((val) => val === "" || val.length > 0, "Invalid phone number")
  .transform((val) => (val === "" ? null : val));

const updateTeacherSchema = z
  .object({
    isActive: z.boolean().optional(),
    name: z.string().trim().min(1).max(120).optional(),
    fullName: z.string().trim().min(1).max(120).optional(),
    email: emailSchema.optional(),
    phone: optionalPhoneSchema.nullable().optional(),
    qualification: z.string().trim().max(120).nullable().optional(),
    designation: z.string().trim().max(120).nullable().optional(),
    assignments: z.array(assignmentInputSchema).max(50).optional(),
  })
  .strict()
  .refine(
    (data) => Object.values(data).some((v) => v !== undefined),
    "At least one field is required to update"
  );

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const rawParams = await context.params;
  const parsedId = idParamSchema.safeParse(rawParams.id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid teacher ID" }, { status: 400 });
  }

  const teacher = await convexQuery(
    convexInternal.dataAdmin.getAdminTeacherById,
    { teacherId: parsedId.data }
  );
  if (!teacher) {
    return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
  }
  return NextResponse.json({ teacher });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-teacher-edit:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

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
  }

  try {
    const teacher = await convexMutation(
      convexInternal.dataAdmin.updateAdminTeacher,
      {
        actorUserId: auth.user.id,
        teacherId,
        name: parsed.data.fullName ?? parsed.data.name,
        email: parsed.data.email,
        phone: parsed.data.phone,
        qualification: parsed.data.qualification,
        designation: parsed.data.designation,
        isActive: parsed.data.isActive,
        assignments: uniqueAssignments,
      }
    );

    if (teacher.sessionsRevoked) {
      await revokeAllUserSessions(teacher.id);
    }

    return NextResponse.json({ teacher });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
