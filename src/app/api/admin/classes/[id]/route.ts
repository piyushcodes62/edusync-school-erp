import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
import { idParamSchema } from "@/lib/validators";

const updateClassSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    section: z.string().trim().min(1).max(20).optional(),
    academicYear: z
      .string()
      .trim()
      .regex(/^\d{4}$/, "Academic year must be 4 digits")
      .optional(),
    admissionFeeInr: z.number().int().min(0).max(1_000_000).optional(),
    monthlyFeeInr: z.number().int().min(0).max(1_000_000).optional(),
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
    return NextResponse.json({ error: "Invalid class ID" }, { status: 400 });
  }
  const classId = parsedId.data;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = updateClassSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid class update" },
      { status: 400 }
    );
  }

  const existing = await prisma.schoolClass.findUnique({
    where: { id: classId },
  });
  if (!existing) {
    return NextResponse.json({ error: "Class not found" }, { status: 404 });
  }

  const nextName = parsed.data.name ?? existing.name;
  const nextSection = parsed.data.section ?? existing.section;
  const nextDisplayName = `${nextName} - ${nextSection}`;

  try {
    const schoolClass = await prisma.schoolClass.update({
      where: { id: classId },
      data: {
        name: nextName,
        section: nextSection,
        displayName: nextDisplayName,
        academicYear: parsed.data.academicYear ?? existing.academicYear,
        admissionFeeInr:
          parsed.data.admissionFeeInr ?? existing.admissionFeeInr,
        monthlyFeeInr: parsed.data.monthlyFeeInr ?? existing.monthlyFeeInr,
      },
    });

    return NextResponse.json({ schoolClass });
  } catch (err) {
    const code = (err as { code?: unknown })?.code;
    if (code === "P2002") {
      return NextResponse.json(
        { error: "A class with this name, section, and year already exists" },
        { status: 409 }
      );
    }
    console.error("PATCH /api/admin/classes/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to update class" },
      { status: 500 }
    );
  }
}
