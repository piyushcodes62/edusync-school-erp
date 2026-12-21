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
    const data = await convexQuery(convexInternal.dataPortal.listPortalLeaves, {
      userId: auth.user.id,
      studentId,
    });

    return NextResponse.json(data);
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

    const leave = await convexMutation(
      convexInternal.dataPortal.createPortalLeave,
      {
        userId: auth.user.id,
        studentId,
        startDate,
        endDate,
        reason: sanitizeText(reason),
      }
    );

    return NextResponse.json({ leave }, { status: 201 });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
