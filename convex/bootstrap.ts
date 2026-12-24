import { ConvexError, v } from "convex/values";
import type { MutationCtx, QueryCtx } from "./lib/server";
import { internalMutation, internalQuery } from "./lib/server";
import { DEMO_RESERVED_EMAILS, ROLES } from "./constants";

async function findAnyAdminUsers(ctx: QueryCtx | MutationCtx) {
  return ctx.db
    .query("users")
    .withIndex("by_role_active", (q) => q.eq("role", ROLES.ADMIN))
    .take(50);
}

/**
 * Checks whether ANY active administrator exists (legacy compatibility).
 */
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
 * Checks ALL administrator accounts (both active AND inactive) to prevent
 * duplicate or accidental re-provisioning when an admin is deactivated.
 */
export const hasAnyAdmin = internalQuery({
  args: {},
  handler: async (ctx) => {
    const admins = await findAnyAdminUsers(ctx);
    const activeCount = admins.filter((u) => u.isActive).length;
    const inactiveCount = admins.length - activeCount;
    return {
      exists: admins.length > 0,
      totalCount: admins.length,
      activeCount,
      inactiveCount,
    };
  },
});

/**
 * Non-destructive, idempotent initial production administrator provisioning.
 * - Checks ALL existing ADMIN accounts (active AND inactive) before inserting.
 * - Never deletes existing records or overwrites user accounts.
 * - Never creates demo accounts or allows reserved demo emails.
 * - Requires explicit `allowRecovery: true` + `recoveryJustification` for any
 *   recovery provisioning when an inactive admin already exists and no active admin exists.
 * - Serialized atomically inside a single Convex mutation transaction.
 */
export const provisionInitialAdmin = internalMutation({
  args: {
    email: v.string(),
    name: v.string(),
    passwordHash: v.string(),
    schoolName: v.optional(v.string()),
    upiId: v.optional(v.string()),
    payeeName: v.optional(v.string()),
    allowRecovery: v.optional(v.boolean()),
    recoveryJustification: v.optional(v.string()),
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

    const allAdmins = await findAnyAdminUsers(ctx);
    const activeAdmins = allAdmins.filter((u) => u.isActive);
    const inactiveAdmins = allAdmins.filter((u) => !u.isActive);

    if (activeAdmins.length > 0) {
      await ctx.db.insert("auditLogs", {
        actorRole: ROLES.ADMIN,
        action: "ADMIN_PROVISION_SKIPPED",
        targetEntity: "User",
        detailsJson: JSON.stringify({
          reason: "ACTIVE_ADMIN_EXISTS",
          activeAdminCount: activeAdmins.length,
        }),
        createdAt: now,
      });
      return {
        settingsInitialized: true,
        adminCreated: false,
        reason: "ACTIVE_ADMIN_EXISTS",
        message: "Existing active administrator preserved; no changes to user accounts.",
      };
    }

    if (inactiveAdmins.length > 0) {
      const justification = args.recoveryJustification?.trim() ?? "";
      if (!args.allowRecovery || justification.length < 10) {
        await ctx.db.insert("auditLogs", {
          actorRole: ROLES.ADMIN,
          action: "ADMIN_PROVISION_BLOCKED",
          targetEntity: "User",
          detailsJson: JSON.stringify({
            reason: "INACTIVE_ADMIN_EXISTS",
            inactiveAdminCount: inactiveAdmins.length,
          }),
          createdAt: now,
        });
        throw new ConvexError({
          code: "CONFLICT",
          message:
            "An inactive administrator account already exists. Duplicate provisioning is blocked without explicit allowRecovery authorization and justification.",
        });
      }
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
      action: inactiveAdmins.length > 0 ? "ADMIN_RECOVERY_PROVISIONED" : "ADMIN_PROVISIONED",
      targetEntity: "User",
      targetId: adminId,
      detailsJson: JSON.stringify({
        email: normalizedEmail,
        recovery: inactiveAdmins.length > 0,
        ...(inactiveAdmins.length > 0
          ? { recoveryJustification: args.recoveryJustification?.trim() }
          : {}),
      }),
      createdAt: now,
    });

    return {
      settingsInitialized: true,
      adminCreated: true,
      adminId,
      recovery: inactiveAdmins.length > 0,
    };
  },
});
