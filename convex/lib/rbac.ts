import { ConvexError } from "convex/values";
import type { Doc, Id, MutationCtx, QueryCtx } from "./server";
import { ROLES } from "../constants";

type DbCtx = QueryCtx | MutationCtx;

export async function requireAuthenticatedUser(ctx: DbCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity || !identity.subject) {
    throw new ConvexError({ code: "UNAUTHORIZED", message: "Unauthorized" });
  }

  let user: Doc<"users"> | null = null;
  const normalizedId = ctx.db.normalizeId("users", identity.subject);
  if (normalizedId) {
    user = await ctx.db.get(normalizedId);
    if (!user) {
      throw new ConvexError({ code: "UNAUTHORIZED", message: "Account not found" });
    }
  } else if (identity.email) {
    user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", identity.email!.toLowerCase()))
      .unique();
  }

  if (!user) {
    throw new ConvexError({ code: "UNAUTHORIZED", message: "Account not found" });
  }
  if (!user.isActive) {
    throw new ConvexError({ code: "FORBIDDEN", message: "Account is deactivated" });
  }
  if (user.lockedUntil !== undefined && user.lockedUntil > Date.now()) {
    throw new ConvexError({ code: "FORBIDDEN", message: "Account is temporarily locked" });
  }
  if (user.mustChangePassword) {
    throw new ConvexError({
      code: "PASSWORD_CHANGE_REQUIRED",
      message: "Password change required before accessing portal resources",
    });
  }

  const rawIdentity = identity as unknown as { jti?: unknown; iat?: unknown; iatMs?: unknown };
  const iatMs =
    typeof rawIdentity.iatMs === "number"
      ? rawIdentity.iatMs
      : typeof rawIdentity.iat === "number"
      ? rawIdentity.iat * 1000
      : undefined;
  if (
    iatMs !== undefined &&
    user.sessionValidAfterMs !== undefined &&
    iatMs < user.sessionValidAfterMs
  ) {
    throw new ConvexError({ code: "UNAUTHORIZED", message: "Session has been revoked" });
  }
  if (typeof rawIdentity.jti === "string" && rawIdentity.jti.trim()) {
    const revoked = await ctx.db
      .query("revokedTokens")
      .withIndex("by_jti", (q) => q.eq("jti", rawIdentity.jti as string))
      .unique();
    if (revoked) {
      throw new ConvexError({ code: "UNAUTHORIZED", message: "Session has been revoked" });
    }
  }

  return user;
}

export async function requireRole(
  ctx: DbCtx,
  allowedRoles: readonly string[]
): Promise<Doc<"users">> {
  const user = await requireAuthenticatedUser(ctx);
  if (!allowedRoles.includes(user.role)) {
    throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
  }
  return user;
}

export async function requireAdmin(ctx: DbCtx): Promise<Doc<"users">> {
  return requireRole(ctx, [ROLES.ADMIN]);
}

export async function requireTeacherClassAccess(
  ctx: DbCtx,
  teacherId: Id<"users">,
  classId: Id<"schoolClasses">
): Promise<Doc<"teacherAssignments">> {
  const assignment = await ctx.db
    .query("teacherAssignments")
    .withIndex("by_teacher_class", (q) =>
      q.eq("teacherId", teacherId).eq("classId", classId)
    )
    .first();

  if (!assignment) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Forbidden: teacher is not assigned to this class",
    });
  }
  return assignment;
}

export async function requireTeacherSubjectAccess(
  ctx: DbCtx,
  teacherId: Id<"users">,
  classId: Id<"schoolClasses">,
  subjectId: Id<"subjects">
): Promise<Doc<"teacherAssignments">> {
  const assignment = await ctx.db
    .query("teacherAssignments")
    .withIndex("by_teacher_class_subject", (q) =>
      q.eq("teacherId", teacherId).eq("classId", classId).eq("subjectId", subjectId)
    )
    .unique();

  if (!assignment) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Forbidden: teacher is not assigned to this class and subject",
    });
  }
  return assignment;
}

export async function getOwnedStudentOrThrow(
  ctx: DbCtx,
  user: Doc<"users">,
  studentId?: Id<"students">
): Promise<Doc<"students">> {
  if (user.role !== ROLES.PARENT_STUDENT) {
    throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
  }

  const owned = await ctx.db
    .query("students")
    .withIndex("by_parent", (q) => q.eq("parentUserId", user._id))
    .take(25);

  if (owned.length === 0) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "No student linked to this account",
    });
  }

  if (studentId) {
    const match = owned.find((s) => s._id === studentId);
    if (!match) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: student access denied",
      });
    }
    return match;
  }

  return owned.find((s) => s.status === "ACTIVE") ?? owned[0]!;
}
