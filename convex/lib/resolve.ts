import { ConvexError } from "convex/values";
import type { Doc, Id, MutationCtx, QueryCtx } from "./server";

export type Ctx = QueryCtx | MutationCtx;

export type LegacyTableName =
  | "users"
  | "schoolClasses"
  | "subjects"
  | "teacherAssignments"
  | "uploadedFiles"
  | "students"
  | "admissionApplications"
  | "feeInvoices"
  | "paymentTransactions"
  | "attendanceRecords"
  | "leaveApplications"
  | "examTerms"
  | "examMarks"
  | "studyModules"
  | "moduleProgress"
  | "quizTests"
  | "quizQuestions"
  | "quizAttempts"
  | "homeworks"
  | "timetableEntries"
  | "notices"
  | "whatsAppLogs"
  | "auditLogs";

/**
 * Resolves either a native Convex document ID or a migrated Prisma `legacyId`.
 */
export async function resolveDoc<T extends LegacyTableName>(
  ctx: Ctx,
  table: T,
  rawId: string | undefined | null
): Promise<Doc<T> | null> {
  if (!rawId) return null;
  const trimmed = rawId.trim();
  if (!trimmed) return null;

  const normalized = ctx.db.normalizeId(table, trimmed);
  if (normalized) {
    const direct = await ctx.db.get(normalized);
    if (direct) return direct;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const byLegacy = await (ctx.db.query(table) as any)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .withIndex("by_legacy_id", (q: any) => q.eq("legacyId", trimmed))
    .unique();

  return (byLegacy as Doc<T> | null) ?? null;
}

export async function resolveIdOrThrow<T extends LegacyTableName>(
  ctx: Ctx,
  table: T,
  rawId: string,
  notFoundMessage = "Record not found"
): Promise<Doc<T>> {
  const doc = await resolveDoc(ctx, table, rawId);
  if (!doc) {
    throw new ConvexError({ code: "NOT_FOUND", message: notFoundMessage });
  }
  return doc;
}

export function isoOrNull(ms: number | undefined | null): string | null {
  return typeof ms === "number" && Number.isFinite(ms)
    ? new Date(ms).toISOString()
    : null;
}

export function isoString(ms: number | undefined | null): string {
  return typeof ms === "number" && Number.isFinite(ms)
    ? new Date(ms).toISOString()
    : new Date().toISOString();
}

export async function getSchoolSettingsDoc(ctx: Ctx) {
  return ctx.db
    .query("schoolSettings")
    .withIndex("by_singleton_key", (q) => q.eq("singletonKey", "default"))
    .unique();
}

export async function allocateSchoolIdSequence(
  ctx: MutationCtx,
  schoolCode: string,
  year: number
): Promise<string> {
  const existing = await ctx.db
    .query("schoolIdSequences")
    .withIndex("by_year", (q) => q.eq("year", year))
    .unique();

  const now = Date.now();
  let nextSeq: number;
  if (existing) {
    nextSeq = existing.lastSeq + 1;
    await ctx.db.patch(existing._id, { lastSeq: nextSeq, updatedAt: now });
  } else {
    nextSeq = 1;
    await ctx.db.insert("schoolIdSequences", {
      year,
      lastSeq: nextSeq,
      updatedAt: now,
    });
  }

  return `${schoolCode.trim().toUpperCase()}-${year}-${String(nextSeq).padStart(4, "0")}`;
}

export async function getOwnedStudentsForParent(
  ctx: Ctx,
  userId: Id<"users">
): Promise<Doc<"students">[]> {
  const students = await ctx.db
    .query("students")
    .withIndex("by_parent", (q) => q.eq("parentUserId", userId))
    .take(25);
  return students.sort((a, b) => a.createdAt - b.createdAt);
}
