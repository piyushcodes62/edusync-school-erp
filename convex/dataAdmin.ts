import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./lib/server";
import {
  getSchoolSettingsDoc,
  isoOrNull,
  isoString,
  resolveDoc,
} from "./lib/resolve";
import {
  ADMISSION_STATUSES,
  INVOICE_STATUSES,
  NOTICE_AUDIENCES,
  PAYMENT_STATUSES,
  ROLES,
  clampPageLimit,
} from "./constants";

export const getOrCreateSettingsData = internalMutation({
  args: {
    defaultSchoolName: v.string(),
    defaultUpiId: v.string(),
    defaultPayeeName: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await getSchoolSettingsDoc(ctx);
    if (existing) {
      return {
        id: "default",
        schoolName: existing.schoolName,
        schoolCode: existing.schoolCode,
        upiId: existing.upiId,
        payeeName: existing.payeeName,
        requireDobForResults: existing.requireDobForResults,
        lateFeePerDay: existing.lateFeePerDay,
        monthlyDueDay: existing.monthlyDueDay,
        updatedAt: isoString(existing.updatedAt),
      };
    }

    const now = Date.now();
    await ctx.db.insert("schoolSettings", {
      singletonKey: "default",
      schoolName: args.defaultSchoolName,
      schoolCode: "SCH",
      upiId: args.defaultUpiId,
      payeeName: args.defaultPayeeName,
      requireDobForResults: false,
      lateFeePerDay: 20,
      monthlyDueDay: 10,
      updatedAt: now,
    });
    const created = (await getSchoolSettingsDoc(ctx))!;
    return {
      id: "default",
      schoolName: created.schoolName,
      schoolCode: created.schoolCode,
      upiId: created.upiId,
      payeeName: created.payeeName,
      requireDobForResults: created.requireDobForResults,
      lateFeePerDay: created.lateFeePerDay,
      monthlyDueDay: created.monthlyDueDay,
      updatedAt: isoString(created.updatedAt),
    };
  },
});

export const updateAdminSettingsData = internalMutation({
  args: {
    actorUserId: v.string(),
    schoolName: v.optional(v.string()),
    schoolCode: v.optional(v.string()),
    upiId: v.optional(v.string()),
    payeeName: v.optional(v.string()),
    requireDobForResults: v.optional(v.boolean()),
    lateFeePerDay: v.optional(v.number()),
    monthlyDueDay: v.optional(v.number()),
    defaultSchoolName: v.string(),
    defaultUpiId: v.string(),
    defaultPayeeName: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await getSchoolSettingsDoc(ctx);
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        ...(args.schoolName !== undefined ? { schoolName: args.schoolName } : {}),
        ...(args.schoolCode !== undefined ? { schoolCode: args.schoolCode } : {}),
        ...(args.upiId !== undefined ? { upiId: args.upiId } : {}),
        ...(args.payeeName !== undefined ? { payeeName: args.payeeName } : {}),
        ...(args.requireDobForResults !== undefined
          ? { requireDobForResults: args.requireDobForResults }
          : {}),
        ...(args.lateFeePerDay !== undefined ? { lateFeePerDay: args.lateFeePerDay } : {}),
        ...(args.monthlyDueDay !== undefined ? { monthlyDueDay: args.monthlyDueDay } : {}),
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("schoolSettings", {
        singletonKey: "default",
        schoolName: args.schoolName ?? args.defaultSchoolName,
        schoolCode: args.schoolCode ?? "SCH",
        upiId: args.upiId ?? args.defaultUpiId,
        payeeName: args.payeeName ?? args.defaultPayeeName,
        requireDobForResults: args.requireDobForResults ?? false,
        lateFeePerDay: args.lateFeePerDay ?? 20,
        monthlyDueDay: args.monthlyDueDay ?? 10,
        updatedAt: now,
      });
    }

    const actor = await resolveDoc(ctx, "users", args.actorUserId);
    await ctx.db.insert("auditLogs", {
      actorUserId: actor?._id,
      actorRole: ROLES.ADMIN,
      action: "SETTINGS_UPDATED",
      targetEntity: "SchoolSettings",
      targetId: "default",
      detailsJson: JSON.stringify({
        schoolName: args.schoolName,
        schoolCode: args.schoolCode,
        upiId: args.upiId,
        requireDobForResults: args.requireDobForResults,
        lateFeePerDay: args.lateFeePerDay,
        monthlyDueDay: args.monthlyDueDay,
      }),
      createdAt: now,
    });

    const fresh = (await getSchoolSettingsDoc(ctx))!;
    return {
      id: "default",
      schoolName: fresh.schoolName,
      schoolCode: fresh.schoolCode,
      upiId: fresh.upiId,
      payeeName: fresh.payeeName,
      requireDobForResults: fresh.requireDobForResults,
      lateFeePerDay: fresh.lateFeePerDay,
      monthlyDueDay: fresh.monthlyDueDay,
      updatedAt: isoString(fresh.updatedAt),
    };
  },
});

export const getAnalyticsDashboard = internalQuery({
  args: { todayDate: v.string(), billingMonth: v.string() },
  handler: async (ctx, args) => {
    const [
      students,
      classes,
      teachers,
      admissions,
      invoices,
      todayAttendance,
      utrTxs,
      notices,
    ] = await Promise.all([
      ctx.db.query("students").take(2000),
      ctx.db.query("schoolClasses").take(200),
      ctx.db
        .query("users")
        .withIndex("by_role_active", (q) => q.eq("role", ROLES.TEACHER).eq("isActive", true))
        .take(500),
      ctx.db.query("admissionApplications").order("desc").take(200),
      ctx.db.query("feeInvoices").take(2000),
      ctx.db.query("attendanceRecords").take(2000),
      ctx.db.query("paymentTransactions").order("desc").take(200),
      ctx.db.query("notices").order("desc").take(10),
    ]);

    const classMap = new Map(classes.map((c) => [c._id, c]));
    const studentMap = new Map(students.map((s) => [s._id, s]));

    const activeStudents = students.filter((s) => !s.status || s.status === "ACTIVE");
    const withdrawnStudentsCount = students.length - activeStudents.length;
    const todayRecs = todayAttendance.filter((r) => r.date === args.todayDate);
    const presentCount = todayRecs.filter((r) => r.status === "PRESENT").length;
    const lateCount = todayRecs.filter((r) => r.status === "LATE").length;
    const absentCount = todayRecs.filter((r) => r.status === "ABSENT").length;
    const onLeaveCount = todayRecs.filter((r) => r.status === "ON_LEAVE").length;
    const presentToday = presentCount + lateCount;
    const attendanceRateToday =
      todayRecs.length > 0 ? Math.round((presentToday / todayRecs.length) * 100) : 0;

    let totalCollectedInr = 0;
    let totalPendingInr = 0;
    let currentMonthCollectedInr = 0;
    let currentMonthPendingInr = 0;
    const monthlyTrendMap = new Map<
      string,
      {
        billingMonth: string;
        collectedInr: number;
        pendingInr: number;
        paidCount: number;
        unpaidCount: number;
      }
    >();
    const defaulters: Array<{
      id: string;
      invoiceRef: string;
      billingMonth: string;
      title: string;
      baseAmountInr: number;
      lateFeeInr: number;
      totalAmountInr: number;
      status: string;
      dueDate: string;
      lastReminderAt: string | null;
      student: {
        id: string;
        schoolId: string;
        name: string;
        parentName: string;
        parentWhatsapp: string;
        parentEmail: string;
        className: string;
        schoolClass: {
          id: string;
          displayName: string;
        };
      };
      transactions: Array<{
        id: string;
        status: string;
        method: string;
        utrNumber: string | null;
        proofFileId: string | null;
      }>;
    }> = [];

    for (const inv of invoices) {
      const entry = monthlyTrendMap.get(inv.billingMonth) ?? {
        billingMonth: inv.billingMonth,
        collectedInr: 0,
        pendingInr: 0,
        paidCount: 0,
        unpaidCount: 0,
      };
      if (inv.status === INVOICE_STATUSES.PAID) {
        totalCollectedInr += inv.totalAmountInr;
        entry.collectedInr += inv.totalAmountInr;
        entry.paidCount += 1;
        if (inv.billingMonth === args.billingMonth) {
          currentMonthCollectedInr += inv.totalAmountInr;
        }
      } else {
        totalPendingInr += inv.totalAmountInr;
        entry.pendingInr += inv.totalAmountInr;
        entry.unpaidCount += 1;
        if (inv.billingMonth === args.billingMonth) {
          currentMonthPendingInr += inv.totalAmountInr;
        }
        const st = studentMap.get(inv.studentId);
        if (st) {
          const cls = classMap.get(st.classId);
          const invTxs = utrTxs
            .filter((t) => t.feeInvoiceId === inv._id)
            .slice(0, 3)
            .map((t) => ({
              id: t._id,
              status: t.status,
              method: t.method,
              utrNumber: t.utrNumber ?? null,
              proofFileId: t.proofFileId ?? null,
            }));
          defaulters.push({
            id: inv._id,
            invoiceRef: inv.invoiceRef,
            billingMonth: inv.billingMonth,
            title: inv.title,
            baseAmountInr: inv.baseAmountInr,
            lateFeeInr: inv.lateFeeInr,
            totalAmountInr: inv.totalAmountInr,
            status: inv.status,
            dueDate: isoString(inv.dueDate),
            lastReminderAt: isoOrNull(inv.lastReminderAt),
            student: {
              id: st._id,
              schoolId: st.schoolId,
              name: st.name,
              parentName: st.parentName,
              parentWhatsapp: st.parentWhatsapp,
              parentEmail: st.parentEmail,
              className: cls?.displayName ?? "",
              schoolClass: {
                id: cls?._id ?? st.classId,
                displayName: cls?.displayName ?? "",
              },
            },
            transactions: invTxs,
          });
        }
      }
      monthlyTrendMap.set(inv.billingMonth, entry);
    }

    defaulters.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const monthlyTrend = Array.from(monthlyTrendMap.values()).sort((a, b) =>
      a.billingMonth.localeCompare(b.billingMonth)
    );

    const statusCounts: Record<string, number> = {};
    for (const a of admissions) {
      statusCounts[a.status] = (statusCounts[a.status] ?? 0) + 1;
    }

    const pendingUtrVerification = utrTxs
      .filter((t) => t.status === PAYMENT_STATUSES.UNDER_REVIEW)
      .slice(0, 50)
      .map((t) => {
        const adm = t.admissionId ? admissions.find((a) => a._id === t.admissionId) : null;
        const inv = t.feeInvoiceId ? invoices.find((i) => i._id === t.feeInvoiceId) : null;
        const invStudent = inv ? studentMap.get(inv.studentId) : null;
        return {
          id: t._id,
          targetType: t.targetType,
          amountInr: t.amountInr,
          method: t.method,
          status: t.status,
          utrNumber: t.utrNumber ?? null,
          proofFileId: t.proofFileId ?? null,
          createdAt: isoString(t.createdAt),
          admission: adm
            ? {
                id: adm._id,
                applicationNumber: adm.applicationNumber,
                studentName: adm.studentName,
                parentName: adm.parentName,
              }
            : null,
          feeInvoice: inv
            ? {
                id: inv._id,
                invoiceRef: inv.invoiceRef,
                billingMonth: inv.billingMonth,
                student: invStudent
                  ? { name: invStudent.name, schoolId: invStudent.schoolId }
                  : null,
              }
            : null,
        };
      });

    const formattedRecentAdmissions = admissions.slice(0, 10).map((a) => {
      const cls = classMap.get(a.classId);
      const admTxs = utrTxs
        .filter((t) => t.admissionId === a._id)
        .slice(0, 3)
        .map((t) => ({
          id: t._id,
          status: t.status,
          method: t.method,
          utrNumber: t.utrNumber ?? null,
          proofFileId: t.proofFileId ?? null,
        }));
      return {
        id: a._id,
        applicationNumber: a.applicationNumber,
        studentName: a.studentName,
        parentName: a.parentName,
        parentWhatsapp: a.parentWhatsapp,
        feeAmountInr: a.feeAmountInr,
        status: a.status,
        schoolId: a.schoolId ?? null,
        createdAt: isoString(a.createdAt),
        className: cls?.displayName ?? "",
        schoolClass: {
          id: cls?._id ?? a.classId,
          displayName: cls?.displayName ?? "",
        },
        transactions: admTxs,
      };
    });

    const feesSummaryCollected =
      currentMonthCollectedInr + currentMonthPendingInr > 0
        ? currentMonthCollectedInr
        : totalCollectedInr;
    const feesSummaryPending =
      currentMonthCollectedInr + currentMonthPendingInr > 0
        ? currentMonthPendingInr
        : totalPendingInr;

    return {
      activeStudentsCount: activeStudents.length,
      withdrawnStudentsCount,
      pendingVerificationsCount: pendingUtrVerification.length,
      todayAttendance: {
        date: args.todayDate,
        totalMarked: todayRecs.length,
        presentCount,
        lateCount,
        absentCount,
        onLeaveCount,
        attendancePct: attendanceRateToday,
      },
      feesSummary: {
        billingMonth: args.billingMonth,
        collectedInr: feesSummaryCollected,
        pendingInr: feesSummaryPending,
        totalInr: feesSummaryCollected + feesSummaryPending,
      },
      monthlySeries: monthlyTrend,
      kpis: {
        activeStudents: activeStudents.length,
        totalClasses: classes.length,
        activeTeachers: teachers.length,
        pendingAdmissions: statusCounts[ADMISSION_STATUSES.PENDING_PAYMENT] ?? 0,
        underReviewPayments: pendingUtrVerification.length,
        todayAttendanceCount: todayRecs.length,
        attendanceRateToday,
        totalCollectedInr,
        totalPendingInr,
      },
      currentBillingMonth: args.billingMonth,
      monthlyTrend,
      defaulters: defaulters.slice(0, 100),
      pendingUtrVerification,
      recentAdmissions: formattedRecentAdmissions,
      recentNotices: notices.slice(0, 5).map((n) => ({
        id: n._id,
        title: n.title,
        audience: n.audience,
        priority: n.priority,
        createdAt: isoString(n.createdAt),
      })),
    };
  },
});

export const listAdminStudents = internalQuery({
  args: {
    classId: v.optional(v.string()),
    status: v.optional(v.string()),
    search: v.optional(v.string()),
    cursor: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const pageSize = clampPageLimit(args.limit, 100);
    const classDoc = args.classId ? await resolveDoc(ctx, "schoolClasses", args.classId) : null;
    if (args.classId && !classDoc) {
      return { students: [], nextCursor: null, hasMore: false };
    }

    let cursorKey: { schoolId: string; id: string } | null = null;
    if (args.cursor) {
      try {
        const parsed = JSON.parse(args.cursor) as { schoolId?: unknown; id?: unknown };
        if (typeof parsed.schoolId !== "string" || typeof parsed.id !== "string") {
          throw new Error("Invalid cursor shape");
        }
        cursorKey = { schoolId: parsed.schoolId, id: parsed.id };
      } catch {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: "Invalid pagination cursor",
        });
      }
    }

    const searchLower = args.search?.trim().toLowerCase() ?? "";
    const allStudents = classDoc
      ? await ctx.db
          .query("students")
          .withIndex("by_class_status", (q) => q.eq("classId", classDoc._id))
          .take(2000)
      : await ctx.db.query("students").take(2000);

    const filtered = allStudents
      .filter((s) => {
        const effectiveStatus = s.status ?? "ACTIVE";
        if (args.status && effectiveStatus !== args.status) return false;
        if (searchLower) {
          const hay =
            `${s.name} ${s.schoolId} ${s.parentWhatsapp} ${s.parentEmail}`.toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          a.schoolId.localeCompare(b.schoolId) || a._id.localeCompare(b._id)
      );

    const afterCursor = cursorKey
      ? filtered.filter((s) => {
          const cmp = s.schoolId.localeCompare(cursorKey!.schoolId);
          if (cmp > 0) return true;
          if (cmp < 0) return false;
          return s._id.localeCompare(cursorKey!.id) > 0;
        })
      : filtered;

    const hasMore = afterCursor.length > pageSize;
    const pageRows = afterCursor.slice(0, pageSize);
    const lastRow = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && lastRow
        ? JSON.stringify({ schoolId: lastRow.schoolId, id: lastRow._id })
        : null;

    const classes = await ctx.db.query("schoolClasses").take(200);
    const classMap = new Map(classes.map((c) => [c._id, c]));

    const students = pageRows.map((s) => {
      const c = classMap.get(s.classId);
      return {
        id: s._id,
        schoolId: s.schoolId,
        name: s.name,
        dob: s.dob,
        gender: s.gender,
        classId: s.classId,
        parentUserId: s.parentUserId,
        parentName: s.parentName,
        parentWhatsapp: s.parentWhatsapp,
        parentEmail: s.parentEmail,
        address: s.address,
        rollNumber: s.rollNumber ?? null,
        bloodGroup: s.bloodGroup ?? null,
        photoFileId: s.photoFileId ?? null,
        birthCertFileId: s.birthCertFileId ?? null,
        status: s.status ?? "ACTIVE",
        enrollmentSource: s.enrollmentSource ?? "ADMISSION",
        portalAccessEnabled: s.portalAccessEnabled ?? true,
        withdrawnAt: isoOrNull(s.withdrawnAt),
        withdrawalReason: s.withdrawalReason ?? null,
        admittedAt: isoString(s.admittedAt),
        createdAt: isoString(s.createdAt),
        schoolClass: c
          ? {
              id: c._id,
              name: c.name,
              section: c.section,
              displayName: c.displayName,
              academicYear: c.academicYear,
            }
          : null,
        idCardUrl: `/api/admin/students/${s._id}/id-card`,
      };
    });

    return { students, nextCursor, hasMore };
  },
});

export const getStudentIdCardData = internalQuery({
  args: { studentId: v.string() },
  handler: async (ctx, args) => {
    const student = await resolveDoc(ctx, "students", args.studentId);
    if (!student) return null;

    const [cls, photo, settings] = await Promise.all([
      ctx.db.get(student.classId),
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
        address: student.address,
        admittedAt: isoString(student.admittedAt),
        classDisplayName: cls?.displayName ?? "",
        academicYear: cls?.academicYear ?? "2026",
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

export const listAdminClasses = internalQuery({
  args: {},
  handler: async (ctx) => {
    const [classes, subjects, students] = await Promise.all([
      ctx.db.query("schoolClasses").take(200),
      ctx.db.query("subjects").take(1000),
      ctx.db.query("students").take(2000),
    ]);

    classes.sort((a, b) => {
      if (b.academicYear !== a.academicYear) return b.academicYear.localeCompare(a.academicYear);
      if (a.name !== b.name) return a.name.localeCompare(b.name);
      return a.section.localeCompare(b.section);
    });

    return classes.map((c) => {
      const classSubjects = subjects
        .filter((s) => s.classId === c._id)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((s) => ({
          id: s._id,
          name: s.name,
          code: s.code,
          classId: s.classId,
          createdAt: isoString(s.createdAt),
        }));
      const studentCount = students.filter((st) => st.classId === c._id).length;
      return {
        id: c._id,
        name: c.name,
        section: c.section,
        displayName: c.displayName,
        academicYear: c.academicYear,
        admissionFeeInr: c.admissionFeeInr,
        monthlyFeeInr: c.monthlyFeeInr,
        createdAt: isoString(c.createdAt),
        updatedAt: isoString(c.updatedAt),
        subjects: classSubjects,
        _count: {
          students: studentCount,
          subjects: classSubjects.length,
        },
      };
    });
  },
});

export const createAdminClass = internalMutation({
  args: {
    name: v.string(),
    section: v.string(),
    academicYear: v.string(),
    admissionFeeInr: v.number(),
    monthlyFeeInr: v.number(),
  },
  handler: async (ctx, args) => {
    const dup = await ctx.db
      .query("schoolClasses")
      .withIndex("by_name_section_year", (q) =>
        q.eq("name", args.name).eq("section", args.section).eq("academicYear", args.academicYear)
      )
      .unique();
    if (dup) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "A class with this name, section, and year already exists",
      });
    }
    const now = Date.now();
    const displayName = `${args.name} - ${args.section}`;
    const id = await ctx.db.insert("schoolClasses", {
      name: args.name,
      section: args.section,
      displayName,
      academicYear: args.academicYear,
      admissionFeeInr: args.admissionFeeInr,
      monthlyFeeInr: args.monthlyFeeInr,
      createdAt: now,
      updatedAt: now,
    });
    return {
      id,
      name: args.name,
      section: args.section,
      displayName,
      academicYear: args.academicYear,
      admissionFeeInr: args.admissionFeeInr,
      monthlyFeeInr: args.monthlyFeeInr,
      createdAt: isoString(now),
      updatedAt: isoString(now),
    };
  },
});

export const updateAdminClass = internalMutation({
  args: {
    classId: v.string(),
    name: v.optional(v.string()),
    section: v.optional(v.string()),
    academicYear: v.optional(v.string()),
    admissionFeeInr: v.optional(v.number()),
    monthlyFeeInr: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const cls = await resolveDoc(ctx, "schoolClasses", args.classId);
    if (!cls) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Class not found" });
    }
    const nextName = args.name ?? cls.name;
    const nextSection = args.section ?? cls.section;
    const nextYear = args.academicYear ?? cls.academicYear;

    const dup = await ctx.db
      .query("schoolClasses")
      .withIndex("by_name_section_year", (q) =>
        q.eq("name", nextName).eq("section", nextSection).eq("academicYear", nextYear)
      )
      .unique();
    if (dup && dup._id !== cls._id) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "A class with this name, section, and year already exists",
      });
    }

    const now = Date.now();
    await ctx.db.patch(cls._id, {
      name: nextName,
      section: nextSection,
      academicYear: nextYear,
      displayName: `${nextName} - ${nextSection}`,
      ...(args.admissionFeeInr !== undefined ? { admissionFeeInr: args.admissionFeeInr } : {}),
      ...(args.monthlyFeeInr !== undefined ? { monthlyFeeInr: args.monthlyFeeInr } : {}),
      updatedAt: now,
    });
    const updated = (await ctx.db.get(cls._id))!;
    return {
      id: updated._id,
      name: updated.name,
      section: updated.section,
      displayName: updated.displayName,
      academicYear: updated.academicYear,
      admissionFeeInr: updated.admissionFeeInr,
      monthlyFeeInr: updated.monthlyFeeInr,
      createdAt: isoString(updated.createdAt),
      updatedAt: isoString(updated.updatedAt),
    };
  },
});

export const deleteAdminClass = internalMutation({
  args: { classId: v.string() },
  handler: async (ctx, args) => {
    const cls = await resolveDoc(ctx, "schoolClasses", args.classId);
    if (!cls) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Class not found" });
    }
    const [hasStudent, hasApp] = await Promise.all([
      ctx.db
        .query("students")
        .withIndex("by_class_status", (q) => q.eq("classId", cls._id))
        .first(),
      ctx.db.query("admissionApplications").take(200),
    ]);
    if (hasStudent || hasApp.some((a) => a.classId === cls._id)) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Cannot delete a class that has students or admission applications",
      });
    }
    await ctx.db.delete(cls._id);
    return { deleted: true };
  },
});

export const listAdminSubjects = internalQuery({
  args: { classId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const clsFilter = args.classId ? await resolveDoc(ctx, "schoolClasses", args.classId) : null;
    if (args.classId && !clsFilter) return [];

    const subjects = clsFilter
      ? await ctx.db
          .query("subjects")
          .withIndex("by_class", (q) => q.eq("classId", clsFilter._id))
          .take(200)
      : await ctx.db.query("subjects").take(500);

    const classes = await ctx.db.query("schoolClasses").take(200);
    const classMap = new Map(classes.map((c) => [c._id, c]));

    subjects.sort((a, b) => a.name.localeCompare(b.name));
    return subjects.map((s) => {
      const c = classMap.get(s.classId);
      return {
        id: s._id,
        name: s.name,
        code: s.code,
        classId: s.classId,
        createdAt: isoString(s.createdAt),
        schoolClass: c
          ? {
              id: c._id,
              displayName: c.displayName,
              academicYear: c.academicYear,
            }
          : null,
      };
    });
  },
});

export const createAdminSubject = internalMutation({
  args: {
    name: v.string(),
    code: v.string(),
    classId: v.string(),
  },
  handler: async (ctx, args) => {
    const cls = await resolveDoc(ctx, "schoolClasses", args.classId);
    if (!cls) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Class not found" });
    }
    const normalizedCode = args.code.trim().toUpperCase();
    const dup = await ctx.db
      .query("subjects")
      .withIndex("by_class_code", (q) => q.eq("classId", cls._id).eq("code", normalizedCode))
      .unique();
    if (dup) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Subject code already exists for this class",
      });
    }
    const now = Date.now();
    const id = await ctx.db.insert("subjects", {
      name: args.name,
      code: normalizedCode,
      classId: cls._id,
      createdAt: now,
    });
    return {
      id,
      name: args.name,
      code: normalizedCode,
      classId: cls._id,
      createdAt: isoString(now),
      schoolClass: {
        id: cls._id,
        displayName: cls.displayName,
      },
    };
  },
});

export const listAdminTerms = internalQuery({
  args: {},
  handler: async (ctx) => {
    const terms = await ctx.db.query("examTerms").take(100);
    terms.sort((a, b) => {
      if (b.academicYear !== a.academicYear) return b.academicYear.localeCompare(a.academicYear);
      return a.createdAt - b.createdAt;
    });
    return terms.map((t) => ({
      id: t._id,
      name: t.name,
      academicYear: t.academicYear,
      isActive: t.isActive,
      createdAt: isoString(t.createdAt),
    }));
  },
});

export const createAdminTerm = internalMutation({
  args: {
    name: v.string(),
    academicYear: v.string(),
    isActive: v.boolean(),
  },
  handler: async (ctx, args) => {
    const dup = await ctx.db
      .query("examTerms")
      .withIndex("by_name_year", (q) =>
        q.eq("name", args.name).eq("academicYear", args.academicYear)
      )
      .unique();
    if (dup) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "An exam term with this name and academic year already exists",
      });
    }
    const now = Date.now();
    const id = await ctx.db.insert("examTerms", {
      name: args.name,
      academicYear: args.academicYear,
      isActive: args.isActive,
      createdAt: now,
    });
    return {
      id,
      name: args.name,
      academicYear: args.academicYear,
      isActive: args.isActive,
      createdAt: isoString(now),
    };
  },
});

export const listAdminTeachers = internalQuery({
  args: {},
  handler: async (ctx) => {
    const [teachers, assignments, classes, subjects] = await Promise.all([
      ctx.db
        .query("users")
        .withIndex("by_role_active", (q) => q.eq("role", ROLES.TEACHER))
        .take(200),
      ctx.db.query("teacherAssignments").take(1000),
      ctx.db.query("schoolClasses").take(200),
      ctx.db.query("subjects").take(500),
    ]);

    const classMap = new Map(classes.map((c) => [c._id, c]));
    const subjectMap = new Map(subjects.map((s) => [s._id, s]));

    teachers.sort((a, b) => b.createdAt - a.createdAt);

    return teachers.map((t) => ({
      id: t._id,
      email: t.email,
      name: t.name,
      phone: t.phone ?? null,
      qualification: t.qualification ?? null,
      designation: t.designation ?? null,
      archivedAt: isoOrNull(t.archivedAt),
      archiveReason: t.archiveReason ?? null,
      role: t.role,
      isActive: t.isActive,
      mustChangePassword: t.mustChangePassword,
      lockedUntil: isoOrNull(t.lockedUntil),
      lastLoginAt: isoOrNull(t.lastLoginAt),
      createdAt: isoString(t.createdAt),
      teacherAssignments: assignments
        .filter((a) => a.teacherId === t._id)
        .map((a) => {
          const c = classMap.get(a.classId);
          const s = subjectMap.get(a.subjectId);
          return {
            id: a._id,
            teacherId: a.teacherId,
            classId: a.classId,
            subjectId: a.subjectId,
            isClassTeacher: a.isClassTeacher,
            schoolClass: c
              ? { id: c._id, displayName: c.displayName, academicYear: c.academicYear }
              : null,
            subject: s ? { id: s._id, name: s.name, code: s.code } : null,
          };
        }),
    }));
  },
});

export const createAdminTeacher = internalMutation({
  args: {
    actorUserId: v.string(),
    name: v.string(),
    email: v.string(),
    phone: v.optional(v.string()),
    passwordHash: v.string(),
    assignments: v.array(
      v.object({
        classId: v.string(),
        subjectId: v.string(),
        isClassTeacher: v.boolean(),
      })
    ),
  },
  handler: async (ctx, args) => {
    const normalizedEmail = args.email.trim().toLowerCase();
    const existing = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", normalizedEmail))
      .unique();
    if (existing) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "A user with this email already exists",
      });
    }

    const resolvedAssignments: Array<{
      classId: Awaited<ReturnType<typeof resolveDoc<"schoolClasses">>> & object;
      subject: Awaited<ReturnType<typeof resolveDoc<"subjects">>> & object;
      isClassTeacher: boolean;
    }> = [];

    for (const a of args.assignments) {
      const [cls, subj] = await Promise.all([
        resolveDoc(ctx, "schoolClasses", a.classId),
        resolveDoc(ctx, "subjects", a.subjectId),
      ]);
      if (!cls || !subj || subj.classId !== cls._id) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: "One or more class/subject assignments are invalid",
        });
      }
      resolvedAssignments.push({
        classId: cls,
        subject: subj,
        isClassTeacher: a.isClassTeacher,
      });
    }

    const now = Date.now();
    const teacherId = await ctx.db.insert("users", {
      email: normalizedEmail,
      name: args.name,
      phone: args.phone,
      passwordHash: args.passwordHash,
      role: ROLES.TEACHER,
      isActive: true,
      mustChangePassword: true,
      failedLoginAttempts: 0,
      createdAt: now,
      updatedAt: now,
    });

    const createdAssignments = [];
    for (const a of resolvedAssignments) {
      const aid = await ctx.db.insert("teacherAssignments", {
        teacherId,
        classId: a.classId._id,
        subjectId: a.subject._id,
        isClassTeacher: a.isClassTeacher,
        createdAt: now,
      });
      createdAssignments.push({
        id: aid,
        teacherId,
        classId: a.classId._id,
        subjectId: a.subject._id,
        isClassTeacher: a.isClassTeacher,
        schoolClass: {
          id: a.classId._id,
          displayName: a.classId.displayName,
          academicYear: a.classId.academicYear,
        },
        subject: {
          id: a.subject._id,
          name: a.subject.name,
          code: a.subject.code,
        },
      });
    }

    const actor = await resolveDoc(ctx, "users", args.actorUserId);
    await ctx.db.insert("auditLogs", {
      actorUserId: actor?._id,
      actorRole: ROLES.ADMIN,
      action: "TEACHER_CREATED",
      targetEntity: "User",
      targetId: teacherId,
      detailsJson: JSON.stringify({
        email: normalizedEmail,
        assignmentsCount: createdAssignments.length,
      }),
      createdAt: now,
    });

    return {
      id: teacherId,
      email: normalizedEmail,
      name: args.name,
      phone: args.phone ?? null,
      role: ROLES.TEACHER,
      isActive: true,
      mustChangePassword: true,
      createdAt: isoString(now),
      teacherAssignments: createdAssignments,
    };
  },
});

export const getAdminTeacherById = internalQuery({
  args: { teacherId: v.string() },
  handler: async (ctx, args) => {
    const teacher = await resolveDoc(ctx, "users", args.teacherId);
    if (!teacher || teacher.role !== ROLES.TEACHER) return null;
    const currentAssignments = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) => q.eq("teacherId", teacher._id))
      .take(100);
    const populated = await Promise.all(
      currentAssignments.map(async (a) => {
        const [c, s] = await Promise.all([
          ctx.db.get(a.classId),
          ctx.db.get(a.subjectId),
        ]);
        return {
          id: a._id,
          teacherId: a.teacherId,
          classId: a.classId,
          subjectId: a.subjectId,
          isClassTeacher: a.isClassTeacher,
          schoolClass: c
            ? { id: c._id, displayName: c.displayName, academicYear: c.academicYear }
            : null,
          subject: s ? { id: s._id, name: s.name, code: s.code } : null,
        };
      })
    );
    return {
      id: teacher._id,
      email: teacher.email,
      name: teacher.name,
      phone: teacher.phone ?? null,
      qualification: teacher.qualification ?? null,
      designation: teacher.designation ?? null,
      archivedAt: isoOrNull(teacher.archivedAt),
      archiveReason: teacher.archiveReason ?? null,
      role: teacher.role,
      isActive: teacher.isActive,
      mustChangePassword: teacher.mustChangePassword,
      lockedUntil: isoOrNull(teacher.lockedUntil),
      lastLoginAt: isoOrNull(teacher.lastLoginAt),
      createdAt: isoString(teacher.createdAt),
      teacherAssignments: populated,
    };
  },
});

export const updateAdminTeacher = internalMutation({
  args: {
    actorUserId: v.string(),
    teacherId: v.string(),
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    phone: v.optional(v.union(v.string(), v.null())),
    qualification: v.optional(v.union(v.string(), v.null())),
    designation: v.optional(v.union(v.string(), v.null())),
    isActive: v.optional(v.boolean()),
    assignments: v.optional(
      v.array(
        v.object({
          classId: v.string(),
          subjectId: v.string(),
          isClassTeacher: v.boolean(),
        })
      )
    ),
  },
  handler: async (ctx, args) => {
    const teacher = await resolveDoc(ctx, "users", args.teacherId);
    if (!teacher || teacher.role !== ROLES.TEACHER) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Teacher account not found" });
    }

    const resolvedAssignments: Array<{
      clsId: typeof teacher._id extends never ? never : NonNullable<Awaited<ReturnType<typeof resolveDoc<"schoolClasses">>>>["_id"];
      subjId: NonNullable<Awaited<ReturnType<typeof resolveDoc<"subjects">>>>["_id"];
      isClassTeacher: boolean;
    }> = [];

    if (args.assignments !== undefined) {
      for (const a of args.assignments) {
        const [cls, subj] = await Promise.all([
          resolveDoc(ctx, "schoolClasses", a.classId),
          resolveDoc(ctx, "subjects", a.subjectId),
        ]);
        if (!cls || !subj || subj.classId !== cls._id) {
          throw new ConvexError({
            code: "BAD_REQUEST",
            message: "One or more class/subject assignments are invalid",
          });
        }
        resolvedAssignments.push({
          clsId: cls._id,
          subjId: subj._id,
          isClassTeacher: a.isClassTeacher,
        });
      }
    }

    const now = Date.now();
    const changedFields: string[] = [];
    let shouldRevokeSessions = false;
    const patch: Record<string, unknown> = { updatedAt: now };

    if (args.name !== undefined && args.name.trim() !== teacher.name) {
      patch.name = args.name.trim();
      changedFields.push("name");
    }
    if (args.email !== undefined) {
      const nextEmail = args.email.trim().toLowerCase();
      if (nextEmail !== teacher.email.toLowerCase()) {
        const existing = await ctx.db
          .query("users")
          .withIndex("by_email", (q) => q.eq("email", nextEmail))
          .unique();
        if (existing && existing._id !== teacher._id) {
          throw new ConvexError({
            code: "CONFLICT",
            message: "Email address is already in use by another account",
          });
        }
        patch.email = nextEmail;
        patch.sessionValidAfterMs = now;
        shouldRevokeSessions = true;
        changedFields.push("email");
      }
    }
    if (args.phone !== undefined) {
      patch.phone = args.phone ?? undefined;
      changedFields.push("phone");
    }
    if (args.qualification !== undefined) {
      patch.qualification = args.qualification?.trim() || undefined;
      changedFields.push("qualification");
    }
    if (args.designation !== undefined) {
      patch.designation = args.designation?.trim() || undefined;
      changedFields.push("designation");
    }
    if (args.isActive !== undefined && args.isActive !== teacher.isActive) {
      patch.isActive = args.isActive;
      if (!args.isActive) {
        patch.sessionValidAfterMs = now;
        shouldRevokeSessions = true;
      }
      changedFields.push("isActive");
    }

    await ctx.db.patch(teacher._id, patch);

    if (args.assignments !== undefined) {
      const existingAssignments = await ctx.db
        .query("teacherAssignments")
        .withIndex("by_teacher_class", (q) => q.eq("teacherId", teacher._id))
        .take(200);
      for (const ea of existingAssignments) {
        await ctx.db.delete(ea._id);
      }
      for (const na of resolvedAssignments) {
        await ctx.db.insert("teacherAssignments", {
          teacherId: teacher._id,
          classId: na.clsId,
          subjectId: na.subjId,
          isClassTeacher: na.isClassTeacher,
          createdAt: now,
        });
      }
    }

    const actor = await resolveDoc(ctx, "users", args.actorUserId);
    await ctx.db.insert("auditLogs", {
      actorUserId: actor?._id,
      actorRole: ROLES.ADMIN,
      action: "TEACHER_UPDATED",
      targetEntity: "User",
      targetId: teacher._id,
      detailsJson: JSON.stringify({
        changedFields,
        isActive: args.isActive,
        assignmentsUpdated: args.assignments !== undefined,
        sessionsRevoked: shouldRevokeSessions,
      }),
      createdAt: now,
    });

    const refreshed = (await ctx.db.get(teacher._id))!;
    const currentAssignments = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) => q.eq("teacherId", teacher._id))
      .take(100);

    const populated = await Promise.all(
      currentAssignments.map(async (a) => {
        const [c, s] = await Promise.all([
          ctx.db.get(a.classId),
          ctx.db.get(a.subjectId),
        ]);
        return {
          id: a._id,
          teacherId: a.teacherId,
          classId: a.classId,
          subjectId: a.subjectId,
          isClassTeacher: a.isClassTeacher,
          schoolClass: c
            ? { id: c._id, displayName: c.displayName, academicYear: c.academicYear }
            : null,
          subject: s ? { id: s._id, name: s.name, code: s.code } : null,
        };
      })
    );

    return {
      id: refreshed._id,
      email: refreshed.email,
      name: refreshed.name,
      phone: refreshed.phone ?? null,
      qualification: refreshed.qualification ?? null,
      designation: refreshed.designation ?? null,
      archivedAt: isoOrNull(refreshed.archivedAt),
      archiveReason: refreshed.archiveReason ?? null,
      role: refreshed.role,
      isActive: refreshed.isActive,
      mustChangePassword: refreshed.mustChangePassword,
      lockedUntil: isoOrNull(refreshed.lockedUntil),
      lastLoginAt: isoOrNull(refreshed.lastLoginAt),
      createdAt: isoString(refreshed.createdAt),
      teacherAssignments: populated,
      sessionsRevoked: shouldRevokeSessions,
    };
  },
});

export const archiveOrReactivateTeacherTx = internalMutation({
  args: {
    actorUserId: v.string(),
    teacherId: v.string(),
    action: v.union(v.literal("archive"), v.literal("reactivate")),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const [actor, teacher] = await Promise.all([
      resolveDoc(ctx, "users", args.actorUserId),
      resolveDoc(ctx, "users", args.teacherId),
    ]);
    if (!actor || actor.role !== ROLES.ADMIN) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
    }
    if (!teacher || teacher.role !== ROLES.TEACHER) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Teacher account not found" });
    }

    const now = Date.now();
    let clearedAssignmentsCount = 0;
    let shouldRevokeSessions = false;

    if (args.action === "archive") {
      await ctx.db.patch(teacher._id, {
        isActive: false,
        archivedAt: now,
        archiveReason: args.reason?.trim() || undefined,
        sessionValidAfterMs: now,
        updatedAt: now,
      });
      shouldRevokeSessions = true;

      // Clear active class-teacher / subject assignments so classes can be reassigned cleanly
      // while NEVER deleting historical marks, attendance, homework, modules, or tests.
      const existingAssignments = await ctx.db
        .query("teacherAssignments")
        .withIndex("by_teacher_class", (q) => q.eq("teacherId", teacher._id))
        .take(200);
      for (const a of existingAssignments) {
        await ctx.db.delete(a._id);
        clearedAssignmentsCount += 1;
      }

      await ctx.db.insert("auditLogs", {
        actorUserId: actor._id,
        actorRole: ROLES.ADMIN,
        action: "TEACHER_ARCHIVED",
        targetEntity: "User",
        targetId: teacher._id,
        detailsJson: JSON.stringify({
          email: teacher.email,
          reason: args.reason?.trim() || null,
          clearedAssignmentsCount,
        }),
        createdAt: now,
      });
    } else {
      await ctx.db.patch(teacher._id, {
        isActive: true,
        archivedAt: undefined,
        archiveReason: undefined,
        updatedAt: now,
      });

      await ctx.db.insert("auditLogs", {
        actorUserId: actor._id,
        actorRole: ROLES.ADMIN,
        action: "TEACHER_REACTIVATED",
        targetEntity: "User",
        targetId: teacher._id,
        detailsJson: JSON.stringify({ email: teacher.email }),
        createdAt: now,
      });
    }

    const refreshed = (await ctx.db.get(teacher._id))!;
    return {
      teacher: {
        id: refreshed._id,
        email: refreshed.email,
        name: refreshed.name,
        phone: refreshed.phone ?? null,
        qualification: refreshed.qualification ?? null,
        designation: refreshed.designation ?? null,
        archivedAt: isoOrNull(refreshed.archivedAt),
        archiveReason: refreshed.archiveReason ?? null,
        isActive: refreshed.isActive,
      },
      clearedAssignmentsCount,
      sessionsRevoked: shouldRevokeSessions,
    };
  },
});

export const toggleUserLockRecord = internalMutation({
  args: {
    actorUserId: v.string(),
    targetUserId: v.string(),
    action: v.union(v.literal("LOCK"), v.literal("UNLOCK")),
    durationMinutes: v.number(),
  },
  handler: async (ctx, args) => {
    const [actor, target] = await Promise.all([
      resolveDoc(ctx, "users", args.actorUserId),
      resolveDoc(ctx, "users", args.targetUserId),
    ]);
    if (!target) {
      throw new ConvexError({ code: "NOT_FOUND", message: "User not found" });
    }
    if (actor && target._id === actor._id && args.action === "LOCK") {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Cannot lock your own admin account" });
    }

    const now = Date.now();
    const lockedUntil =
      args.action === "LOCK" ? now + args.durationMinutes * 60 * 1000 : undefined;

    await ctx.db.patch(target._id, {
      lockedUntil,
      failedLoginAttempts: args.action === "UNLOCK" ? 0 : target.failedLoginAttempts,
      updatedAt: now,
    });

    await ctx.db.insert("auditLogs", {
      actorUserId: actor?._id,
      actorRole: ROLES.ADMIN,
      action: args.action === "LOCK" ? "USER_LOCKED" : "USER_UNLOCKED",
      targetEntity: "User",
      targetId: target._id,
      detailsJson: JSON.stringify({ durationMinutes: args.durationMinutes }),
      createdAt: now,
    });

    return {
      user: {
        id: target._id,
        email: target.email,
        name: target.name,
        role: target.role,
        isActive: target.isActive,
        lockedUntil: isoOrNull(lockedUntil),
        failedLoginAttempts: args.action === "UNLOCK" ? 0 : target.failedLoginAttempts,
        isLocked: Boolean(lockedUntil && lockedUntil > now),
      },
    };
  },
});

export const listAdminInvoices = internalQuery({
  args: {
    billingMonth: v.optional(v.string()),
    status: v.optional(v.string()),
    cursor: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const pageSize = clampPageLimit(args.limit, 100);
    const paginationOpts = {
      cursor: args.cursor ?? null,
      numItems: pageSize,
    };

    const pageResult = args.status
      ? await ctx.db
          .query("feeInvoices")
          .withIndex("by_status_month", (q) =>
            args.billingMonth
              ? q.eq("status", args.status!).eq("billingMonth", args.billingMonth)
              : q.eq("status", args.status!)
          )
          .order("desc")
          .paginate(paginationOpts)
      : args.billingMonth
        ? await ctx.db
            .query("feeInvoices")
            .order("desc")
            .filter((q) => q.eq(q.field("billingMonth"), args.billingMonth!))
            .paginate(paginationOpts)
        : await ctx.db
            .query("feeInvoices")
            .order("desc")
            .paginate(paginationOpts);

    const invoices = await Promise.all(
      pageResult.page.map(async (inv) => {
        const [student, txs] = await Promise.all([
          ctx.db.get(inv.studentId),
          ctx.db
            .query("paymentTransactions")
            .withIndex("by_fee_invoice", (q) => q.eq("feeInvoiceId", inv._id))
            .order("desc")
            .take(10),
        ]);
        const cls = student ? await ctx.db.get(student.classId) : null;
        return {
          id: inv._id,
          invoiceRef: inv.invoiceRef,
          studentId: inv.studentId,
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
          createdAt: isoString(inv.createdAt),
          student: student
            ? {
                id: student._id,
                schoolId: student.schoolId,
                name: student.name,
                parentName: student.parentName,
                parentWhatsapp: student.parentWhatsapp,
                parentEmail: student.parentEmail,
                schoolClass: cls
                  ? { id: cls._id, displayName: cls.displayName }
                  : null,
              }
            : null,
          transactions: txs.map((t) => ({
            id: t._id,
            amountInr: t.amountInr,
            method: t.method,
            status: t.status,
            utrNumber: t.utrNumber ?? null,
            proofFileId: t.proofFileId ?? null,
            rejectionReason: t.rejectionReason ?? null,
            verifiedAt: isoOrNull(t.verifiedAt),
            createdAt: isoString(t.createdAt),
          })),
        };
      })
    );

    return {
      invoices,
      nextCursor: pageResult.isDone ? null : pageResult.continueCursor,
      hasMore: !pageResult.isDone,
    };
  },
});

export const generateMonthlyInvoices = internalMutation({
  args: {
    actorUserId: v.string(),
    billingMonth: v.string(),
    dueDateMs: v.number(),
    monthTitle: v.string(),
  },
  handler: async (ctx, args) => {
    const activeStudents = await ctx.db.query("students").take(2000);
    const active = activeStudents.filter((s) => !s.status || s.status === "ACTIVE");
    const classes = await ctx.db.query("schoolClasses").take(200);
    const classMap = new Map(classes.map((c) => [c._id, c]));

    const monthCompact = args.billingMonth.replace("-", "");
    const now = Date.now();
    let created = 0;
    let skipped = 0;

    for (const s of active) {
      const existing = await ctx.db
        .query("feeInvoices")
        .withIndex("by_student_month", (q) =>
          q.eq("studentId", s._id).eq("billingMonth", args.billingMonth)
        )
        .unique();
      if (existing) {
        skipped += 1;
        continue;
      }
      const cls = classMap.get(s.classId);
      const baseAmount = cls?.monthlyFeeInr ?? 2500;
      const suffix = s.schoolId.replace(/[^A-Z0-9]/g, "").slice(-4);
      const invoiceRef = `INV-${monthCompact}-${suffix}`;
      await ctx.db.insert("feeInvoices", {
        invoiceRef,
        studentId: s._id,
        billingMonth: args.billingMonth,
        title: `${args.monthTitle} Tuition Fee`,
        breakdownItems: [{ label: "Tuition Fee", amountInr: baseAmount }],
        baseAmountInr: baseAmount,
        lateFeeInr: 0,
        totalAmountInr: baseAmount,
        dueDate: args.dueDateMs,
        status: INVOICE_STATUSES.PENDING,
        createdAt: now,
        updatedAt: now,
      });
      created += 1;
    }

    const actor = await resolveDoc(ctx, "users", args.actorUserId);
    await ctx.db.insert("auditLogs", {
      actorUserId: actor?._id,
      actorRole: ROLES.ADMIN,
      action: "FEE_CONFIG_UPDATED",
      targetEntity: "FeeInvoice",
      detailsJson: JSON.stringify({ billingMonth: args.billingMonth, created, skipped }),
      createdAt: now,
    });

    return {
      created: created,
      skipped: active.length - created,
      totalActiveStudents: active.length,
    };
  },
});

export const getInvoiceReminderContext = internalQuery({
  args: { feeInvoiceId: v.string() },
  handler: async (ctx, args) => {
    const invoice = await resolveDoc(ctx, "feeInvoices", args.feeInvoiceId);
    if (!invoice) return null;
    const student = await ctx.db.get(invoice.studentId);
    if (!student) return null;
    const settings = await getSchoolSettingsDoc(ctx);
    return {
      invoice: {
        id: invoice._id,
        invoiceRef: invoice.invoiceRef,
        billingMonth: invoice.billingMonth,
        title: invoice.title,
        breakdownItems: invoice.breakdownItems,
        totalAmountInr: invoice.totalAmountInr,
        dueDate: isoString(invoice.dueDate),
        status: invoice.status,
      },
      student: {
        id: student._id,
        schoolId: student.schoolId,
        name: student.name,
        parentName: student.parentName,
        parentWhatsapp: student.parentWhatsapp,
      },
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

export const markInvoiceReminded = internalMutation({
  args: { feeInvoiceId: v.string() },
  handler: async (ctx, args) => {
    const inv = await resolveDoc(ctx, "feeInvoices", args.feeInvoiceId);
    if (inv) {
      await ctx.db.patch(inv._id, {
        lastReminderAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
  },
});

export const prepareMonthEndSweep = internalMutation({
  args: {
    billingMonth: v.string(),
    monthLabel: v.string(),
    dueDateMs: v.number(),
    dayStartMs: v.number(),
    defaultLateFeePerDay: v.number(),
    force: v.boolean(),
  },
  handler: async (ctx, args) => {
    const [activeStudents, classes, settings] = await Promise.all([
      ctx.db.query("students").take(2000),
      ctx.db.query("schoolClasses").take(200),
      getSchoolSettingsDoc(ctx),
    ]);

    const classMap = new Map(classes.map((c) => [c._id, c]));
    const active = activeStudents.filter((s) => !s.status || s.status === "ACTIVE");
    const lateFeePerDay = settings?.lateFeePerDay ?? args.defaultLateFeePerDay;
    const effectiveDueDateMs = args.dueDateMs;
    const monthCompact = args.billingMonth.replace("-", "");
    const now = Date.now();

    let createdInvoices = 0;
    for (const s of active) {
      const existing = await ctx.db
        .query("feeInvoices")
        .withIndex("by_student_month", (q) =>
          q.eq("studentId", s._id).eq("billingMonth", args.billingMonth)
        )
        .unique();
      if (!existing) {
        const cls = classMap.get(s.classId);
        const baseAmount = cls?.monthlyFeeInr ?? 2500;
        const suffix = s.schoolId.replace(/[^A-Z0-9]/g, "").slice(-4);
        await ctx.db.insert("feeInvoices", {
          invoiceRef: `FEE-${monthCompact}-${s.schoolId || suffix}`,
          studentId: s._id,
          billingMonth: args.billingMonth,
          title: `Monthly Tuition Fee (${args.billingMonth})`,
          breakdownItems: [
            {
              label: `Tuition Fee (${cls?.displayName ?? "Class"})`,
              amountInr: baseAmount,
            },
          ],
          baseAmountInr: baseAmount,
          lateFeeInr: 0,
          totalAmountInr: baseAmount,
          dueDate: effectiveDueDateMs,
          status:
            now > effectiveDueDateMs
              ? INVOICE_STATUSES.OVERDUE
              : INVOICE_STATUSES.PENDING,
          createdAt: now,
          updatedAt: now,
        });
        createdInvoices += 1;
      }
    }

    const allInvoices = await ctx.db.query("feeInvoices").take(2000);
    const activeMap = new Map(active.map((s) => [s._id, s]));
    let updatedOverdue = 0;
    let skipped = 0;
    const toDispatch = [];

    for (const inv of allInvoices) {
      if (inv.billingMonth !== args.billingMonth) continue;
      if (
        inv.status !== INVOICE_STATUSES.PENDING &&
        inv.status !== INVOICE_STATUSES.OVERDUE
      ) {
        continue;
      }

      let curStatus = inv.status;
      let curLateFee = inv.lateFeeInr;
      let curTotal = inv.totalAmountInr;
      let curItems = inv.breakdownItems;

      if (now > inv.dueDate) {
        const daysPast = Math.max(1, Math.floor((now - inv.dueDate) / 86_400_000));
        const computedLate = daysPast * Math.max(0, lateFeePerDay);
        const computedTotal = inv.baseAmountInr + computedLate;
        if (
          inv.status !== INVOICE_STATUSES.OVERDUE ||
          inv.lateFeeInr !== computedLate ||
          inv.totalAmountInr !== computedTotal
        ) {
          const baseItems = inv.breakdownItems.filter((i) => i.label !== "Late Fee");
          if (computedLate > 0) {
            baseItems.push({ label: "Late Fee", amountInr: computedLate });
          }
          await ctx.db.patch(inv._id, {
            status: INVOICE_STATUSES.OVERDUE,
            lateFeeInr: computedLate,
            totalAmountInr: computedTotal,
            breakdownItems: baseItems,
            updatedAt: now,
          });
          curStatus = INVOICE_STATUSES.OVERDUE;
          curLateFee = computedLate;
          curTotal = computedTotal;
          curItems = baseItems;
          updatedOverdue += 1;
        }
      }

      const student = activeMap.get(inv.studentId);
      if (!student) {
        skipped += 1;
        continue;
      }

      if (!args.force && inv.lastReminderAt && inv.lastReminderAt >= args.dayStartMs) {
        skipped += 1;
        continue;
      }

      // Do NOT stamp lastReminderAt upfront here; callers mark each invoice
      // only after its WhatsApp message actually succeeds (sync <=15 or async queue).
      toDispatch.push({
        id: inv._id,
        invoiceRef: inv.invoiceRef,
        billingMonth: inv.billingMonth,
        breakdownItems: curItems,
        totalAmountInr: curTotal,
        lateFeeInr: curLateFee,
        status: curStatus,
        dueDate: isoString(inv.dueDate),
        student: {
          id: student._id,
          schoolId: student.schoolId,
          name: student.name,
          parentName: student.parentName,
          parentWhatsapp: student.parentWhatsapp,
        },
      });
    }

    return {
      createdInvoices,
      updatedOverdue,
      skipped,
      monthlyDueDay: settings?.monthlyDueDay ?? 10,
      settings: settings
        ? {
            schoolName: settings.schoolName,
            upiId: settings.upiId,
            payeeName: settings.payeeName,
          }
        : null,
      invoices: toDispatch,
    };
  },
});

export const listAdminNotices = internalQuery({
  args: {},
  handler: async (ctx) => {
    const [notices, settings] = await Promise.all([
      ctx.db.query("notices").order("desc").take(100),
      getSchoolSettingsDoc(ctx),
    ]);
    const users = await ctx.db.query("users").take(200);
    const userMap = new Map(users.map((u) => [u._id, u]));

    return {
      schoolName: settings?.schoolName ?? "Skolora Academy",
      notices: notices.map((n) => {
        const pub = userMap.get(n.publishedByUserId);
        return {
          id: n._id,
          title: n.title,
          content: n.content,
          audience: n.audience,
          priority: n.priority,
          publishedByUserId: n.publishedByUserId,
          whatsappBroadcast: n.whatsappBroadcast,
          createdAt: isoString(n.createdAt),
          publishedBy: pub ? { name: pub.name, role: pub.role } : null,
        };
      }),
    };
  },
});

export const createNoticeWithRecipients = internalMutation({
  args: {
    actorUserId: v.string(),
    title: v.string(),
    content: v.string(),
    audience: v.string(),
    priority: v.string(),
    whatsappBroadcast: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await resolveDoc(ctx, "users", args.actorUserId);
    if (!actor) {
      throw new ConvexError({ code: "UNAUTHORIZED", message: "Actor user not found" });
    }
    const now = Date.now();
    const id = await ctx.db.insert("notices", {
      title: args.title,
      content: args.content,
      audience: args.audience,
      priority: args.priority,
      publishedByUserId: actor._id,
      whatsappBroadcast: args.whatsappBroadcast,
      createdAt: now,
    });

    const settings = await getSchoolSettingsDoc(ctx);
    const recipientPhones = new Map<string, string>();
    if (args.whatsappBroadcast) {
      if (args.audience === NOTICE_AUDIENCES.ALL || args.audience === NOTICE_AUDIENCES.PARENTS) {
        const students = await ctx.db.query("students").take(2000);
        for (const s of students) {
          if ((!s.status || s.status === "ACTIVE") && !recipientPhones.has(s.parentWhatsapp)) {
            recipientPhones.set(s.parentWhatsapp, s.parentName);
          }
        }
      }
      if (args.audience === NOTICE_AUDIENCES.ALL || args.audience === NOTICE_AUDIENCES.TEACHERS) {
        const teachers = await ctx.db
          .query("users")
          .withIndex("by_role_active", (q) => q.eq("role", ROLES.TEACHER).eq("isActive", true))
          .take(500);
        for (const t of teachers) {
          if (t.phone && !recipientPhones.has(t.phone)) {
            recipientPhones.set(t.phone, t.name);
          }
        }
      }
    }

    await ctx.db.insert("auditLogs", {
      actorUserId: actor._id,
      actorRole: actor.role,
      action: "NOTICE_PUBLISHED",
      targetEntity: "Notice",
      targetId: id,
      detailsJson: JSON.stringify({
        audience: args.audience,
        whatsappBroadcast: args.whatsappBroadcast,
      }),
      createdAt: now,
    });

    return {
      schoolName: settings?.schoolName ?? "Skolora Academy",
      notice: {
        id,
        title: args.title,
        content: args.content,
        audience: args.audience,
        priority: args.priority,
        publishedByUserId: actor._id,
        whatsappBroadcast: args.whatsappBroadcast,
        createdAt: isoString(now),
      },
      recipients: Array.from(recipientPhones.entries()).map(([phone, name]) => ({
        phone,
        name,
      })),
    };
  },
});

export const adminResetUserPasswordRecord = internalMutation({
  args: {
    actorUserId: v.string(),
    targetUserId: v.string(),
    newPasswordHash: v.string(),
  },
  handler: async (ctx, args) => {
    const [actor, target] = await Promise.all([
      resolveDoc(ctx, "users", args.actorUserId),
      resolveDoc(ctx, "users", args.targetUserId),
    ]);
    if (!actor || actor.role !== ROLES.ADMIN) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
    }
    if (!target) {
      throw new ConvexError({ code: "NOT_FOUND", message: "User not found" });
    }
    if (actor._id === target._id) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Use Change Password to update your own administrator password.",
      });
    }
    if (!args.newPasswordHash.startsWith("$2")) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Password hash must be bcrypt-hashed server-side.",
      });
    }

    const now = Date.now();
    await ctx.db.patch(target._id, {
      passwordHash: args.newPasswordHash,
      mustChangePassword: true,
      failedLoginAttempts: 0,
      lockedUntil: undefined,
      sessionValidAfterMs: now,
      updatedAt: now,
    });

    return {
      user: {
        id: target._id,
        email: target.email,
        name: target.name,
        role: target.role,
        mustChangePassword: true,
      },
      resetAtMs: now,
    };
  },
});
