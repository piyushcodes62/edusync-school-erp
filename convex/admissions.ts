import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { internalMutation, internalQuery } from "./lib/server";
import { requireAdmin } from "./lib/rbac";
import {
  ADMISSION_STATUSES,
  INVOICE_STATUSES,
  PAYMENT_STATUSES,
  PAYMENT_TARGET_TYPES,
  ROLES,
} from "./constants";

export const listApplications = internalQuery({
  args: {
    status: v.optional(v.string()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    if (args.status) {
      return ctx.db
        .query("admissionApplications")
        .withIndex("by_status_created", (q) => q.eq("status", args.status!))
        .order("desc")
        .paginate(args.paginationOpts);
    }
    return ctx.db
      .query("admissionApplications")
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

export const createApplicationInternal = internalMutation({
  args: {
    applicationNumber: v.string(),
    studentName: v.string(),
    dob: v.string(),
    gender: v.string(),
    classId: v.id("schoolClasses"),
    parentName: v.string(),
    parentWhatsapp: v.string(),
    parentEmail: v.string(),
    address: v.string(),
    birthCertFileId: v.optional(v.id("uploadedFiles")),
    photoFileId: v.optional(v.id("uploadedFiles")),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const schoolClass = await ctx.db.get(args.classId);
    if (!schoolClass) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Selected class not found" });
    }

    const now = Date.now();
    // Fee amount is always computed server-side from schoolClasses
    const feeAmountInr = schoolClass.admissionFeeInr;

    const admissionId = await ctx.db.insert("admissionApplications", {
      applicationNumber: args.applicationNumber,
      studentName: args.studentName.trim(),
      dob: args.dob.trim(),
      gender: args.gender,
      classId: schoolClass._id,
      parentName: args.parentName.trim(),
      parentWhatsapp: args.parentWhatsapp.trim(),
      parentEmail: args.parentEmail.trim().toLowerCase(),
      address: args.address.trim(),
      birthCertFileId: args.birthCertFileId,
      photoFileId: args.photoFileId,
      feeAmountInr,
      status: ADMISSION_STATUSES.PENDING_PAYMENT,
      createdAt: now,
      updatedAt: now,
    });

    const transactionId = await ctx.db.insert("paymentTransactions", {
      targetType: PAYMENT_TARGET_TYPES.ADMISSION,
      admissionId,
      amountInr: feeAmountInr,
      method: "UPI_UTR",
      status: PAYMENT_STATUSES.INITIATED,
      idempotencyKey: args.idempotencyKey,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditLogs", {
      action: "ADMISSION_SUBMITTED",
      targetEntity: "AdmissionApplication",
      targetId: admissionId,
      detailsJson: JSON.stringify({
        applicationNumber: args.applicationNumber,
        feeAmountInr,
      }),
      createdAt: now,
    });

    return { admissionId, transactionId, feeAmountInr };
  },
});

export const submitUtrInternal = internalMutation({
  args: {
    transactionId: v.id("paymentTransactions"),
    utrNumber: v.string(),
    proofFileId: v.optional(v.id("uploadedFiles")),
    actorUserId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const normalizedUtr = args.utrNumber.trim().toUpperCase();
    const tx = await ctx.db.get(args.transactionId);
    if (!tx) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Payment transaction not found" });
    }
    if (tx.status === PAYMENT_STATUSES.PAID) {
      throw new ConvexError({ code: "CONFLICT", message: "Transaction is already paid" });
    }

    const dupUtr = await ctx.db
      .query("paymentTransactions")
      .withIndex("by_utr", (q) => q.eq("utrNumber", normalizedUtr))
      .first();
    if (dupUtr && dupUtr._id !== tx._id) {
      throw new ConvexError({ code: "CONFLICT", message: "UTR number already used" });
    }

    const now = Date.now();
    await ctx.db.patch(tx._id, {
      status: PAYMENT_STATUSES.UNDER_REVIEW,
      method: "UPI_UTR",
      utrNumber: normalizedUtr,
      proofFileId: args.proofFileId,
      rejectionReason: undefined,
      updatedAt: now,
    });

    if (tx.admissionId) {
      await ctx.db.patch(tx.admissionId, {
        status: ADMISSION_STATUSES.UNDER_REVIEW,
        rejectionReason: undefined,
        updatedAt: now,
      });
    } else if (tx.feeInvoiceId) {
      await ctx.db.patch(tx.feeInvoiceId, {
        status: INVOICE_STATUSES.UNDER_REVIEW,
        updatedAt: now,
      });
    }

    await ctx.db.insert("auditLogs", {
      actorUserId: args.actorUserId,
      action: "PAYMENT_UTR_SUBMITTED",
      targetEntity: "PaymentTransaction",
      targetId: tx._id,
      detailsJson: JSON.stringify({ utrNumber: normalizedUtr }),
      createdAt: now,
    });

    return { ok: true };
  },
});

export const settlePaymentAtomic = internalMutation({
  args: {
    transactionId: v.id("paymentTransactions"),
    method: v.optional(v.string()),
    gatewayPaymentId: v.optional(v.string()),
    rawWebhookJson: v.optional(v.string()),
    verifiedByUserId: v.optional(v.id("users")),
    generatedParentPasswordHash: v.optional(v.string()),
    currentYear: v.number(),
  },
  handler: async (ctx, args) => {
    const existingTx = await ctx.db.get(args.transactionId);
    if (!existingTx) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Payment transaction not found" });
    }

    if (existingTx.status === PAYMENT_STATUSES.PAID) {
      const adm = existingTx.admissionId ? await ctx.db.get(existingTx.admissionId) : null;
      return {
        alreadySettled: true,
        schoolId: adm?.schoolId ?? null,
        studentId: adm?.studentId ?? null,
      };
    }

    if (
      existingTx.status !== PAYMENT_STATUSES.INITIATED &&
      existingTx.status !== PAYMENT_STATUSES.UNDER_REVIEW
    ) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Transaction cannot be settled from its current state",
      });
    }

    if (args.gatewayPaymentId) {
      const dupGateway = await ctx.db
        .query("paymentTransactions")
        .withIndex("by_gateway_payment", (q) => q.eq("gatewayPaymentId", args.gatewayPaymentId!))
        .first();
      if (dupGateway && dupGateway._id !== existingTx._id && dupGateway.status === PAYMENT_STATUSES.PAID) {
        throw new ConvexError({
          code: "CONFLICT",
          message: "Gateway payment ID has already been redeemed",
        });
      }
    }

    const now = Date.now();
    await ctx.db.patch(existingTx._id, {
      status: PAYMENT_STATUSES.PAID,
      method: args.method ?? existingTx.method,
      gatewayPaymentId: args.gatewayPaymentId ?? existingTx.gatewayPaymentId,
      rawWebhookJson: args.rawWebhookJson ?? existingTx.rawWebhookJson,
      verifiedByUserId: args.verifiedByUserId,
      verifiedAt: now,
      updatedAt: now,
    });

    if (
      existingTx.targetType === PAYMENT_TARGET_TYPES.FEE_INVOICE &&
      existingTx.feeInvoiceId
    ) {
      await ctx.db.patch(existingTx.feeInvoiceId, {
        status: INVOICE_STATUSES.PAID,
        paidAt: now,
        updatedAt: now,
      });

      await ctx.db.insert("auditLogs", {
        actorUserId: args.verifiedByUserId,
        action: "PAYMENT_VERIFIED",
        targetEntity: "PaymentTransaction",
        targetId: existingTx._id,
        detailsJson: JSON.stringify({ feeInvoiceId: existingTx.feeInvoiceId }),
        createdAt: now,
      });

      return { alreadySettled: false, schoolId: null, studentId: null };
    }

    if (!existingTx.admissionId) {
      return { alreadySettled: false, schoolId: null, studentId: null };
    }

    const admission = await ctx.db.get(existingTx.admissionId);
    if (!admission) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Admission not found" });
    }
    if (admission.schoolId && admission.studentId) {
      return {
        alreadySettled: false,
        schoolId: admission.schoolId,
        studentId: admission.studentId,
      };
    }

    // Generate sequential SCH-<YEAR>-<4-DIGIT-SEQ> inside ACID mutation
    const settings = await ctx.db
      .query("schoolSettings")
      .withIndex("by_singleton_key", (q) => q.eq("singletonKey", "default"))
      .unique();
    const schoolCode = settings?.schoolCode ?? "SCH";

    const seqRow = await ctx.db
      .query("schoolIdSequences")
      .withIndex("by_year", (q) => q.eq("year", args.currentYear))
      .unique();
    const nextSeq = (seqRow?.lastSeq ?? 0) + 1;
    if (seqRow) {
      await ctx.db.patch(seqRow._id, { lastSeq: nextSeq, updatedAt: now });
    } else {
      await ctx.db.insert("schoolIdSequences", {
        year: args.currentYear,
        lastSeq: nextSeq,
        updatedAt: now,
      });
    }

    const schoolId = `${schoolCode}-${args.currentYear}-${String(nextSeq).padStart(4, "0")}`;

    const parentEmail = admission.parentEmail.toLowerCase();
    let parentUser = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", parentEmail))
      .unique();

    let parentUserId = parentUser?._id;
    if (!parentUserId) {
      if (!args.generatedParentPasswordHash) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: "Parent temporary password hash is required to provision account",
        });
      }
      parentUserId = await ctx.db.insert("users", {
        email: parentEmail,
        name: admission.parentName,
        phone: admission.parentWhatsapp,
        passwordHash: args.generatedParentPasswordHash,
        role: ROLES.PARENT_STUDENT,
        isActive: true,
        mustChangePassword: true,
        failedLoginAttempts: 0,
        createdAt: now,
        updatedAt: now,
      });
    }

    const studentId = await ctx.db.insert("students", {
      schoolId,
      name: admission.studentName,
      dob: admission.dob,
      gender: admission.gender,
      classId: admission.classId,
      parentUserId,
      parentName: admission.parentName,
      parentWhatsapp: admission.parentWhatsapp,
      parentEmail,
      address: admission.address,
      photoFileId: admission.photoFileId,
      birthCertFileId: admission.birthCertFileId,
      status: "ACTIVE",
      admittedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    if (admission.birthCertFileId) {
      await ctx.db.patch(admission.birthCertFileId, { ownerStudentId: studentId });
    }
    if (admission.photoFileId) {
      await ctx.db.patch(admission.photoFileId, { ownerStudentId: studentId });
    }

    await ctx.db.patch(admission._id, {
      status: ADMISSION_STATUSES.CONFIRMED,
      schoolId,
      studentId,
      updatedAt: now,
    });

    await ctx.db.insert("auditLogs", {
      actorUserId: args.verifiedByUserId,
      action: "SCHOOL_ID_ISSUED",
      targetEntity: "Student",
      targetId: studentId,
      detailsJson: JSON.stringify({ schoolId, admissionId: admission._id }),
      createdAt: now,
    });

    return { alreadySettled: false, schoolId, studentId };
  },
});

export const rejectTransaction = internalMutation({
  args: {
    transactionId: v.id("paymentTransactions"),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const tx = await ctx.db.get(args.transactionId);
    if (!tx) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Transaction not found" });
    }
    if (tx.status === PAYMENT_STATUSES.PAID) {
      throw new ConvexError({ code: "CONFLICT", message: "Cannot reject paid transaction" });
    }

    const now = Date.now();
    await ctx.db.patch(tx._id, {
      status: PAYMENT_STATUSES.REJECTED,
      rejectionReason: args.reason.trim() || "Rejected by administrator",
      verifiedByUserId: admin._id,
      verifiedAt: now,
      updatedAt: now,
    });

    if (tx.admissionId) {
      await ctx.db.patch(tx.admissionId, {
        status: ADMISSION_STATUSES.PENDING_PAYMENT,
        rejectionReason: args.reason.trim() || "Rejected by administrator",
        updatedAt: now,
      });
    } else if (tx.feeInvoiceId) {
      await ctx.db.patch(tx.feeInvoiceId, {
        status: INVOICE_STATUSES.PENDING,
        updatedAt: now,
      });
    }

    await ctx.db.insert("auditLogs", {
      actorUserId: admin._id,
      actorRole: admin.role,
      action: "PAYMENT_REJECTED",
      targetEntity: "PaymentTransaction",
      targetId: tx._id,
      detailsJson: JSON.stringify({ reason: args.reason }),
      createdAt: now,
    });

    return { rejected: true };
  },
});
