import { ConvexError, v } from "convex/values";
import { internalMutation } from "./lib/server";
import { DEMO_RESERVED_EMAILS } from "./constants";
import { getSchoolSettingsDoc } from "./lib/resolve";

/**
 * Restricted development-only helper. Rejects execution unless explicit dev flag
 * is confirmed and Convex env confirms non-production deployment.
 */
export const insertDevDemoUserIfEmpty = internalMutation({
  args: {
    allowDevSeed: v.boolean(),
    email: v.string(),
    name: v.string(),
    role: v.union(
      v.literal("ADMIN"),
      v.literal("TEACHER"),
      v.literal("PARENT_STUDENT")
    ),
    passwordHash: v.string(),
  },
  handler: async (ctx, args) => {
    if (!args.allowDevSeed || process.env.CONVEX_CLOUD_ENV === "production") {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Development demo seeding is forbidden in production",
      });
    }

    const normalized = args.email.trim().toLowerCase();
    const existing = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", normalized))
      .unique();
    if (existing) return existing._id;

    const now = Date.now();
    return ctx.db.insert("users", {
      email: normalized,
      name: args.name,
      role: args.role,
      passwordHash: args.passwordHash,
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      createdAt: now,
      updatedAt: now,
    });
  },
});

/**
 * Resets lockouts & test baseline flags for local integration tests.
 * Refuses production execution.
 */
export const resetDevBaselineState = internalMutation({
  args: {
    allowDevReset: v.boolean(),
  },
  handler: async (ctx, args) => {
    if (!args.allowDevReset || process.env.CONVEX_CLOUD_ENV === "production") {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Test baseline reset is forbidden in production",
      });
    }

    const now = Date.now();
    const settings = await getSchoolSettingsDoc(ctx);
    if (settings) {
      await ctx.db.patch(settings._id, {
        requireDobForResults: true,
        updatedAt: now,
      });
    }

    for (const email of DEMO_RESERVED_EMAILS) {
      const user = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", email))
        .unique();
      if (user) {
        await ctx.db.patch(user._id, {
          failedLoginAttempts: 0,
          lockedUntil: undefined,
          isActive: true,
          mustChangePassword: false,
          updatedAt: now,
        });
      }
    }

    return { ok: true };
  },
});

export const wipeAndSeedFullDevDataset = internalMutation({
  args: {
    allowDevSeed: v.boolean(),
    adminHash: v.string(),
    teacherHash: v.string(),
    parentHash: v.string(),
    sampleUpiDeepLink: v.string(),
    sampleQrDataUrl: v.string(),
    currentMonth: v.string(),
    dayMinus3: v.string(),
    dayMinus2: v.string(),
    dayMinus1: v.string(),
    dayPlus2: v.string(),
    dayPlus3: v.string(),
    dueDatePendingMs: v.number(),
    dueDateOverdueMs: v.number(),
    paidAtMs: v.number(),
  },
  handler: async (ctx, args) => {
    if (!args.allowDevSeed || process.env.CONVEX_CLOUD_ENV === "production") {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Full dev dataset seed is forbidden in production",
      });
    }

    const tablesToClear = [
      "auditLogs",
      "whatsAppLogs",
      "notices",
      "timetableEntries",
      "homeworks",
      "quizAttempts",
      "quizQuestions",
      "quizTests",
      "moduleProgress",
      "studyModules",
      "examMarks",
      "examTerms",
      "leaveApplications",
      "attendanceRecords",
      "paymentTransactions",
      "feeInvoices",
      "admissionApplications",
      "students",
      "uploadedFiles",
      "schoolIdSequences",
      "teacherAssignments",
      "subjects",
      "schoolClasses",
      "users",
      "schoolSettings",
    ] as const;

    for (const table of tablesToClear) {
      const rows = await ctx.db.query(table).collect();
      for (const r of rows) {
        await ctx.db.delete(r._id);
      }
    }

    const now = Date.now();
    await ctx.db.insert("schoolSettings", {
      singletonKey: "default",
      schoolName: "Skolora Academy",
      schoolCode: "SCH",
      upiId: "skolora@upi",
      payeeName: "Skolora Academy",
      requireDobForResults: true,
      lateFeePerDay: 20,
      monthlyDueDay: 10,
      updatedAt: now,
    });

    const adminId = await ctx.db.insert("users", {
      legacyId: "user_admin_1",
      email: "admin@skolora.school",
      name: "Dr. Meera Krishnan",
      phone: "+919800000001",
      passwordHash: args.adminHash,
      role: "ADMIN",
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      createdAt: now,
      updatedAt: now,
    });
    const teacher1Id = await ctx.db.insert("users", {
      legacyId: "user_teacher_1",
      email: "anita.sharma@skolora.school",
      name: "Anita Sharma",
      phone: "+919800000002",
      passwordHash: args.teacherHash,
      role: "TEACHER",
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      createdAt: now,
      updatedAt: now,
    });
    const teacher2Id = await ctx.db.insert("users", {
      legacyId: "user_teacher_2",
      email: "rahul.verma@skolora.school",
      name: "Rahul Verma",
      phone: "+919800000003",
      passwordHash: args.teacherHash,
      role: "TEACHER",
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      createdAt: now,
      updatedAt: now,
    });
    const parent1Id = await ctx.db.insert("users", {
      legacyId: "user_parent_1",
      email: "parent.aarav@skolora.school",
      name: "Rajesh Patel",
      phone: "+919811110001",
      passwordHash: args.parentHash,
      role: "PARENT_STUDENT",
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      createdAt: now,
      updatedAt: now,
    });
    const parent2Id = await ctx.db.insert("users", {
      legacyId: "user_parent_2",
      email: "parent.diya@skolora.school",
      name: "Lakshmi Nair",
      phone: "+919811110002",
      passwordHash: args.parentHash,
      role: "PARENT_STUDENT",
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      createdAt: now,
      updatedAt: now,
    });
    const parent3Id = await ctx.db.insert("users", {
      legacyId: "user_parent_3",
      email: "parent.kabir@skolora.school",
      name: "Vikram Singh",
      phone: "+919811110003",
      passwordHash: args.parentHash,
      role: "PARENT_STUDENT",
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      createdAt: now,
      updatedAt: now,
    });

    const grade5Id = await ctx.db.insert("schoolClasses", {
      legacyId: "class_grade5_a",
      name: "Grade 5",
      section: "A",
      displayName: "Grade 5 - A",
      academicYear: "2026",
      admissionFeeInr: 2500,
      monthlyFeeInr: 1500,
      createdAt: now,
      updatedAt: now,
    });
    const grade6Id = await ctx.db.insert("schoolClasses", {
      legacyId: "class_grade6_a",
      name: "Grade 6",
      section: "A",
      displayName: "Grade 6 - A",
      academicYear: "2026",
      admissionFeeInr: 3000,
      monthlyFeeInr: 1800,
      createdAt: now,
      updatedAt: now,
    });

    const math5Id = await ctx.db.insert("subjects", {
      legacyId: "sub_g5_math",
      name: "Mathematics",
      code: "MATH",
      classId: grade5Id,
      createdAt: now,
    });
    const sci5Id = await ctx.db.insert("subjects", {
      legacyId: "sub_g5_sci",
      name: "Science",
      code: "SCI",
      classId: grade5Id,
      createdAt: now,
    });
    const eng6Id = await ctx.db.insert("subjects", {
      legacyId: "sub_g6_eng",
      name: "English",
      code: "ENG",
      classId: grade6Id,
      createdAt: now,
    });
    const cs6Id = await ctx.db.insert("subjects", {
      legacyId: "sub_g6_cs",
      name: "Computer Science",
      code: "CS",
      classId: grade6Id,
      createdAt: now,
    });

    await ctx.db.insert("teacherAssignments", {
      teacherId: teacher1Id,
      classId: grade5Id,
      subjectId: math5Id,
      isClassTeacher: true,
      createdAt: now,
    });
    await ctx.db.insert("teacherAssignments", {
      teacherId: teacher1Id,
      classId: grade5Id,
      subjectId: sci5Id,
      isClassTeacher: false,
      createdAt: now,
    });
    await ctx.db.insert("teacherAssignments", {
      teacherId: teacher2Id,
      classId: grade6Id,
      subjectId: eng6Id,
      isClassTeacher: true,
      createdAt: now,
    });
    await ctx.db.insert("teacherAssignments", {
      teacherId: teacher2Id,
      classId: grade6Id,
      subjectId: cs6Id,
      isClassTeacher: false,
      createdAt: now,
    });

    await ctx.db.insert("schoolIdSequences", {
      year: 2026,
      lastSeq: 3,
      updatedAt: now,
    });

    const aaravId = await ctx.db.insert("students", {
      legacyId: "student_aarav",
      schoolId: "SCH-2026-0001",
      name: "Aarav Patel",
      dob: "2015-05-14",
      gender: "MALE",
      classId: grade5Id,
      parentUserId: parent1Id,
      parentName: "Rajesh Patel",
      parentWhatsapp: "+919811110001",
      parentEmail: "parent.aarav@skolora.school",
      address: "14 MG Road, Bengaluru 560001",
      status: "ACTIVE",
      admittedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    const diyaId = await ctx.db.insert("students", {
      legacyId: "student_diya",
      schoolId: "SCH-2026-0002",
      name: "Diya Nair",
      dob: "2015-08-22",
      gender: "FEMALE",
      classId: grade5Id,
      parentUserId: parent2Id,
      parentName: "Lakshmi Nair",
      parentWhatsapp: "+919811110002",
      parentEmail: "parent.diya@skolora.school",
      address: "22 Indiranagar 2nd Stage, Bengaluru 560038",
      status: "ACTIVE",
      admittedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    const kabirId = await ctx.db.insert("students", {
      legacyId: "student_kabir",
      schoolId: "SCH-2026-0003",
      name: "Kabir Singh",
      dob: "2014-11-09",
      gender: "MALE",
      classId: grade6Id,
      parentUserId: parent3Id,
      parentName: "Vikram Singh",
      parentWhatsapp: "+919811110003",
      parentEmail: "parent.kabir@skolora.school",
      address: "9 Koramangala 4th Block, Bengaluru 560034",
      status: "ACTIVE",
      admittedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    const unitTestId = await ctx.db.insert("examTerms", {
      legacyId: "term_ut1_2026",
      name: "Unit Test 1",
      academicYear: "2026",
      isActive: true,
      createdAt: now,
    });
    const midTermId = await ctx.db.insert("examTerms", {
      legacyId: "term_mid_2026",
      name: "Mid-Term Examination",
      academicYear: "2026",
      isActive: true,
      createdAt: now + 1,
    });

    const marksSeed = [
      { s: aaravId, c: grade5Id, sub: math5Id, t: unitTestId, m: 46, max: 50, g: "A+", r: "Excellent problem solving", u: teacher1Id },
      { s: aaravId, c: grade5Id, sub: sci5Id, t: unitTestId, m: 42, max: 50, g: "A", r: "Strong conceptual clarity", u: teacher1Id },
      { s: aaravId, c: grade5Id, sub: math5Id, t: midTermId, m: 91, max: 100, g: "A+", r: "Consistent top performer", u: teacher1Id },
      { s: aaravId, c: grade5Id, sub: sci5Id, t: midTermId, m: 86, max: 100, g: "A", r: "Great lab observations", u: teacher1Id },
      { s: diyaId, c: grade5Id, sub: math5Id, t: unitTestId, m: 39, max: 50, g: "B+", r: "Good effort in fractions", u: teacher1Id },
      { s: diyaId, c: grade5Id, sub: sci5Id, t: unitTestId, m: 45, max: 50, g: "A+", r: "Outstanding science project", u: teacher1Id },
      { s: kabirId, c: grade6Id, sub: eng6Id, t: unitTestId, m: 41, max: 50, g: "A", r: "Articulate essay writing", u: teacher2Id },
      { s: kabirId, c: grade6Id, sub: cs6Id, t: unitTestId, m: 48, max: 50, g: "A+", r: "Strong algorithmic thinking", u: teacher2Id },
    ];
    for (const mk of marksSeed) {
      await ctx.db.insert("examMarks", {
        studentId: mk.s,
        classId: mk.c,
        subjectId: mk.sub,
        examTermId: mk.t,
        marksObtained: mk.m,
        maxMarks: mk.max,
        grade: mk.g,
        remarks: mk.r,
        status: "PUBLISHED",
        enteredByUserId: mk.u,
        publishedAt: now,
        createdAt: now,
        updatedAt: now,
      });
    }

    const attSeed = [
      { s: aaravId, c: grade5Id, d: args.dayMinus3, st: "PRESENT", u: teacher1Id },
      { s: aaravId, c: grade5Id, d: args.dayMinus2, st: "PRESENT", u: teacher1Id },
      { s: aaravId, c: grade5Id, d: args.dayMinus1, st: "LATE", u: teacher1Id },
      { s: diyaId, c: grade5Id, d: args.dayMinus3, st: "PRESENT", u: teacher1Id },
      { s: diyaId, c: grade5Id, d: args.dayMinus2, st: "ABSENT", u: teacher1Id },
      { s: diyaId, c: grade5Id, d: args.dayMinus1, st: "PRESENT", u: teacher1Id },
      { s: kabirId, c: grade6Id, d: args.dayMinus2, st: "PRESENT", u: teacher2Id },
      { s: kabirId, c: grade6Id, d: args.dayMinus1, st: "PRESENT", u: teacher2Id },
    ];
    for (const a of attSeed) {
      await ctx.db.insert("attendanceRecords", {
        studentId: a.s,
        classId: a.c,
        date: a.d,
        status: a.st,
        markedByUserId: a.u,
        notifiedAt: now,
        createdAt: now,
        updatedAt: now,
      });
    }

    const mCompact = args.currentMonth.replace("-", "");
    await ctx.db.insert("feeInvoices", {
      legacyId: "inv_aarav_current",
      invoiceRef: `FEE-${mCompact}-0001`,
      studentId: aaravId,
      billingMonth: args.currentMonth,
      title: `Monthly Tuition Fee (${args.currentMonth})`,
      breakdownItems: [{ label: "Tuition Fee (Grade 5 - A)", amountInr: 1500 }],
      baseAmountInr: 1500,
      lateFeeInr: 0,
      totalAmountInr: 1500,
      dueDate: args.dueDatePendingMs,
      status: "PENDING",
      createdAt: now,
      updatedAt: now,
    });
    const diyaInvId = await ctx.db.insert("feeInvoices", {
      legacyId: "inv_diya_current",
      invoiceRef: `FEE-${mCompact}-0002`,
      studentId: diyaId,
      billingMonth: args.currentMonth,
      title: `Monthly Tuition Fee (${args.currentMonth})`,
      breakdownItems: [
        { label: "Tuition Fee (Grade 5 - A)", amountInr: 1500 },
        { label: "Late Fee", amountInr: 100 },
      ],
      baseAmountInr: 1500,
      lateFeeInr: 100,
      totalAmountInr: 1600,
      dueDate: args.dueDateOverdueMs,
      status: "OVERDUE",
      createdAt: now,
      updatedAt: now,
    });
    const kabirInvId = await ctx.db.insert("feeInvoices", {
      legacyId: "inv_kabir_current",
      invoiceRef: `FEE-${mCompact}-0003`,
      studentId: kabirId,
      billingMonth: args.currentMonth,
      title: `Monthly Tuition Fee (${args.currentMonth})`,
      breakdownItems: [{ label: "Tuition Fee (Grade 6 - A)", amountInr: 1800 }],
      baseAmountInr: 1800,
      lateFeeInr: 0,
      totalAmountInr: 1800,
      dueDate: args.dueDatePendingMs,
      status: "PAID",
      paidAt: args.paidAtMs,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("paymentTransactions", {
      legacyId: "tx_kabir_paid",
      targetType: "FEE_INVOICE",
      feeInvoiceId: kabirInvId,
      amountInr: 1800,
      method: "UPI_UTR",
      status: "PAID",
      utrNumber: "UTR202600031800",
      idempotencyKey: "seed_tx_kabir_paid",
      verifiedByUserId: adminId,
      verifiedAt: args.paidAtMs,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("studyModules", {
      legacyId: "mod_g5_math_1",
      classId: grade5Id,
      subjectId: math5Id,
      teacherId: teacher1Id,
      title: "Fractions & Equivalent Ratios",
      chapter: "Chapter 3: Fractions",
      description:
        "Learn how to simplify fractions, compare unlike denominators, and solve word problems.",
      notesContent:
        "Key Concepts:\n1. A fraction represents equal parts of a whole.\n2. Equivalent fractions have the same value even with different numerators and denominators.\n3. Always find the Least Common Multiple (LCM) when adding unlike fractions.",
      videoUrl: "https://www.youtube.com/embed/dQw4w9WgXcQ",
      isPublished: true,
      sortOrder: 1,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("studyModules", {
      legacyId: "mod_g5_sci_1",
      classId: grade5Id,
      subjectId: sci5Id,
      teacherId: teacher1Id,
      title: "Photosynthesis & Plant Nutrition",
      chapter: "Chapter 2: Plant Life",
      description:
        "Understand how chlorophyll, sunlight, water, and carbon dioxide produce glucose and oxygen.",
      notesContent:
        "Summary:\nPlants convert light energy into chemical energy inside chloroplasts. Stomata on the underside of leaves regulate gas exchange during daylight.",
      videoUrl: "https://www.youtube.com/embed/UPBMG5EYydo",
      isPublished: true,
      sortOrder: 2,
      createdAt: now,
      updatedAt: now,
    });

    const quizId = await ctx.db.insert("quizTests", {
      legacyId: "quiz_g5_math_1",
      classId: grade5Id,
      subjectId: math5Id,
      teacherId: teacher1Id,
      title: "Fractions Quick Check",
      description: "10-minute formative quiz on equivalent fractions and addition.",
      durationMinutes: 10,
      passingScorePct: 40,
      maxAttempts: 2,
      isPublished: true,
      createdAt: now,
      updatedAt: now,
    });

    const questionsSeed = [
      {
        legacyId: "qq_1",
        prompt: "Which fraction is equivalent to 2/3?",
        options: ["4/6", "3/4", "5/6", "4/9"],
        correctOption: 0,
        explanation: "Multiplying numerator and denominator of 2/3 by 2 gives 4/6.",
        marks: 2,
        sortOrder: 1,
      },
      {
        legacyId: "qq_2",
        prompt: "What is 1/4 + 2/4 in simplest form?",
        options: ["1/2", "3/4", "3/8", "2/8"],
        correctOption: 1,
        explanation: "Since denominators are the same, add numerators: 1 + 2 = 3, giving 3/4.",
        marks: 2,
        sortOrder: 2,
      },
      {
        legacyId: "qq_3",
        prompt: "Simplify 6/12 to its lowest terms.",
        options: ["1/3", "2/3", "1/2", "3/4"],
        correctOption: 2,
        explanation: "Dividing both 6 and 12 by GCD 6 yields 1/2.",
        marks: 1,
        sortOrder: 3,
      },
    ];
    for (const q of questionsSeed) {
      await ctx.db.insert("quizQuestions", {
        testId: quizId,
        ...q,
      });
    }

    await ctx.db.insert("homeworks", {
      legacyId: "hw_g5_math_1",
      classId: grade5Id,
      subjectId: math5Id,
      teacherId: teacher1Id,
      title: "Exercise 3.2 Problems 1-10",
      description: "Solve fraction addition problems in your notebook and show LCM steps.",
      dueDate: args.dayPlus2,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("homeworks", {
      legacyId: "hw_g6_cs_1",
      classId: grade6Id,
      subjectId: cs6Id,
      teacherId: teacher2Id,
      title: "Flowchart for Prime Number Check",
      description: "Draw a clean flowchart checking whether N is prime.",
      dueDate: args.dayPlus3,
      createdAt: now,
      updatedAt: now,
    });

    const ttSeed = [
      { c: grade5Id, s: math5Id, t: teacher1Id, d: 1, st: "09:00", et: "09:45", r: "Room 201" },
      { c: grade5Id, s: sci5Id, t: teacher1Id, d: 1, st: "10:00", et: "10:45", r: "Lab 1" },
      { c: grade6Id, s: eng6Id, t: teacher2Id, d: 1, st: "09:00", et: "09:45", r: "Room 302" },
      { c: grade6Id, s: cs6Id, t: teacher2Id, d: 1, st: "10:00", et: "10:45", r: "Computer Lab" },
    ];
    for (const tt of ttSeed) {
      await ctx.db.insert("timetableEntries", {
        classId: tt.c,
        subjectId: tt.s,
        teacherId: tt.t,
        dayOfWeek: tt.d,
        startTime: tt.st,
        endTime: tt.et,
        room: tt.r,
        createdAt: now,
        updatedAt: now,
      });
    }

    await ctx.db.insert("notices", {
      legacyId: "notice_1",
      title: "Annual Science Exhibition — Registration Open",
      content:
        "Students of Grades 5 and 6 may submit project proposals to their Science or CS teachers by Friday.",
      audience: "ALL",
      priority: "HIGH",
      publishedByUserId: adminId,
      whatsappBroadcast: false,
      createdAt: now,
    });
    await ctx.db.insert("notices", {
      legacyId: "notice_2",
      title: "Monthly Fee UPI Payment Window",
      content:
        "Parents can pay monthly tuition fees directly via the Parent Portal UPI QR code or submit UTR references for instant verification.",
      audience: "PARENTS",
      priority: "NORMAL",
      publishedByUserId: adminId,
      whatsappBroadcast: false,
      createdAt: now + 1,
    });

    await ctx.db.insert("whatsAppLogs", {
      legacyId: "wa_seed_1",
      recipientPhone: "+919811110002",
      recipientName: "Lakshmi Nair",
      templateName: "monthly_fee_upi_notice",
      renderedMessage: `Hello Lakshmi Nair, monthly fee invoice for Diya Nair (SCH-2026-0002) is OVERDUE (Rs. 1600). Pay via UPI: ${args.sampleUpiDeepLink}`,
      qrImageDataUrl: args.sampleQrDataUrl,
      upiDeepLink: args.sampleUpiDeepLink,
      providerMode: "SANDBOX",
      status: "SIMULATED",
      relatedEntityType: "FeeInvoice",
      relatedEntityId: diyaInvId,
      createdAt: now,
    });

    return { ok: true };
  },
});

