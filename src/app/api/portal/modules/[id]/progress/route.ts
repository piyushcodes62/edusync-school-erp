import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";
import { idParamSchema } from "@/lib/validators";

const moduleProgressBodySchema = z
  .object({
    completed: z.boolean(),
    studentId: idParamSchema.optional(),
  })
  .strict();

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfErr = assertSameOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const { id: moduleId } = await context.params;
    const rawBody: unknown = await req.json().catch(() => null);
    const parsed = moduleProgressBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const student = await getOwnedStudentOrThrow(
      auth.user,
      parsed.data.studentId
    );

    const studyModule = await prisma.studyModule.findUnique({
      where: { id: moduleId },
    });
    if (!studyModule) {
      return NextResponse.json({ error: "Module not found" }, { status: 404 });
    }

    if (!studyModule.isPublished || studyModule.classId !== student.classId) {
      return NextResponse.json(
        { error: "Forbidden: module is not accessible for this student" },
        { status: 403 }
      );
    }

    const completedAt = parsed.data.completed ? new Date() : null;
    const progress = await prisma.moduleProgress.upsert({
      where: {
        studentId_moduleId: {
          studentId: student.id,
          moduleId: studyModule.id,
        },
      },
      create: {
        studentId: student.id,
        moduleId: studyModule.id,
        completed: parsed.data.completed,
        completedAt,
      },
      update: {
        completed: parsed.data.completed,
        completedAt,
      },
    });

    return NextResponse.json({ progress });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("POST /api/portal/modules/[id]/progress error:", err);
    return NextResponse.json(
      { error: "Failed to update module progress" },
      { status: 500 }
    );
  }
}
