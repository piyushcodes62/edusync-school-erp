import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { EXAM_MARK_STATUSES, ROLES, computeGrade } from "@/lib/constants";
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
    const studentId = url.searchParams.get("studentId") || undefined;
    const student = await getOwnedStudentOrThrow(auth.user, studentId);

    const marks = await prisma.examMark.findMany({
      where: {
        studentId: student.id,
        status: EXAM_MARK_STATUSES.PUBLISHED,
      },
      include: {
        subject: { select: { id: true, name: true, code: true } },
        examTerm: {
          select: { id: true, name: true, academicYear: true, createdAt: true },
        },
      },
      orderBy: [{ examTerm: { createdAt: "asc" } }, { subject: { name: "asc" } }],
    });

    const termMap = new Map<
      string,
      {
        term: { id: string; name: string; academicYear: string };
        marks: Array<{
          id: string;
          subjectId: string;
          subjectName: string;
          subjectCode: string;
          marksObtained: number;
          maxMarks: number;
          grade: string;
          remarks: string | null;
          publishedAt: Date | null;
        }>;
        totalObtained: number;
        totalMax: number;
      }
    >();

    for (const m of marks) {
      let group = termMap.get(m.examTermId);
      if (!group) {
        group = {
          term: {
            id: m.examTerm.id,
            name: m.examTerm.name,
            academicYear: m.examTerm.academicYear,
          },
          marks: [],
          totalObtained: 0,
          totalMax: 0,
        };
        termMap.set(m.examTermId, group);
      }

      group.marks.push({
        id: m.id,
        subjectId: m.subjectId,
        subjectName: m.subject.name,
        subjectCode: m.subject.code,
        marksObtained: m.marksObtained,
        maxMarks: m.maxMarks,
        grade: m.grade,
        remarks: m.remarks,
        publishedAt: m.publishedAt,
      });
      group.totalObtained += m.marksObtained;
      group.totalMax += m.maxMarks;
    }

    const terms = Array.from(termMap.values()).map((g) => {
      const percentage =
        g.totalMax > 0
          ? Math.round((g.totalObtained / g.totalMax) * 10000) / 100
          : 0;
      const overallGrade = computeGrade(g.totalObtained, g.totalMax);
      return {
        term: g.term,
        marks: g.marks,
        summary: {
          totalObtained: g.totalObtained,
          totalMax: g.totalMax,
          percentage,
          overallGrade,
          passed: percentage >= 40,
        },
      };
    });

    const trend = terms.map((t) => ({
      termId: t.term.id,
      termName: t.term.name,
      percentage: t.summary.percentage,
      totalObtained: t.summary.totalObtained,
      totalMax: t.summary.totalMax,
    }));

    return NextResponse.json({
      student: {
        id: student.id,
        schoolId: student.schoolId,
        name: student.name,
        classDisplayName: student.schoolClass.displayName,
      },
      terms,
      trend,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/portal/results error:", err);
    return NextResponse.json(
      { error: "Failed to load results" },
      { status: 500 }
    );
  }
}
