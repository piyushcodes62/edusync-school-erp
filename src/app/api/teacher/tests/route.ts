import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
import {
  assertTeacherClassAccess,
  assertTeacherSubjectAccess,
  authorizationErrorResponse,
  isAuthorizationError,
} from "@/lib/rbac";
import { sanitizeText } from "@/lib/sanitize";
import { idParamSchema, nonEmptyStringSchema } from "@/lib/validators";

const questionInputSchema = z
  .object({
    prompt: z.string().trim().min(1).max(2000),
    options: z
      .array(z.string().trim().min(1).max(500))
      .length(4, "Each question must have exactly 4 options"),
    correctOption: z.number().int().min(0).max(3),
    explanation: z.string().trim().min(1).max(2000),
    marks: z.number().int().min(1).max(100).default(1),
    sortOrder: z.number().int().min(0).max(1000).optional(),
  })
  .strict();

const createTestSchema = z
  .object({
    classId: idParamSchema,
    subjectId: idParamSchema,
    title: nonEmptyStringSchema.max(200),
    description: z.string().trim().max(2000).optional().nullable(),
    durationMinutes: z.number().int().min(1).max(300),
    passingScorePct: z.number().int().min(0).max(100).default(40),
    maxAttempts: z.number().int().min(1).max(10).default(1),
    isPublished: z.boolean().default(false),
    questions: z.array(questionInputSchema).min(1).max(100),
  })
  .strict();

function parseOptionsJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.map((x) => String(x));
    }
  } catch {
    // ignore malformed json
  }
  return [];
}

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const classId = url.searchParams.get("classId") || undefined;
    const subjectId = url.searchParams.get("subjectId") || undefined;

    if (classId && subjectId) {
      await assertTeacherSubjectAccess(auth.user.id, classId, subjectId);
    } else if (classId) {
      await assertTeacherClassAccess(auth.user.id, classId);
    }

    const assignments = await prisma.teacherAssignment.findMany({
      where: {
        teacherId: auth.user.id,
        ...(classId ? { classId } : {}),
        ...(subjectId ? { subjectId } : {}),
      },
      select: { classId: true, subjectId: true },
    });

    if (assignments.length === 0) {
      return NextResponse.json({ tests: [] });
    }

    const tests = await prisma.quizTest.findMany({
      where: {
        OR: assignments.map((a) => ({
          classId: a.classId,
          subjectId: a.subjectId,
        })),
      },
      include: {
        schoolClass: { select: { id: true, displayName: true } },
        subject: { select: { id: true, name: true, code: true } },
        questions: {
          orderBy: { sortOrder: "asc" },
        },
        _count: {
          select: { attempts: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({
      tests: tests.map((t) => ({
        ...t,
        attemptCount: t._count.attempts,
        questions: t.questions.map((q) => ({
          id: q.id,
          testId: q.testId,
          prompt: q.prompt,
          options: parseOptionsJson(q.optionsJson),
          correctOption: q.correctOption,
          explanation: q.explanation,
          marks: q.marks,
          sortOrder: q.sortOrder,
        })),
      })),
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/teacher/tests error:", err);
    return NextResponse.json(
      { error: "Failed to load tests" },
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
    const parsed = createTestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    await assertTeacherSubjectAccess(auth.user.id, data.classId, data.subjectId);

    const subject = await prisma.subject.findUnique({
      where: { id: data.subjectId },
    });
    if (!subject || subject.classId !== data.classId) {
      return NextResponse.json(
        { error: "Subject does not belong to the specified class" },
        { status: 400 }
      );
    }

    const createdTest = await prisma.quizTest.create({
      data: {
        classId: data.classId,
        subjectId: data.subjectId,
        teacherId: auth.user.id,
        title: sanitizeText(data.title),
        description: data.description ? sanitizeText(data.description) : null,
        durationMinutes: data.durationMinutes,
        passingScorePct: data.passingScorePct,
        maxAttempts: data.maxAttempts,
        isPublished: data.isPublished,
        questions: {
          create: data.questions.map((q, idx) => ({
            prompt: sanitizeText(q.prompt),
            optionsJson: JSON.stringify(q.options.map((opt) => sanitizeText(opt))),
            correctOption: q.correctOption,
            explanation: sanitizeText(q.explanation),
            marks: q.marks,
            sortOrder: q.sortOrder ?? idx + 1,
          })),
        },
      },
      include: {
        schoolClass: { select: { id: true, displayName: true } },
        subject: { select: { id: true, name: true, code: true } },
        questions: { orderBy: { sortOrder: "asc" } },
      },
    });

    return NextResponse.json(
      {
        test: {
          ...createdTest,
          questions: createdTest.questions.map((q) => ({
            id: q.id,
            testId: q.testId,
            prompt: q.prompt,
            options: parseOptionsJson(q.optionsJson),
            correctOption: q.correctOption,
            explanation: q.explanation,
            marks: q.marks,
            sortOrder: q.sortOrder,
          })),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("POST /api/teacher/tests error:", err);
    return NextResponse.json(
      { error: "Failed to create test" },
      { status: 500 }
    );
  }
}
