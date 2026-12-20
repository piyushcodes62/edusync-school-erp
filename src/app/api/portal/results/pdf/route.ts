import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { EXAM_MARK_STATUSES, ROLES } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { generateMarksheetPdf } from "@/lib/pdf";
import { prisma } from "@/lib/prisma";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const termIdParam = url.searchParams.get("termId") || undefined;
    const studentId = url.searchParams.get("studentId") || undefined;
    const student = await getOwnedStudentOrThrow(auth.user, studentId);

    const publishedMarks = await prisma.examMark.findMany({
      where: {
        studentId: student.id,
        status: EXAM_MARK_STATUSES.PUBLISHED,
        ...(termIdParam ? { examTermId: termIdParam } : {}),
      },
      include: {
        subject: { select: { id: true, name: true, code: true } },
        examTerm: true,
      },
      orderBy: [{ examTerm: { createdAt: "desc" } }, { subject: { name: "asc" } }],
    });

    if (publishedMarks.length === 0) {
      return NextResponse.json(
        { error: "No published marks found for this student/term" },
        { status: 404 }
      );
    }

    const targetTerm = termIdParam
      ? publishedMarks[0]!.examTerm
      : publishedMarks[0]!.examTerm;

    const termMarks = publishedMarks.filter(
      (m) => m.examTermId === targetTerm.id
    );

    const settings = await prisma.schoolSettings.findUnique({
      where: { id: "default" },
    });

    const pdfBytes = await generateMarksheetPdf(
      student,
      student.schoolClass,
      {
        name: targetTerm.name,
        academicYear: targetTerm.academicYear,
      },
      termMarks.map((m) => ({
        subjectName: m.subject.name,
        subjectCode: m.subject.code,
        marksObtained: m.marksObtained,
        maxMarks: m.maxMarks,
        grade: m.grade,
        remarks: m.remarks,
      })),
      {
        schoolName: settings?.schoolName ?? getEnv().SCHOOL_NAME,
        schoolCode: settings?.schoolCode ?? "SCH",
      }
    );

    const safeSchoolId = student.schoolId.replace(/[^A-Za-z0-9_-]/g, "");

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="marksheet-${safeSchoolId}.pdf"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/portal/results/pdf error:", err);
    return NextResponse.json(
      { error: "Failed to generate marksheet PDF" },
      { status: 500 }
    );
  }
}
