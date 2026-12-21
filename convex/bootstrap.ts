import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./lib/server";
import { DEMO_RESERVED_EMAILS, ROLES } from "./constants";

export const hasActiveAdmin = internalQuery({
  args: {},
  handler: async (ctx) => {
    const existingAdmin = await ctx.db
      .query("users")
      .withIndex("by_role_active", (q) =>
        q.eq("role", ROLES.ADMIN).eq("isActive", true)
      )
      .first();
    return Boolean(existingAdmin);
  },
});

/**
 * Non-destructive, idempotent initial production administrator provisioning.
 * - Never deletes existing records.
 * - Never creates demo accounts.
 * - Refuses reserved demo email addresses or overwriting existing admin accounts.
 */
export const provisionInitialAdmin = internalMutation({
  args: {
    email: v.string(),
    name: v.string(),
    passwordHash: v.string(),
    schoolName: v.optional(v.string()),
    upiId: v.optional(v.string()),
    payeeName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const normalizedEmail = args.email.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes("@")) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Valid admin email is required" });
    }
    if (DEMO_RESERVED_EMAILS.includes(normalizedEmail)) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Reserved demo emails cannot be used as production admin",
      });
    }
    if (!args.passwordHash.startsWith("$2")) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Password must already be bcrypt-hashed server-side",
      });
    }

    const now = Date.now();
    const existingSettings = await ctx.db
      .query("schoolSettings")
      .withIndex("by_singleton_key", (q) => q.eq("singletonKey", "default"))
      .unique();

    if (!existingSettings) {
      await ctx.db.insert("schoolSettings", {
        singletonKey: "default",
        schoolName: args.schoolName?.trim() || "EduSync Academy",
        schoolCode: "SCH",
        upiId: args.upiId?.trim() || "edusync@upi",
        payeeName: args.payeeName?.trim() || "EduSync Academy",
        requireDobForResults: true,
        lateFeePerDay: 20,
        monthlyDueDay: 10,
        updatedAt: now,
      });
    }

    const existingAdmin = await ctx.db
      .query("users")
      .withIndex("by_role_active", (q) => q.eq("role", ROLES.ADMIN).eq("isActive", true))
      .first();

    if (existingAdmin) {
      return {
        settingsInitialized: true,
        adminCreated: false,
        message: "Existing active administrator preserved; no changes to user accounts.",
      };
    }

    const conflictEmail = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", normalizedEmail))
      .unique();
    if (conflictEmail) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "User with this email already exists; refuse implicit role promotion",
      });
    }

    const adminId = await ctx.db.insert("users", {
      email: normalizedEmail,
      name: args.name.trim() || "School Administrator",
      role: ROLES.ADMIN,
      passwordHash: args.passwordHash,
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditLogs", {
      actorUserId: adminId,
      actorRole: ROLES.ADMIN,
      action: "ADMIN_PROVISIONED",
      targetEntity: "User",
      targetId: adminId,
      detailsJson: JSON.stringify({ email: normalizedEmail }),
      createdAt: now,
    });

    return {
      settingsInitialized: true,
      adminCreated: true,
      adminId,
    };
  },
});
