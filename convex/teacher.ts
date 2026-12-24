import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./lib/server";
import {
  requireRole,
  requireTeacherClassAccess,
  requireTeacherSubjectAccess,
} from "./lib/rbac";
import {
  EXAM_MARK_STATUSES,
  LEAVE_STATUSES,
  ROLES,
  computeGrade,
} from "./constants";

export const getAssignedOverview = internalQuery({
  args: {},
  handler: async (ctx) => {
    const teacher = await requireRole(ctx, [ROLES.TEACHER, ROLES.ADMIN]);
    const assignments = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) => q.eq("teacherId", teacher._id))
      .take(50);

    return assignments;
  },
});

export const saveAttendanceBatch = internalMutation({
  args: {
    classId: v.id("schoolClasses"),
    date: v.string(),
    entries: v.array(
      v.object({
        studentId: v.id("students"),
        status: v.union(
          v.literal("PRESENT"),
          v.literal("ABSENT"),
          v.literal("LATE"),
          v.literal("ON_LEAVE")
        ),
        remarks: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const teacher = await requireRole(ctx, [ROLES.TEACHER]);
    await requireTeacherClassAccess(ctx, teacher._id, args.classId);

    const now = Date.now();
    let saved = 0;

    for (const entry of args.entries.slice(0, 100)) {
      const student = await ctx.db.get(entry.studentId);
      if (!student || student.classId !== args.classId || student.status !== "ACTIVE") {
        throw new ConvexError({
          code: "FORBIDDEN",
          message: "Student does not belong to assigned class",
        });
      }

      const existing = await ctx.db
        .query("attendanceRecords")
        .withIndex("by_student_date", (q) =>
          q.eq("studentId", entry.studentId).eq("date", args.date)
        )
        .unique();

      if (existing) {
        await ctx.db.patch(existing._id, {
          status: entry.status,
          markedByUserId: teacher._id,
          remarks: entry.remarks,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("attendanceRecords", {
          studentId: entry.studentId,
          classId: args.classId,
          date: args.date,
          status: entry.status,
          markedByUserId: teacher._id,
          remarks: entry.remarks,
          createdAt: now,
          updatedAt: now,
        });
      }
      saved += 1;
    }

    await ctx.db.insert("auditLogs", {
      actorUserId: teacher._id,
      actorRole: teacher.role,
      action: "ATTENDANCE_SAVED",
      targetEntity: "SchoolClass",
      targetId: args.classId,
      detailsJson: JSON.stringify({ date: args.date, count: saved }),
      createdAt: now,
    });

    return { saved };
  },
});

export const saveOrPublishMarks = internalMutation({
  args: {
    classId: v.id("schoolClasses"),
    subjectId: v.id("subjects"),
    examTermId: v.id("examTerms"),
    publish: v.boolean(),
    entries: v.array(
      v.object({
        studentId: v.id("students"),
        marksObtained: v.number(),
        maxMarks: v.number(),
        remarks: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const teacher = await requireRole(ctx, [ROLES.TEACHER]);
    await requireTeacherSubjectAccess(ctx, teacher._id, args.classId, args.subjectId);

    const now = Date.now();
    let count = 0;

    for (const entry of args.entries.slice(0, 100)) {
      if (entry.maxMarks <= 0 || entry.marksObtained < 0 || entry.marksObtained > entry.maxMarks) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: "marksObtained must be between 0 and maxMarks",
        });
      }
      const student = await ctx.db.get(entry.studentId);
      if (!student || student.classId !== args.classId) {
        throw new ConvexError({
          code: "FORBIDDEN",
          message: "Student does not belong to assigned class",
        });
      }

      const grade = computeGrade(entry.marksObtained, entry.maxMarks);
      const status = args.publish ? EXAM_MARK_STATUSES.PUBLISHED : EXAM_MARK_STATUSES.DRAFT;

      const existing = await ctx.db
        .query("examMarks")
        .withIndex("by_student_subject_term", (q) =>
          q
            .eq("studentId", entry.studentId)
            .eq("subjectId", args.subjectId)
            .eq("examTermId", args.examTermId)
        )
        .unique();

      if (existing) {
        await ctx.db.patch(existing._id, {
          marksObtained: entry.marksObtained,
          maxMarks: entry.maxMarks,
          grade,
          remarks: entry.remarks,
          status,
          enteredByUserId: teacher._id,
          publishedAt: args.publish ? now : existing.publishedAt,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("examMarks", {
          studentId: entry.studentId,
          classId: args.classId,
          subjectId: args.subjectId,
          examTermId: args.examTermId,
          marksObtained: entry.marksObtained,
          maxMarks: entry.maxMarks,
          grade,
          remarks: entry.remarks,
          status,
          enteredByUserId: teacher._id,
          publishedAt: args.publish ? now : undefined,
          createdAt: now,
          updatedAt: now,
        });
      }
      count += 1;
    }

    await ctx.db.insert("auditLogs", {
      actorUserId: teacher._id,
      actorRole: teacher.role,
      action: args.publish ? "MARKS_PUBLISHED" : "MARKS_UPDATED",
      targetEntity: "ExamMark",
      targetId: `${args.classId}:${args.subjectId}:${args.examTermId}`,
      detailsJson: JSON.stringify({ count, publish: args.publish }),
      createdAt: now,
    });

    return { count };
  },
});

export const reviewLeaveApplication = internalMutation({
  args: {
    leaveId: v.id("leaveApplications"),
    decision: v.union(v.literal(LEAVE_STATUSES.APPROVED), v.literal(LEAVE_STATUSES.REJECTED)),
    reviewRemarks: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teacher = await requireRole(ctx, [ROLES.TEACHER]);
    const leave = await ctx.db.get(args.leaveId);
    if (!leave) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Leave request not found" });
    }
    await requireTeacherClassAccess(ctx, teacher._id, leave.classId);

    const now = Date.now();
    await ctx.db.patch(leave._id, {
      status: args.decision,
      reviewedByUserId: teacher._id,
      reviewRemarks: args.reviewRemarks?.trim(),
      reviewedAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditLogs", {
      actorUserId: teacher._id,
      actorRole: teacher.role,
      action: "LEAVE_REVIEWED",
      targetEntity: "LeaveApplication",
      targetId: leave._id,
      detailsJson: JSON.stringify({ decision: args.decision }),
      createdAt: now,
    });

    return { status: args.decision };
  },
});
