import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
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
  const classId = url.searchParams.get("classId")?.trim();

  const subjects = await prisma.subject.findMany({
    where: classId ? { classId } : undefined,
    orderBy: [{ classId: "asc" }, { name: "asc" }],
    include: {
      schoolClass: {
        select: { id: true, displayName: true, academicYear: true },
      },
    },
  });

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

  const schoolClass = await prisma.schoolClass.findUnique({
    where: { id: parsed.data.classId },
    select: { id: true },
  });
  if (!schoolClass) {
    return NextResponse.json({ error: "Class not found" }, { status: 404 });
  }

  try {
    const subject = await prisma.subject.create({
      data: {
        name: parsed.data.name,
        code: parsed.data.code,
        classId: parsed.data.classId,
      },
      include: {
        schoolClass: {
          select: { id: true, displayName: true },
        },
      },
    });

    return NextResponse.json({ subject }, { status: 201 });
  } catch (err) {
    const code = (err as { code?: unknown })?.code;
    if (code === "P2002") {
      return NextResponse.json(
        { error: "Subject code already exists for this class" },
        { status: 409 }
      );
    }
    console.error("POST /api/admin/subjects error:", err);
    return NextResponse.json(
      { error: "Failed to create subject" },
      { status: 500 }
    );
  }
}
