import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { generateStudentIdCardPdf } from "@/lib/pdf";
import { prisma } from "@/lib/prisma";
import { idParamSchema } from "@/lib/validators";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const rawParams = await context.params;
  const parsedId = idParamSchema.safeParse(rawParams.id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid student ID" }, { status: 400 });
  }
  const studentId = parsedId.data;

  const student = await prisma.student.findUnique({
    where: { id: studentId },
    include: { schoolClass: true },
  });

  if (!student) {
    return NextResponse.json({ error: "Student not found" }, { status: 404 });
  }

  const env = getEnv();
  const settings = await prisma.schoolSettings.findUnique({
    where: { id: "default" },
  });

  const pdfBytes = await generateStudentIdCardPdf(
    student,
    student.schoolClass,
    {
      schoolName: settings?.schoolName ?? env.SCHOOL_NAME,
      schoolCode: settings?.schoolCode ?? "SCH",
    }
  );

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="id-card-${student.schoolId}.pdf"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
