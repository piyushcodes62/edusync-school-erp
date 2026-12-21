import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { sanitizeText } from "@/lib/sanitize";
import { idParamSchema, timeSlotSchema } from "@/lib/validators";

const updateTimetableSchema = z
  .object({
    subjectId: idParamSchema.optional(),
    dayOfWeek: z.number().int().min(1).max(6).optional(),
    startTime: timeSlotSchema.optional(),
    endTime: timeSlotSchema.optional(),
    room: z.string().trim().max(100).optional().nullable(),
  })
  .strict();

export async function PATCH(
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
    const parsed = updateTimetableSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const entry = await convexMutation(
      convexInternal.dataTeacher.updateTeacherTimetableEntry,
      {
        teacherId: auth.user.id,
        entryId: id,
        subjectId: parsed.data.subjectId,
        dayOfWeek: parsed.data.dayOfWeek,
        startTime: parsed.data.startTime,
        endTime: parsed.data.endTime,
        room:
          parsed.data.room === undefined
            ? undefined
            : parsed.data.room
            ? sanitizeText(parsed.data.room)
            : null,
      }
    );

    return NextResponse.json({ entry });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfErr = assertSameOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    await convexMutation(
      convexInternal.dataTeacher.deleteTeacherTimetableEntry,
      {
        teacherId: auth.user.id,
        entryId: id,
      }
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
