import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./lib/server";
import {
  allocateSchoolIdSequence,
  getSchoolSettingsDoc,
  isoOrNull,
  isoString,
  resolveDoc,
} from "./lib/resolve";
import {
  ADMISSION_STATUSES,
  INVOICE_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PAYMENT_TARGET_TYPES,
  ROLES,
  UPLOAD_PURPOSES,
  clampPageLimit,
} from "./constants";

function formatTransaction(
  t: {
    _id: string;
    targetType: string;
    admissionId?: string;
    feeInvoiceId?: string;
    amountInr: number;
    method: string;
    status: string;
    utrNumber?: string;
    gatewayOrderId?: string;
    gatewayPaymentId?: string;
    idempotencyKey: string;
    proofFileId?: string;
    verifiedByUserId?: string;
    verifiedAt?: number;
    rejectionReason?: string;
    rawWebhookJson?: string;
    createdAt: number;
    updatedAt: number;
  }
) {
  return {
    id: t._id,
    targetType: t.targetType,
    admissionId: t.admissionId ?? null,
    feeInvoiceId: t.feeInvoiceId ?? null,
    amountInr: t.amountInr,
    method: t.method,
    status: t.status,
    utrNumber: t.utrNumber ?? null,
    gatewayOrderId: t.gatewayOrderId ?? null,
    gatewayPaymentId: t.gatewayPaymentId ?? null,
    idempotencyKey: t.idempotencyKey,
    proofFileId: t.proofFileId ?? null,
    verifiedByUserId: t.verifiedByUserId ?? null,
    verifiedAt: isoOrNull(t.verifiedAt),
    rejectionReason: t.rejectionReason ?? null,
    rawWebhookJson: t.rawWebhookJson ?? null,
    createdAt: isoString(t.createdAt),
    updatedAt: isoString(t.updatedAt),
  };
}

export const getTransactionDetails = internalQuery({
  args: { transactionId: v.string() },
  handler: async (ctx, args) => {
    const tx = await resolveDoc(ctx, "paymentTransactions", args.transactionId);
    if (!tx) return null;
    const admission = tx.admissionId ? await ctx.db.get(tx.admissionId) : null;
    const feeInvoice = tx.feeInvoiceId ? await ctx.db.get(tx.feeInvoiceId) : null;
    const invoiceStudent = feeInvoice ? await ctx.db.get(feeInvoice.studentId) : null;
    return {
      transaction: formatTransaction(tx),
      admission: admission
        ? {
            id: admission._id,
            status: admission.status,
            studentId: admission.studentId ?? null,
            schoolId: admission.schoolId ?? null,
            feeAmountInr: admission.feeAmountInr,
          }
        : null,
      feeInvoice: feeInvoice
        ? {
            id: feeInvoice._id,
            status: feeInvoice.status,
            totalAmountInr: feeInvoice.totalAmountInr,
            studentId: feeInvoice.studentId,
            parentUserId: invoiceStudent?.parentUserId ?? null,
          }
        : null,
    };
  },
});

export const findTransactionForWebhook = internalQuery({
  args: {
    notesTxId: v.optional(v.string()),
    gatewayOrderId: v.optional(v.string()),
    gatewayPaymentId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    let tx = null;
    if (args.notesTxId) {
      tx = await resolveDoc(ctx, "paymentTransactions", args.notesTxId);
    }
    if (!tx && args.gatewayOrderId) {
      tx = await ctx.db
        .query("paymentTransactions")
        .withIndex("by_gateway_order", (q) => q.eq("gatewayOrderId", args.gatewayOrderId!))
        .first();
    }
    if (!tx && args.gatewayPaymentId) {
      tx = await ctx.db
        .query("paymentTransactions")
        .withIndex("by_gateway_payment", (q) => q.eq("gatewayPaymentId", args.gatewayPaymentId!))
        .first();
    }
    return tx ? formatTransaction(tx) : null;
  },
});

export const createAdmissionApplicationTx = internalMutation({
  args: {
    applicationNumber: v.string(),
    studentName: v.string(),
    dob: v.string(),
    gender: v.string(),
    classId: v.string(),
    parentName: v.string(),
    parentWhatsapp: v.string(),
    parentEmail: v.string(),
    address: v.string(),
    birthCertFileId: v.optional(v.string()),
    photoFileId: v.optional(v.string()),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const schoolClass = await resolveDoc(ctx, "schoolClasses", args.classId);
    if (!schoolClass) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Selected class was not found" });
    }

    let birthCertDoc = null;
    if (args.birthCertFileId) {
      birthCertDoc = await resolveDoc(ctx, "uploadedFiles", args.birthCertFileId);
      if (
        !birthCertDoc ||
        birthCertDoc.purpose !== UPLOAD_PURPOSES.ADMISSION_DOC ||
        birthCertDoc.ownerStudentId ||
        birthCertDoc.uploadedByUserId
      ) {
        throw new ConvexError({ code: "BAD_REQUEST", message: "Invalid birthCertFileId" });
      }
      const existingApps = await ctx.db.query("admissionApplications").take(500);
      if (
        existingApps.some(
          (a) => a.birthCertFileId === birthCertDoc!._id || a.photoFileId === birthCertDoc!._id
        )
      ) {
        throw new ConvexError({
          code: "CONFLICT",
          message: "birthCertFileId is already linked to another admission application",
        });
      }
    }

    let photoDoc = null;
    if (args.photoFileId) {
      photoDoc = await resolveDoc(ctx, "uploadedFiles", args.photoFileId);
      if (
        !photoDoc ||
        photoDoc.purpose !== UPLOAD_PURPOSES.ADMISSION_PHOTO ||
        photoDoc.ownerStudentId ||
        photoDoc.uploadedByUserId
      ) {
        throw new ConvexError({ code: "BAD_REQUEST", message: "Invalid photoFileId" });
      }
      const existingApps = await ctx.db.query("admissionApplications").take(500);
      if (
        existingApps.some(
          (a) => a.birthCertFileId === photoDoc!._id || a.photoFileId === photoDoc!._id
        )
      ) {
        throw new ConvexError({
          code: "CONFLICT",
          message: "photoFileId is already linked to another admission application",
        });
      }
    }

    const now = Date.now();
    const feeAmountInr = schoolClass.admissionFeeInr;
    const admissionId = await ctx.db.insert("admissionApplications", {
      applicationNumber: args.applicationNumber,
      studentName: args.studentName,
      dob: args.dob,
      gender: args.gender,
      classId: schoolClass._id,
      parentName: args.parentName,
      parentWhatsapp: args.parentWhatsapp,
      parentEmail: args.parentEmail.trim().toLowerCase(),
      address: args.address,
      birthCertFileId: birthCertDoc?._id,
      photoFileId: photoDoc?._id,
      feeAmountInr,
      status: ADMISSION_STATUSES.PENDING_PAYMENT,
      createdAt: now,
      updatedAt: now,
    });

    const txId = await ctx.db.insert("paymentTransactions", {
      targetType: PAYMENT_TARGET_TYPES.ADMISSION,
      admissionId,
      amountInr: feeAmountInr,
      method: PAYMENT_METHODS.UPI_UTR,
      status: PAYMENT_STATUSES.INITIATED,
      idempotencyKey: args.idempotencyKey,
      createdAt: now,
      updatedAt: now,
    });

    const settings = await getSchoolSettingsDoc(ctx);

    return {
      admission: {
        id: admissionId,
        applicationNumber: args.applicationNumber,
        studentName: args.studentName,
        status: ADMISSION_STATUSES.PENDING_PAYMENT,
        feeAmountInr,
        classDisplayName: schoolClass.displayName,
        schoolId: null,
        createdAt: isoString(now),
      },
      transactionId: txId,
      settings: settings
        ? {
            upiId: settings.upiId,
            payeeName: settings.payeeName,
          }
        : null,
    };
  },
});

export const getAdmissionStatusData = internalQuery({
  args: { admissionId: v.string() },
  handler: async (ctx, args) => {
    const admission = await resolveDoc(ctx, "admissionApplications", args.admissionId);
    if (!admission) return null;

    const [schoolClass, student, txs, settings] = await Promise.all([
      ctx.db.get(admission.classId),
      admission.studentId ? ctx.db.get(admission.studentId) : Promise.resolve(null),
      ctx.db
        .query("paymentTransactions")
        .withIndex("by_admission", (q) => q.eq("admissionId", admission._id))
        .order("desc")
        .take(5),
      getSchoolSettingsDoc(ctx),
    ]);

    const latestTx = txs[0] ?? null;
    return {
      admission: {
        id: admission._id,
        applicationNumber: admission.applicationNumber,
        studentName: admission.studentName,
        dob: admission.dob,
        gender: admission.gender,
        classId: admission.classId,
        parentName: admission.parentName,
        parentWhatsapp: admission.parentWhatsapp,
        parentEmail: admission.parentEmail,
        address: admission.address,
        feeAmountInr: admission.feeAmountInr,
        status: admission.status,
        schoolId: admission.schoolId ?? null,
        studentId: admission.studentId ?? null,
        rejectionReason: admission.rejectionReason ?? null,
        createdAt: isoString(admission.createdAt),
        updatedAt: isoString(admission.updatedAt),
        schoolClass: schoolClass
          ? {
              displayName: schoolClass.displayName,
              academicYear: schoolClass.academicYear,
            }
          : null,
      },
      linkedParentUserId: student?.parentUserId ?? null,
      latestTransaction: latestTx
        ? {
            id: latestTx._id,
            status: latestTx.status,
            method: latestTx.method,
            utrNumber: latestTx.utrNumber ?? null,
            rejectionReason: latestTx.rejectionReason ?? null,
            verifiedAt: isoOrNull(latestTx.verifiedAt),
          }
        : null,
      settings: settings
        ? {
            schoolName: settings.schoolName,
            upiId: settings.upiId,
            payeeName: settings.payeeName,
          }
        : null,
    };
  },
});

export const getAdmissionReceiptAndIdData = internalQuery({
  args: { admissionId: v.string() },
  handler: async (ctx, args) => {
    const admission = await resolveDoc(ctx, "admissionApplications", args.admissionId);
    if (!admission) return null;

    const [schoolClass, student, txs, photoFile, settings] = await Promise.all([
      ctx.db.get(admission.classId),
      admission.studentId ? ctx.db.get(admission.studentId) : Promise.resolve(null),
      ctx.db
        .query("paymentTransactions")
        .withIndex("by_admission", (q) => q.eq("admissionId", admission._id))
        .order("desc")
        .take(20),
      admission.photoFileId ? ctx.db.get(admission.photoFileId) : Promise.resolve(null),
      getSchoolSettingsDoc(ctx),
    ]);

    const paidTx =
      txs
        .filter((t) => t.status === PAYMENT_STATUSES.PAID)
        .sort((a, b) => (b.verifiedAt ?? 0) - (a.verifiedAt ?? 0))[0] ?? null;

    return {
      admission: {
        id: admission._id,
        applicationNumber: admission.applicationNumber,
        studentName: admission.studentName,
        dob: admission.dob,
        gender: admission.gender,
        parentName: admission.parentName,
        parentWhatsapp: admission.parentWhatsapp,
        parentEmail: admission.parentEmail,
        address: admission.address,
        feeAmountInr: admission.feeAmountInr,
        status: admission.status,
        schoolId: admission.schoolId ?? null,
        studentId: admission.studentId ?? null,
        updatedAt: isoString(admission.updatedAt),
        classDisplayName: schoolClass?.displayName ?? "",
        academicYear: schoolClass?.academicYear ?? "2026",
      },
      linkedParentUserId: student?.parentUserId ?? null,
      studentAdmittedAt: isoOrNull(student?.admittedAt),
      paidTx: paidTx
        ? {
            id: paidTx._id,
            method: paidTx.method,
            utrNumber: paidTx.utrNumber ?? null,
            gatewayPaymentId: paidTx.gatewayPaymentId ?? null,
            verifiedAt: isoOrNull(paidTx.verifiedAt),
          }
        : null,
      photoFile: photoFile
        ? {
            storageKey: photoFile.storageKey,
            mimeType: photoFile.mimeType,
          }
        : null,
      settings: settings
        ? {
            schoolName: settings.schoolName,
            schoolCode: settings.schoolCode,
          }
        : null,
    };
  },
});

export const listAdminAdmissions = internalQuery({
  args: {
    status: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = clampPageLimit(args.limit, 100);
    const apps = args.status
      ? await ctx.db
          .query("admissionApplications")
          .withIndex("by_status_created", (q) => q.eq("status", args.status!))
          .order("desc")
          .take(limit)
      : await ctx.db.query("admissionApplications").order("desc").take(limit);

    const results = await Promise.all(
      apps.map(async (a) => {
        const [cls, txs] = await Promise.all([
          ctx.db.get(a.classId),
          ctx.db
            .query("paymentTransactions")
            .withIndex("by_admission", (q) => q.eq("admissionId", a._id))
            .order("desc")
            .take(5),
        ]);
        return {
          id: a._id,
          applicationNumber: a.applicationNumber,
          studentName: a.studentName,
          dob: a.dob,
          gender: a.gender,
          classId: a.classId,
          parentName: a.parentName,
          parentWhatsapp: a.parentWhatsapp,
          parentEmail: a.parentEmail,
          address: a.address,
          birthCertFileId: a.birthCertFileId ?? null,
          photoFileId: a.photoFileId ?? null,
          feeAmountInr: a.feeAmountInr,
          status: a.status,
          schoolId: a.schoolId ?? null,
          studentId: a.studentId ?? null,
          rejectionReason: a.rejectionReason ?? null,
          createdAt: isoString(a.createdAt),
          updatedAt: isoString(a.updatedAt),
          schoolClass: cls
            ? {
                id: cls._id,
                displayName: cls.displayName,
                academicYear: cls.academicYear,
              }
            : null,
          transactions: txs.map(formatTransaction),
        };
      })
    );

    return results;
  },
});

export const initiateFeeInvoicePaymentTx = internalMutation({
  args: {
    feeInvoiceId: v.string(),
    parentUserId: v.string(),
    method: v.string(),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const [invoice, parentUser] = await Promise.all([
      resolveDoc(ctx, "feeInvoices", args.feeInvoiceId),
      resolveDoc(ctx, "users", args.parentUserId),
    ]);

    if (!invoice) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Fee invoice not found" });
    }
    const student = await ctx.db.get(invoice.studentId);
    if (!student || !parentUser || student.parentUserId !== parentUser._id) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: invoice access denied" });
    }
    if (invoice.status === INVOICE_STATUSES.PAID) {
      throw new ConvexError({ code: "CONFLICT", message: "Fee invoice is already paid" });
    }

    const existingTxs = await ctx.db
      .query("paymentTransactions")
      .withIndex("by_fee_invoice", (q) => q.eq("feeInvoiceId", invoice._id))
      .order("desc")
      .take(10);

    const initiated = existingTxs.find((t) => t.status === PAYMENT_STATUSES.INITIATED);
    const now = Date.now();
    let txDoc;

    if (initiated) {
      if (initiated.amountInr !== invoice.totalAmountInr || initiated.method !== args.method) {
        await ctx.db.patch(initiated._id, {
          amountInr: invoice.totalAmountInr,
          method: args.method,
          updatedAt: now,
        });
      }
      txDoc = await ctx.db.get(initiated._id);
    } else {
      const txId = await ctx.db.insert("paymentTransactions", {
        targetType: PAYMENT_TARGET_TYPES.FEE_INVOICE,
        feeInvoiceId: invoice._id,
        amountInr: invoice.totalAmountInr,
        method: args.method,
        status: PAYMENT_STATUSES.INITIATED,
        idempotencyKey: args.idempotencyKey,
        createdAt: now,
        updatedAt: now,
      });
      txDoc = await ctx.db.get(txId);
    }

    const settings = await getSchoolSettingsDoc(ctx);
    return {
      transaction: formatTransaction(txDoc!),
      invoiceRef: invoice.invoiceRef,
      totalAmountInr: invoice.totalAmountInr,
      settings: settings
        ? {
            upiId: settings.upiId,
            payeeName: settings.payeeName,
          }
        : null,
    };
  },
});

export const createAdmissionPaymentTransactionTx = internalMutation({
  args: {
    admissionId: v.string(),
    method: v.string(),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const admission = await resolveDoc(ctx, "admissionApplications", args.admissionId);
    if (!admission) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Admission application not found" });
    }
    if (admission.status === ADMISSION_STATUSES.CONFIRMED) {
      throw new ConvexError({ code: "CONFLICT", message: "Admission is already confirmed" });
    }
    if (admission.status === ADMISSION_STATUSES.UNDER_REVIEW) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "A UTR has already been submitted and is under review",
      });
    }
    if (admission.status === ADMISSION_STATUSES.REJECTED) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Admission application has already been rejected",
      });
    }
    if (admission.status !== ADMISSION_STATUSES.PENDING_PAYMENT) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Admission application is not awaiting payment",
      });
    }

    const now = Date.now();
    const txId = await ctx.db.insert("paymentTransactions", {
      targetType: PAYMENT_TARGET_TYPES.ADMISSION,
      admissionId: admission._id,
      amountInr: admission.feeAmountInr,
      method: args.method,
      status: PAYMENT_STATUSES.INITIATED,
      idempotencyKey: args.idempotencyKey,
      createdAt: now,
      updatedAt: now,
    });
    const tx = await ctx.db.get(txId);
    return formatTransaction(tx!);
  },
});

export const submitUtrAtomic = internalMutation({
  args: {
    transactionId: v.optional(v.string()),
    targetType: v.optional(v.string()),
    feeInvoiceId: v.optional(v.string()),
    admissionId: v.optional(v.string()),
    utrNumber: v.string(),
    proofFileId: v.optional(v.string()),
    parentUserId: v.optional(v.string()),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const normalizedUtr = args.utrNumber.trim().toUpperCase();
    const dupUtr = await ctx.db
      .query("paymentTransactions")
      .withIndex("by_utr", (q) => q.eq("utrNumber", normalizedUtr))
      .first();
    if (dupUtr) {
      throw new ConvexError({ code: "CONFLICT", message: "This UTR number has already been submitted" });
    }

    const parentUser = args.parentUserId
      ? await resolveDoc(ctx, "users", args.parentUserId)
      : null;

    let proofDoc = null;
    if (args.proofFileId) {
      proofDoc = await resolveDoc(ctx, "uploadedFiles", args.proofFileId);
      if (!proofDoc) {
        throw new ConvexError({ code: "BAD_REQUEST", message: "Invalid proofFileId" });
      }
    }

    let txDoc = args.transactionId
      ? await resolveDoc(ctx, "paymentTransactions", args.transactionId)
      : null;
    if (args.transactionId && !txDoc) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Payment transaction not found" });
    }

    const now = Date.now();

    if (!txDoc) {
      if (args.targetType === PAYMENT_TARGET_TYPES.FEE_INVOICE && args.feeInvoiceId) {
        if (!parentUser) {
          throw new ConvexError({ code: "UNAUTHORIZED", message: "Authentication required for fee payment" });
        }
        const invoice = await resolveDoc(ctx, "feeInvoices", args.feeInvoiceId);
        if (!invoice) {
          throw new ConvexError({ code: "NOT_FOUND", message: "Fee invoice not found" });
        }
        const student = await ctx.db.get(invoice.studentId);
        if (!student || student.parentUserId !== parentUser._id) {
          throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: invoice access denied" });
        }
        if (invoice.status === INVOICE_STATUSES.PAID) {
          throw new ConvexError({ code: "CONFLICT", message: "Fee invoice is already paid" });
        }
        const txs = await ctx.db
          .query("paymentTransactions")
          .withIndex("by_fee_invoice", (q) => q.eq("feeInvoiceId", invoice._id))
          .order("desc")
          .take(10);
        txDoc = txs.find((t) => t.status === PAYMENT_STATUSES.INITIATED) ?? null;
        if (!txDoc) {
          const newId = await ctx.db.insert("paymentTransactions", {
            targetType: PAYMENT_TARGET_TYPES.FEE_INVOICE,
            feeInvoiceId: invoice._id,
            amountInr: invoice.totalAmountInr,
            method: PAYMENT_METHODS.UPI_UTR,
            status: PAYMENT_STATUSES.INITIATED,
            idempotencyKey: args.idempotencyKey,
            createdAt: now,
            updatedAt: now,
          });
          txDoc = await ctx.db.get(newId);
        }
      } else if (args.targetType === PAYMENT_TARGET_TYPES.ADMISSION && args.admissionId) {
        const admission = await resolveDoc(ctx, "admissionApplications", args.admissionId);
        if (!admission) {
          throw new ConvexError({ code: "NOT_FOUND", message: "Admission application not found" });
        }
        if (admission.status !== ADMISSION_STATUSES.PENDING_PAYMENT) {
          throw new ConvexError({
            code: "CONFLICT",
            message:
              admission.status === ADMISSION_STATUSES.UNDER_REVIEW
                ? "A UTR has already been submitted and is under review"
                : "Admission application is not awaiting payment",
          });
        }
        const newId = await ctx.db.insert("paymentTransactions", {
          targetType: PAYMENT_TARGET_TYPES.ADMISSION,
          admissionId: admission._id,
          amountInr: admission.feeAmountInr,
          method: PAYMENT_METHODS.UPI_UTR,
          status: PAYMENT_STATUSES.INITIATED,
          idempotencyKey: args.idempotencyKey,
          createdAt: now,
          updatedAt: now,
        });
        txDoc = await ctx.db.get(newId);
      } else {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: "Either transactionId, feeInvoiceId, or admissionId is required",
        });
      }
    }

    if (!txDoc) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Payment transaction not found" });
    }

    if (txDoc.status === PAYMENT_STATUSES.PAID) {
      throw new ConvexError({ code: "CONFLICT", message: "Payment transaction is already paid" });
    }
    if (txDoc.status === PAYMENT_STATUSES.UNDER_REVIEW) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "A UTR has already been submitted and is under review",
      });
    }
    if (
      txDoc.targetType === PAYMENT_TARGET_TYPES.ADMISSION &&
      (txDoc.status === PAYMENT_STATUSES.REJECTED ||
        txDoc.status === PAYMENT_STATUSES.FAILED) &&
      txDoc.admissionId
    ) {
      const adm = await ctx.db.get(txDoc.admissionId);
      if (!adm) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Admission application not found" });
      }
      if (adm.status !== ADMISSION_STATUSES.PENDING_PAYMENT) {
        throw new ConvexError({ code: "CONFLICT", message: "Admission application is not awaiting payment" });
      }
      const newTxId = await ctx.db.insert("paymentTransactions", {
        targetType: PAYMENT_TARGET_TYPES.ADMISSION,
        admissionId: adm._id,
        amountInr: adm.feeAmountInr,
        method: PAYMENT_METHODS.UPI_UTR,
        status: PAYMENT_STATUSES.INITIATED,
        idempotencyKey: args.idempotencyKey,
        createdAt: now,
        updatedAt: now,
      });
      txDoc = (await ctx.db.get(newTxId))!;
    } else if (txDoc.status !== PAYMENT_STATUSES.INITIATED) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Payment transaction cannot accept a UTR in its current state",
      });
    }

    if (txDoc.targetType === PAYMENT_TARGET_TYPES.FEE_INVOICE) {
      if (!txDoc.feeInvoiceId) {
        throw new ConvexError({ code: "BAD_REQUEST", message: "Fee invoice not found" });
      }
      const invoice = await ctx.db.get(txDoc.feeInvoiceId);
      if (!invoice) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Fee invoice not found" });
      }
      const student = await ctx.db.get(invoice.studentId);
      if (parentUser && (!student || student.parentUserId !== parentUser._id)) {
        throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: invoice access denied" });
      }
      if (invoice.status === INVOICE_STATUSES.PAID) {
        throw new ConvexError({ code: "CONFLICT", message: "Fee invoice is already paid" });
      }

      if (proofDoc) {
        if (proofDoc.purpose !== UPLOAD_PURPOSES.PAYMENT_PROOF) {
          throw new ConvexError({ code: "BAD_REQUEST", message: "Invalid proofFileId" });
        }
        if (
          !parentUser ||
          proofDoc.uploadedByUserId !== parentUser._id ||
          (proofDoc.ownerStudentId && proofDoc.ownerStudentId !== invoice.studentId)
        ) {
          throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: proof file access denied" });
        }
        await ctx.db.patch(proofDoc._id, { ownerStudentId: invoice.studentId });
      }

      await ctx.db.patch(invoice._id, {
        status: INVOICE_STATUSES.UNDER_REVIEW,
        updatedAt: now,
      });
    } else if (txDoc.targetType === PAYMENT_TARGET_TYPES.ADMISSION) {
      if (!txDoc.admissionId) {
        throw new ConvexError({ code: "BAD_REQUEST", message: "Admission application not found" });
      }
      const admission = await ctx.db.get(txDoc.admissionId);
      if (!admission) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Admission application not found" });
      }
      if (admission.status !== ADMISSION_STATUSES.PENDING_PAYMENT) {
        throw new ConvexError({ code: "CONFLICT", message: "Admission application is not awaiting payment" });
      }
      if (proofDoc) {
        if (proofDoc.purpose === UPLOAD_PURPOSES.MODULE_PDF) {
          throw new ConvexError({ code: "BAD_REQUEST", message: "Invalid proofFileId" });
        }
        if (proofDoc.ownerStudentId || proofDoc.uploadedByUserId) {
          throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: proof file access denied" });
        }
      }
      await ctx.db.patch(admission._id, {
        status: ADMISSION_STATUSES.UNDER_REVIEW,
        updatedAt: now,
      });
    }

    await ctx.db.patch(txDoc._id, {
      status: PAYMENT_STATUSES.UNDER_REVIEW,
      method: PAYMENT_METHODS.UPI_UTR,
      utrNumber: normalizedUtr,
      proofFileId: proofDoc?._id ?? txDoc.proofFileId,
      updatedAt: now,
    });

    const fresh = await ctx.db.get(txDoc._id);
    return formatTransaction(fresh!);
  },
});

export const settleTransactionAtomic = internalMutation({
  args: {
    transactionId: v.string(),
    method: v.optional(v.string()),
    gatewayPaymentId: v.optional(v.string()),
    rawWebhookJson: v.optional(v.string()),
    verifiedByUserId: v.optional(v.string()),
    candidatePasswordHash: v.optional(v.string()),
    defaultSchoolName: v.string(),
  },
  handler: async (ctx, args) => {
    const existingTx = await resolveDoc(ctx, "paymentTransactions", args.transactionId);
    if (!existingTx) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Payment transaction not found" });
    }

    if (existingTx.status === PAYMENT_STATUSES.PAID) {
      const existingAdm = existingTx.admissionId
        ? await ctx.db.get(existingTx.admissionId)
        : null;
      return {
        alreadySettled: true,
        createdParentAccount: false,
        schoolId: existingAdm?.schoolId ?? null,
        studentId: existingAdm?.studentId ?? null,
        transaction: formatTransaction(existingTx),
        notification: null,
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
        .collect();
      if (
        dupGateway.some(
          (t) => t._id !== existingTx._id && t.status === PAYMENT_STATUSES.PAID
        )
      ) {
        throw new ConvexError({
          code: "CONFLICT",
          message: "Gateway payment ID has already been redeemed for another transaction",
        });
      }
    }

    const verifierUser = args.verifiedByUserId
      ? await resolveDoc(ctx, "users", args.verifiedByUserId)
      : null;

    const now = Date.now();
    await ctx.db.patch(existingTx._id, {
      status: PAYMENT_STATUSES.PAID,
      method: args.method ?? existingTx.method,
      gatewayPaymentId: args.gatewayPaymentId ?? existingTx.gatewayPaymentId,
      rawWebhookJson: args.rawWebhookJson ?? existingTx.rawWebhookJson,
      verifiedByUserId: verifierUser?._id ?? existingTx.verifiedByUserId,
      verifiedAt: now,
      updatedAt: now,
    });

    const settledTx = (await ctx.db.get(existingTx._id))!;
    const settings = await getSchoolSettingsDoc(ctx);
    const schoolName = settings?.schoolName ?? args.defaultSchoolName;
    const schoolCode = settings?.schoolCode ?? "SCH";

    if (settledTx.targetType === PAYMENT_TARGET_TYPES.ADMISSION) {
      if (!settledTx.admissionId) {
        throw new ConvexError({ code: "BAD_REQUEST", message: "Transaction missing admissionId" });
      }
      const admission = await ctx.db.get(settledTx.admissionId);
      if (!admission) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Admission application not found" });
      }
      if (admission.status === ADMISSION_STATUSES.CONFIRMED) {
        return {
          alreadySettled: true,
          createdParentAccount: false,
          schoolId: admission.schoolId ?? null,
          studentId: admission.studentId ?? null,
          transaction: formatTransaction(settledTx),
          notification: null,
        };
      }
      if (admission.status === ADMISSION_STATUSES.REJECTED) {
        throw new ConvexError({
          code: "CONFLICT",
          message: "Admission application has already been rejected",
        });
      }

      const normalizedEmail = admission.parentEmail.toLowerCase().trim();
      const existingUser = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", normalizedEmail))
        .unique();

      if (existingUser && existingUser.role !== ROLES.PARENT_STUDENT) {
        throw new ConvexError({
          code: "CONFLICT",
          message: "PARENT_EMAIL_CONFLICTS_WITH_STAFF_ACCOUNT: Parent email belongs to a staff account",
        });
      }

      const schoolId = await allocateSchoolIdSequence(
        ctx,
        schoolCode,
        new Date(now).getFullYear()
      );

      let parentUserId;
      let createdParentAccount = false;
      if (!existingUser) {
        if (!args.candidatePasswordHash) {
          throw new ConvexError({ code: "BAD_REQUEST", message: "Missing temp password hash" });
        }
        parentUserId = await ctx.db.insert("users", {
          email: normalizedEmail,
          name: admission.parentName,
          phone: admission.parentWhatsapp,
          passwordHash: args.candidatePasswordHash,
          role: ROLES.PARENT_STUDENT,
          isActive: true,
          mustChangePassword: true,
          failedLoginAttempts: 0,
          createdAt: now,
          updatedAt: now,
        });
        createdParentAccount = true;
      } else {
        parentUserId = existingUser._id;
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
        parentEmail: normalizedEmail,
        address: admission.address,
        photoFileId: admission.photoFileId,
        birthCertFileId: admission.birthCertFileId,
        status: "ACTIVE",
        admittedAt: now,
        createdAt: now,
        updatedAt: now,
      });

      await ctx.db.patch(admission._id, {
        status: ADMISSION_STATUSES.CONFIRMED,
        schoolId,
        studentId,
        updatedAt: now,
      });

      const fileIds = [
        admission.birthCertFileId,
        admission.photoFileId,
        settledTx.proofFileId,
      ].filter((id): id is NonNullable<typeof id> => Boolean(id));

      for (const fid of fileIds) {
        const f = await ctx.db.get(fid);
        if (f && (!f.ownerStudentId || f.ownerStudentId === studentId)) {
          await ctx.db.patch(f._id, { ownerStudentId: studentId });
        }
      }

      const cls = await ctx.db.get(admission.classId);

      return {
        alreadySettled: false,
        createdParentAccount,
        schoolId,
        studentId,
        transaction: formatTransaction(settledTx),
        notification: {
          targetType: PAYMENT_TARGET_TYPES.ADMISSION,
          schoolName,
          admission: {
            id: admission._id,
            parentWhatsapp: admission.parentWhatsapp,
            parentName: admission.parentName,
            studentName: admission.studentName,
            classDisplayName: cls?.displayName ?? "",
            schoolId,
            studentId,
          },
          feeInvoice: null,
        },
      };
    }

    if (settledTx.targetType === PAYMENT_TARGET_TYPES.FEE_INVOICE) {
      if (!settledTx.feeInvoiceId) {
        throw new ConvexError({ code: "BAD_REQUEST", message: "Transaction missing feeInvoiceId" });
      }
      const invoice = await ctx.db.get(settledTx.feeInvoiceId);
      if (!invoice) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Fee invoice not found" });
      }
      if (invoice.status === INVOICE_STATUSES.PAID) {
        throw new ConvexError({ code: "CONFLICT", message: "Fee invoice has already been paid" });
      }
      await ctx.db.patch(invoice._id, {
        status: INVOICE_STATUSES.PAID,
        paidAt: now,
        updatedAt: now,
      });

      if (settledTx.proofFileId) {
        const proof = await ctx.db.get(settledTx.proofFileId);
        if (proof && (!proof.ownerStudentId || proof.ownerStudentId === invoice.studentId)) {
          await ctx.db.patch(proof._id, { ownerStudentId: invoice.studentId });
        }
      }

      const student = await ctx.db.get(invoice.studentId);

      return {
        alreadySettled: false,
        createdParentAccount: false,
        schoolId: student?.schoolId ?? null,
        studentId: invoice.studentId,
        transaction: formatTransaction(settledTx),
        notification: {
          targetType: PAYMENT_TARGET_TYPES.FEE_INVOICE,
          schoolName,
          admission: null,
          feeInvoice: {
            id: invoice._id,
            invoiceRef: invoice.invoiceRef,
            amountInr: invoice.totalAmountInr,
            billingMonth: invoice.billingMonth,
            parentWhatsapp: student?.parentWhatsapp ?? "",
            parentName: student?.parentName ?? "",
            studentName: student?.name ?? "",
            schoolId: student?.schoolId ?? "",
          },
        },
      };
    }

    throw new ConvexError({ code: "BAD_REQUEST", message: "Unsupported payment targetType" });
  },
});

export const rejectTransactionAtomic = internalMutation({
  args: {
    transactionId: v.string(),
    reason: v.string(),
    verifiedByUserId: v.string(),
  },
  handler: async (ctx, args) => {
    const existingTx = await resolveDoc(ctx, "paymentTransactions", args.transactionId);
    if (!existingTx) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Payment transaction not found" });
    }
    if (existingTx.status === PAYMENT_STATUSES.PAID) {
      throw new ConvexError({ code: "CONFLICT", message: "Paid transactions cannot be rejected" });
    }
    if (existingTx.status === PAYMENT_STATUSES.REJECTED) {
      throw new ConvexError({ code: "CONFLICT", message: "Transaction is already rejected" });
    }

    const verifier = await resolveDoc(ctx, "users", args.verifiedByUserId);
    const now = Date.now();

    await ctx.db.patch(existingTx._id, {
      status: PAYMENT_STATUSES.REJECTED,
      rejectionReason: args.reason,
      verifiedByUserId: verifier?._id,
      verifiedAt: now,
      updatedAt: now,
    });

    if (existingTx.targetType === PAYMENT_TARGET_TYPES.ADMISSION && existingTx.admissionId) {
      const adm = await ctx.db.get(existingTx.admissionId);
      if (adm && adm.status === ADMISSION_STATUSES.UNDER_REVIEW) {
        await ctx.db.patch(adm._id, {
          status: ADMISSION_STATUSES.PENDING_PAYMENT,
          rejectionReason: args.reason,
          updatedAt: now,
        });
      }
    } else if (existingTx.targetType === PAYMENT_TARGET_TYPES.FEE_INVOICE && existingTx.feeInvoiceId) {
      const inv = await ctx.db.get(existingTx.feeInvoiceId);
      if (inv && inv.status === INVOICE_STATUSES.UNDER_REVIEW) {
        await ctx.db.patch(inv._id, {
          status: inv.dueDate < now ? INVOICE_STATUSES.OVERDUE : INVOICE_STATUSES.PENDING,
          updatedAt: now,
        });
      }
    }

    const fresh = await ctx.db.get(existingTx._id);
    return formatTransaction(fresh!);
  },
});
