import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { LEAVE_STATUSES, ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";
import { sanitizeText } from "@/lib/sanitize";
import { idParamSchema, isoDateSchema } from "@/lib/validators";

const createLeaveSchema = z
  .object({
    studentId: idParamSchema.optional(),
    startDate: isoDateSchema,
    endDate: isoDateSchema,
    reason: z
      .string()
      .trim()
      .min(3, "Reason must be at least 3 characters")
      .max(1000),
  })
  .strict();

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") || undefined;
    const student = await getOwnedStudentOrThrow(auth.user, studentId);

    const leaves = await prisma.leaveApplication.findMany({
      where: { studentId: student.id },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({
      student: {
        id: student.id,
        schoolId: student.schoolId,
        name: student.name,
      },
      leaves,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/portal/leaves error:", err);
    return NextResponse.json(
      { error: "Failed to load leave applications" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const csrfErr = assertSameOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const rawBody: unknown = await req.json().catch(() => null);
    const parsed = createLeaveSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const { startDate, endDate, reason, studentId } = parsed.data;
    if (endDate < startDate) {
      return NextResponse.json(
        { error: "endDate must be on or after startDate" },
        { status: 400 }
      );
    }

    const student = await getOwnedStudentOrThrow(auth.user, studentId);

    const leave = await prisma.leaveApplication.create({
      data: {
        studentId: student.id,
        classId: student.classId,
        startDate,
        endDate,
        reason: sanitizeText(reason),
        status: LEAVE_STATUSES.PENDING,
      },
    });

    return NextResponse.json({ leave }, { status: 201 });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("POST /api/portal/leaves error:", err);
    return NextResponse.json(
      { error: "Failed to submit leave application" },
      { status: 500 }
    );
  }
}
