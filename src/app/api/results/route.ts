import { NextResponse } from "next/server";
import { z } from "zod";
import {
  EXAM_MARK_STATUSES,
  STUDENT_STATUSES,
  computeGrade,
} from "@/lib/constants";
import { getEnv } from "@/lib/env";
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

const resultsQuerySchema = z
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

  const parsed = resultsQuerySchema.safeParse(rawParams);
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
      select: {
        id: true,
        schoolId: true,
        name: true,
        dob: true,
        status: true,
        schoolClass: {
          select: {
            id: true,
            displayName: true,
            academicYear: true,
          },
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

  const requireDob = settings?.requireDobForResults ?? false;
  if (requireDob) {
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
    },
    include: {
      subject: {
        select: { id: true, name: true, code: true },
      },
      examTerm: {
        select: { id: true, name: true, academicYear: true, createdAt: true },
      },
    },
    orderBy: [
      { examTerm: { createdAt: "desc" } },
      { subject: { name: "asc" } },
    ],
  });

  const termMap = new Map<
    string,
    { id: string; name: string; academicYear: string }
  >();
  for (const m of publishedMarks) {
    if (!termMap.has(m.examTerm.id)) {
      termMap.set(m.examTerm.id, {
        id: m.examTerm.id,
        name: m.examTerm.name,
        academicYear: m.examTerm.academicYear,
      });
    }
  }
  const terms = Array.from(termMap.values());
  const selectedTermId = termId ?? terms[0]?.id ?? null;

  const filteredMarks = selectedTermId
    ? publishedMarks.filter((m) => m.examTermId === selectedTermId)
    : [];

  let totalObtained = 0;
  let totalMax = 0;
  const marks = filteredMarks.map((m) => {
    totalObtained += m.marksObtained;
    totalMax += m.maxMarks;
    return {
      id: m.id,
      examTermId: m.examTermId,
      examTermName: m.examTerm.name,
      subjectId: m.subjectId,
      subjectName: m.subject.name,
      subjectCode: m.subject.code,
      marksObtained: m.marksObtained,
      maxMarks: m.maxMarks,
      grade: m.grade,
      remarks: m.remarks,
      publishedAt: m.publishedAt,
    };
  });

  const percentage =
    totalMax > 0 ? Number(((totalObtained / totalMax) * 100).toFixed(1)) : 0;

  return NextResponse.json({
    schoolName: settings?.schoolName ?? env.SCHOOL_NAME,
    requireDobForResults: requireDob,
    student: {
      id: student.id,
      schoolId: student.schoolId,
      name: student.name,
      classDisplayName: student.schoolClass.displayName,
      academicYear: student.schoolClass.academicYear,
    },
    terms,
    selectedTermId,
    marks,
    summary: {
      totalObtained,
      totalMax,
      percentage,
      grade: computeGrade(totalObtained, totalMax),
      passed: totalMax > 0 && percentage >= 40,
      subjectCount: marks.length,
    },
  });
}
