import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import { AUDIT_ACTIONS, ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { sanitizeText } from "@/lib/sanitize";
import { idParamSchema } from "@/lib/validators";

const markEntrySchema = z
  .object({
    studentId: idParamSchema,
    marksObtained: z.number().min(0).max(1000),
    maxMarks: z.number().positive().max(1000),
    remarks: z.string().trim().max(500).optional().nullable(),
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
    const classId = url.searchParams.get("classId") ?? "";
    const subjectId = url.searchParams.get("subjectId") ?? "";
    const examTermId = url.searchParams.get("examTermId") ?? "";

    if (
      !idParamSchema.safeParse(classId).success ||
      !idParamSchema.safeParse(subjectId).success ||
      !idParamSchema.safeParse(examTermId).success
    ) {
      return NextResponse.json(
        { error: "classId, subjectId, and examTermId are required" },
        { status: 400 }
      );
    }

    const grid = await convexQuery(convexInternal.dataTeacher.getMarksGrid, {
      teacherId: auth.user.id,
      classId,
      subjectId,
      examTermId,
    });

    return NextResponse.json(grid);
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

    const isPublish = action === "PUBLISH";
    const result = await convexMutation(
      convexInternal.dataTeacher.saveOrPublishMarksBatchTx,
      {
        teacherId: auth.user.id,
        classId,
        subjectId,
        examTermId,
        publish: isPublish,
        entries: entries.map((e) => ({
          studentId: e.studentId,
          marksObtained: e.marksObtained,
          maxMarks: e.maxMarks,
          remarks: e.remarks ? sanitizeText(e.remarks) : null,
        })),
      }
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
        count: result.saved.length,
      },
      req,
    });

    return NextResponse.json({
      ok: true,
      status: result.status,
      count: result.saved.length,
      marks: result.saved,
    });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
