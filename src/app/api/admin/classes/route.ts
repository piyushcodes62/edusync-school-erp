import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";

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

  const classes = await prisma.schoolClass.findMany({
    orderBy: [{ academicYear: "desc" }, { name: "asc" }, { section: "asc" }],
    include: {
      subjects: {
        orderBy: { name: "asc" },
      },
      _count: {
        select: {
          students: true,
          subjects: true,
        },
      },
    },
  });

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

  const { name, section, academicYear, admissionFeeInr, monthlyFeeInr } =
    parsed.data;
  const displayName = `${name} - ${section}`;

  try {
    const schoolClass = await prisma.schoolClass.create({
      data: {
        name,
        section,
        displayName,
        academicYear,
        admissionFeeInr,
        monthlyFeeInr,
      },
    });

    return NextResponse.json({ schoolClass }, { status: 201 });
  } catch (err) {
    const code = (err as { code?: unknown })?.code;
    if (code === "P2002") {
      return NextResponse.json(
        { error: "A class with this name, section, and year already exists" },
        { status: 409 }
      );
    }
    console.error("POST /api/admin/classes error:", err);
    return NextResponse.json(
      { error: "Failed to create class" },
      { status: 500 }
    );
  }
}
