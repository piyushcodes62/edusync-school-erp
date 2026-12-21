import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./lib/server";
import { isoOrNull, isoString, resolveDoc } from "./lib/resolve";

function assertNotProduction() {
  if (process.env.CONVEX_CLOUD_ENV === "production") {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Test helpers are forbidden in production deployments",
    });
  }
}

export const getSequenceLastSeq = internalQuery({
  args: { year: v.number() },
  handler: async (ctx, args) => {
    assertNotProduction();
    const seq = await ctx.db
      .query("schoolIdSequences")
      .withIndex("by_year", (q) => q.eq("year", args.year))
      .unique();
    return seq?.lastSeq ?? null;
  },
});

export const setSequenceLastSeq = internalMutation({
  args: { year: v.number(), lastSeq: v.number() },
  handler: async (ctx, args) => {
    assertNotProduction();
    const now = Date.now();
    const seq = await ctx.db
      .query("schoolIdSequences")
      .withIndex("by_year", (q) => q.eq("year", args.year))
      .unique();
    if (seq) {
      await ctx.db.patch(seq._id, { lastSeq: args.lastSeq, updatedAt: now });
    } else {
      await ctx.db.insert("schoolIdSequences", {
        year: args.year,
        lastSeq: args.lastSeq,
        updatedAt: now,
      });
    }
  },
});

export const cleanupTestArtifacts = internalMutation({
  args: {
    quizAttemptIds: v.array(v.string()),
    leaveIds: v.array(v.string()),
    noticeIds: v.array(v.string()),
    transactionIds: v.array(v.string()),
    admissionIds: v.array(v.string()),
    invoiceIds: v.array(v.string()),
    studentIds: v.array(v.string()),
    userIds: v.array(v.string()),
    fileIds: v.array(v.string()),
    sinceMs: v.number(),
    restoreSeqYear: v.number(),
    restoreSeqLastSeq: v.number(),
  },
  handler: async (ctx, args) => {
    assertNotProduction();

    for (const id of args.quizAttemptIds) {
      const d = await resolveDoc(ctx, "quizAttempts", id);
      if (d) await ctx.db.delete(d._id);
    }
    for (const id of args.leaveIds) {
      const d = await resolveDoc(ctx, "leaveApplications", id);
      if (d) await ctx.db.delete(d._id);
    }
    for (const id of args.noticeIds) {
      const d = await resolveDoc(ctx, "notices", id);
      if (d) await ctx.db.delete(d._id);
    }
    for (const id of args.transactionIds) {
      const d = await resolveDoc(ctx, "paymentTransactions", id);
      if (d) await ctx.db.delete(d._id);
    }
    for (const id of args.admissionIds) {
      const adm = await resolveDoc(ctx, "admissionApplications", id);
      if (adm) {
        const txs = await ctx.db
          .query("paymentTransactions")
          .withIndex("by_admission", (q) => q.eq("admissionId", adm._id))
          .take(50);
        for (const t of txs) await ctx.db.delete(t._id);
        await ctx.db.delete(adm._id);
      }
    }
    for (const id of args.invoiceIds) {
      const inv = await resolveDoc(ctx, "feeInvoices", id);
      if (inv) {
        const txs = await ctx.db
          .query("paymentTransactions")
          .withIndex("by_fee_invoice", (q) => q.eq("feeInvoiceId", inv._id))
          .take(50);
        for (const t of txs) await ctx.db.delete(t._id);
        await ctx.db.delete(inv._id);
      }
    }
    for (const id of args.studentIds) {
      const d = await resolveDoc(ctx, "students", id);
      if (d) await ctx.db.delete(d._id);
    }
    for (const id of args.userIds) {
      const d = await resolveDoc(ctx, "users", id);
      if (d) await ctx.db.delete(d._id);
    }
    for (const id of args.fileIds) {
      const d = await resolveDoc(ctx, "uploadedFiles", id);
      if (d) await ctx.db.delete(d._id);
    }

    const recentAudits = await ctx.db
      .query("auditLogs")
      .filter((q) => q.gte(q.field("createdAt"), args.sinceMs))
      .take(500);
    for (const a of recentAudits) {
      await ctx.db.delete(a._id);
    }

    const recentWa = await ctx.db
      .query("whatsAppLogs")
      .filter((q) => q.gte(q.field("createdAt"), args.sinceMs))
      .take(500);
    for (const w of recentWa) {
      await ctx.db.delete(w._id);
    }

    const seq = await ctx.db
      .query("schoolIdSequences")
      .withIndex("by_year", (q) => q.eq("year", args.restoreSeqYear))
      .unique();
    if (seq) {
      await ctx.db.patch(seq._id, {
        lastSeq: args.restoreSeqLastSeq,
        updatedAt: Date.now(),
      });
    }
    return { ok: true };
  },
});

export const createUserForTest = internalMutation({
  args: {
    email: v.string(),
    name: v.string(),
    passwordHash: v.string(),
    role: v.union(v.literal("ADMIN"), v.literal("TEACHER"), v.literal("PARENT_STUDENT")),
    isActive: v.boolean(),
    mustChangePassword: v.boolean(),
  },
  handler: async (ctx, args) => {
    assertNotProduction();
    const now = Date.now();
    const id = await ctx.db.insert("users", {
      email: args.email.trim().toLowerCase(),
      name: args.name,
      passwordHash: args.passwordHash,
      role: args.role,
      isActive: args.isActive,
      mustChangePassword: args.mustChangePassword,
      failedLoginAttempts: 0,
      createdAt: now,
      updatedAt: now,
    });
    return { id, email: args.email.trim().toLowerCase() };
  },
});

export const getUserByIdOrEmailForTest = internalQuery({
  args: { idOrEmail: v.string() },
  handler: async (ctx, args) => {
    assertNotProduction();
    const user = args.idOrEmail.includes("@")
      ? await ctx.db
          .query("users")
          .withIndex("by_email", (q) =>
            q.eq("email", args.idOrEmail.trim().toLowerCase())
          )
          .unique()
      : await resolveDoc(ctx, "users", args.idOrEmail);
    if (!user) return null;
    return {
      id: user._id,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      mustChangePassword: user.mustChangePassword,
      failedLoginAttempts: user.failedLoginAttempts,
      lockedUntil: isoOrNull(user.lockedUntil),
    };
  },
});

export const getUserCountForTest = internalQuery({
  args: {},
  handler: async (ctx) => {
    assertNotProduction();
    const users = await ctx.db.query("users").collect();
    return users.length;
  },
});

export const getUploadedFileForTest = internalQuery({
  args: { fileId: v.string() },
  handler: async (ctx, args) => {
    assertNotProduction();
    const f = await resolveDoc(ctx, "uploadedFiles", args.fileId);
    if (!f) return null;
    const ownerStudent = f.ownerStudentId ? await ctx.db.get(f.ownerStudentId) : null;
    return {
      id: f._id,
      storageKey: f.storageKey,
      ownerStudentId: ownerStudent?.legacyId ?? f.ownerStudentId ?? null,
      ownerClassId: f.ownerClassId ?? null,
      uploadedByUserId: f.uploadedByUserId ?? null,
    };
  },
});

export const getAuditLogsForTest = internalQuery({
  args: { targetIds: v.array(v.string()) },
  handler: async (ctx, args) => {
    assertNotProduction();
    const targetSet = new Set(args.targetIds);
    const logs = await ctx.db.query("auditLogs").order("desc").take(250);
    return logs
      .filter((l) => l.targetId && targetSet.has(l.targetId))
      .reverse()
      .map((l) => ({
        id: l._id,
        action: l.action,
        targetId: l.targetId ?? null,
        createdAt: isoString(l.createdAt),
      }));
  },
});

export const getAdmissionForTest = internalQuery({
  args: { admissionId: v.string() },
  handler: async (ctx, args) => {
    assertNotProduction();
    const a = await resolveDoc(ctx, "admissionApplications", args.admissionId);
    if (!a) return null;
    return {
      id: a._id,
      status: a.status,
      schoolId: a.schoolId ?? null,
      studentId: a.studentId ?? null,
    };
  },
});

export const createFeeInvoiceForTest = internalMutation({
  args: {
    invoiceRef: v.string(),
    studentId: v.string(),
    billingMonth: v.string(),
    title: v.string(),
    amountInr: v.number(),
    dueDateMs: v.number(),
    status: v.string(),
  },
  handler: async (ctx, args) => {
    assertNotProduction();
    const student = await resolveDoc(ctx, "students", args.studentId);
    if (!student) throw new ConvexError({ code: "NOT_FOUND", message: "Student not found" });
    const now = Date.now();
    const id = await ctx.db.insert("feeInvoices", {
      invoiceRef: args.invoiceRef,
      studentId: student._id,
      billingMonth: args.billingMonth,
      title: args.title,
      breakdownItems: [{ label: "Tuition", amountInr: args.amountInr }],
      baseAmountInr: args.amountInr,
      lateFeeInr: 0,
      totalAmountInr: args.amountInr,
      dueDate: args.dueDateMs,
      status: args.status,
      createdAt: now,
      updatedAt: now,
    });
    return { id };
  },
});

export const createTransactionForTest = internalMutation({
  args: {
    feeInvoiceId: v.string(),
    amountInr: v.number(),
    method: v.string(),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    assertNotProduction();
    const inv = await resolveDoc(ctx, "feeInvoices", args.feeInvoiceId);
    if (!inv) throw new ConvexError({ code: "NOT_FOUND", message: "Invoice not found" });
    const now = Date.now();
    const id = await ctx.db.insert("paymentTransactions", {
      targetType: "FEE_INVOICE",
      feeInvoiceId: inv._id,
      amountInr: args.amountInr,
      method: args.method,
      status: "INITIATED",
      idempotencyKey: args.idempotencyKey,
      createdAt: now,
      updatedAt: now,
    });
    return { id };
  },
});

export const updateAttemptExpiresForTest = internalMutation({
  args: { attemptId: v.string(), expiresAtMs: v.number() },
  handler: async (ctx, args) => {
    assertNotProduction();
    const att = await resolveDoc(ctx, "quizAttempts", args.attemptId);
    if (!att) throw new ConvexError({ code: "NOT_FOUND", message: "Attempt not found" });
    await ctx.db.patch(att._id, {
      expiresAt: args.expiresAtMs,
      updatedAt: Date.now(),
    });
  },
});

export const updateCurrentMonthRemindersForTest = internalMutation({
  args: { billingMonth: v.string() },
  handler: async (ctx, args) => {
    assertNotProduction();
    const invoices = await ctx.db.query("feeInvoices").take(200);
    const matching = invoices.filter(
      (i) =>
        i.billingMonth === args.billingMonth &&
        (i.status === "PENDING" || i.status === "OVERDUE")
    );
    for (const i of matching) {
      await ctx.db.patch(i._id, { lastReminderAt: undefined });
    }
    const first = matching[0] ?? null;
    if (!first) return { firstId: null, hasReminderAfterUpdate: false };
    await ctx.db.patch(first._id, { lastReminderAt: Date.now() });
    const updated = await ctx.db.get(first._id);
    return {
      firstId: first._id,
      hasReminderAfterUpdate: Boolean(updated?.lastReminderAt),
    };
  },
});
