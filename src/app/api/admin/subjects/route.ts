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
import { idParamSchema } from "@/lib/validators";

const createSubjectSchema = z
  .object({
    name: z.string().trim().min(1, "Subject name is required").max(100),
    code: z
      .string()
      .trim()
      .min(1, "Subject code is required")
      .max(20)
      .transform((s) => s.toUpperCase()),
    classId: idParamSchema,
  })
  .strict();

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const classId = url.searchParams.get("classId")?.trim() || undefined;

  const subjects = await convexQuery(
    convexInternal.dataAdmin.listAdminSubjects,
    { classId }
  );
  return NextResponse.json({ subjects });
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

  const parsed = createSubjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid subject payload" },
      { status: 400 }
    );
  }

  try {
    const subject = await convexMutation(
      convexInternal.dataAdmin.createAdminSubject,
      parsed.data
    );
    return NextResponse.json({ subject }, { status: 201 });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
