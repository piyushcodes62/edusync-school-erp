import { NextResponse } from "next/server";
import { z } from "zod";
import {
  generateTempPassword,
  hashPassword,
  requireAuth,
  revokeAllUserSessions,
} from "@/lib/auth";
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
import { deleteStoredFile } from "@/lib/upload";
import { emailSchema, idParamSchema, isoDateSchema } from "@/lib/validators";

const optionalPhoneSchema = z
  .string()
  .trim()
  .transform((val) => normalizePhoneToE164(val) ?? "")
  .refine((val) => val.length > 0, "Phone must be a valid 10-digit or E.164 number");

const updateStudentSchema = z
  .object({
    fullName: z.string().trim().min(1).max(120).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    dob: isoDateSchema.optional(),
    gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
    classId: idParamSchema.optional(),
    rollNumber: z.string().trim().max(32).nullable().optional(),
    bloodGroup: z.string().trim().max(12).nullable().optional(),
    address: z.string().trim().max(500).optional(),
    photoFileId: idParamSchema.nullable().optional(),
    parentName: z.string().trim().min(1).max(120).optional(),
    parentPhone: optionalPhoneSchema.optional(),
    parentWhatsapp: optionalPhoneSchema.optional(),
    parentEmail: emailSchema.optional(),
    portalAccessEnabled: z.boolean().optional(),
    issueTempPassword: z.boolean().optional().default(false),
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
    return NextResponse.json({ error: "Invalid student ID" }, { status: 400 });
  }

  const profile = await convexQuery(
    convexInternal.dataStudentLifecycle.getAdminStudentProfile,
    { studentId: parsedId.data }
  );
  if (!profile) {
    return NextResponse.json({ error: "Student not found" }, { status: 404 });
  }

  return NextResponse.json(profile, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-stu-update:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

  const rawParams = await context.params;
  const parsedId = idParamSchema.safeParse(rawParams.id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid student ID" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = updateStudentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid student update payload" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const tempPassword =
    data.portalAccessEnabled && data.issueTempPassword
      ? generateTempPassword(14)
      : null;
  const issueTempPasswordHash = tempPassword
    ? await hashPassword(tempPassword)
    : undefined;

  try {
    const result = await convexMutation(
      convexInternal.dataStudentLifecycle.updateAdminStudentTx,
      {
        actorUserId: auth.user.id,
        studentId: parsedId.data,
        name: data.fullName ?? data.name,
        dob: data.dob,
        gender: data.gender,
        classId: data.classId,
        rollNumber: data.rollNumber,
        bloodGroup: data.bloodGroup,
        address: data.address,
        photoFileId: data.photoFileId,
        parentName: data.parentName,
        parentWhatsapp: data.parentPhone ?? data.parentWhatsapp,
        parentEmail: data.parentEmail,
        portalAccessEnabled: data.portalAccessEnabled,
        issueTempPasswordHash,
      }
    );

    if (result.deletedOldPhotoKey) {
      await deleteStoredFile(result.deletedOldPhotoKey);
    }
    if (result.parentSessionsRevoked && result.parentUserIdToRevoke) {
      await revokeAllUserSessions(result.parentUserIdToRevoke);
    }

    return NextResponse.json(
      {
        student: result.student,
        parentSessionsRevoked: result.parentSessionsRevoked,
        oneTimeTempPassword: tempPassword,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
