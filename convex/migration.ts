import { v } from "convex/values";
import { internalMutation, internalQuery } from "./lib/server";
import type { Id } from "./lib/server";

export const upsertSettingsMigration = internalMutation({
  args: {
    schoolName: v.string(),
    schoolCode: v.string(),
    upiId: v.string(),
    payeeName: v.string(),
    requireDobForResults: v.boolean(),
    lateFeePerDay: v.number(),
    monthlyDueDay: v.number(),
    updatedAt: v.number(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("schoolSettings")
      .withIndex("by_singleton_key", (q) => q.eq("singletonKey", "default"))
      .unique();
    if (existing) {
      return { status: "skipped", id: existing._id };
    }
    const id = await ctx.db.insert("schoolSettings", {
      singletonKey: "default",
      ...args,
    });
    return { status: "inserted", id };
  },
});

export const migrateUsersBatch = internalMutation({
  args: {
    items: v.array(
      v.object({
        legacyId: v.string(),
        email: v.string(),
        name: v.string(),
        phone: v.optional(v.string()),
        passwordHash: v.string(),
        role: v.union(v.literal("ADMIN"), v.literal("TEACHER"), v.literal("PARENT_STUDENT")),
        isActive: v.boolean(),
        mustChangePassword: v.boolean(),
        failedLoginAttempts: v.number(),
        lockedUntil: v.optional(v.number()),
        lastLoginAt: v.optional(v.number()),
        createdAt: v.number(),
        updatedAt: v.number(),
      })
    ),
  },
  handler: async (ctx, { items }) => {
    const mapping: Record<string, string> = {};
    let inserted = 0;
    let skipped = 0;

    for (const item of items) {
      const byLegacy = await ctx.db
        .query("users")
        .withIndex("by_legacy_id", (q) => q.eq("legacyId", item.legacyId))
        .unique();
      if (byLegacy) {
        mapping[item.legacyId] = byLegacy._id;
        skipped += 1;
        continue;
      }
      const byEmail = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", item.email.toLowerCase()))
        .unique();
      if (byEmail) {
        mapping[item.legacyId] = byEmail._id;
        skipped += 1;
        continue;
      }
      const id = await ctx.db.insert("users", {
        ...item,
        email: item.email.toLowerCase(),
      });
      mapping[item.legacyId] = id;
      inserted += 1;
    }

    return { inserted, skipped, mapping };
  },
});

export const migrateClassesBatch = internalMutation({
  args: {
    items: v.array(
      v.object({
        legacyId: v.string(),
        name: v.string(),
        section: v.string(),
        displayName: v.string(),
        academicYear: v.string(),
        admissionFeeInr: v.number(),
        monthlyFeeInr: v.number(),
        createdAt: v.number(),
        updatedAt: v.number(),
      })
    ),
  },
  handler: async (ctx, { items }) => {
    const mapping: Record<string, string> = {};
    let inserted = 0;
    let skipped = 0;

    for (const item of items) {
      const byLegacy = await ctx.db
        .query("schoolClasses")
        .withIndex("by_legacy_id", (q) => q.eq("legacyId", item.legacyId))
        .unique();
      if (byLegacy) {
        mapping[item.legacyId] = byLegacy._id;
        skipped += 1;
        continue;
      }
      const byComposite = await ctx.db
        .query("schoolClasses")
        .withIndex("by_name_section_year", (q) =>
          q.eq("name", item.name).eq("section", item.section).eq("academicYear", item.academicYear)
        )
        .unique();
      if (byComposite) {
        mapping[item.legacyId] = byComposite._id;
        skipped += 1;
        continue;
      }
      const id = await ctx.db.insert("schoolClasses", item);
      mapping[item.legacyId] = id;
      inserted += 1;
    }
    return { inserted, skipped, mapping };
  },
});

export const migrateSubjectsBatch = internalMutation({
  args: {
    items: v.array(
      v.object({
        legacyId: v.string(),
        name: v.string(),
        code: v.string(),
        classId: v.id("schoolClasses"),
        createdAt: v.number(),
      })
    ),
  },
  handler: async (ctx, { items }) => {
    const mapping: Record<string, string> = {};
    let inserted = 0;
    let skipped = 0;

    for (const item of items) {
      const byLegacy = await ctx.db
        .query("subjects")
        .withIndex("by_legacy_id", (q) => q.eq("legacyId", item.legacyId))
        .unique();
      if (byLegacy) {
        mapping[item.legacyId] = byLegacy._id;
        skipped += 1;
        continue;
      }
      const byComposite = await ctx.db
        .query("subjects")
        .withIndex("by_class_code", (q) =>
          q.eq("classId", item.classId).eq("code", item.code)
        )
        .unique();
      if (byComposite) {
        mapping[item.legacyId] = byComposite._id;
        skipped += 1;
        continue;
      }
      const id = await ctx.db.insert("subjects", item);
      mapping[item.legacyId] = id;
      inserted += 1;
    }
    return { inserted, skipped, mapping };
  },
});

export const migrateTeacherAssignmentsBatch = internalMutation({
  args: {
    items: v.array(
      v.object({
        legacyId: v.string(),
        teacherId: v.id("users"),
        classId: v.id("schoolClasses"),
        subjectId: v.id("subjects"),
        isClassTeacher: v.boolean(),
        createdAt: v.number(),
      })
    ),
  },
  handler: async (ctx, { items }) => {
    let inserted = 0;
    let skipped = 0;
    for (const item of items) {
      const byLegacy = await ctx.db
        .query("teacherAssignments")
        .withIndex("by_legacy_id", (q) => q.eq("legacyId", item.legacyId))
        .unique();
      if (byLegacy) {
        skipped += 1;
        continue;
      }
      const existing = await ctx.db
        .query("teacherAssignments")
        .withIndex("by_teacher_class_subject", (q) =>
          q
            .eq("teacherId", item.teacherId)
            .eq("classId", item.classId)
            .eq("subjectId", item.subjectId)
        )
        .unique();
      if (existing) {
        skipped += 1;
        continue;
      }
      await ctx.db.insert("teacherAssignments", item);
      inserted += 1;
    }
    return { inserted, skipped };
  },
});

export const migrateSequencesBatch = internalMutation({
  args: {
    items: v.array(
      v.object({
        year: v.number(),
        lastSeq: v.number(),
        updatedAt: v.number(),
      })
    ),
  },
  handler: async (ctx, { items }) => {
    let inserted = 0;
    let skipped = 0;
    for (const item of items) {
      const existing = await ctx.db
        .query("schoolIdSequences")
        .withIndex("by_year", (q) => q.eq("year", item.year))
        .unique();
      if (existing) {
        skipped += 1;
        continue;
      }
      await ctx.db.insert("schoolIdSequences", item);
      inserted += 1;
    }
    return { inserted, skipped };
  },
});

export const migrateUploadedFilesBatch = internalMutation({
  args: {
    items: v.array(
      v.object({
        legacyId: v.string(),
        storageKey: v.string(),
        originalName: v.string(),
        mimeType: v.string(),
        sizeBytes: v.number(),
        purpose: v.string(),
        uploadedByUserId: v.optional(v.id("users")),
        ownerClassId: v.optional(v.id("schoolClasses")),
        createdAt: v.number(),
      })
    ),
  },
  handler: async (ctx, { items }) => {
    const mapping: Record<string, string> = {};
    let inserted = 0;
    let skipped = 0;
    for (const item of items) {
      const existing = await ctx.db
        .query("uploadedFiles")
        .withIndex("by_storage_key", (q) => q.eq("storageKey", item.storageKey))
        .unique();
      if (existing) {
        mapping[item.legacyId] = existing._id;
        skipped += 1;
        continue;
      }
      const id = await ctx.db.insert("uploadedFiles", item);
      mapping[item.legacyId] = id;
      inserted += 1;
    }
    return { inserted, skipped, mapping };
  },
});

export const migrateStudentsBatch = internalMutation({
  args: {
    items: v.array(
      v.object({
        legacyId: v.string(),
        schoolId: v.string(),
        name: v.string(),
        dob: v.string(),
        gender: v.string(),
        classId: v.id("schoolClasses"),
        parentUserId: v.id("users"),
        parentName: v.string(),
        parentWhatsapp: v.string(),
        parentEmail: v.string(),
        address: v.string(),
        photoFileId: v.optional(v.id("uploadedFiles")),
        birthCertFileId: v.optional(v.id("uploadedFiles")),
        status: v.union(v.literal("ACTIVE"), v.literal("INACTIVE")),
        admittedAt: v.number(),
        createdAt: v.number(),
        updatedAt: v.number(),
      })
    ),
  },
  handler: async (ctx, { items }) => {
    const mapping: Record<string, string> = {};
    let inserted = 0;
    let skipped = 0;
    for (const item of items) {
      const existing = await ctx.db
        .query("students")
        .withIndex("by_school_id", (q) => q.eq("schoolId", item.schoolId))
        .unique();
      if (existing) {
        mapping[item.legacyId] = existing._id;
        skipped += 1;
        continue;
      }
      const id = await ctx.db.insert("students", item);
      mapping[item.legacyId] = id;
      inserted += 1;
    }
    return { inserted, skipped, mapping };
  },
});

export const migrateGenericLegacyRows = internalMutation({
  args: {
    table: v.union(
      v.literal("admissionApplications"),
      v.literal("feeInvoices"),
      v.literal("paymentTransactions"),
      v.literal("attendanceRecords"),
      v.literal("leaveApplications"),
      v.literal("examTerms"),
      v.literal("examMarks"),
      v.literal("studyModules"),
      v.literal("moduleProgress"),
      v.literal("quizTests"),
      v.literal("quizQuestions"),
      v.literal("quizAttempts"),
      v.literal("homeworks"),
      v.literal("timetableEntries"),
      v.literal("notices"),
      v.literal("whatsAppLogs"),
      v.literal("auditLogs")
    ),
    rows: v.array(v.any()),
  },
  handler: async (ctx, args) => {
    const mapping: Record<string, string> = {};
    let inserted = 0;
    let skipped = 0;

    for (const raw of args.rows) {
      const row = raw as Record<string, unknown>;
      const legacyId = typeof row.legacyId === "string" ? row.legacyId : undefined;
      if (legacyId) {
        const existing = await ctx.db
          .query(args.table)
          .withIndex("by_legacy_id", (q) => q.eq("legacyId", legacyId))
          .unique();
        if (existing) {
          mapping[legacyId] = existing._id;
          skipped += 1;
          continue;
        }
      }
      const id = await ctx.db.insert(args.table, row as never);
      if (legacyId) mapping[legacyId] = id;
      inserted += 1;
    }
    return { inserted, skipped, mapping };
  },
});

export const verifyMigrationIntegrity = internalQuery({
  args: {},
  handler: async (ctx) => {
    const [
      schoolSettings,
      users,
      schoolClasses,
      subjects,
      teacherAssignments,
      schoolIdSequences,
      uploadedFiles,
      students,
      admissionApplications,
      feeInvoices,
      paymentTransactions,
      attendanceRecords,
      leaveApplications,
      examTerms,
      examMarks,
      studyModules,
      moduleProgress,
      quizTests,
      quizQuestions,
      quizAttempts,
      homeworks,
      timetableEntries,
      notices,
      whatsAppLogs,
      auditLogs,
    ] = await Promise.all([
      ctx.db.query("schoolSettings").collect(),
      ctx.db.query("users").collect(),
      ctx.db.query("schoolClasses").collect(),
      ctx.db.query("subjects").collect(),
      ctx.db.query("teacherAssignments").collect(),
      ctx.db.query("schoolIdSequences").collect(),
      ctx.db.query("uploadedFiles").collect(),
      ctx.db.query("students").collect(),
      ctx.db.query("admissionApplications").collect(),
      ctx.db.query("feeInvoices").collect(),
      ctx.db.query("paymentTransactions").collect(),
      ctx.db.query("attendanceRecords").collect(),
      ctx.db.query("leaveApplications").collect(),
      ctx.db.query("examTerms").collect(),
      ctx.db.query("examMarks").collect(),
      ctx.db.query("studyModules").collect(),
      ctx.db.query("moduleProgress").collect(),
      ctx.db.query("quizTests").collect(),
      ctx.db.query("quizQuestions").collect(),
      ctx.db.query("quizAttempts").collect(),
      ctx.db.query("homeworks").collect(),
      ctx.db.query("timetableEntries").collect(),
      ctx.db.query("notices").collect(),
      ctx.db.query("whatsAppLogs").collect(),
      ctx.db.query("auditLogs").collect(),
    ]);

    const classIds = new Set(schoolClasses.map((c) => c._id));
    const subjectIds = new Set(subjects.map((s) => s._id));
    const userIds = new Set(users.map((u) => u._id));
    const studentIds = new Set(students.map((s) => s._id));
    const termIds = new Set(examTerms.map((t) => t._id));
    const admissionIds = new Set(admissionApplications.map((a) => a._id));
    const invoiceIds = new Set(feeInvoices.map((f) => f._id));
    const testIds = new Set(quizTests.map((t) => t._id));

    const orphanStudents = students.filter(
      (s) => !classIds.has(s.classId) || !userIds.has(s.parentUserId)
    );
    const orphanAdmissions = admissionApplications.filter(
      (a) => !classIds.has(a.classId)
    );
    const orphanTeacherAssignments = teacherAssignments.filter(
      (a) =>
        !userIds.has(a.teacherId) ||
        !classIds.has(a.classId) ||
        !subjectIds.has(a.subjectId)
    );
    const orphanExamMarks = examMarks.filter(
      (m) =>
        !studentIds.has(m.studentId) ||
        !termIds.has(m.examTermId) ||
        !subjectIds.has(m.subjectId)
    );
    const orphanInvoices = feeInvoices.filter((f) => !studentIds.has(f.studentId));
    const orphanPaymentTransactions = paymentTransactions.filter(
      (p) =>
        (p.admissionId !== undefined && !admissionIds.has(p.admissionId)) ||
        (p.feeInvoiceId !== undefined && !invoiceIds.has(p.feeInvoiceId))
    );
    const orphanQuestions = quizQuestions.filter((q) => !testIds.has(q.testId as Id<"quizTests">));

    const seenEmails = new Set<string>();
    let duplicateEmails = 0;
    for (const u of users) {
      const normalized = u.email.toLowerCase();
      if (seenEmails.has(normalized)) duplicateEmails += 1;
      seenEmails.add(normalized);
    }

    const seenSchoolIds = new Set<string>();
    let duplicateSchoolIds = 0;
    for (const s of students) {
      if (seenSchoolIds.has(s.schoolId)) duplicateSchoolIds += 1;
      seenSchoolIds.add(s.schoolId);
    }

    const totalInvoicesInr = feeInvoices.reduce((acc, inv) => acc + inv.totalAmountInr, 0);
    const totalPaidInvoicesInr = feeInvoices
      .filter((inv) => inv.status === "PAID")
      .reduce((acc, inv) => acc + inv.totalAmountInr, 0);
    const totalUnpaidInvoicesInr = totalInvoicesInr - totalPaidInvoicesInr;
    const totalVerifiedPaymentsInr = paymentTransactions
      .filter((p) => p.status === "VERIFIED")
      .reduce((acc, p) => acc + p.amountInr, 0);

    return {
      counts: {
        schoolSettings: schoolSettings.length,
        users: users.length,
        schoolClasses: schoolClasses.length,
        subjects: subjects.length,
        teacherAssignments: teacherAssignments.length,
        schoolIdSequences: schoolIdSequences.length,
        uploadedFiles: uploadedFiles.length,
        students: students.length,
        admissionApplications: admissionApplications.length,
        feeInvoices: feeInvoices.length,
        paymentTransactions: paymentTransactions.length,
        attendanceRecords: attendanceRecords.length,
        leaveApplications: leaveApplications.length,
        examTerms: examTerms.length,
        examMarks: examMarks.length,
        studyModules: studyModules.length,
        moduleProgress: moduleProgress.length,
        quizTests: quizTests.length,
        quizQuestions: quizQuestions.length,
        quizAttempts: quizAttempts.length,
        homeworks: homeworks.length,
        timetableEntries: timetableEntries.length,
        notices: notices.length,
        whatsAppLogs: whatsAppLogs.length,
        auditLogs: auditLogs.length,
      },
      integrity: {
        orphanStudents: orphanStudents.length,
        orphanAdmissions: orphanAdmissions.length,
        orphanTeacherAssignments: orphanTeacherAssignments.length,
        orphanExamMarks: orphanExamMarks.length,
        orphanInvoices: orphanInvoices.length,
        orphanPaymentTransactions: orphanPaymentTransactions.length,
        orphanQuestions: orphanQuestions.length,
        duplicateEmails,
        duplicateSchoolIds,
      },
      financialTotals: {
        totalInvoicesInr,
        totalPaidInvoicesInr,
        totalUnpaidInvoicesInr,
        totalVerifiedPaymentsInr,
        totalInvoicesCount: feeInvoices.length,
        totalPaymentsCount: paymentTransactions.length,
      },
    };
  },
});
