import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";

const createClassSchema = z
  .object({
    name: z.string().trim().min(1, "Class name is required").max(80),
    section: z.string().trim().min(1, "Section is required").max(20),
    academicYear: z
      .string()
      .trim()
      .regex(/^\d{4}$/, "Academic year must be 4 digits (e.g. 2026)")
      .default("2026"),
    admissionFeeInr: z.number().int().min(0).max(1_000_000),
    monthlyFeeInr: z.number().int().min(0).max(1_000_000),
  })
  .strict();

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const classes = await convexQuery(convexInternal.dataAdmin.listAdminClasses, {});
  return NextResponse.json({ classes });
}

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createClassSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid class payload" },
      { status: 400 }
    );
  }

  try {
    const schoolClass = await convexMutation(
      convexInternal.dataAdmin.createAdminClass,
      parsed.data
    );
    return NextResponse.json({ schoolClass }, { status: 201 });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
