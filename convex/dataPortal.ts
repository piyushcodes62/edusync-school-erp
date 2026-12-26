import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./lib/server";
import {
  getOwnedStudentsForParent,
  getSchoolSettingsDoc,
  isoOrNull,
  isoString,
  resolveDoc,
} from "./lib/resolve";
import {
  EXAM_MARK_STATUSES,
  INVOICE_STATUSES,
  LEAVE_STATUSES,
  NOTICE_AUDIENCES,
  QUIZ_ATTEMPT_STATUSES,
  ROLES,
  computeGrade,
} from "./constants";

async function resolveOwnedStudent(
  ctx: Parameters<typeof resolveDoc>[0],
  userId: string,
  requestedStudentId?: string
) {
  const user = await resolveDoc(ctx, "users", userId);
  if (!user || user.role !== ROLES.PARENT_STUDENT) {
    throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
  }
  const owned = await getOwnedStudentsForParent(ctx, user._id);
  if (owned.length === 0) {
    throw new ConvexError({ code: "FORBIDDEN", message: "No student linked to this account" });
  }

  let selected = owned.find((s) => s.status === "ACTIVE") ?? owned[0]!;
  if (requestedStudentId) {
    const requestedDoc = await resolveDoc(ctx, "students", requestedStudentId);
    const match = requestedDoc ? owned.find((s) => s._id === requestedDoc._id) : null;
    if (!match) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: student access denied" });
    }
    selected = match;
  }

  const cls = await ctx.db.get(selected.classId);
  return { user, owned, student: selected, schoolClass: cls! };
}

export const verifyOwnedStudent = internalQuery({
  args: { userId: v.string(), studentId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { student, schoolClass } = await resolveOwnedStudent(ctx, args.userId, args.studentId);
    return {
      id: student._id,
      schoolId: student.schoolId,
      name: student.name,
      dob: student.dob,
      gender: student.gender,
      classId: student.classId,
      parentUserId: student.parentUserId,
      parentName: student.parentName,
      parentWhatsapp: student.parentWhatsapp,
      parentEmail: student.parentEmail,
      address: student.address,
      photoFileId: student.photoFileId ?? null,
      status: student.status,
      admittedAt: isoString(student.admittedAt),
      schoolClass: {
        id: schoolClass._id,
        name: schoolClass.name,
        section: schoolClass.section,
        displayName: schoolClass.displayName,
        academicYear: schoolClass.academicYear,
      },
    };
  },
});

export const getPortalOverviewData = internalQuery({
  args: { userId: v.string(), studentId: v.optional(v.string()), todayDate: v.string() },
  handler: async (ctx, args) => {
    const { owned, student, schoolClass } = await resolveOwnedStudent(
      ctx,
      args.userId,
      args.studentId
    );

    const [
      settings,
      todayAtt,
      leaves,
      invoices,
      homeworks,
      tests,
      notices,
      classes,
      subjects,
      users,
      questions,
    ] = await Promise.all([
      getSchoolSettingsDoc(ctx),
      ctx.db
        .query("attendanceRecords")
        .withIndex("by_student_date", (q) =>
          q.eq("studentId", student._id).eq("date", args.todayDate)
        )
        .unique(),
      ctx.db
        .query("leaveApplications")
        .withIndex("by_student_dates", (q) => q.eq("studentId", student._id))
        .take(50),
      ctx.db
        .query("feeInvoices")
        .withIndex("by_student_month", (q) => q.eq("studentId", student._id))
        .take(50),
      ctx.db
        .query("homeworks")
        .withIndex("by_class_due", (q) =>
          q.eq("classId", student.classId).gte("dueDate", args.todayDate)
        )
        .take(5),
      ctx.db
        .query("quizTests")
        .withIndex("by_class_pub", (q) =>
          q.eq("classId", student.classId).eq("isPublished", true)
        )
        .take(5),
      ctx.db.query("notices").order("desc").take(30),
      ctx.db.query("schoolClasses").take(200),
      ctx.db.query("subjects").take(500),
      ctx.db.query("users").take(200),
      ctx.db.query("quizQuestions").take(500),
    ]);

    const classMap = new Map(classes.map((c) => [c._id, c]));
    const subjectMap = new Map(subjects.map((s) => [s._id, s]));
    const userMap = new Map(users.map((u) => [u._id, u]));

    const approvedToday = leaves.find(
      (l) =>
        l.status === LEAVE_STATUSES.APPROVED &&
        l.startDate <= args.todayDate &&
        l.endDate >= args.todayDate
    );

    const todayAttendanceStatus =
      todayAtt?.status ?? (approvedToday ? "ON_LEAVE" : "NOT_MARKED");

    const pendingInvoices = invoices
      .filter((i) => i.status !== INVOICE_STATUSES.PAID)
      .sort((a, b) => a.dueDate - b.dueDate)
      .map((i) => ({
        id: i._id,
        invoiceRef: i.invoiceRef,
        billingMonth: i.billingMonth,
        title: i.title,
        totalAmountInr: i.totalAmountInr,
        status: i.status,
        dueDate: isoString(i.dueDate),
      }));

    const portalNotices = notices
      .filter(
        (n) =>
          n.audience === NOTICE_AUDIENCES.ALL || n.audience === NOTICE_AUDIENCES.PARENTS
      )
      .slice(0, 5)
      .map((n) => ({
        id: n._id,
        title: n.title,
        content: n.content,
        audience: n.audience,
        priority: n.priority,
        createdAt: isoString(n.createdAt),
      }));

    return {
      schoolName: settings?.schoolName ?? "Skolora Academy",
      student: {
        id: student._id,
        schoolId: student.schoolId,
        name: student.name,
        dob: student.dob,
        gender: student.gender,
        classId: student.classId,
        classDisplayName: schoolClass.displayName,
        academicYear: schoolClass.academicYear,
        parentName: student.parentName,
        parentWhatsapp: student.parentWhatsapp,
        status: student.status,
        admittedAt: isoString(student.admittedAt),
        idCardUrl: `/api/portal/id-card?studentId=${encodeURIComponent(student._id)}`,
      },
      siblings: owned.map((s) => ({
        id: s._id,
        schoolId: s.schoolId,
        name: s.name,
        status: s.status,
        classDisplayName: classMap.get(s.classId)?.displayName ?? "",
      })),
      todayAttendance: {
        date: args.todayDate,
        status: todayAtt?.status ?? (approvedToday ? "ON_LEAVE" : null),
        remarks: todayAtt?.remarks ?? approvedToday?.reason ?? null,
        marked: Boolean(todayAtt),
      },
      pendingFees: {
        count: pendingInvoices.length,
        totalDueInr: pendingInvoices.reduce((s, i) => s + i.totalAmountInr, 0),
        invoices: pendingInvoices,
      },
      upcomingHomework: homeworks.map((h) => {
        const subj = subjectMap.get(h.subjectId);
        const teacher = userMap.get(h.teacherId);
        return {
          id: h._id,
          title: h.title,
          description: h.description,
          dueDate: h.dueDate,
          subject: subj ? { id: subj._id, name: subj.name, code: subj.code } : null,
          teacher: teacher ? { id: teacher._id, name: teacher.name } : null,
        };
      }),
      publishedTests: tests
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((t) => {
          const subj = subjectMap.get(t.subjectId);
          const qCount = questions.filter((q) => q.testId === t._id).length;
          return {
            id: t._id,
            title: t.title,
            description: t.description ?? null,
            durationMinutes: t.durationMinutes,
            passingScorePct: t.passingScorePct,
            maxAttempts: t.maxAttempts,
            subject: subj ? { id: subj._id, name: subj.name, code: subj.code } : null,
            _count: { questions: qCount },
          };
        }),
      notices: portalNotices,
    };
  },
});

export const getPortalIdCardData = internalQuery({
  args: { userId: v.string(), studentId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { student, schoolClass } = await resolveOwnedStudent(ctx, args.userId, args.studentId);
    const [photo, settings] = await Promise.all([
      student.photoFileId ? ctx.db.get(student.photoFileId) : Promise.resolve(null),
      getSchoolSettingsDoc(ctx),
    ]);

    return {
      student: {
        id: student._id,
        schoolId: student.schoolId,
        name: student.name,
        dob: student.dob,
        gender: student.gender,
        parentName: student.parentName,
        parentWhatsapp: student.parentWhatsapp,
        admittedAt: isoString(student.admittedAt),
        classDisplayName: schoolClass.displayName,
        academicYear: schoolClass.academicYear,
      },
      photoFile: photo
        ? {
            storageKey: photo.storageKey,
            mimeType: photo.mimeType,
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

export const getPortalAttendanceData = internalQuery({
  args: { userId: v.string(), studentId: v.optional(v.string()), month: v.string() },
  handler: async (ctx, args) => {
    const { student, schoolClass } = await resolveOwnedStudent(ctx, args.userId, args.studentId);

    const [records, leaves] = await Promise.all([
      ctx.db
        .query("attendanceRecords")
        .withIndex("by_student_date", (q) => q.eq("studentId", student._id))
        .take(400),
      ctx.db
        .query("leaveApplications")
        .withIndex("by_student_dates", (q) => q.eq("studentId", student._id))
        .order("desc")
        .take(50),
    ]);

    const monthRecords = records
      .filter((r) => r.date.startsWith(args.month))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((r) => ({
        id: r._id,
        date: r.date,
        status: r.status,
        remarks: r.remarks ?? null,
        notifiedAt: isoOrNull(r.notifiedAt),
      }));

    return {
      student: {
        id: student._id,
        schoolId: student.schoolId,
        name: student.name,
        classDisplayName: schoolClass.displayName,
      },
      month: args.month,
      records: monthRecords,
      leaves: leaves.map((l) => ({
        id: l._id,
        studentId: l.studentId,
        startDate: l.startDate,
        endDate: l.endDate,
        reason: l.reason,
        status: l.status,
        reviewRemarks: l.reviewRemarks ?? null,
        reviewedAt: isoOrNull(l.reviewedAt),
        createdAt: isoString(l.createdAt),
      })),
    };
  },
});

export const listPortalLeaves = internalQuery({
  args: { userId: v.string(), studentId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { student, schoolClass } = await resolveOwnedStudent(ctx, args.userId, args.studentId);
    const leaves = await ctx.db
      .query("leaveApplications")
      .withIndex("by_student_dates", (q) => q.eq("studentId", student._id))
      .order("desc")
      .take(50);
    return {
      student: {
        id: student._id,
        schoolId: student.schoolId,
        name: student.name,
        classDisplayName: schoolClass.displayName,
      },
      leaves: leaves.map((l) => ({
        id: l._id,
        studentId: l.studentId,
        startDate: l.startDate,
        endDate: l.endDate,
        reason: l.reason,
        status: l.status,
        reviewRemarks: l.reviewRemarks ?? null,
        reviewedAt: isoOrNull(l.reviewedAt),
        createdAt: isoString(l.createdAt),
      })),
    };
  },
});

export const createPortalLeave = internalMutation({
  args: {
    userId: v.string(),
    studentId: v.optional(v.string()),
    startDate: v.string(),
    endDate: v.string(),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const { student } = await resolveOwnedStudent(ctx, args.userId, args.studentId);
    if (student.status && student.status !== "ACTIVE") {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Cannot submit leave requests for a withdrawn or alumni student.",
      });
    }
    const now = Date.now();
    const id = await ctx.db.insert("leaveApplications", {
      studentId: student._id,
      classId: student.classId,
      startDate: args.startDate,
      endDate: args.endDate,
      reason: args.reason,
      status: LEAVE_STATUSES.PENDING,
      createdAt: now,
      updatedAt: now,
    });
    return {
      id,
      studentId: student._id,
      classId: student.classId,
      startDate: args.startDate,
      endDate: args.endDate,
      reason: args.reason,
      status: LEAVE_STATUSES.PENDING,
      createdAt: isoString(now),
    };
  },
});

export const getPortalFeesData = internalQuery({
  args: { userId: v.string(), studentId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { student, schoolClass } = await resolveOwnedStudent(ctx, args.userId, args.studentId);
    const [invoices, settings] = await Promise.all([
      ctx.db
        .query("feeInvoices")
        .withIndex("by_student_month", (q) => q.eq("studentId", student._id))
        .take(50),
      getSchoolSettingsDoc(ctx),
    ]);

    invoices.sort((a, b) => b.billingMonth.localeCompare(a.billingMonth));

    const enriched = await Promise.all(
      invoices.map(async (inv) => {
        const txs = await ctx.db
          .query("paymentTransactions")
          .withIndex("by_fee_invoice", (q) => q.eq("feeInvoiceId", inv._id))
          .order("desc")
          .take(5);
        return {
          id: inv.legacyId ?? inv._id,
          invoiceRef: inv.invoiceRef,
          billingMonth: inv.billingMonth,
          title: inv.title,
          breakdownItems: inv.breakdownItems,
          breakdownJson: JSON.stringify(inv.breakdownItems),
          baseAmountInr: inv.baseAmountInr,
          lateFeeInr: inv.lateFeeInr,
          totalAmountInr: inv.totalAmountInr,
          dueDate: isoString(inv.dueDate),
          status: inv.status,
          paidAt: isoOrNull(inv.paidAt),
          lastReminderAt: isoOrNull(inv.lastReminderAt),
          transactions: txs.map((t) => ({
            id: t._id,
            status: t.status,
            method: t.method,
            utrNumber: t.utrNumber ?? null,
            rejectionReason: t.rejectionReason ?? null,
            verifiedAt: isoOrNull(t.verifiedAt),
            createdAt: isoString(t.createdAt),
          })),
        };
      })
    );

    return {
      student: {
        id: student._id,
        schoolId: student.schoolId,
        name: student.name,
        classDisplayName: schoolClass.displayName,
      },
      settings: settings
        ? {
            schoolName: settings.schoolName,
            upiId: settings.upiId,
            payeeName: settings.payeeName,
          }
        : null,
      invoices: enriched,
    };
  },
});

export const getPortalFeeReceiptData = internalQuery({
  args: { userId: v.string(), feeInvoiceId: v.string() },
  handler: async (ctx, args) => {
    const [user, invoice] = await Promise.all([
      resolveDoc(ctx, "users", args.userId),
      resolveDoc(ctx, "feeInvoices", args.feeInvoiceId),
    ]);
    if (!invoice) return { found: false as const, forbidden: false as const };
    const student = await ctx.db.get(invoice.studentId);
    if (!user || !student || (user.role !== ROLES.ADMIN && student.parentUserId !== user._id)) {
      return { found: true as const, forbidden: true as const };
    }
    const [cls, txs, settings] = await Promise.all([
      ctx.db.get(student.classId),
      ctx.db
        .query("paymentTransactions")
        .withIndex("by_fee_invoice", (q) => q.eq("feeInvoiceId", invoice._id))
        .order("desc")
        .take(20),
      getSchoolSettingsDoc(ctx),
    ]);
    const paidTx =
      txs
        .filter((t) => t.status === "PAID")
        .sort((a, b) => (b.verifiedAt ?? 0) - (a.verifiedAt ?? 0))[0] ?? null;

    return {
      found: true as const,
      forbidden: false as const,
      invoice: {
        id: invoice._id,
        invoiceRef: invoice.invoiceRef,
        billingMonth: invoice.billingMonth,
        title: invoice.title,
        breakdownItems: invoice.breakdownItems,
        baseAmountInr: invoice.baseAmountInr,
        lateFeeInr: invoice.lateFeeInr,
        totalAmountInr: invoice.totalAmountInr,
        status: invoice.status,
        paidAt: isoOrNull(invoice.paidAt),
      },
      student: {
        schoolId: student.schoolId,
        name: student.name,
        parentName: student.parentName,
        parentWhatsapp: student.parentWhatsapp,
        classDisplayName: cls?.displayName ?? "",
      },
      paidTx: paidTx
        ? {
            id: paidTx._id,
            method: paidTx.method,
            utrNumber: paidTx.utrNumber ?? null,
            gatewayPaymentId: paidTx.gatewayPaymentId ?? null,
            verifiedAt: isoOrNull(paidTx.verifiedAt),
          }
        : null,
      settings: settings ? { schoolName: settings.schoolName } : null,
    };
  },
});

export const getPortalModulesData = internalQuery({
  args: {
    userId: v.string(),
    studentId: v.optional(v.string()),
    subjectId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { student, schoolClass } = await resolveOwnedStudent(ctx, args.userId, args.studentId);
    const subjFilter = args.subjectId ? await resolveDoc(ctx, "subjects", args.subjectId) : null;

    const [modules, subjects, files, users, progressRows] = await Promise.all([
      ctx.db.query("studyModules").take(500),
      ctx.db
        .query("subjects")
        .withIndex("by_class", (q) => q.eq("classId", student.classId))
        .take(50),
      ctx.db.query("uploadedFiles").take(500),
      ctx.db.query("users").take(200),
      ctx.db.query("moduleProgress").take(500),
    ]);

    const subjectMap = new Map(subjects.map((s) => [s._id, s]));
    const fileMap = new Map(files.map((f) => [f._id, f]));
    const userMap = new Map(users.map((u) => [u._id, u]));
    const progMap = new Map(
      progressRows.filter((p) => p.studentId === student._id).map((p) => [p.moduleId, p])
    );

    const visibleModules = modules
      .filter(
        (m) =>
          m.classId === student.classId &&
          m.isPublished &&
          (!subjFilter || m.subjectId === subjFilter._id)
      )
      .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt);

    return {
      student: {
        id: student._id,
        schoolId: student.schoolId,
        name: student.name,
        classDisplayName: schoolClass.displayName,
      },
      subjects: subjects
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((s) => ({ id: s._id, name: s.name, code: s.code })),
      modules: visibleModules.map((m) => {
        const s = subjectMap.get(m.subjectId);
        const f = m.pdfFileId ? fileMap.get(m.pdfFileId) : null;
        const t = userMap.get(m.teacherId);
        const p = progMap.get(m._id);
        return {
          id: m._id,
          title: m.title,
          chapter: m.chapter,
          description: m.description,
          notesContent: m.notesContent,
          videoUrl: m.videoUrl ?? null,
          pdfFileId: m.pdfFileId ?? null,
          pdfFile: f
            ? {
                id: f._id,
                originalName: f.originalName,
                mimeType: f.mimeType,
                sizeBytes: f.sizeBytes,
              }
            : null,
          subject: s ? { id: s._id, name: s.name, code: s.code } : null,
          teacher: t ? { id: t._id, name: t.name } : null,
          completed: p?.completed ?? false,
          completedAt: isoOrNull(p?.completedAt),
        };
      }),
    };
  },
});

export const togglePortalModuleProgress = internalMutation({
  args: {
    userId: v.string(),
    studentId: v.optional(v.string()),
    moduleId: v.string(),
    completed: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { student } = await resolveOwnedStudent(ctx, args.userId, args.studentId);
    if (student.status && student.status !== "ACTIVE") {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Cannot update module progress for a withdrawn or alumni student.",
      });
    }
    const mod = await resolveDoc(ctx, "studyModules", args.moduleId);
    if (!mod) throw new ConvexError({ code: "NOT_FOUND", message: "Study module not found" });
    if (!mod.isPublished || mod.classId !== student.classId) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: module is not assigned to this student",
      });
    }

    const existing = await ctx.db
      .query("moduleProgress")
      .withIndex("by_student_module", (q) =>
        q.eq("studentId", student._id).eq("moduleId", mod._id)
      )
      .unique();

    const now = Date.now();
    const completedAt = args.completed ? now : undefined;
    if (existing) {
      await ctx.db.patch(existing._id, {
        completed: args.completed,
        completedAt,
        updatedAt: now,
      });
      return {
        id: existing._id,
        studentId: student._id,
        moduleId: mod._id,
        completed: args.completed,
        completedAt: isoOrNull(completedAt),
      };
    }

    const id = await ctx.db.insert("moduleProgress", {
      studentId: student._id,
      moduleId: mod._id,
      completed: args.completed,
      completedAt,
      updatedAt: now,
    });
    return {
      id,
      studentId: student._id,
      moduleId: mod._id,
      completed: args.completed,
      completedAt: isoOrNull(completedAt),
    };
  },
});

export const getPortalNotices = internalQuery({
  args: {},
  handler: async (ctx) => {
    const notices = await ctx.db.query("notices").order("desc").take(100);
    return notices
      .filter(
        (n) =>
          n.audience === NOTICE_AUDIENCES.ALL || n.audience === NOTICE_AUDIENCES.PARENTS
      )
      .slice(0, 30)
      .map((n) => ({
        id: n._id,
        title: n.title,
        content: n.content,
        audience: n.audience,
        priority: n.priority,
        createdAt: isoString(n.createdAt),
      }));
  },
});

export const getPortalHomework = internalQuery({
  args: {
    userId: v.string(),
    studentId: v.optional(v.string()),
    subjectId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { student, schoolClass } = await resolveOwnedStudent(ctx, args.userId, args.studentId);
    const subjFilter = args.subjectId ? await resolveDoc(ctx, "subjects", args.subjectId) : null;

    const [homeworks, subjects, users] = await Promise.all([
      ctx.db
        .query("homeworks")
        .withIndex("by_class_due", (q) => q.eq("classId", student.classId))
        .take(200),
      ctx.db.query("subjects").take(500),
      ctx.db.query("users").take(200),
    ]);

    const subjectMap = new Map(subjects.map((s) => [s._id, s]));
    const userMap = new Map(users.map((u) => [u._id, u]));

    const filtered = homeworks
      .filter((h) => !subjFilter || h.subjectId === subjFilter._id)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.createdAt - a.createdAt);

    return {
      student: {
        id: student._id,
        schoolId: student.schoolId,
        name: student.name,
        classDisplayName: schoolClass.displayName,
      },
      homework: filtered.map((h) => {
        const s = subjectMap.get(h.subjectId);
        const t = userMap.get(h.teacherId);
        return {
          id: h._id,
          classId: h.classId,
          subjectId: s?.legacyId ?? h.subjectId,
          title: h.title,
          description: h.description,
          dueDate: h.dueDate,
          createdAt: isoString(h.createdAt),
          subject: s ? { id: s.legacyId ?? s._id, name: s.name, code: s.code } : null,
          teacher: t ? { id: t._id, name: t.name } : null,
        };
      }),
    };
  },
});

export const getPortalTimetable = internalQuery({
  args: { userId: v.string(), studentId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { student, schoolClass } = await resolveOwnedStudent(ctx, args.userId, args.studentId);
    const [entries, subjects, users] = await Promise.all([
      ctx.db
        .query("timetableEntries")
        .withIndex("by_class_day_start", (q) => q.eq("classId", student.classId))
        .take(200),
      ctx.db.query("subjects").take(500),
      ctx.db.query("users").take(200),
    ]);
    const subjectMap = new Map(subjects.map((s) => [s._id, s]));
    const userMap = new Map(users.map((u) => [u._id, u]));

    entries.sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startTime.localeCompare(b.startTime));

    return {
      student: {
        id: student._id,
        schoolId: student.schoolId,
        name: student.name,
        classDisplayName: schoolClass.displayName,
      },
      entries: entries.map((e) => {
        const s = subjectMap.get(e.subjectId);
        const t = userMap.get(e.teacherId);
        return {
          id: e._id,
          classId: e.classId,
          subjectId: e.subjectId,
          teacherId: e.teacherId,
          dayOfWeek: e.dayOfWeek,
          startTime: e.startTime,
          endTime: e.endTime,
          room: e.room ?? null,
          subject: s ? { id: s._id, name: s.name, code: s.code } : null,
          teacher: t ? { id: t._id, name: t.name } : null,
        };
      }),
    };
  },
});

export const getPortalResultsData = internalQuery({
  args: { userId: v.string(), studentId: v.optional(v.string()), termId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { student, schoolClass } = await resolveOwnedStudent(ctx, args.userId, args.studentId);
    const termFilter = args.termId ? await resolveDoc(ctx, "examTerms", args.termId) : null;

    const [marks, subjects, terms, settings] = await Promise.all([
      ctx.db
        .query("examMarks")
        .withIndex("by_student_status", (q) =>
          q.eq("studentId", student._id).eq("status", EXAM_MARK_STATUSES.PUBLISHED)
        )
        .take(200),
      ctx.db.query("subjects").take(500),
      ctx.db.query("examTerms").take(100),
      getSchoolSettingsDoc(ctx),
    ]);

    const subjectMap = new Map(subjects.map((s) => [s._id, s]));
    const termMap = new Map(terms.map((t) => [t._id, t]));

    const filteredMarks = marks
      .filter((m) => !termFilter || m.examTermId === termFilter._id)
      .sort((a, b) => {
        const ta = termMap.get(a.examTermId);
        const tb = termMap.get(b.examTermId);
        const tDiff = (ta?.createdAt ?? 0) - (tb?.createdAt ?? 0);
        if (tDiff !== 0) return tDiff;
        const sa = subjectMap.get(a.subjectId)?.name ?? "";
        const sb = subjectMap.get(b.subjectId)?.name ?? "";
        return sa.localeCompare(sb);
      });

    const grouped = new Map<
      string,
      {
        term: { id: string; name: string; academicYear: string };
        marks: Array<{
          id: string;
          subjectId: string;
          subjectName: string;
          subjectCode: string;
          marksObtained: number;
          maxMarks: number;
          grade: string;
          remarks: string | null;
          publishedAt: string | null;
        }>;
        totalObtained: number;
        totalMax: number;
      }
    >();

    for (const m of filteredMarks) {
      const term = termMap.get(m.examTermId);
      const subj = subjectMap.get(m.subjectId);
      if (!term) continue;
      let group = grouped.get(term._id);
      if (!group) {
        group = {
          term: { id: term._id, name: term.name, academicYear: term.academicYear },
          marks: [],
          totalObtained: 0,
          totalMax: 0,
        };
        grouped.set(term._id, group);
      }
      group.marks.push({
        id: m._id,
        subjectId: m.subjectId,
        subjectName: subj?.name ?? "Subject",
        subjectCode: subj?.code ?? "",
        marksObtained: m.marksObtained,
        maxMarks: m.maxMarks,
        grade: m.grade,
        remarks: m.remarks ?? null,
        publishedAt: isoOrNull(m.publishedAt),
      });
      group.totalObtained += m.marksObtained;
      group.totalMax += m.maxMarks;
    }

    const formattedTerms = Array.from(grouped.values()).map((g) => {
      const percentage =
        g.totalMax > 0 ? Math.round((g.totalObtained / g.totalMax) * 10000) / 100 : 0;
      const overallGrade = computeGrade(g.totalObtained, g.totalMax);
      return {
        term: g.term,
        marks: g.marks,
        summary: {
          totalObtained: g.totalObtained,
          totalMax: g.totalMax,
          percentage,
          overallGrade,
          passed: percentage >= 40,
        },
      };
    });

    return {
      schoolName: settings?.schoolName ?? "Skolora Academy",
      student: {
        id: student._id,
        schoolId: student.schoolId,
        name: student.name,
        dob: student.dob,
        classDisplayName: schoolClass.displayName,
        academicYear: schoolClass.academicYear,
      },
      terms: formattedTerms,
    };
  },
});

export const getPortalTestsData = internalQuery({
  args: { userId: v.string(), studentId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { student, schoolClass } = await resolveOwnedStudent(ctx, args.userId, args.studentId);

    const [tests, subjects, users, questions, attempts] = await Promise.all([
      ctx.db
        .query("quizTests")
        .withIndex("by_class_pub", (q) =>
          q.eq("classId", student.classId).eq("isPublished", true)
        )
        .take(100),
      ctx.db.query("subjects").take(500),
      ctx.db.query("users").take(200),
      ctx.db.query("quizQuestions").take(2000),
      ctx.db
        .query("quizAttempts")
        .withIndex("by_student", (q) => q.eq("studentId", student._id))
        .take(200),
    ]);

    const subjectMap = new Map(subjects.map((s) => [s._id, s]));
    const userMap = new Map(users.map((u) => [u._id, u]));
    tests.sort((a, b) => b.createdAt - a.createdAt);

    return {
      student: {
        id: student._id,
        schoolId: student.schoolId,
        name: student.name,
        classDisplayName: schoolClass.displayName,
      },
      tests: tests.map((t) => {
        const s = subjectMap.get(t.subjectId);
        const teacher = userMap.get(t.teacherId);
        const tQuestions = questions.filter((q) => q.testId === t._id);
        const tAttempts = attempts
          .filter((a) => a.testId === t._id)
          .sort((a, b) => b.startedAt - a.startedAt);
        const submittedCount = tAttempts.filter(
          (a) => a.status === QUIZ_ATTEMPT_STATUSES.SUBMITTED
        ).length;
        const activeAttempt = tAttempts.find(
          (a) => a.status === QUIZ_ATTEMPT_STATUSES.IN_PROGRESS
        );
        return {
          id: t._id,
          classId: t.classId,
          subjectId: t.subjectId,
          title: t.title,
          description: t.description ?? null,
          durationMinutes: t.durationMinutes,
          passingScorePct: t.passingScorePct,
          maxAttempts: t.maxAttempts,
          createdAt: isoString(t.createdAt),
          subject: s ? { id: s._id, name: s.name, code: s.code } : null,
          teacher: teacher ? { id: teacher._id, name: teacher.name } : null,
          questionCount: tQuestions.length,
          totalMarks: tQuestions.reduce((acc, q) => acc + q.marks, 0),
          attemptsUsed: submittedCount,
          attemptsRemaining: Math.max(0, t.maxAttempts - submittedCount),
          activeAttemptId: activeAttempt?._id ?? null,
          attempts: tAttempts.map((a) => ({
            id: a._id,
            testId: a.testId,
            status: a.status,
            score: a.score,
            totalMarks: a.totalMarks,
            percentage: a.percentage,
            passed: a.passed,
            tabSwitchCount: a.tabSwitchCount,
            startedAt: isoString(a.startedAt),
            expiresAt: isoString(a.expiresAt),
            submittedAt: isoOrNull(a.submittedAt),
            createdAt: isoString(a.createdAt),
          })),
        };
      }),
    };
  },
});

export const startPortalQuizAttemptTx = internalMutation({
  args: {
    userId: v.string(),
    testId: v.string(),
    studentId: v.optional(v.string()),
    graceMs: v.number(),
  },
  handler: async (ctx, args) => {
    const { student } = await resolveOwnedStudent(ctx, args.userId, args.studentId);
    if (student.status && student.status !== "ACTIVE") {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Cannot start tests for a withdrawn or alumni student.",
      });
    }
    const test = await resolveDoc(ctx, "quizTests", args.testId);
    if (!test) throw new ConvexError({ code: "NOT_FOUND", message: "Test not found" });
    if (!test.isPublished || test.classId !== student.classId) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: test is not available for this student",
      });
    }

    const questions = await ctx.db
      .query("quizQuestions")
      .withIndex("by_test_sort", (q) => q.eq("testId", test._id))
      .take(200);
    if (questions.length === 0) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Test has no questions configured" });
    }
    questions.sort((a, b) => a.sortOrder - b.sortOrder);
    const totalMarks = questions.reduce((sum, q) => sum + q.marks, 0);

    const existingAttempts = await ctx.db
      .query("quizAttempts")
      .withIndex("by_test_student_status", (q) =>
        q.eq("testId", test._id).eq("studentId", student._id)
      )
      .take(50);
    existingAttempts.sort((a, b) => b.createdAt - a.createdAt);

    const now = Date.now();
    let resumedAttempt = null;

    for (const att of existingAttempts) {
      if (att.status === QUIZ_ATTEMPT_STATUSES.IN_PROGRESS) {
        if (now <= att.expiresAt + args.graceMs) {
          resumedAttempt = att;
          break;
        }
        await ctx.db.patch(att._id, {
          status: QUIZ_ATTEMPT_STATUSES.SUBMITTED,
          submittedAt: att.expiresAt,
          totalMarks,
          updatedAt: now,
        });
      }
    }

    let attempt = resumedAttempt;
    let resumed = Boolean(resumedAttempt);

    if (!attempt) {
      const freshAttempts = await ctx.db
        .query("quizAttempts")
        .withIndex("by_test_student_status", (q) =>
          q
            .eq("testId", test._id)
            .eq("studentId", student._id)
            .eq("status", QUIZ_ATTEMPT_STATUSES.SUBMITTED)
        )
        .take(50);
      if (freshAttempts.length >= test.maxAttempts) {
        throw new ConvexError({
          code: "CONFLICT",
          message: "Maximum attempts reached for this test",
        });
      }
      const expiresAt = now + test.durationMinutes * 60_000;
      const attemptId = await ctx.db.insert("quizAttempts", {
        testId: test._id,
        studentId: student._id,
        status: QUIZ_ATTEMPT_STATUSES.IN_PROGRESS,
        startedAt: now,
        expiresAt,
        score: 0,
        totalMarks,
        percentage: 0,
        passed: false,
        tabSwitchCount: 0,
        createdAt: now,
        updatedAt: now,
      });
      attempt = (await ctx.db.get(attemptId))!;
      resumed = false;
    }

    // Strictly omit correctOption and explanation from test-taking payload
    return {
      attemptId: attempt._id,
      resumed,
      startedAt: isoString(attempt.startedAt),
      expiresAt: isoString(attempt.expiresAt),
      durationMinutes: test.durationMinutes,
      passingScorePct: test.passingScorePct,
      title: test.title,
      description: test.description ?? null,
      tabSwitchCount: attempt.tabSwitchCount,
      questions: questions.map((q) => ({
        id: q._id,
        prompt: q.prompt,
        options: q.options,
        marks: q.marks,
        sortOrder: q.sortOrder,
      })),
    };
  },
});

export const recordPortalTabSwitchTx = internalMutation({
  args: {
    userId: v.string(),
    testId: v.string(),
    attemptId: v.string(),
    studentId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { student } = await resolveOwnedStudent(ctx, args.userId, args.studentId);
    if (student.status && student.status !== "ACTIVE") {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Cannot submit tests for a withdrawn or alumni student.",
      });
    }
    const [test, attempt] = await Promise.all([
      resolveDoc(ctx, "quizTests", args.testId),
      resolveDoc(ctx, "quizAttempts", args.attemptId),
    ]);
    if (!test || !attempt || attempt.testId !== test._id) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Test attempt not found" });
    }
    if (attempt.studentId !== student._id) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: attempt access denied" });
    }
    if (attempt.status !== QUIZ_ATTEMPT_STATUSES.IN_PROGRESS) {
      throw new ConvexError({ code: "CONFLICT", message: "Test attempt is already submitted" });
    }

    const nextCount = attempt.tabSwitchCount + 1;
    await ctx.db.patch(attempt._id, {
      tabSwitchCount: nextCount,
      updatedAt: Date.now(),
    });
    return {
      attemptId: attempt._id,
      tabSwitchCount: nextCount,
    };
  },
});

export const submitPortalQuizAttemptTx = internalMutation({
  args: {
    userId: v.string(),
    testId: v.string(),
    attemptId: v.string(),
    studentId: v.optional(v.string()),
    answersJson: v.string(),
    graceMs: v.number(),
  },
  handler: async (ctx, args) => {
    const { student } = await resolveOwnedStudent(ctx, args.userId, args.studentId);
    if (student.status && student.status !== "ACTIVE") {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Cannot submit tests for a withdrawn or alumni student.",
      });
    }
    const [test, attempt] = await Promise.all([
      resolveDoc(ctx, "quizTests", args.testId),
      resolveDoc(ctx, "quizAttempts", args.attemptId),
    ]);
    if (!test || !attempt || attempt.testId !== test._id) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Test attempt not found" });
    }
    if (attempt.studentId !== student._id) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: attempt access denied" });
    }
    if (attempt.status !== QUIZ_ATTEMPT_STATUSES.IN_PROGRESS) {
      throw new ConvexError({ code: "CONFLICT", message: "Test attempt has already been submitted" });
    }

    const now = Date.now();
    if (now > attempt.expiresAt + args.graceMs) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "TIME_EXPIRED: Submission window has expired" });
    }

    const questions = await ctx.db
      .query("quizQuestions")
      .withIndex("by_test_sort", (q) => q.eq("testId", test._id))
      .take(200);
    questions.sort((a, b) => a.sortOrder - b.sortOrder);

    const parsedAnswers = JSON.parse(args.answersJson) as Record<string, number>;

    let totalMarks = 0;
    let score = 0;
    const review = questions.map((q) => {
      const selected =
        Object.prototype.hasOwnProperty.call(parsedAnswers, q._id)
          ? parsedAnswers[q._id]!
          : q.legacyId && Object.prototype.hasOwnProperty.call(parsedAnswers, q.legacyId)
          ? parsedAnswers[q.legacyId]!
          : null;
      const isCorrect = selected !== null && selected === q.correctOption;
      const earnedMarks = isCorrect ? q.marks : 0;
      totalMarks += q.marks;
      score += earnedMarks;
      return {
        questionId: q._id,
        prompt: q.prompt,
        options: q.options,
        selectedOption: selected,
        correctOption: q.correctOption,
        isCorrect,
        marks: q.marks,
        earnedMarks,
        explanation: q.explanation,
      };
    });

    const percentage =
      totalMarks > 0 ? Math.round((score / totalMarks) * 10000) / 100 : 0;
    const passed = percentage >= test.passingScorePct;

    await ctx.db.patch(attempt._id, {
      status: QUIZ_ATTEMPT_STATUSES.SUBMITTED,
      submittedAt: now,
      answersJson: args.answersJson,
      score,
      totalMarks,
      percentage,
      passed,
      updatedAt: now,
    });

    return {
      attemptId: attempt._id,
      status: QUIZ_ATTEMPT_STATUSES.SUBMITTED,
      submittedAt: isoString(now),
      score,
      totalMarks,
      percentage,
      passed,
      passingScorePct: test.passingScorePct,
      tabSwitchCount: attempt.tabSwitchCount,
      review,
    };
  },
});

export const getActiveTermsList = internalQuery({
  args: {},
  handler: async (ctx) => {
    const terms = await ctx.db
      .query("examTerms")
      .withIndex("by_active", (q) => q.eq("isActive", true))
      .order("desc")
      .take(100);
    return terms.map((t) => ({
      id: t._id,
      name: t.name,
      academicYear: t.academicYear,
    }));
  },
});

export const loadStudentForPublicResults = internalQuery({
  args: { schoolId: v.string() },
  handler: async (ctx, args) => {
    const [settings, student] = await Promise.all([
      getSchoolSettingsDoc(ctx),
      ctx.db
        .query("students")
        .withIndex("by_school_id", (q) =>
          q.eq("schoolId", args.schoolId.trim().toUpperCase())
        )
        .unique(),
    ]);

    if (!student) {
      return {
        settings: settings
          ? { schoolName: settings.schoolName, schoolCode: settings.schoolCode }
          : null,
        student: null,
        marks: [],
      };
    }

    const [cls, rawMarks, subjects, terms] = await Promise.all([
      ctx.db.get(student.classId),
      ctx.db
        .query("examMarks")
        .withIndex("by_student_status", (q) =>
          q.eq("studentId", student._id).eq("status", EXAM_MARK_STATUSES.PUBLISHED)
        )
        .take(200),
      ctx.db.query("subjects").take(500),
      ctx.db.query("examTerms").take(100),
    ]);

    const subjectMap = new Map(subjects.map((s) => [s._id, s]));
    const termMap = new Map(terms.map((t) => [t._id, t]));

    const marks = rawMarks
      .sort((a, b) => {
        const ta = termMap.get(a.examTermId);
        const tb = termMap.get(b.examTermId);
        const tDiff = (tb?.createdAt ?? 0) - (ta?.createdAt ?? 0);
        if (tDiff !== 0) return tDiff;
        const sa = subjectMap.get(a.subjectId)?.name ?? "";
        const sb = subjectMap.get(b.subjectId)?.name ?? "";
        return sa.localeCompare(sb);
      })
      .map((m) => {
        const s = subjectMap.get(m.subjectId);
        const t = termMap.get(m.examTermId);
        return {
          examTermId: m.examTermId,
          examTermName: t?.name ?? "",
          examTermAcademicYear: t?.academicYear ?? "",
          subjectName: s?.name ?? "Subject",
          subjectCode: s?.code ?? "",
          marksObtained: m.marksObtained,
          maxMarks: m.maxMarks,
          grade: m.grade,
          remarks: m.remarks ?? null,
          publishedAt: isoOrNull(m.publishedAt),
        };
      });

    return {
      settings: settings
        ? { schoolName: settings.schoolName, schoolCode: settings.schoolCode }
        : null,
      student: {
        id: student._id,
        schoolId: student.schoolId,
        name: student.name,
        dob: student.dob,
        parentWhatsapp: student.parentWhatsapp,
        status: student.status,
        classDisplayName: cls?.displayName ?? "",
        academicYear: cls?.academicYear ?? "2026",
      },
      marks,
    };
  },
});

