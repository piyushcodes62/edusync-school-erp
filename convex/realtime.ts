import { v } from "convex/values";
import { query } from "./lib/server";
import {
  getOwnedStudentOrThrow,
  requireAdmin,
  requireAuthenticatedUser,
} from "./lib/rbac";
import {
  INVOICE_STATUSES,
  NOTICE_AUDIENCES,
  ROLES,
  clampPageLimit,
} from "./constants";

export const watchNotices = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await requireAuthenticatedUser(ctx);
    const limit = clampPageLimit(args.limit, 20);
    const allowedAudiences =
      user.role === ROLES.ADMIN
        ? [NOTICE_AUDIENCES.ALL, NOTICE_AUDIENCES.TEACHERS, NOTICE_AUDIENCES.PARENTS]
        : user.role === ROLES.TEACHER
        ? [NOTICE_AUDIENCES.ALL, NOTICE_AUDIENCES.TEACHERS]
        : [NOTICE_AUDIENCES.ALL, NOTICE_AUDIENCES.PARENTS];

    const recent = await ctx.db
      .query("notices")
      .withIndex("by_created")
      .order("desc")
      .take(100);

    return recent
      .filter((n) => allowedAudiences.includes(n.audience as typeof allowedAudiences[number]))
      .slice(0, limit);
  },
});

export const watchWhatsAppOutbox = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const limit = clampPageLimit(args.limit, 25);
    return ctx.db
      .query("whatsAppLogs")
      .order("desc")
      .take(limit);
  },
});

export const watchParentPendingFees = query({
  args: { studentId: v.optional(v.id("students")) },
  handler: async (ctx, args) => {
    const user = await requireAuthenticatedUser(ctx);
    const student = await getOwnedStudentOrThrow(ctx, user, args.studentId);

    const invoices = await ctx.db
      .query("feeInvoices")
      .withIndex("by_student_month", (q) => q.eq("studentId", student._id))
      .take(24);

    return invoices
      .filter((i) => i.status !== INVOICE_STATUSES.PAID)
      .map((i) => ({
        _id: i._id,
        invoiceRef: i.invoiceRef,
        billingMonth: i.billingMonth,
        title: i.title,
        totalAmountInr: i.totalAmountInr,
        status: i.status,
        dueDate: i.dueDate,
      }));
  },
});
