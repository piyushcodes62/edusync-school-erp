import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

async function main() {
  const prisma = new PrismaClient();
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = path.resolve(process.cwd(), "storage", "backups");
  await fs.mkdir(backupDir, { recursive: true });

  // Copy local SQLite file if applicable
  let sqliteSnapshotPath: string | null = null;
  if ((process.env.DATABASE_URL ?? "").startsWith("file:")) {
    const dbFile = path.resolve(
      process.cwd(),
      "prisma",
      (process.env.DATABASE_URL ?? "file:./dev.db").replace(/^file:\.\//, "")
    );
    try {
      await fs.access(dbFile);
      sqliteSnapshotPath = path.join(backupDir, `dev-backup-${timestamp}.db`);
      await fs.copyFile(dbFile, sqliteSnapshotPath);
    } catch {
      // ignore if file path differs
    }
  }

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

  const counts = {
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
  };

  const payload = {
    exportedAt: new Date().toISOString(),
    sourceProvider: (process.env.DATABASE_URL ?? "").startsWith("file:")
      ? "sqlite"
      : "postgresql",
    counts,
    data: {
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
    },
  };

  const serialized = JSON.stringify(payload, null, 2);
  const sha256 = crypto.createHash("sha256").update(serialized, "utf8").digest("hex");
  const jsonBackupPath = path.join(backupDir, `edusync-backup-${timestamp}.json`);
  await fs.writeFile(jsonBackupPath, serialized, "utf8");

  console.log(
    JSON.stringify(
      {
        backupCreated: true,
        jsonBackupPath,
        sqliteSnapshotPath,
        sha256,
        totalRecords: Object.values(counts).reduce((a, b) => a + b, 0),
        counts,
      },
      null,
      2
    )
  );

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error("Backup error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
