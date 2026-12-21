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

const createTermSchema = z
  .object({
    name: z.string().trim().min(1, "Term name is required").max(100),
    academicYear: z
      .string()
      .trim()
      .regex(/^\d{4}$/, "Academic year must be 4 digits")
      .default("2026"),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const terms = await convexQuery(convexInternal.dataAdmin.listAdminTerms, {});
  return NextResponse.json({ terms });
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

  const parsed = createTermSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid exam term payload" },
      { status: 400 }
    );
  }

  try {
    const term = await convexMutation(
      convexInternal.dataAdmin.createAdminTerm,
      parsed.data
    );
    return NextResponse.json({ term }, { status: 201 });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
