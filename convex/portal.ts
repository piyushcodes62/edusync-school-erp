import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./lib/server";
import { getOwnedStudentOrThrow, requireAuthenticatedUser } from "./lib/rbac";
import { EXAM_MARK_STATUSES, LEAVE_STATUSES } from "./constants";

export const getPortalOverview = internalQuery({
  args: { studentId: v.optional(v.id("students")) },
  handler: async (ctx, args) => {
    const user = await requireAuthenticatedUser(ctx);
    const student = await getOwnedStudentOrThrow(ctx, user, args.studentId);
    const schoolClass = await ctx.db.get(student.classId);

    const [attendance, invoices, publishedMarks] = await Promise.all([
      ctx.db
        .query("attendanceRecords")
        .withIndex("by_student_date", (q) => q.eq("studentId", student._id))
        .order("desc")
        .take(31),
      ctx.db
        .query("feeInvoices")
        .withIndex("by_student_month", (q) => q.eq("studentId", student._id))
        .take(24),
      ctx.db
        .query("examMarks")
        .withIndex("by_student_status", (q) =>
          q.eq("studentId", student._id).eq("status", EXAM_MARK_STATUSES.PUBLISHED)
        )
        .take(50),
    ]);

    return {
      student: {
        _id: student._id,
        schoolId: student.schoolId,
        name: student.name,
        status: student.status,
        classDisplayName: schoolClass?.displayName ?? "",
      },
      attendance,
      invoices,
      publishedMarks,
    };
  },
});

export const submitLeaveRequest = internalMutation({
  args: {
    studentId: v.optional(v.id("students")),
    startDate: v.string(),
    endDate: v.string(),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireAuthenticatedUser(ctx);
    const student = await getOwnedStudentOrThrow(ctx, user, args.studentId);
    if (args.endDate < args.startDate) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "endDate must be on or after startDate",
      });
    }
    const now = Date.now();
    return ctx.db.insert("leaveApplications", {
      studentId: student._id,
      classId: student.classId,
      startDate: args.startDate.trim(),
      endDate: args.endDate.trim(),
      reason: args.reason.trim(),
      status: LEAVE_STATUSES.PENDING,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const toggleModuleProgress = internalMutation({
  args: {
    studentId: v.optional(v.id("students")),
    moduleId: v.id("studyModules"),
    completed: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await requireAuthenticatedUser(ctx);
    const student = await getOwnedStudentOrThrow(ctx, user, args.studentId);
    const mod = await ctx.db.get(args.moduleId);
    if (!mod || !mod.isPublished || mod.classId !== student.classId) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Module is unavailable for this student",
      });
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("moduleProgress")
      .withIndex("by_student_module", (q) =>
        q.eq("studentId", student._id).eq("moduleId", mod._id)
      )
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        completed: args.completed,
        completedAt: args.completed ? now : undefined,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("moduleProgress", {
        studentId: student._id,
        moduleId: mod._id,
        completed: args.completed,
        completedAt: args.completed ? now : undefined,
        updatedAt: now,
      });
    }
    return { completed: args.completed };
  },
});
