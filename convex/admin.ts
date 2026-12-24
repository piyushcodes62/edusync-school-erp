import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { internalMutation, internalQuery } from "./lib/server";
import { requireAdmin } from "./lib/rbac";
import { NOTICE_AUDIENCES, ROLES, clampPageLimit } from "./constants";

export const listStudents = internalQuery({
  args: {
    classId: v.optional(v.id("schoolClasses")),
    status: v.optional(v.union(v.literal("ACTIVE"), v.literal("INACTIVE"))),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    if (args.classId && args.status) {
      return ctx.db
        .query("students")
        .withIndex("by_class_status", (q) =>
          q.eq("classId", args.classId!).eq("status", args.status!)
        )
        .paginate(args.paginationOpts);
    }
    return ctx.db.query("students").paginate(args.paginationOpts);
  },
});

export const listTeachers = internalQuery({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const limit = clampPageLimit(args.limit, 50);
    const teachers = await ctx.db
      .query("users")
      .withIndex("by_role_active", (q) => q.eq("role", ROLES.TEACHER))
      .take(limit);

    return teachers.map((t) => ({
      _id: t._id,
      email: t.email,
      name: t.name,
      phone: t.phone ?? null,
      role: t.role,
      isActive: t.isActive,
      lockedUntil: t.lockedUntil ?? null,
      lastLoginAt: t.lastLoginAt ?? null,
      createdAt: t.createdAt,
    }));
  },
});

export const listAuditLogs = internalQuery({
  args: {
    action: v.optional(v.string()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    if (args.action) {
      return ctx.db
        .query("auditLogs")
        .withIndex("by_action_created", (q) => q.eq("action", args.action!))
        .order("desc")
        .paginate(args.paginationOpts);
    }
    return ctx.db
      .query("auditLogs")
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

export const createClass = internalMutation({
  args: {
    name: v.string(),
    section: v.string(),
    academicYear: v.string(),
    admissionFeeInr: v.number(),
    monthlyFeeInr: v.number(),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    if (args.admissionFeeInr < 0 || args.monthlyFeeInr < 0) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Fee amounts must be non-negative" });
    }
    const existing = await ctx.db
      .query("schoolClasses")
      .withIndex("by_name_section_year", (q) =>
        q
          .eq("name", args.name.trim())
          .eq("section", args.section.trim())
          .eq("academicYear", args.academicYear.trim())
      )
      .unique();
    if (existing) {
      throw new ConvexError({ code: "CONFLICT", message: "Class section already exists" });
    }
    const now = Date.now();
    return ctx.db.insert("schoolClasses", {
      name: args.name.trim(),
      section: args.section.trim(),
      displayName: `${args.name.trim()} - ${args.section.trim()}`,
      academicYear: args.academicYear.trim(),
      admissionFeeInr: args.admissionFeeInr,
      monthlyFeeInr: args.monthlyFeeInr,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const createSubject = internalMutation({
  args: {
    classId: v.id("schoolClasses"),
    name: v.string(),
    code: v.string(),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const schoolClass = await ctx.db.get(args.classId);
    if (!schoolClass) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Class not found" });
    }
    const normalizedCode = args.code.trim().toUpperCase();
    const existing = await ctx.db
      .query("subjects")
      .withIndex("by_class_code", (q) =>
        q.eq("classId", args.classId).eq("code", normalizedCode)
      )
      .unique();
    if (existing) {
      throw new ConvexError({ code: "CONFLICT", message: "Subject code already exists in class" });
    }
    return ctx.db.insert("subjects", {
      classId: args.classId,
      name: args.name.trim(),
      code: normalizedCode,
      createdAt: Date.now(),
    });
  },
});

export const createExamTerm = internalMutation({
  args: {
    name: v.string(),
    academicYear: v.string(),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const existing = await ctx.db
      .query("examTerms")
      .withIndex("by_name_year", (q) =>
        q.eq("name", args.name.trim()).eq("academicYear", args.academicYear.trim())
      )
      .unique();
    if (existing) {
      throw new ConvexError({ code: "CONFLICT", message: "Exam term already exists" });
    }
    return ctx.db.insert("examTerms", {
      name: args.name.trim(),
      academicYear: args.academicYear.trim(),
      isActive: args.isActive ?? true,
      createdAt: Date.now(),
    });
  },
});

export const toggleUserLock = internalMutation({
  args: {
    userId: v.id("users"),
    locked: v.boolean(),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    if (admin._id === args.userId && args.locked) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Administrators cannot lock their own account",
      });
    }
    const target = await ctx.db.get(args.userId);
    if (!target) {
      throw new ConvexError({ code: "NOT_FOUND", message: "User not found" });
    }
    const now = Date.now();
    const lockedUntil = args.locked ? now + 24 * 60 * 60 * 1000 : undefined;
    await ctx.db.patch(target._id, {
      lockedUntil,
      failedLoginAttempts: 0,
      updatedAt: now,
    });
    await ctx.db.insert("auditLogs", {
      actorUserId: admin._id,
      actorRole: admin.role,
      action: "USER_LOCK_UPDATED",
      targetEntity: "User",
      targetId: target._id,
      detailsJson: JSON.stringify({ locked: args.locked }),
      createdAt: now,
    });
    return { locked: args.locked, lockedUntil: lockedUntil ?? null };
  },
});

export const publishNotice = internalMutation({
  args: {
    title: v.string(),
    content: v.string(),
    audience: v.union(
      v.literal(NOTICE_AUDIENCES.ALL),
      v.literal(NOTICE_AUDIENCES.TEACHERS),
      v.literal(NOTICE_AUDIENCES.PARENTS)
    ),
    priority: v.union(v.literal("NORMAL"), v.literal("URGENT")),
    whatsappBroadcast: v.boolean(),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const now = Date.now();
    const noticeId = await ctx.db.insert("notices", {
      title: args.title.trim(),
      content: args.content.trim(),
      audience: args.audience,
      priority: args.priority,
      publishedByUserId: admin._id,
      whatsappBroadcast: args.whatsappBroadcast,
      createdAt: now,
    });
    await ctx.db.insert("auditLogs", {
      actorUserId: admin._id,
      actorRole: admin.role,
      action: "NOTICE_PUBLISHED",
      targetEntity: "Notice",
      targetId: noticeId,
      createdAt: now,
    });
    return noticeId;
  },
});
