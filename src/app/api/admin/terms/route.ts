import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";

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

  const terms = await prisma.examTerm.findMany({
    orderBy: [{ academicYear: "desc" }, { createdAt: "asc" }],
  });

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
    const term = await prisma.examTerm.create({
      data: {
        name: parsed.data.name,
        academicYear: parsed.data.academicYear,
        isActive: parsed.data.isActive,
      },
    });

    return NextResponse.json({ term }, { status: 201 });
  } catch (err) {
    const code = (err as { code?: unknown })?.code;
    if (code === "P2002") {
      return NextResponse.json(
        { error: "An exam term with this name and academic year already exists" },
        { status: 409 }
      );
    }
    console.error("POST /api/admin/terms error:", err);
    return NextResponse.json(
      { error: "Failed to create exam term" },
      { status: 500 }
    );
  }
}
