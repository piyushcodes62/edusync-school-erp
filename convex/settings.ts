import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./lib/server";
import { requireAdmin } from "./lib/rbac";

export const getPublicCatalog = internalQuery({
  args: {},
  handler: async (ctx) => {
    const [settings, classes] = await Promise.all([
      ctx.db
        .query("schoolSettings")
        .withIndex("by_singleton_key", (q) => q.eq("singletonKey", "default"))
        .unique(),
      ctx.db.query("schoolClasses").take(100),
    ]);

    return {
      schoolName: settings?.schoolName ?? "Skolora Academy",
      classes: classes.map((c) => ({
        _id: c._id,
        name: c.name,
        section: c.section,
        displayName: c.displayName,
        academicYear: c.academicYear,
        admissionFeeInr: c.admissionFeeInr,
        monthlyFeeInr: c.monthlyFeeInr,
      })),
    };
  },
});

export const getAdminSettings = internalQuery({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return ctx.db
      .query("schoolSettings")
      .withIndex("by_singleton_key", (q) => q.eq("singletonKey", "default"))
      .unique();
  },
});

export const updateSettings = internalMutation({
  args: {
    schoolName: v.optional(v.string()),
    schoolCode: v.optional(v.string()),
    upiId: v.optional(v.string()),
    payeeName: v.optional(v.string()),
    requireDobForResults: v.optional(v.boolean()),
    lateFeePerDay: v.optional(v.number()),
    monthlyDueDay: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);

    if (args.schoolCode !== undefined && !/^[A-Za-z]{2,8}$/.test(args.schoolCode.trim())) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "School code must be 2-8 letters" });
    }
    if (
      args.upiId !== undefined &&
      !/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(args.upiId.trim())
    ) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Invalid UPI ID format" });
    }
    if (args.lateFeePerDay !== undefined && (args.lateFeePerDay < 0 || args.lateFeePerDay > 10000)) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Invalid late fee amount" });
    }
    if (args.monthlyDueDay !== undefined && (args.monthlyDueDay < 1 || args.monthlyDueDay > 28)) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Monthly due day must be between 1 and 28" });
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("schoolSettings")
      .withIndex("by_singleton_key", (q) => q.eq("singletonKey", "default"))
      .unique();

    const patch = {
      ...(args.schoolName !== undefined ? { schoolName: args.schoolName.trim() } : {}),
      ...(args.schoolCode !== undefined ? { schoolCode: args.schoolCode.trim().toUpperCase() } : {}),
      ...(args.upiId !== undefined ? { upiId: args.upiId.trim() } : {}),
      ...(args.payeeName !== undefined ? { payeeName: args.payeeName.trim() } : {}),
      ...(args.requireDobForResults !== undefined
        ? { requireDobForResults: args.requireDobForResults }
        : {}),
      ...(args.lateFeePerDay !== undefined ? { lateFeePerDay: args.lateFeePerDay } : {}),
      ...(args.monthlyDueDay !== undefined ? { monthlyDueDay: args.monthlyDueDay } : {}),
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, patch);
    } else {
      await ctx.db.insert("schoolSettings", {
        singletonKey: "default",
        schoolName: patch.schoolName ?? "Skolora Academy",
        schoolCode: patch.schoolCode ?? "SCH",
        upiId: patch.upiId ?? "skolora@upi",
        payeeName: patch.payeeName ?? "Skolora Academy",
        requireDobForResults: patch.requireDobForResults ?? true,
        lateFeePerDay: patch.lateFeePerDay ?? 20,
        monthlyDueDay: patch.monthlyDueDay ?? 10,
        updatedAt: now,
      });
    }

    await ctx.db.insert("auditLogs", {
      actorUserId: admin._id,
      actorRole: admin.role,
      action: "SETTINGS_UPDATED",
      targetEntity: "SchoolSettings",
      targetId: "default",
      detailsJson: JSON.stringify(patch),
      createdAt: now,
    });

    return { ok: true };
  },
});
