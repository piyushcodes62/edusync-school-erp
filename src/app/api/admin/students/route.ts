import { NextResponse } from "next/server";
import { z } from "zod";
import { generateTempPassword, hashPassword, requireAuth } from "@/lib/auth";
import { ROLES, STUDENT_STATUSES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { normalizePhoneToE164 } from "@/lib/csv";
import { adminMutationLimiter, rateLimitResponse } from "@/lib/rate-limit";
import { emailSchema, idParamSchema, isoDateSchema } from "@/lib/validators";

const VALID_STUDENT_STATUS_FILTERS = new Set<string>([
  "ALL",
  STUDENT_STATUSES.ACTIVE,
  STUDENT_STATUSES.INACTIVE,
  STUDENT_STATUSES.WITHDRAWN,
  STUDENT_STATUSES.ALUMNI,
]);

const phoneInputSchema = z
  .string()
  .trim()
  .transform((val) => normalizePhoneToE164(val) ?? "")
  .refine((val) => val.length > 0, "Phone must be a valid 10-digit or E.164 number");

const legacyEnrollSchema = z
  .object({
    studentName: z.string().trim().min(1, "Student name is required").max(120),
    dob: isoDateSchema,
    gender: z.enum(["MALE", "FEMALE", "OTHER"]),
    classId: idParamSchema,
    rollNumber: z.string().trim().max(32).optional(),
    existingSchoolId: z
      .string()
      .trim()
      .max(32)
      .regex(/^[A-Za-z0-9-]{3,32}$/, "Invalid existing School ID format")
      .optional()
      .or(z.literal("")),
    bloodGroup: z.string().trim().max(12).optional(),
    address: z.string().trim().max(500).optional(),
    photoFileId: idParamSchema.optional(),
    parentName: z.string().trim().min(1, "Parent name is required").max(120),
    parentPhone: phoneInputSchema,
    parentEmail: emailSchema,
    enablePortalAccess: z.boolean().optional().default(false),
  })
  .strict();

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const classId = url.searchParams.get("classId")?.trim() || undefined;
  const statusParam = url.searchParams.get("status")?.trim();
  const search = url.searchParams.get("search")?.trim() || undefined;
  const cursor = url.searchParams.get("cursor")?.trim() || undefined;
  const rawLimit = url.searchParams.get("limit")?.trim();
  let limit: number | undefined;
  if (rawLimit) {
    const parsedLimit = Number(rawLimit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      return NextResponse.json(
        { error: "limit must be an integer between 1 and 100" },
        { status: 400 }
      );
    }
    limit = parsedLimit;
  }

  if (statusParam && !VALID_STUDENT_STATUS_FILTERS.has(statusParam)) {
    return NextResponse.json(
      { error: "Invalid student status filter" },
      { status: 400 }
    );
  }

  const effectiveStatus =
    statusParam === "ALL"
      ? undefined
      : statusParam ?? STUDENT_STATUSES.ACTIVE;

  try {
    const page = await convexQuery(
      convexInternal.dataAdmin.listAdminStudents,
      {
        classId,
        status: effectiveStatus,
        search,
        cursor,
        limit,
      }
    );

    return NextResponse.json({
      students: page.students,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-stu-create:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = legacyEnrollSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid student enrollment data" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const generatedTempPassword = generateTempPassword(14);
  const passwordHash = await hashPassword(generatedTempPassword);

  try {
    const result = await convexMutation(
      convexInternal.dataStudentLifecycle.enrollLegacyStudentTx,
      {
        actorUserId: auth.user.id,
        studentName: data.studentName,
        dob: data.dob,
        gender: data.gender,
        classId: data.classId,
        rollNumber: data.rollNumber || undefined,
        existingSchoolId: data.existingSchoolId || undefined,
        bloodGroup: data.bloodGroup || undefined,
        address: data.address || undefined,
        photoFileId: data.photoFileId || undefined,
        parentName: data.parentName,
        parentWhatsapp: data.parentPhone,
        parentEmail: data.parentEmail,
        enablePortalAccess: data.enablePortalAccess,
        newParentPasswordHash: passwordHash,
      }
    );

    const oneTimeCredentials =
      result.createdNewParent && data.enablePortalAccess
        ? {
            email: data.parentEmail,
            tempPassword: generatedTempPassword,
          }
        : null;

    return NextResponse.json(
      {
        student: result.student,
        linkedExistingSibling: result.linkedExistingSibling,
        oneTimeCredentials,
      },
      {
        status: 201,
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
