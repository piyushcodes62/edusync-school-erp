import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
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
        name: parsed.data.name,
        phone: parsed.data.phone,
        isActive: parsed.data.isActive,
        assignments: uniqueAssignments,
      }
    );

    return NextResponse.json({ teacher });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
