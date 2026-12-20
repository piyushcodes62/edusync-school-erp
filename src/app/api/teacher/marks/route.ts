import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import {
  AUDIT_ACTIONS,
  EXAM_MARK_STATUSES,
  ROLES,
  STUDENT_STATUSES,
  computeGrade,
} from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma, withSqliteRetry } from "@/lib/prisma";
import {
  assertTeacherSubjectAccess,
  authorizationErrorResponse,
  isAuthorizationError,
} from "@/lib/rbac";
import { sanitizeText } from "@/lib/sanitize";
import { idParamSchema } from "@/lib/validators";

const getMarksQuerySchema = z
  .object({
    classId: idParamSchema,
    subjectId: idParamSchema,
    examTermId: idParamSchema,
  })
  .strict();

const markEntrySchema = z
  .object({
    studentId: idParamSchema,
    marksObtained: z.number().int().min(0),
    maxMarks: z.number().int().min(1).max(1000),
    remarks: z.string().trim().max(300).optional().nullable(),
  })
  .strict();

const saveMarksBodySchema = z
  .object({
    classId: idParamSchema,
    subjectId: idParamSchema,
    examTermId: idParamSchema,
    action: z.enum(["DRAFT", "PUBLISH"]),
    entries: z.array(markEntrySchema).min(1).max(200),
  })
  .strict();

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const parsed = getMarksQuerySchema.safeParse({
      classId: url.searchParams.get("classId") ?? "",
      subjectId: url.searchParams.get("subjectId") ?? "",
      examTermId: url.searchParams.get("examTermId") ?? "",
    });
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid query parameters" },
        { status: 400 }
      );
    }

    const { classId, subjectId, examTermId } = parsed.data;
    await assertTeacherSubjectAccess(auth.user.id, classId, subjectId);

    const [examTerm, students, existingMarks] = await Promise.all([
      prisma.examTerm.findUnique({ where: { id: examTermId } }),
      prisma.student.findMany({
        where: { classId, status: STUDENT_STATUSES.ACTIVE },
        orderBy: { schoolId: "asc" },
        select: { id: true, schoolId: true, name: true },
      }),
      prisma.examMark.findMany({
        where: { classId, subjectId, examTermId },
      }),
    ]);

    if (!examTerm) {
      return NextResponse.json(
        { error: "Exam term not found" },
        { status: 404 }
      );
    }

    const markByStudent = new Map(existingMarks.map((m) => [m.studentId, m]));

    const rows = students.map((student) => {
      const m = markByStudent.get(student.id);
      return {
        studentId: student.id,
        schoolId: student.schoolId,
        studentName: student.name,
        markId: m?.id ?? null,
        marksObtained: m?.marksObtained ?? null,
        maxMarks: m?.maxMarks ?? 100,
        grade: m?.grade ?? null,
        remarks: m?.remarks ?? null,
        status: m?.status ?? null,
        publishedAt: m?.publishedAt ?? null,
      };
    });

    return NextResponse.json({
      classId,
      subjectId,
      examTerm,
      students: rows,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/teacher/marks error:", err);
    return NextResponse.json(
      { error: "Failed to load marks" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const csrfErr = assertSameOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const rawBody: unknown = await req.json().catch(() => null);
    const parsed = saveMarksBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const { classId, subjectId, examTermId, action, entries } = parsed.data;

    for (const entry of entries) {
      if (entry.marksObtained < 0 || entry.marksObtained > entry.maxMarks) {
        return NextResponse.json(
          {
            error: `marksObtained (${entry.marksObtained}) must be between 0 and maxMarks (${entry.maxMarks})`,
          },
          { status: 400 }
        );
      }
    }

    const uniqueIds = Array.from(new Set(entries.map((e) => e.studentId)));
    if (uniqueIds.length !== entries.length) {
      return NextResponse.json(
        { error: "Duplicate studentId in marks entries" },
        { status: 400 }
      );
    }

    await assertTeacherSubjectAccess(auth.user.id, classId, subjectId);

    const [subject, examTerm, students] = await Promise.all([
      prisma.subject.findUnique({ where: { id: subjectId } }),
      prisma.examTerm.findUnique({ where: { id: examTermId } }),
      prisma.student.findMany({
        where: { id: { in: uniqueIds } },
        select: { id: true, classId: true },
      }),
    ]);

    if (!subject || subject.classId !== classId) {
      return NextResponse.json(
        { error: "Subject does not belong to the specified class" },
        { status: 400 }
      );
    }
    if (!examTerm) {
      return NextResponse.json(
        { error: "Exam term not found" },
        { status: 404 }
      );
    }

    const studentMap = new Map(students.map((s) => [s.id, s]));
    for (const entry of entries) {
      const st = studentMap.get(entry.studentId);
      if (!st) {
        return NextResponse.json(
          { error: `Invalid studentId: ${entry.studentId}` },
          { status: 400 }
        );
      }
      if (st.classId !== classId) {
        return NextResponse.json(
          { error: "Forbidden: student does not belong to this class" },
          { status: 403 }
        );
      }
    }

    const isPublish = action === "PUBLISH";
    const status = isPublish
      ? EXAM_MARK_STATUSES.PUBLISHED
      : EXAM_MARK_STATUSES.DRAFT;
    const publishedAt = isPublish ? new Date() : null;

    const savedMarks = await withSqliteRetry(() =>
      prisma.$transaction(async (tx) => {
        const results = [];
        for (const entry of entries) {
          const grade = computeGrade(entry.marksObtained, entry.maxMarks);
          const cleanRemarks = entry.remarks ? sanitizeText(entry.remarks) : null;
          const row = await tx.examMark.upsert({
            where: {
              studentId_subjectId_examTermId: {
                studentId: entry.studentId,
                subjectId,
                examTermId,
              },
            },
            create: {
              studentId: entry.studentId,
              classId,
              subjectId,
              examTermId,
              marksObtained: entry.marksObtained,
              maxMarks: entry.maxMarks,
              grade,
              remarks: cleanRemarks,
              status,
              enteredByUserId: auth.user.id,
              publishedAt,
            },
            update: {
              classId,
              marksObtained: entry.marksObtained,
              maxMarks: entry.maxMarks,
              grade,
              remarks: cleanRemarks,
              status,
              enteredByUserId: auth.user.id,
              publishedAt,
            },
          });
          results.push(row);
        }
        return results;
      })
    );

    await recordAuditLog({
      actorUserId: auth.user.id,
      actorRole: auth.user.role,
      action: isPublish
        ? AUDIT_ACTIONS.MARKS_PUBLISHED
        : AUDIT_ACTIONS.MARKS_UPDATED,
      targetEntity: "ExamMark",
      targetId: `${classId}:${subjectId}:${examTermId}`,
      details: {
        classId,
        subjectId,
        examTermId,
        action,
        count: savedMarks.length,
      },
      req,
    });

    return NextResponse.json({
      ok: true,
      status,
      count: savedMarks.length,
      marks: savedMarks,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("POST /api/teacher/marks error:", err);
    return NextResponse.json(
      { error: "Failed to save marks" },
      { status: 500 }
    );
  }
}
