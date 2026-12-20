import { NextResponse } from "next/server";
import { z } from "zod";
import { EXAM_MARK_STATUSES, STUDENT_STATUSES } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { generateMarksheetPdf } from "@/lib/pdf";
import { prisma } from "@/lib/prisma";
import {
  getClientIp,
  rateLimitResponse,
  resultsLimiter,
} from "@/lib/rate-limit";
import {
  idParamSchema,
  isoDateSchema,
  schoolIdSchema,
} from "@/lib/validators";

const resultsPdfQuerySchema = z
  .object({
    schoolId: schoolIdSchema,
    dob: isoDateSchema.optional(),
    termId: idParamSchema.optional(),
  })
  .strict();

export async function GET(req: Request) {
  const limit = await resultsLimiter.check(getClientIp(req));
  if (!limit.allowed) {
    return rateLimitResponse(limit);
  }

  const url = new URL(req.url);
  const rawParams: Record<string, string> = {};
  for (const [key, value] of url.searchParams.entries()) {
    if (value !== "") {
      rawParams[key] = value;
    }
  }

  const parsed = resultsPdfQuerySchema.safeParse(rawParams);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid query parameters" },
      { status: 400 }
    );
  }

  const { schoolId, dob, termId } = parsed.data;
  const env = getEnv();

  const [settings, student] = await Promise.all([
    prisma.schoolSettings.findUnique({ where: { id: "default" } }),
    prisma.student.findUnique({
      where: { schoolId },
      include: {
        schoolClass: {
          select: { displayName: true, academicYear: true },
        },
      },
    }),
  ]);

  if (!student || student.status !== STUDENT_STATUSES.ACTIVE) {
    return NextResponse.json(
      { error: "No active student found for that School ID" },
      { status: 404 }
    );
  }

  if (settings?.requireDobForResults) {
    if (!dob) {
      return NextResponse.json(
        { error: "Date of birth verification is required to view results" },
        { status: 403 }
      );
    }
    if (dob !== student.dob) {
      return NextResponse.json(
        { error: "Date of birth does not match student records" },
        { status: 403 }
      );
    }
  }

  const publishedMarks = await prisma.examMark.findMany({
    where: {
      studentId: student.id,
      status: EXAM_MARK_STATUSES.PUBLISHED,
      ...(termId ? { examTermId: termId } : {}),
    },
    include: {
      subject: { select: { name: true, code: true } },
      examTerm: { select: { id: true, name: true, academicYear: true, createdAt: true } },
    },
    orderBy: [
      { examTerm: { createdAt: "desc" } },
      { subject: { name: "asc" } },
    ],
  });

  if (publishedMarks.length === 0) {
    return NextResponse.json(
      { error: "No published marks found for this student/term" },
      { status: 404 }
    );
  }

  const activeTerm = termId
    ? publishedMarks[0]!.examTerm
    : publishedMarks[0]!.examTerm;
  const termMarks = publishedMarks.filter((m) => m.examTermId === activeTerm.id);

  const pdfBytes = await generateMarksheetPdf(
    {
      schoolId: student.schoolId,
      name: student.name,
      dob: student.dob,
      gender: student.gender,
      parentName: student.parentName,
      parentWhatsapp: student.parentWhatsapp,
    },
    {
      displayName: student.schoolClass.displayName,
      academicYear: student.schoolClass.academicYear,
    },
    {
      name: activeTerm.name,
      academicYear: activeTerm.academicYear,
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
      schoolName: settings?.schoolName ?? env.SCHOOL_NAME,
      schoolCode: settings?.schoolCode ?? "SCH",
    }
  );

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="marksheet-${student.schoolId}.pdf"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
