import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { LEAVE_STATUSES, ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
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

    const cleanRemarks = parsed.data.remarks
      ? sanitizeText(parsed.data.remarks)
      : undefined;

    const leave = await convexMutation(
      convexInternal.dataTeacher.reviewTeacherLeave,
      {
        teacherId: auth.user.id,
        leaveId: id,
        decision: parsed.data.decision,
        reviewRemarks: cleanRemarks,
      }
    );

    return NextResponse.json({ leave });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
