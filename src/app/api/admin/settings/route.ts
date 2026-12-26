import { revalidateTag } from "next/cache";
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
import { getEnv } from "@/lib/env";
import { adminMutationLimiter, rateLimitResponse } from "@/lib/rate-limit";

const updateSettingsSchema = z
  .object({
    schoolName: z.string().trim().min(1).max(120).optional(),
    schoolCode: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2,8}$/, "School code must be 2 to 8 letters")
      .transform((s) => s.toUpperCase())
      .optional(),
    upiId: z
      .string()
      .trim()
      .min(3)
      .max(100)
      .regex(/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/, "Invalid UPI ID format")
      .optional(),
    payeeName: z.string().trim().min(1).max(120).optional(),
    requireDobForResults: z.boolean().optional(),
    lateFeePerDay: z.number().int().min(0).max(10000).optional(),
    monthlyDueDay: z.number().int().min(1).max(28).optional(),
  })
  .strict()
  .refine(
    (data) => Object.values(data).some((v) => v !== undefined),
    "At least one setting field is required"
  );

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-settings:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

  const env = getEnv();
  const settings = await convexMutation(
    convexInternal.dataAdmin.getOrCreateSettingsData,
    {
      defaultSchoolName: env.SCHOOL_NAME,
      defaultUpiId: env.SCHOOL_UPI_ID,
      defaultPayeeName: env.SCHOOL_PAYEE_NAME,
    }
  );
  return NextResponse.json({ settings });
}

export async function PATCH(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-settings:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid settings payload" },
      { status: 400 }
    );
  }

  const env = getEnv();
  const data = parsed.data;

  try {
    const settings = await convexMutation(
      convexInternal.dataAdmin.updateAdminSettingsData,
      {
        actorUserId: auth.user.id,
        schoolName: data.schoolName,
        schoolCode: data.schoolCode,
        upiId: data.upiId,
        payeeName: data.payeeName,
        requireDobForResults: data.requireDobForResults,
        lateFeePerDay: data.lateFeePerDay,
        monthlyDueDay: data.monthlyDueDay,
        defaultSchoolName: env.SCHOOL_NAME,
        defaultUpiId: env.SCHOOL_UPI_ID,
        defaultPayeeName: env.SCHOOL_PAYEE_NAME,
      }
    );

    try {
      revalidateTag("school-settings");
    } catch {
      // Called outside Next.js static generation store (e.g., direct route test)
    }
    return NextResponse.json({ settings });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
