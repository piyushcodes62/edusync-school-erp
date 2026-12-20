import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import { AUDIT_ACTIONS, LEAVE_STATUSES, ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
import {
  assertTeacherClassAccess,
  authorizationErrorResponse,
  isAuthorizationError,
} from "@/lib/rbac";
import { sanitizeText } from "@/lib/sanitize";

const reviewLeaveSchema = z
  .object({
    decision: z.enum([LEAVE_STATUSES.APPROVED, LEAVE_STATUSES.REJECTED]),
    remarks: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfErr = assertSameOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const rawBody: unknown = await req.json().catch(() => null);
    const parsed = reviewLeaveSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const leave = await prisma.leaveApplication.findUnique({ where: { id } });
    if (!leave) {
      return NextResponse.json(
        { error: "Leave application not found" },
        { status: 404 }
      );
    }

    await assertTeacherClassAccess(auth.user.id, leave.classId);

    if (leave.status !== LEAVE_STATUSES.PENDING) {
      return NextResponse.json(
        { error: "Leave application has already been reviewed" },
        { status: 409 }
      );
    }

    const cleanRemarks = parsed.data.remarks
      ? sanitizeText(parsed.data.remarks)
      : null;

    const updated = await prisma.leaveApplication.update({
      where: { id: leave.id },
      data: {
        status: parsed.data.decision,
        reviewedByUserId: auth.user.id,
        reviewRemarks: cleanRemarks,
        reviewedAt: new Date(),
      },
      include: {
        student: {
          select: {
            id: true,
            schoolId: true,
            name: true,
          },
        },
        schoolClass: {
          select: { id: true, displayName: true },
        },
      },
    });

    await recordAuditLog({
      actorUserId: auth.user.id,
      actorRole: auth.user.role,
      action: AUDIT_ACTIONS.LEAVE_REVIEWED,
      targetEntity: "LeaveApplication",
      targetId: updated.id,
      details: {
        studentId: updated.studentId,
        classId: updated.classId,
        decision: parsed.data.decision,
      },
      req,
    });

    return NextResponse.json({ leave: updated });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("POST /api/teacher/leaves/[id]/review error:", err);
    return NextResponse.json(
      { error: "Failed to review leave application" },
      { status: 500 }
    );
  }
}
