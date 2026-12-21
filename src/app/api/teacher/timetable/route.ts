import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { sanitizeText } from "@/lib/sanitize";
import { idParamSchema, timeSlotSchema } from "@/lib/validators";

const createTimetableSchema = z
  .object({
    classId: idParamSchema,
    subjectId: idParamSchema,
    dayOfWeek: z.number().int().min(1).max(6),
    startTime: timeSlotSchema,
    endTime: timeSlotSchema,
    room: z.string().trim().max(100).optional().nullable(),
  })
  .strict();

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const classId = url.searchParams.get("classId") || undefined;

    const entries = await convexQuery(
      convexInternal.dataTeacher.listTeacherTimetable,
      {
        teacherId: auth.user.id,
        classId,
      }
    );
    return NextResponse.json({ entries });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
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
    const parsed = createTimetableSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (data.endTime <= data.startTime) {
      return NextResponse.json(
        { error: "endTime must be after startTime" },
        { status: 400 }
      );
    }

    const entry = await convexMutation(
      convexInternal.dataTeacher.createTeacherTimetableEntry,
      {
        teacherId: auth.user.id,
        classId: data.classId,
        subjectId: data.subjectId,
        dayOfWeek: data.dayOfWeek,
        startTime: data.startTime,
        endTime: data.endTime,
        room: data.room ? sanitizeText(data.room) : undefined,
      }
    );

    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
