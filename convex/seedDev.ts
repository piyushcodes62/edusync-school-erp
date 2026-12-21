import { ConvexError, v } from "convex/values";
import { internalMutation } from "./lib/server";

/**
 * Restricted development-only helper. Rejects execution unless explicit dev flag
 * is confirmed and Convex env confirms non-production deployment.
 */
export const insertDevDemoUserIfEmpty = internalMutation({
  args: {
    allowDevSeed: v.boolean(),
    email: v.string(),
    name: v.string(),
    role: v.union(
      v.literal("ADMIN"),
      v.literal("TEACHER"),
      v.literal("PARENT_STUDENT")
    ),
    passwordHash: v.string(),
  },
  handler: async (ctx, args) => {
    if (!args.allowDevSeed || process.env.CONVEX_CLOUD_ENV === "production") {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Development demo seeding is forbidden in production",
      });
    }

    const normalized = args.email.trim().toLowerCase();
    const existing = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", normalized))
      .unique();
    if (existing) return existing._id;

    const now = Date.now();
    return ctx.db.insert("users", {
      email: normalized,
      name: args.name,
      role: args.role,
      passwordHash: args.passwordHash,
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      createdAt: now,
      updatedAt: now,
    });
  },
});
