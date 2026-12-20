import { NextResponse } from "next/server";
import { requireAuth, verifyReceiptToken } from "@/lib/auth";
import { ADMISSION_STATUSES, ROLES } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { generateStudentIdCardPdf } from "@/lib/pdf";
import { prisma } from "@/lib/prisma";
import { idParamSchema } from "@/lib/validators";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const parsedId = idParamSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Invalid admission ID" },
      { status: 400 }
    );
  }
  const admissionId = parsedId.data;

  const url = new URL(req.url);
  const tokenParam = url.searchParams.get("token");
  const hasValidToken = tokenParam
    ? await verifyReceiptToken(tokenParam, admissionId)
    : false;

  let authUser: { id: string; role: string } | null = null;
  if (!hasValidToken) {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;
    authUser = auth.user;
  }

  const admission = await prisma.admissionApplication.findUnique({
    where: { id: admissionId },
    include: {
      schoolClass: {
        select: { displayName: true, academicYear: true },
      },
    },
  });

  if (!admission) {
    return NextResponse.json(
      { error: "Admission application not found" },
      { status: 404 }
    );
  }

  if (
    admission.status !== ADMISSION_STATUSES.CONFIRMED ||
    !admission.studentId
  ) {
    if (!hasValidToken && authUser && authUser.role !== ROLES.ADMIN) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json(
      { error: "Student ID card is only available after confirmation" },
      { status: 409 }
    );
  }

  const student = await prisma.student.findUnique({
    where: { id: admission.studentId },
  });

  if (!student) {
    return NextResponse.json(
      { error: "Linked student record not found" },
      { status: 404 }
    );
  }

  if (!hasValidToken && authUser) {
    if (authUser.role === ROLES.ADMIN) {
      // allowed
    } else if (authUser.role === ROLES.PARENT_STUDENT) {
      if (student.parentUserId !== authUser.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    } else {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const env = getEnv();
  const settings = await prisma.schoolSettings.findUnique({
    where: { id: "default" },
  });

  const pdfBytes = await generateStudentIdCardPdf(
    {
      schoolId: student.schoolId,
      name: student.name,
      dob: student.dob,
      gender: student.gender,
      parentName: student.parentName,
      parentWhatsapp: student.parentWhatsapp,
      address: student.address,
      admittedAt: student.admittedAt,
    },
    {
      displayName: admission.schoolClass.displayName,
      academicYear: admission.schoolClass.academicYear,
    },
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
