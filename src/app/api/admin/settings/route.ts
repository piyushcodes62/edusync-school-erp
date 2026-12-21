import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import { AUDIT_ACTIONS, ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";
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

async function getOrCreateSettings() {
  const env = getEnv();
  return prisma.schoolSettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      schoolName: env.SCHOOL_NAME,
      schoolCode: "SCH",
      upiId: env.SCHOOL_UPI_ID,
      payeeName: env.SCHOOL_PAYEE_NAME,
      requireDobForResults: false,
      lateFeePerDay: 20,
      monthlyDueDay: 10,
    },
  });
}

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-settings:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

  const settings = await getOrCreateSettings();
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

  const settings = await prisma.schoolSettings.upsert({
    where: { id: "default" },
    update: {
      ...(data.schoolName !== undefined ? { schoolName: data.schoolName } : {}),
      ...(data.schoolCode !== undefined ? { schoolCode: data.schoolCode } : {}),
      ...(data.upiId !== undefined ? { upiId: data.upiId } : {}),
      ...(data.payeeName !== undefined ? { payeeName: data.payeeName } : {}),
      ...(data.requireDobForResults !== undefined
        ? { requireDobForResults: data.requireDobForResults }
        : {}),
      ...(data.lateFeePerDay !== undefined
        ? { lateFeePerDay: data.lateFeePerDay }
        : {}),
      ...(data.monthlyDueDay !== undefined
        ? { monthlyDueDay: data.monthlyDueDay }
        : {}),
    },
    create: {
      id: "default",
      schoolName: data.schoolName ?? env.SCHOOL_NAME,
      schoolCode: data.schoolCode ?? "SCH",
      upiId: data.upiId ?? env.SCHOOL_UPI_ID,
      payeeName: data.payeeName ?? env.SCHOOL_PAYEE_NAME,
      requireDobForResults: data.requireDobForResults ?? false,
      lateFeePerDay: data.lateFeePerDay ?? 20,
      monthlyDueDay: data.monthlyDueDay ?? 10,
    },
  });

  await recordAuditLog({
    actorUserId: auth.user.id,
    actorRole: auth.user.role,
    action: AUDIT_ACTIONS.SETTINGS_UPDATED,
    targetEntity: "SchoolSettings",
    targetId: settings.id,
    details: data,
    req,
  });

  return NextResponse.json({ settings });
}
