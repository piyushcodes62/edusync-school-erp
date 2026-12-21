import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { ConvexHttpClient } from "convex/browser";

const BATCH_SIZE = 50; // Stay well within Convex Free plan S16 limits

function chunkArray<T>(items: T[], size = BATCH_SIZE): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function toMs(val: Date | string | null | undefined): number | undefined {
  if (!val) return undefined;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? undefined : d.getTime();
}

export async function validateBackupPayload(rawJson: string): Promise<{
  counts: Record<string, number>;
  data: Record<string, Array<Record<string, unknown>>>;
}> {
  const parsed = JSON.parse(rawJson) as {
    counts?: Record<string, number>;
    data?: Record<string, Array<Record<string, unknown>>>;
  };
  if (!parsed?.counts || !parsed?.data) {
    throw new Error("Invalid EduSync backup JSON format");
  }
  for (const [table, rows] of Object.entries(parsed.data)) {
    if (!Array.isArray(rows)) {
      throw new Error(`Invalid backup table ${table}: expected array`);
    }
    if (parsed.counts[table] !== undefined && parsed.counts[table] !== rows.length) {
      throw new Error(
        `Backup integrity mismatch on ${table}: expected ${parsed.counts[table]}, found ${rows.length}`
      );
    }
  }
  return { counts: parsed.counts, data: parsed.data };
}

function runViaConvexCli(
  fnName: string,
  args: Record<string, unknown>,
  prod: boolean
): Record<string, unknown> {
  const cliEntry = path.resolve(process.cwd(), "node_modules", "convex", "bin", "main.js");
  const cliArgs = [cliEntry, "run", "--no-push"];
  if (prod) cliArgs.push("--prod");
  cliArgs.push(fnName, JSON.stringify(args));
  const stdout = execFileSync(process.execPath, cliArgs, {
    encoding: "utf8",
    shell: false,
    env: {
      ...process.env,
      HTTP_PROXY: "",
      HTTPS_PROXY: "",
      NO_PROXY: "localhost,127.0.0.1",
    },
  });
  const trimmed = stdout.trim();
  const jsonStart = trimmed.indexOf("{");
  return jsonStart >= 0
    ? (JSON.parse(trimmed.slice(jsonStart)) as Record<string, unknown>)
    : {};
}

async function callInternalMutation(
  client: ConvexHttpClient | null,
  fnName: string,
  args: Record<string, unknown>,
  prod = process.argv.includes("--prod")
): Promise<Record<string, unknown>> {
  if (!client) {
    return runViaConvexCli(fnName, args, prod);
  }
  const fnRef = fnName as never;
  return (await (client as unknown as {
    mutation: (fn: never, a: Record<string, unknown>) => Promise<Record<string, unknown>>;
  }).mutation(fnRef, args)) as Record<string, unknown>;
}

async function callInternalQuery(
  client: ConvexHttpClient | null,
  fnName: string,
  args: Record<string, unknown>,
  prod = process.argv.includes("--prod")
): Promise<Record<string, unknown>> {
  if (!client) {
    return runViaConvexCli(fnName, args, prod);
  }
  const fnRef = fnName as never;
  return (await (client as unknown as {
    query: (fn: never, a: Record<string, unknown>) => Promise<Record<string, unknown>>;
  }).query(fnRef, args)) as Record<string, unknown>;
}

async function runMigration() {
  const convexUrl = (process.env.NEXT_PUBLIC_CONVEX_URL ?? "").trim();
  const deployKey = (process.env.CONVEX_DEPLOY_KEY ?? "").trim();
  const isProdFlag = process.argv.includes("--prod");
  const useCliAuth = !deployKey;

  if (!useCliAuth && !convexUrl) {
    throw new Error("NEXT_PUBLIC_CONVEX_URL is required when CONVEX_DEPLOY_KEY is set.");
  }

  const backupPathArg = process.argv.find(
    (arg, idx) => idx >= 2 && arg !== "--prod"
  );
  let sourceCounts: Record<string, number>;
  let sourceData: Record<string, Array<Record<string, unknown>>>;

  if (backupPathArg) {
    const raw = await fs.readFile(path.resolve(backupPathArg), "utf8");
    const validated = await validateBackupPayload(raw);
    sourceCounts = validated.counts;
    sourceData = validated.data;
  } else {
    const prisma = new PrismaClient();
    try {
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
        prisma.schoolSettings.findMany(),
        prisma.user.findMany(),
        prisma.schoolClass.findMany(),
        prisma.subject.findMany(),
        prisma.teacherAssignment.findMany(),
        prisma.schoolIdSequence.findMany(),
        prisma.uploadedFile.findMany(),
        prisma.student.findMany(),
        prisma.admissionApplication.findMany(),
        prisma.feeInvoice.findMany(),
        prisma.paymentTransaction.findMany(),
        prisma.attendanceRecord.findMany(),
        prisma.leaveApplication.findMany(),
        prisma.examTerm.findMany(),
        prisma.examMark.findMany(),
        prisma.studyModule.findMany(),
        prisma.moduleProgress.findMany(),
        prisma.quizTest.findMany(),
        prisma.quizQuestion.findMany(),
        prisma.quizAttempt.findMany(),
        prisma.homework.findMany(),
        prisma.timetableEntry.findMany(),
        prisma.notice.findMany(),
        prisma.whatsAppLog.findMany(),
        prisma.auditLog.findMany(),
      ]);

      const entries: Array<[string, unknown[]]> = [
        ["schoolSettings", schoolSettings],
        ["users", users],
        ["schoolClasses", schoolClasses],
        ["subjects", subjects],
        ["teacherAssignments", teacherAssignments],
        ["schoolIdSequences", schoolIdSequences],
        ["uploadedFiles", uploadedFiles],
        ["students", students],
        ["admissionApplications", admissionApplications],
        ["feeInvoices", feeInvoices],
        ["paymentTransactions", paymentTransactions],
        ["attendanceRecords", attendanceRecords],
        ["leaveApplications", leaveApplications],
        ["examTerms", examTerms],
        ["examMarks", examMarks],
        ["studyModules", studyModules],
        ["moduleProgress", moduleProgress],
        ["quizTests", quizTests],
        ["quizQuestions", quizQuestions],
        ["quizAttempts", quizAttempts],
        ["homeworks", homeworks],
        ["timetableEntries", timetableEntries],
        ["notices", notices],
        ["whatsAppLogs", whatsAppLogs],
        ["auditLogs", auditLogs],
      ];

      sourceCounts = {};
      sourceData = {};
      for (const [k, rows] of entries) {
        sourceCounts[k] = rows.length;
        sourceData[k] = rows as Array<Record<string, unknown>>;
      }
    } finally {
      await prisma.$disconnect();
    }
  }

  let client: ConvexHttpClient | null = null;
  if (!useCliAuth) {
    client = new ConvexHttpClient(convexUrl);
    (client as unknown as { setAdminAuth: (token: string) => void }).setAdminAuth(deployKey);
  }

  const userMap: Record<string, string> = {};
  const classMap: Record<string, string> = {};
  const subjectMap: Record<string, string> = {};
  const fileMap: Record<string, string> = {};
  const studentMap: Record<string, string> = {};
  const admissionMap: Record<string, string> = {};
  const invoiceMap: Record<string, string> = {};
  const termMap: Record<string, string> = {};
  const moduleMap: Record<string, string> = {};
  const testMap: Record<string, string> = {};

  for (const s of sourceData.schoolSettings ?? []) {
    await callInternalMutation(client, "migration:upsertSettingsMigration", {
      schoolName: s.schoolName,
      schoolCode: s.schoolCode,
      upiId: s.upiId,
      payeeName: s.payeeName,
      requireDobForResults: Boolean(s.requireDobForResults),
      lateFeePerDay: Number(s.lateFeePerDay ?? 20),
      monthlyDueDay: Number(s.monthlyDueDay ?? 10),
      updatedAt: toMs(s.updatedAt as Date) ?? Date.now(),
    });
  }

  for (const chunk of chunkArray(sourceData.users ?? [])) {
    const res = await callInternalMutation(client, "migration:migrateUsersBatch", {
      items: chunk.map((u) => ({
        legacyId: String(u.id),
        email: String(u.email).toLowerCase(),
        name: String(u.name),
        phone: u.phone ? String(u.phone) : undefined,
        passwordHash: String(u.passwordHash),
        role: u.role,
        isActive: Boolean(u.isActive),
        mustChangePassword: Boolean(u.mustChangePassword),
        failedLoginAttempts: Number(u.failedLoginAttempts ?? 0),
        lockedUntil: toMs(u.lockedUntil as Date | null),
        lastLoginAt: toMs(u.lastLoginAt as Date | null),
        createdAt: toMs(u.createdAt as Date) ?? Date.now(),
        updatedAt: toMs(u.updatedAt as Date) ?? Date.now(),
      })),
    });
    Object.assign(userMap, res.mapping ?? {});
  }

  for (const chunk of chunkArray(sourceData.schoolClasses ?? [])) {
    const res = await callInternalMutation(client, "migration:migrateClassesBatch", {
      items: chunk.map((c) => ({
        legacyId: String(c.id),
        name: String(c.name),
        section: String(c.section),
        displayName: String(c.displayName),
        academicYear: String(c.academicYear),
        admissionFeeInr: Number(c.admissionFeeInr),
        monthlyFeeInr: Number(c.monthlyFeeInr),
        createdAt: toMs(c.createdAt as Date) ?? Date.now(),
        updatedAt: toMs(c.updatedAt as Date) ?? Date.now(),
      })),
    });
    Object.assign(classMap, res.mapping ?? {});
  }

  for (const chunk of chunkArray(sourceData.subjects ?? [])) {
    const res = await callInternalMutation(client, "migration:migrateSubjectsBatch", {
      items: chunk.map((s) => ({
        legacyId: String(s.id),
        name: String(s.name),
        code: String(s.code),
        classId: classMap[String(s.classId)],
        createdAt: toMs(s.createdAt as Date) ?? Date.now(),
      })),
    });
    Object.assign(subjectMap, res.mapping ?? {});
  }

  for (const chunk of chunkArray(sourceData.teacherAssignments ?? [])) {
    await callInternalMutation(client, "migration:migrateTeacherAssignmentsBatch", {
      items: chunk.map((a) => ({
        legacyId: String(a.id),
        teacherId: userMap[String(a.teacherId)],
        classId: classMap[String(a.classId)],
        subjectId: subjectMap[String(a.subjectId)],
        isClassTeacher: Boolean(a.isClassTeacher),
        createdAt: toMs(a.createdAt as Date) ?? Date.now(),
      })),
    });
  }

  for (const chunk of chunkArray(sourceData.schoolIdSequences ?? [])) {
    await callInternalMutation(client, "migration:migrateSequencesBatch", {
      items: chunk.map((seq) => ({
        year: Number(seq.year),
        lastSeq: Number(seq.lastSeq),
        updatedAt: toMs(seq.updatedAt as Date) ?? Date.now(),
      })),
    });
  }

  for (const chunk of chunkArray(sourceData.uploadedFiles ?? [])) {
    const res = await callInternalMutation(client, "migration:migrateUploadedFilesBatch", {
      items: chunk.map((f) => ({
        legacyId: String(f.id),
        storageKey: String(f.storageKey),
        originalName: String(f.originalName),
        mimeType: String(f.mimeType),
        sizeBytes: Number(f.sizeBytes),
        purpose: String(f.purpose),
        uploadedByUserId: f.uploadedByUserId ? userMap[String(f.uploadedByUserId)] : undefined,
        ownerClassId: f.ownerClassId ? classMap[String(f.ownerClassId)] : undefined,
        createdAt: toMs(f.createdAt as Date) ?? Date.now(),
      })),
    });
    Object.assign(fileMap, res.mapping ?? {});
  }

  for (const chunk of chunkArray(sourceData.students ?? [])) {
    const res = await callInternalMutation(client, "migration:migrateStudentsBatch", {
      items: chunk.map((s) => ({
        legacyId: String(s.id),
        schoolId: String(s.schoolId),
        name: String(s.name),
        dob: String(s.dob),
        gender: String(s.gender),
        classId: classMap[String(s.classId)],
        parentUserId: userMap[String(s.parentUserId)],
        parentName: String(s.parentName),
        parentWhatsapp: String(s.parentWhatsapp),
        parentEmail: String(s.parentEmail),
        address: String(s.address),
        photoFileId: s.photoFileId ? fileMap[String(s.photoFileId)] : undefined,
        birthCertFileId: s.birthCertFileId ? fileMap[String(s.birthCertFileId)] : undefined,
        status: s.status === "INACTIVE" ? "INACTIVE" : "ACTIVE",
        admittedAt: toMs(s.admittedAt as Date) ?? Date.now(),
        createdAt: toMs(s.createdAt as Date) ?? Date.now(),
        updatedAt: toMs(s.updatedAt as Date) ?? Date.now(),
      })),
    });
    Object.assign(studentMap, res.mapping ?? {});
  }

  for (const chunk of chunkArray(sourceData.admissionApplications ?? [])) {
    const res = await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "admissionApplications",
      rows: chunk.map((a) => ({
        legacyId: String(a.id),
        applicationNumber: String(a.applicationNumber),
        studentName: String(a.studentName),
        dob: String(a.dob),
        gender: String(a.gender),
        classId: classMap[String(a.classId)],
        parentName: String(a.parentName),
        parentWhatsapp: String(a.parentWhatsapp),
        parentEmail: String(a.parentEmail),
        address: String(a.address),
        birthCertFileId: a.birthCertFileId ? fileMap[String(a.birthCertFileId)] : undefined,
        photoFileId: a.photoFileId ? fileMap[String(a.photoFileId)] : undefined,
        feeAmountInr: Number(a.feeAmountInr),
        status: String(a.status),
        schoolId: a.schoolId ? String(a.schoolId) : undefined,
        studentId: a.studentId ? studentMap[String(a.studentId)] : undefined,
        rejectionReason: a.rejectionReason ? String(a.rejectionReason) : undefined,
        createdAt: toMs(a.createdAt as Date) ?? Date.now(),
        updatedAt: toMs(a.updatedAt as Date) ?? Date.now(),
      })),
    });
    Object.assign(admissionMap, res.mapping ?? {});
  }

  for (const chunk of chunkArray(sourceData.feeInvoices ?? [])) {
    const res = await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "feeInvoices",
      rows: chunk.map((f) => {
        let items: Array<{ label: string; amountInr: number }> = [];
        try {
          items = JSON.parse(String(f.breakdownJson ?? "[]"));
        } catch {
          items = [];
        }
        return {
          legacyId: String(f.id),
          invoiceRef: String(f.invoiceRef),
          studentId: studentMap[String(f.studentId)],
          billingMonth: String(f.billingMonth),
          title: String(f.title),
          breakdownItems: items,
          baseAmountInr: Number(f.baseAmountInr),
          lateFeeInr: Number(f.lateFeeInr ?? 0),
          totalAmountInr: Number(f.totalAmountInr),
          dueDate: toMs(f.dueDate as Date) ?? Date.now(),
          status: String(f.status),
          paidAt: toMs(f.paidAt as Date | null),
          lastReminderAt: toMs(f.lastReminderAt as Date | null),
          createdAt: toMs(f.createdAt as Date) ?? Date.now(),
          updatedAt: toMs(f.updatedAt as Date) ?? Date.now(),
        };
      }),
    });
    Object.assign(invoiceMap, res.mapping ?? {});
  }

  for (const chunk of chunkArray(sourceData.paymentTransactions ?? [])) {
    await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "paymentTransactions",
      rows: chunk.map((p) => ({
        legacyId: String(p.id),
        targetType: String(p.targetType),
        admissionId: p.admissionId ? admissionMap[String(p.admissionId)] : undefined,
        feeInvoiceId: p.feeInvoiceId ? invoiceMap[String(p.feeInvoiceId)] : undefined,
        amountInr: Number(p.amountInr),
        method: String(p.method),
        status: String(p.status),
        utrNumber: p.utrNumber ? String(p.utrNumber) : undefined,
        gatewayOrderId: p.gatewayOrderId ? String(p.gatewayOrderId) : undefined,
        gatewayPaymentId: p.gatewayPaymentId ? String(p.gatewayPaymentId) : undefined,
        idempotencyKey: String(p.idempotencyKey),
        proofFileId: p.proofFileId ? fileMap[String(p.proofFileId)] : undefined,
        verifiedByUserId: p.verifiedByUserId ? userMap[String(p.verifiedByUserId)] : undefined,
        verifiedAt: toMs(p.verifiedAt as Date | null),
        rejectionReason: p.rejectionReason ? String(p.rejectionReason) : undefined,
        rawWebhookJson: p.rawWebhookJson ? String(p.rawWebhookJson) : undefined,
        createdAt: toMs(p.createdAt as Date) ?? Date.now(),
        updatedAt: toMs(p.updatedAt as Date) ?? Date.now(),
      })),
    });
  }

  for (const chunk of chunkArray(sourceData.examTerms ?? [])) {
    const res = await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "examTerms",
      rows: chunk.map((t) => ({
        legacyId: String(t.id),
        name: String(t.name),
        academicYear: String(t.academicYear),
        isActive: Boolean(t.isActive),
        createdAt: toMs(t.createdAt as Date) ?? Date.now(),
      })),
    });
    Object.assign(termMap, res.mapping ?? {});
  }

  for (const chunk of chunkArray(sourceData.attendanceRecords ?? [])) {
    await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "attendanceRecords",
      rows: chunk.map((a) => ({
        legacyId: String(a.id),
        studentId: studentMap[String(a.studentId)],
        classId: classMap[String(a.classId)],
        date: String(a.date),
        status: String(a.status),
        markedByUserId: userMap[String(a.markedByUserId)],
        remarks: a.remarks ? String(a.remarks) : undefined,
        notifiedAt: toMs(a.notifiedAt as Date | null),
        createdAt: toMs(a.createdAt as Date) ?? Date.now(),
        updatedAt: toMs(a.updatedAt as Date) ?? Date.now(),
      })),
    });
  }

  for (const chunk of chunkArray(sourceData.leaveApplications ?? [])) {
    await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "leaveApplications",
      rows: chunk.map((l) => ({
        legacyId: String(l.id),
        studentId: studentMap[String(l.studentId)],
        classId: classMap[String(l.classId)],
        startDate: String(l.startDate),
        endDate: String(l.endDate),
        reason: String(l.reason),
        status: String(l.status),
        reviewedByUserId: l.reviewedByUserId ? userMap[String(l.reviewedByUserId)] : undefined,
        reviewRemarks: l.reviewRemarks ? String(l.reviewRemarks) : undefined,
        reviewedAt: toMs(l.reviewedAt as Date | null),
        createdAt: toMs(l.createdAt as Date) ?? Date.now(),
        updatedAt: toMs(l.updatedAt as Date) ?? Date.now(),
      })),
    });
  }

  for (const chunk of chunkArray(sourceData.examMarks ?? [])) {
    await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "examMarks",
      rows: chunk.map((m) => ({
        legacyId: String(m.id),
        studentId: studentMap[String(m.studentId)],
        classId: classMap[String(m.classId)],
        subjectId: subjectMap[String(m.subjectId)],
        examTermId: termMap[String(m.examTermId)],
        marksObtained: Number(m.marksObtained),
        maxMarks: Number(m.maxMarks),
        grade: String(m.grade),
        remarks: m.remarks ? String(m.remarks) : undefined,
        status: String(m.status),
        enteredByUserId: userMap[String(m.enteredByUserId)],
        publishedAt: toMs(m.publishedAt as Date | null),
        createdAt: toMs(m.createdAt as Date) ?? Date.now(),
        updatedAt: toMs(m.updatedAt as Date) ?? Date.now(),
      })),
    });
  }

  for (const chunk of chunkArray(sourceData.studyModules ?? [])) {
    const res = await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "studyModules",
      rows: chunk.map((m) => ({
        legacyId: String(m.id),
        classId: classMap[String(m.classId)],
        subjectId: subjectMap[String(m.subjectId)],
        teacherId: userMap[String(m.teacherId)],
        title: String(m.title),
        chapter: String(m.chapter),
        description: String(m.description),
        notesContent: String(m.notesContent),
        pdfFileId: m.pdfFileId ? fileMap[String(m.pdfFileId)] : undefined,
        videoUrl: m.videoUrl ? String(m.videoUrl) : undefined,
        isPublished: Boolean(m.isPublished),
        sortOrder: Number(m.sortOrder ?? 0),
        createdAt: toMs(m.createdAt as Date) ?? Date.now(),
        updatedAt: toMs(m.updatedAt as Date) ?? Date.now(),
      })),
    });
    Object.assign(moduleMap, res.mapping ?? {});
  }

  for (const chunk of chunkArray(sourceData.moduleProgress ?? [])) {
    await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "moduleProgress",
      rows: chunk.map((p) => ({
        legacyId: String(p.id),
        studentId: studentMap[String(p.studentId)],
        moduleId: moduleMap[String(p.moduleId)],
        completed: Boolean(p.completed),
        completedAt: toMs(p.completedAt as Date | null),
        updatedAt: toMs(p.updatedAt as Date) ?? Date.now(),
      })),
    });
  }

  for (const chunk of chunkArray(sourceData.quizTests ?? [])) {
    const res = await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "quizTests",
      rows: chunk.map((t) => ({
        legacyId: String(t.id),
        classId: classMap[String(t.classId)],
        subjectId: subjectMap[String(t.subjectId)],
        teacherId: userMap[String(t.teacherId)],
        title: String(t.title),
        description: t.description ? String(t.description) : undefined,
        durationMinutes: Number(t.durationMinutes),
        passingScorePct: Number(t.passingScorePct ?? 40),
        maxAttempts: Number(t.maxAttempts ?? 1),
        isPublished: Boolean(t.isPublished),
        createdAt: toMs(t.createdAt as Date) ?? Date.now(),
        updatedAt: toMs(t.updatedAt as Date) ?? Date.now(),
      })),
    });
    Object.assign(testMap, res.mapping ?? {});
  }

  for (const chunk of chunkArray(sourceData.quizQuestions ?? [])) {
    await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "quizQuestions",
      rows: chunk.map((q) => ({
        legacyId: String(q.id),
        testId: testMap[String(q.testId)],
        prompt: String(q.prompt),
        options: JSON.parse(String(q.optionsJson ?? "[]")),
        correctOption: Number(q.correctOption),
        explanation: String(q.explanation),
        marks: Number(q.marks ?? 1),
        sortOrder: Number(q.sortOrder ?? 0),
      })),
    });
  }

  for (const chunk of chunkArray(sourceData.quizAttempts ?? [])) {
    await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "quizAttempts",
      rows: chunk.map((a) => ({
        legacyId: String(a.id),
        testId: testMap[String(a.testId)],
        studentId: studentMap[String(a.studentId)],
        status: String(a.status),
        startedAt: toMs(a.startedAt as Date) ?? Date.now(),
        expiresAt: toMs(a.expiresAt as Date) ?? Date.now(),
        submittedAt: toMs(a.submittedAt as Date | null),
        answersJson: a.answersJson ? String(a.answersJson) : undefined,
        score: Number(a.score ?? 0),
        totalMarks: Number(a.totalMarks ?? 0),
        percentage: Number(a.percentage ?? 0),
        passed: Boolean(a.passed),
        tabSwitchCount: Number(a.tabSwitchCount ?? 0),
        createdAt: toMs(a.createdAt as Date) ?? Date.now(),
        updatedAt: toMs(a.updatedAt as Date) ?? Date.now(),
      })),
    });
  }

  for (const chunk of chunkArray(sourceData.homeworks ?? [])) {
    await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "homeworks",
      rows: chunk.map((h) => ({
        legacyId: String(h.id),
        classId: classMap[String(h.classId)],
        subjectId: subjectMap[String(h.subjectId)],
        teacherId: userMap[String(h.teacherId)],
        title: String(h.title),
        description: String(h.description),
        dueDate: String(h.dueDate),
        createdAt: toMs(h.createdAt as Date) ?? Date.now(),
        updatedAt: toMs(h.updatedAt as Date) ?? Date.now(),
      })),
    });
  }

  for (const chunk of chunkArray(sourceData.timetableEntries ?? [])) {
    await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "timetableEntries",
      rows: chunk.map((e) => ({
        legacyId: String(e.id),
        classId: classMap[String(e.classId)],
        subjectId: subjectMap[String(e.subjectId)],
        teacherId: userMap[String(e.teacherId)],
        dayOfWeek: Number(e.dayOfWeek),
        startTime: String(e.startTime),
        endTime: String(e.endTime),
        room: e.room ? String(e.room) : undefined,
        createdAt: toMs(e.createdAt as Date) ?? Date.now(),
        updatedAt: toMs(e.updatedAt as Date) ?? Date.now(),
      })),
    });
  }

  for (const chunk of chunkArray(sourceData.notices ?? [])) {
    await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "notices",
      rows: chunk.map((n) => ({
        legacyId: String(n.id),
        title: String(n.title),
        content: String(n.content),
        audience: String(n.audience),
        priority: String(n.priority),
        publishedByUserId: userMap[String(n.publishedByUserId)],
        whatsappBroadcast: Boolean(n.whatsappBroadcast),
        createdAt: toMs(n.createdAt as Date) ?? Date.now(),
      })),
    });
  }

  for (const chunk of chunkArray(sourceData.whatsAppLogs ?? [])) {
    await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "whatsAppLogs",
      rows: chunk.map((w) => ({
        legacyId: String(w.id),
        recipientPhone: String(w.recipientPhone),
        recipientName: String(w.recipientName),
        templateName: String(w.templateName),
        renderedMessage: String(w.renderedMessage),
        qrImageDataUrl: w.qrImageDataUrl ? String(w.qrImageDataUrl) : undefined,
        upiDeepLink: w.upiDeepLink ? String(w.upiDeepLink) : undefined,
        providerMode: String(w.providerMode),
        status: String(w.status),
        providerMessageId: w.providerMessageId ? String(w.providerMessageId) : undefined,
        errorMessage: w.errorMessage ? String(w.errorMessage) : undefined,
        relatedEntityType: w.relatedEntityType ? String(w.relatedEntityType) : undefined,
        relatedEntityId: w.relatedEntityId ? String(w.relatedEntityId) : undefined,
        createdAt: toMs(w.createdAt as Date) ?? Date.now(),
      })),
    });
  }

  for (const chunk of chunkArray(sourceData.auditLogs ?? [])) {
    await callInternalMutation(client, "migration:migrateGenericLegacyRows", {
      table: "auditLogs",
      rows: chunk.map((a) => ({
        legacyId: String(a.id),
        actorUserId: a.actorUserId ? userMap[String(a.actorUserId)] : undefined,
        actorRole: a.actorRole ? String(a.actorRole) : undefined,
        action: String(a.action),
        targetEntity: String(a.targetEntity),
        targetId: a.targetId ? String(a.targetId) : undefined,
        detailsJson: a.detailsJson ? String(a.detailsJson) : undefined,
        ipAddress: a.ipAddress ? String(a.ipAddress) : undefined,
        userAgent: a.userAgent ? String(a.userAgent) : undefined,
        createdAt: toMs(a.createdAt as Date) ?? Date.now(),
      })),
    });
  }

  const verification = await callInternalQuery(
    client,
    "migration:verifyMigrationIntegrity",
    {}
  );

  console.log(
    JSON.stringify(
      {
        migrated: true,
        sourceCounts,
        convexVerification: verification,
      },
      null,
      2
    )
  );
}

const isDirect =
  typeof process.argv[1] === "string" &&
  path.basename(process.argv[1]).toLowerCase() === "migrate-prisma-to-convex.ts";

if (isDirect) {
  runMigration().catch((err) => {
    console.error("Migration error:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
