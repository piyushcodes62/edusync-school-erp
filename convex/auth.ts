import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery, query } from "./lib/server";
import { requireAuthenticatedUser } from "./lib/rbac";

export const getCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const user = await requireAuthenticatedUser(ctx).catch(() => null);
    if (!user) return null;

    return {
      _id: user._id,
      email: user.email,
      name: user.name,
      phone: user.phone ?? null,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    };
  },
});

export const findUserForLogin = internalQuery({
  args: { identifier: v.string() },
  handler: async (ctx, { identifier }) => {
    const trimmed = identifier.trim();
    if (!trimmed) return null;

    if (trimmed.includes("@")) {
      return ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", trimmed.toLowerCase()))
        .unique();
    }

    const student = await ctx.db
      .query("students")
      .withIndex("by_school_id", (q) => q.eq("schoolId", trimmed.toUpperCase()))
      .unique();
    if (!student) return null;
    return ctx.db.get(student.parentUserId);
  },
});

export const recordLoginAttempt = internalMutation({
  args: {
    userId: v.optional(v.id("users")),
    identifier: v.string(),
    success: v.boolean(),
    reason: v.optional(v.string()),
    maxAttempts: v.number(),
    lockoutDurationMs: v.number(),
    ipAddress: v.optional(v.string()),
    userAgent: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    if (!args.userId) {
      await ctx.db.insert("auditLogs", {
        action: "AUTH_FAILURE",
        targetEntity: "User",
        detailsJson: JSON.stringify({
          identifier: args.identifier,
          reason: args.reason ?? "USER_NOT_FOUND",
        }),
        ipAddress: args.ipAddress,
        userAgent: args.userAgent,
        createdAt: now,
      });
      return { locked: false };
    }

    const user = await ctx.db.get(args.userId);
    if (!user) return { locked: false };

    if (args.success) {
      await ctx.db.patch(user._id, {
        failedLoginAttempts: 0,
        lockedUntil: undefined,
        lastLoginAt: now,
        updatedAt: now,
      });
      await ctx.db.insert("auditLogs", {
        actorUserId: user._id,
        actorRole: user.role,
        action: "AUTH_SUCCESS",
        targetEntity: "User",
        targetId: user._id,
        ipAddress: args.ipAddress,
        userAgent: args.userAgent,
        createdAt: now,
      });
      return { locked: false };
    }

    const nextAttempts = user.failedLoginAttempts + 1;
    const shouldLock = nextAttempts >= args.maxAttempts;
    const lockedUntil = shouldLock ? now + args.lockoutDurationMs : undefined;

    await ctx.db.patch(user._id, {
      failedLoginAttempts: nextAttempts,
      lockedUntil,
      updatedAt: now,
    });

    await ctx.db.insert("auditLogs", {
      actorUserId: user._id,
      actorRole: user.role,
      action: shouldLock ? "AUTH_LOCKOUT" : "AUTH_FAILURE",
      targetEntity: "User",
      targetId: user._id,
      detailsJson: JSON.stringify({
        failedLoginAttempts: nextAttempts,
        reason: args.reason,
      }),
      ipAddress: args.ipAddress,
      userAgent: args.userAgent,
      createdAt: now,
    });

    return { locked: shouldLock };
  },
});

export const updateUserPasswordHash = internalMutation({
  args: {
    userId: v.id("users"),
    newPasswordHash: v.string(),
    ipAddress: v.optional(v.string()),
    userAgent: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user) {
      throw new ConvexError({ code: "NOT_FOUND", message: "User not found" });
    }
    const now = Date.now();
    await ctx.db.patch(user._id, {
      passwordHash: args.newPasswordHash,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntil: undefined,
      updatedAt: now,
    });
    await ctx.db.insert("auditLogs", {
      actorUserId: user._id,
      actorRole: user.role,
      action: "PASSWORD_CHANGED",
      targetEntity: "User",
      targetId: user._id,
      ipAddress: args.ipAddress,
      userAgent: args.userAgent,
      createdAt: now,
    });
    return { ok: true };
  },
});
