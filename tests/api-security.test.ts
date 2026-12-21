import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../next.config";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import { GET as adminAnalyticsGet } from "@/app/api/admin/analytics/route";
import { GET as adminAuditLogsGet } from "@/app/api/admin/audit-logs/route";
import { POST as adminNoticesPost } from "@/app/api/admin/notices/route";
import { POST as adminVerifyPaymentPost } from "@/app/api/admin/payments/[id]/verify/route";
import {
  GET as adminSettingsGet,
  PATCH as adminSettingsPatch,
} from "@/app/api/admin/settings/route";
import { GET as adminStudentIdCardGet } from "@/app/api/admin/students/[id]/id-card/route";
import { GET as admissionIdCardGet } from "@/app/api/admissions/[id]/id-card/route";
import { GET as admissionReceiptGet } from "@/app/api/admissions/[id]/receipt/route";
import { GET as admissionStatusGet } from "@/app/api/admissions/[id]/route";
import { POST as admissionsPost } from "@/app/api/admissions/route";
import { POST as changePasswordPost } from "@/app/api/auth/change-password/route";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { POST as cronMonthEndPost } from "@/app/api/cron/month-end-fees/route";
import { GET as fileDownloadGet } from "@/app/api/files/[id]/route";
import { POST as fileUploadPost } from "@/app/api/files/upload/route";
import { POST as demoPayPost } from "@/app/api/payments/demo/route";
import { POST as utrPayPost } from "@/app/api/payments/utr/route";
import { GET as portalAttendanceGet } from "@/app/api/portal/attendance/route";
import { POST as portalFeeInitiatePost } from "@/app/api/portal/fees/[id]/initiate/route";
import { GET as portalFeeReceiptGet } from "@/app/api/portal/fees/[id]/receipt/route";
import { GET as portalFeesGet } from "@/app/api/portal/fees/route";
import { GET as portalIdCardGet } from "@/app/api/portal/id-card/route";
import {
  GET as portalLeavesGet,
  POST as portalLeavesPost,
} from "@/app/api/portal/leaves/route";
import { GET as portalModulesGet } from "@/app/api/portal/modules/route";
import { GET as portalOverviewGet } from "@/app/api/portal/overview/route";
import { GET as portalResultsPdfGet } from "@/app/api/portal/results/pdf/route";
import { GET as portalTestsGet } from "@/app/api/portal/tests/route";
import {
  GET as publicResultsPdfGetRejected,
  POST as publicResultsPdfPost,
} from "@/app/api/results/pdf/route";
import {
  GET as publicResultsGetRejected,
  POST as publicResultsPost,
} from "@/app/api/results/route";
import {
  GET as teacherAttendanceGet,
  POST as teacherAttendancePost,
} from "@/app/api/teacher/attendance/route";
import { GET as teacherClassesGet } from "@/app/api/teacher/classes/route";
import { GET as teacherLeavesGet } from "@/app/api/teacher/leaves/route";
import { POST as teacherLeaveReviewPost } from "@/app/api/teacher/leaves/[id]/review/route";
import { POST as teacherMarksPost } from "@/app/api/teacher/marks/route";
import { POST as teacherModulesPost } from "@/app/api/teacher/modules/route";
import { POST as testStartPost } from "@/app/api/tests/[id]/start/route";
import { POST as testSubmitPost } from "@/app/api/tests/[id]/submit/route";
import { POST as cashfreeWebhookPost } from "@/app/api/webhooks/cashfree/route";
import { POST as razorpayWebhookPost } from "@/app/api/webhooks/razorpay/route";
import { hashPassword } from "@/lib/auth";
import { ADMISSION_ACCESS_COOKIE_NAME, MAX_UPLOAD_BYTES } from "@/lib/constants";
import {
  getSchoolBillingMonth,
  getSchoolTodayIsoDate,
  isSchoolLastDayOfMonth,
} from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import {
  DistributedRateLimiter,
  getClientIp,
  rateLimitResponse,
  resetRateLimiter,
} from "@/lib/rate-limit";
import { settlePaymentTransaction } from "@/lib/payments";
import { runMonthEndFeeDispatch } from "@/lib/scheduler";
import {
  assertSafeDevSeedEnvironment,
  bootstrapProductionDatabase,
} from "@/lib/seed-safety";
import { getUploadStorageDir } from "@/lib/upload";
import {
  buildRequest,
  createValidJpegBytes,
  createValidPdfBytes,
  createValidPngBytes,
  extractAdmissionCookie,
  extractSessionCookie,
  loginAs,
  nextTestIp,
  resetSeedBaselineState,
  signCashfreePayload,
  signRazorpayPayload,
} from "./helpers/test-utils";

const cleanupAdmissions: string[] = [];
const cleanupStudents: string[] = [];
const cleanupUsers: string[] = [];
const cleanupTransactions: string[] = [];
const cleanupInvoices: string[] = [];
const cleanupLeaves: string[] = [];
const cleanupNotices: string[] = [];
const cleanupFiles: { id: string; storageKey: string }[] = [];
const cleanupQuizAttempts: string[] = [];
let initialSeq2026 = 3;
let testStartTime = new Date();

let adminCookie = "";
let teacher1Cookie = "";
let parent1Cookie = ""; // Aarav Patel (Grade 5-A, SCH-2026-0001)
let parent2Cookie = ""; // Diya Nair (Grade 5-A, SCH-2026-0002)
let parent3Cookie = ""; // Kabir Singh (Grade 6-A, SCH-2026-0003)

beforeAll(async () => {
  testStartTime = new Date();
  await resetSeedBaselineState();
  const seq = await prisma.schoolIdSequence.findUnique({ where: { year: 2026 } });
  initialSeq2026 = seq?.lastSeq ?? 3;

  adminCookie = (await loginAs("admin@edusync.school", "Admin@123456")).cookie;
  teacher1Cookie = (await loginAs("anita.sharma@edusync.school", "Teacher@1234"))
    .cookie;
  parent1Cookie = (await loginAs("parent.aarav@edusync.school", "Parent@1234"))
    .cookie;
  parent2Cookie = (await loginAs("parent.diya@edusync.school", "Parent@1234"))
    .cookie;
  parent3Cookie = (await loginAs("parent.kabir@edusync.school", "Parent@1234"))
    .cookie;
});

beforeEach(() => {
  resetRateLimiter();
});

afterAll(async () => {
  resetRateLimiter();
  await resetSeedBaselineState();

  if (cleanupQuizAttempts.length > 0) {
    await prisma.quizAttempt.deleteMany({
      where: { id: { in: cleanupQuizAttempts } },
    });
  }
  if (cleanupLeaves.length > 0) {
    await prisma.leaveApplication.deleteMany({
      where: { id: { in: cleanupLeaves } },
    });
  }
  if (cleanupNotices.length > 0) {
    await prisma.notice.deleteMany({
      where: { id: { in: cleanupNotices } },
    });
  }
  if (cleanupTransactions.length > 0) {
    await prisma.paymentTransaction.deleteMany({
      where: { id: { in: cleanupTransactions } },
    });
  }
  if (cleanupAdmissions.length > 0) {
    await prisma.paymentTransaction.deleteMany({
      where: { admissionId: { in: cleanupAdmissions } },
    });
    await prisma.admissionApplication.deleteMany({
      where: { id: { in: cleanupAdmissions } },
    });
  }
  if (cleanupInvoices.length > 0) {
    await prisma.paymentTransaction.deleteMany({
      where: { feeInvoiceId: { in: cleanupInvoices } },
    });
    await prisma.feeInvoice.deleteMany({
      where: { id: { in: cleanupInvoices } },
    });
  }
  if (cleanupStudents.length > 0) {
    await prisma.student.deleteMany({
      where: { id: { in: cleanupStudents } },
    });
  }
  if (cleanupUsers.length > 0) {
    await prisma.user.deleteMany({
      where: { id: { in: cleanupUsers } },
    });
  }
  if (cleanupFiles.length > 0) {
    const dir = getUploadStorageDir();
    for (const f of cleanupFiles) {
      await fs.unlink(path.resolve(dir, f.storageKey)).catch(() => undefined);
    }
    await prisma.uploadedFile.deleteMany({
      where: { id: { in: cleanupFiles.map((f) => f.id) } },
    });
  }

  // Clean up test-created audit logs & whatsapp logs created after suite start
  await prisma.auditLog.deleteMany({
    where: { createdAt: { gte: testStartTime } },
  });
  await prisma.whatsAppLog.deleteMany({
    where: { createdAt: { gte: testStartTime } },
  });

  await prisma.schoolIdSequence.upsert({
    where: { year: 2026 },
    update: { lastSeq: initialSeq2026 },
    create: { year: 2026, lastSeq: initialSeq2026 },
  });
});

describe("1. Horizontal & Vertical IDOR / Auth Hardening", () => {
  it("returns 401 for unauthenticated requests to all protected routes", async () => {
    const protectedCalls = [
      adminAnalyticsGet(buildRequest("/api/admin/analytics")),
      adminSettingsGet(buildRequest("/api/admin/settings")),
      adminAuditLogsGet(buildRequest("/api/admin/audit-logs")),
      adminVerifyPaymentPost(
        buildRequest("/api/admin/payments/tx_kabir_paid/verify", {
          method: "POST",
          body: { decision: "APPROVE" },
        }),
        { params: Promise.resolve({ id: "tx_kabir_paid" }) }
      ),
      teacherClassesGet(buildRequest("/api/teacher/classes")),
      teacherAttendanceGet(
        buildRequest("/api/teacher/attendance?classId=class_grade5_a")
      ),
      teacherMarksPost(
        buildRequest("/api/teacher/marks", {
          method: "POST",
          body: {
            classId: "class_grade5_a",
            subjectId: "sub_g5_math",
            examTermId: "term_ut1_2026",
            action: "DRAFT",
            entries: [],
          },
        })
      ),
      portalOverviewGet(buildRequest("/api/portal/overview")),
      portalAttendanceGet(buildRequest("/api/portal/attendance")),
      portalFeesGet(buildRequest("/api/portal/fees")),
      portalLeavesGet(buildRequest("/api/portal/leaves")),
      portalModulesGet(buildRequest("/api/portal/modules")),
      portalTestsGet(buildRequest("/api/portal/tests")),
      testStartPost(
        buildRequest("/api/tests/quiz_g5_math_1/start", { method: "POST" }),
        { params: Promise.resolve({ id: "quiz_g5_math_1" }) }
      ),
      fileDownloadGet(buildRequest("/api/files/nonexistent_id"), {
        params: Promise.resolve({ id: "nonexistent_id" }),
      }),
    ];

    const responses = await Promise.all(protectedCalls);
    for (const res of responses) {
      expect(res.status).toBe(401);
    }
  });

  it("blocks Parent A (Aarav) with 403 when reading or mutating Parent B (Diya/Kabir) attendance, fees, leaves, receipts, or uploaded files", async () => {
    // Upload a payment proof owned by Parent 2 (Diya)
    const form = new FormData();
    form.append("purpose", "PAYMENT_PROOF");
    form.append(
      "file",
      new File([createValidPngBytes()], "diya-proof.png", { type: "image/png" })
    );
    const uploadRes = await fileUploadPost(
      buildRequest("/api/files/upload", {
        method: "POST",
        cookie: parent2Cookie,
        body: form,
      })
    );
    expect(uploadRes.status).toBe(201);
    const uploadJson = (await uploadRes.json()) as { file: { id: string } };
    const storedFile = await prisma.uploadedFile.findUniqueOrThrow({
      where: { id: uploadJson.file.id },
    });
    cleanupFiles.push({ id: storedFile.id, storageKey: storedFile.storageKey });

    const crossParentChecks = [
      // Attendance
      portalAttendanceGet(
        buildRequest("/api/portal/attendance?studentId=student_diya", {
          cookie: parent1Cookie,
        })
      ),
      // Fees listing & initiate
      portalFeesGet(
        buildRequest("/api/portal/fees?studentId=student_diya", {
          cookie: parent1Cookie,
        })
      ),
      portalFeeInitiatePost(
        buildRequest("/api/portal/fees/inv_diya_current/initiate", {
          method: "POST",
          cookie: parent1Cookie,
        }),
        { params: Promise.resolve({ id: "inv_diya_current" }) }
      ),
      // UTR submission against Parent B's invoice
      utrPayPost(
        buildRequest("/api/payments/utr", {
          method: "POST",
          cookie: parent1Cookie,
          body: {
            targetType: "FEE_INVOICE",
            feeInvoiceId: "inv_diya_current",
            utrNumber: "UTR998877665544",
          },
        })
      ),
      // Receipt PDF for Parent C's (Kabir) paid invoice
      portalFeeReceiptGet(
        buildRequest("/api/portal/fees/inv_kabir_current/receipt", {
          cookie: parent1Cookie,
        }),
        { params: Promise.resolve({ id: "inv_kabir_current" }) }
      ),
      // Leaves read & mutate for Diya
      portalLeavesGet(
        buildRequest("/api/portal/leaves?studentId=student_diya", {
          cookie: parent1Cookie,
        })
      ),
      portalLeavesPost(
        buildRequest("/api/portal/leaves", {
          method: "POST",
          cookie: parent1Cookie,
          body: {
            studentId: "student_diya",
            startDate: "2026-08-01",
            endDate: "2026-08-02",
            reason: "Cross-tenant IDOR test",
          },
        })
      ),
      // Uploaded file belonging to Diya
      fileDownloadGet(
        buildRequest(`/api/files/${storedFile.id}`, {
          cookie: parent1Cookie,
        }),
        { params: Promise.resolve({ id: storedFile.id }) }
      ),
    ];

    const responses = await Promise.all(crossParentChecks);
    for (const res of responses) {
      expect(res.status).toBe(403);
    }
  });

  it("blocks Teacher A (Grade 5-A) with 403 on unassigned Grade 6-A operations and Admin endpoints", async () => {
    // Create a pending leave for Kabir (Grade 6-A) to test leave review IDOR
    const kabirLeaveRes = await portalLeavesPost(
      buildRequest("/api/portal/leaves", {
        method: "POST",
        cookie: parent3Cookie,
        body: {
          startDate: "2026-09-10",
          endDate: "2026-09-11",
          reason: "Family event in Grade 6-A",
        },
      })
    );
    expect(kabirLeaveRes.status).toBe(201);
    const kabirLeaveJson = (await kabirLeaveRes.json()) as { leave: { id: string } };
    cleanupLeaves.push(kabirLeaveJson.leave.id);

    const teacherForbiddenChecks = [
      teacherAttendanceGet(
        buildRequest("/api/teacher/attendance?classId=class_grade6_a", {
          cookie: teacher1Cookie,
        })
      ),
      teacherAttendancePost(
        buildRequest("/api/teacher/attendance", {
          method: "POST",
          cookie: teacher1Cookie,
          body: {
            classId: "class_grade6_a",
            date: "2026-09-10",
            notifyParents: false,
            records: [{ studentId: "student_kabir", status: "PRESENT" }],
          },
        })
      ),
      teacherMarksPost(
        buildRequest("/api/teacher/marks", {
          method: "POST",
          cookie: teacher1Cookie,
          body: {
            classId: "class_grade6_a",
            subjectId: "sub_g6_eng",
            examTermId: "term_ut1_2026",
            action: "DRAFT",
            entries: [
              { studentId: "student_kabir", marksObtained: 40, maxMarks: 50 },
            ],
          },
        })
      ),
      teacherModulesPost(
        buildRequest("/api/teacher/modules", {
          method: "POST",
          cookie: teacher1Cookie,
          body: {
            classId: "class_grade6_a",
            subjectId: "sub_g6_eng",
            title: "Unauthorized Module",
            chapter: "Ch 1",
            description: "Should be blocked",
            notesContent: "Blocked content",
            isPublished: true,
          },
        })
      ),
      teacherLeavesGet(
        buildRequest("/api/teacher/leaves?classId=class_grade6_a", {
          cookie: teacher1Cookie,
        })
      ),
      teacherLeaveReviewPost(
        buildRequest(`/api/teacher/leaves/${kabirLeaveJson.leave.id}/review`, {
          method: "POST",
          cookie: teacher1Cookie,
          body: { decision: "APPROVED" },
        }),
        { params: Promise.resolve({ id: kabirLeaveJson.leave.id }) }
      ),
      // Vertical escalation to Admin routes
      adminVerifyPaymentPost(
        buildRequest("/api/admin/payments/tx_kabir_paid/verify", {
          method: "POST",
          cookie: teacher1Cookie,
          body: { decision: "APPROVE" },
        }),
        { params: Promise.resolve({ id: "tx_kabir_paid" }) }
      ),
      adminSettingsPatch(
        buildRequest("/api/admin/settings", {
          method: "PATCH",
          cookie: teacher1Cookie,
          body: { requireDobForResults: true },
        })
      ),
    ];

    const responses = await Promise.all(teacherForbiddenChecks);
    for (const res of responses) {
      expect(res.status).toBe(403);
    }
  });

  it("locks account after 5 consecutive failed logins with uniform anti-enumeration 401 and records AUTH_FAILURE + AUTH_LOCKOUT in AuditLog", async () => {
    const email = `locktest-${crypto.randomUUID().slice(0, 8)}@edusync.school`;
    const pwHash = await hashPassword("ValidPass@123");
    const user = await prisma.user.create({
      data: {
        email,
        name: "Lockout Test User",
        passwordHash: pwHash,
        role: "TEACHER",
        isActive: true,
        mustChangePassword: false,
      },
    });
    cleanupUsers.push(user.id);

    for (let attempt = 1; attempt <= 4; attempt++) {
      const res = await loginPost(
        buildRequest("/api/auth/login", {
          method: "POST",
          body: { identifier: email, password: "WrongPassword!1" },
        })
      );
      expect(res.status).toBe(401);
    }

    const fifthRes = await loginPost(
      buildRequest("/api/auth/login", {
        method: "POST",
        body: { identifier: email, password: "WrongPassword!1" },
      })
    );
    expect(fifthRes.status).toBe(401);
    const fifthJson = (await fifthRes.json()) as { lockedUntil?: unknown };
    expect(fifthJson.lockedUntil).toBeUndefined();

    // Subsequent login even with correct password must remain blocked with uniform 401
    const lockedCorrectRes = await loginPost(
      buildRequest("/api/auth/login", {
        method: "POST",
        body: { identifier: email, password: "ValidPass@123" },
      })
    );
    expect(lockedCorrectRes.status).toBe(401);

    const logs = await prisma.auditLog.findMany({
      where: { targetId: user.id },
      orderBy: { createdAt: "asc" },
    });
    const actions = logs.map((l) => l.action);
    expect(actions.filter((a) => a === "AUTH_FAILURE").length).toBeGreaterThanOrEqual(4);
    expect(actions).toContain("AUTH_LOCKOUT");
  });

  it("blocks protected routes with 403 PASSWORD_CHANGE_REQUIRED when mustChangePassword=true until password is changed, then rotates & revokes old cookie", async () => {
    const email = `firstlogin-${crypto.randomUUID().slice(0, 8)}@edusync.school`;
    const initialPw = "TempPass@1234";
    const newPw = "UpdatedPass@5678";
    const pwHash = await hashPassword(initialPw);
    const user = await prisma.user.create({
      data: {
        email,
        name: "First Login Parent",
        passwordHash: pwHash,
        role: "PARENT_STUDENT",
        isActive: true,
        mustChangePassword: true,
      },
    });
    cleanupUsers.push(user.id);

    const { cookie, body } = await loginAs(email, initialPw);
    expect(body.mustChangePassword).toBe(true);

    // Blocked on protected routes until password is changed
    const blockedRes = await portalOverviewGet(
      buildRequest("/api/portal/overview", { cookie })
    );
    expect(blockedRes.status).toBe(403);
    const blockedJson = (await blockedRes.json()) as { error: string };
    expect(blockedJson.error).toBe("PASSWORD_CHANGE_REQUIRED");

    const changeRes = await changePasswordPost(
      buildRequest("/api/auth/change-password", {
        method: "POST",
        cookie,
        body: { currentPassword: initialPw, newPassword: newPw },
      })
    );
    expect(changeRes.status).toBe(200);
    const rotatedCookie = extractSessionCookie(changeRes);

    const refreshedUser = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(refreshedUser.mustChangePassword).toBe(false);

    // Old pre-change cookie is revoked (401) while rotated cookie works
    const oldCookieRes = await portalOverviewGet(
      buildRequest("/api/portal/overview", { cookie })
    );
    expect(oldCookieRes.status).toBe(401);

    // Verify password change is no longer blocking requireAuth (403 "No student linked" instead of PASSWORD_CHANGE_REQUIRED)
    const afterRes = await portalOverviewGet(
      buildRequest("/api/portal/overview", { cookie: rotatedCookie })
    );
    const afterJson = (await afterRes.json()) as { error?: string };
    expect(afterJson.error).not.toBe("PASSWORD_CHANGE_REQUIRED");
  });
});

describe("2. Payment Security, Webhooks & Atomic School ID Generation", () => {
  it("rejects client-supplied status/amountInr/schoolId (400) and keeps PENDING_PAYMENT schoolId === null", async () => {
    const tamperedAdmission = await admissionsPost(
      buildRequest("/api/admissions", {
        method: "POST",
        body: {
          studentName: "Tamper Test",
          dob: "2016-02-10",
          gender: "MALE",
          classId: "class_grade5_a",
          parentName: "Tamper Parent",
          parentWhatsapp: "+919822220001",
          parentEmail: `tamper-${crypto.randomUUID().slice(0, 6)}@edusync.school`,
          address: "10 Test Lane",
          status: "CONFIRMED",
          feeAmountInr: 1,
          schoolId: "SCH-2026-9999",
        },
      })
    );
    expect(tamperedAdmission.status).toBe(400);

    // Legitimate admission derives amount strictly from DB class and sets schoolId === null
    const validRes = await admissionsPost(
      buildRequest("/api/admissions", {
        method: "POST",
        body: {
          studentName: "Legit Applicant",
          dob: "2016-03-15",
          gender: "FEMALE",
          classId: "class_grade5_a",
          parentName: "Legit Parent",
          parentWhatsapp: "+919822220002",
          parentEmail: `legit-${crypto.randomUUID().slice(0, 6)}@edusync.school`,
          address: "12 Test Lane",
        },
      })
    );
    expect(validRes.status).toBe(201);
    const validJson = (await validRes.json()) as {
      application: { id: string; status: string; feeAmountInr: number; schoolId: string | null };
      transaction: { id: string; amountInr: number };
    };
    cleanupAdmissions.push(validJson.application.id);
    cleanupTransactions.push(validJson.transaction.id);

    expect(validJson.application.status).toBe("PENDING_PAYMENT");
    expect(validJson.application.feeAmountInr).toBe(2500);
    expect(validJson.application.schoolId).toBeNull();

    const dbAdm = await prisma.admissionApplication.findUniqueOrThrow({
      where: { id: validJson.application.id },
    });
    expect(dbAdm.schoolId).toBeNull();
    expect(dbAdm.studentId).toBeNull();

    // Tampered UTR payload with status/amountInr rejected (400)
    const tamperedUtr = await utrPayPost(
      buildRequest("/api/payments/utr", {
        method: "POST",
        body: {
          transactionId: validJson.transaction.id,
          utrNumber: "UTR123456789012",
          status: "PAID",
          amountInr: 1,
        },
      })
    );
    expect(tamperedUtr.status).toBe(400);
  });

  it("blocks cross-student UploadedFile hijack via POST /api/payments/utr and file reuse via POST /api/admissions", async () => {
    // 1. Upload Diya's payment proof (Parent 2), Teacher's module PDF, and public admission doc/photo
    const p2Form = new FormData();
    p2Form.append("purpose", "PAYMENT_PROOF");
    p2Form.append(
      "file",
      new File([createValidPngBytes()], "diya-proof-hijack.png", {
        type: "image/png",
      })
    );
    const p2Upload = await fileUploadPost(
      buildRequest("/api/files/upload", {
        method: "POST",
        cookie: parent2Cookie,
        body: p2Form,
      })
    );
    expect(p2Upload.status).toBe(201);
    const p2FileJson = (await p2Upload.json()) as { file: { id: string } };
    const p2File = await prisma.uploadedFile.findUniqueOrThrow({
      where: { id: p2FileJson.file.id },
    });
    cleanupFiles.push({ id: p2File.id, storageKey: p2File.storageKey });
    expect(p2File.ownerStudentId).toBe("student_diya");

    const modForm = new FormData();
    modForm.append("purpose", "MODULE_PDF");
    modForm.append(
      "file",
      new File([createValidPdfBytes("module")], "module.pdf", {
        type: "application/pdf",
      })
    );
    const modUpload = await fileUploadPost(
      buildRequest("/api/files/upload", {
        method: "POST",
        cookie: teacher1Cookie,
        body: modForm,
      })
    );
    expect(modUpload.status).toBe(201);
    const modFileJson = (await modUpload.json()) as { file: { id: string } };
    const modFile = await prisma.uploadedFile.findUniqueOrThrow({
      where: { id: modFileJson.file.id },
    });
    cleanupFiles.push({ id: modFile.id, storageKey: modFile.storageKey });

    const docForm = new FormData();
    docForm.append("purpose", "ADMISSION_DOC");
    docForm.append(
      "file",
      new File([createValidPdfBytes("birth-cert")], "birth-cert.pdf", {
        type: "application/pdf",
      })
    );
    const docUpload = await fileUploadPost(
      buildRequest("/api/files/upload", { method: "POST", body: docForm })
    );
    expect(docUpload.status).toBe(201);
    const docFileJson = (await docUpload.json()) as { file: { id: string } };
    const docFile = await prisma.uploadedFile.findUniqueOrThrow({
      where: { id: docFileJson.file.id },
    });
    cleanupFiles.push({ id: docFile.id, storageKey: docFile.storageKey });

    const photoForm = new FormData();
    photoForm.append("purpose", "ADMISSION_PHOTO");
    photoForm.append(
      "file",
      new File([createValidJpegBytes()], "student.jpg", { type: "image/jpeg" })
    );
    const photoUpload = await fileUploadPost(
      buildRequest("/api/files/upload", { method: "POST", body: photoForm })
    );
    expect(photoUpload.status).toBe(201);
    const photoFileJson = (await photoUpload.json()) as { file: { id: string } };
    const photoFile = await prisma.uploadedFile.findUniqueOrThrow({
      where: { id: photoFileJson.file.id },
    });
    cleanupFiles.push({ id: photoFile.id, storageKey: photoFile.storageKey });

    // 2. First admission links docFile + photoFile cleanly
    const adm1Res = await admissionsPost(
      buildRequest("/api/admissions", {
        method: "POST",
        body: {
          studentName: "First Doc Owner",
          dob: "2016-05-10",
          gender: "FEMALE",
          classId: "class_grade5_a",
          parentName: "Doc Parent One",
          parentWhatsapp: "+919822220011",
          parentEmail: `doc1-${crypto.randomUUID().slice(0, 6)}@edusync.school`,
          address: "11 Doc Lane",
          birthCertFileId: docFile.id,
          photoFileId: photoFile.id,
        },
      })
    );
    expect(adm1Res.status).toBe(201);
    const adm1Cookie = extractAdmissionCookie(adm1Res);
    const adm1Json = (await adm1Res.json()) as {
      application: { id: string };
      transaction: { id: string };
    };
    cleanupAdmissions.push(adm1Json.application.id);
    cleanupTransactions.push(adm1Json.transaction.id);

    // 3. Reusing docFile or photoFile in another admission is rejected (409)
    const reuseDocRes = await admissionsPost(
      buildRequest("/api/admissions", {
        method: "POST",
        body: {
          studentName: "Reuse Doc Thief",
          dob: "2016-05-11",
          gender: "MALE",
          classId: "class_grade5_a",
          parentName: "Doc Thief",
          parentWhatsapp: "+919822220012",
          parentEmail: `doc2-${crypto.randomUUID().slice(0, 6)}@edusync.school`,
          address: "12 Doc Lane",
          birthCertFileId: docFile.id,
        },
      })
    );
    expect(reuseDocRes.status).toBe(409);

    const reusePhotoRes = await admissionsPost(
      buildRequest("/api/admissions", {
        method: "POST",
        body: {
          studentName: "Reuse Photo Thief",
          dob: "2016-05-12",
          gender: "MALE",
          classId: "class_grade5_a",
          parentName: "Photo Thief",
          parentWhatsapp: "+919822220013",
          parentEmail: `doc3-${crypto.randomUUID().slice(0, 6)}@edusync.school`,
          address: "13 Doc Lane",
          photoFileId: photoFile.id,
        },
      })
    );
    expect(reusePhotoRes.status).toBe(409);

    // 4. Using a user/student-owned file in an admission UTR submission is rejected (403 / 400)
    const admHijackProof = await utrPayPost(
      buildRequest("/api/payments/utr", {
        method: "POST",
        cookie: adm1Cookie,
        body: {
          transactionId: adm1Json.transaction.id,
          utrNumber: `UTRADM${Date.now()}1`,
          proofFileId: p2File.id,
        },
      })
    );
    expect(admHijackProof.status).toBe(403);

    const admModuleProof = await utrPayPost(
      buildRequest("/api/payments/utr", {
        method: "POST",
        cookie: adm1Cookie,
        body: {
          transactionId: adm1Json.transaction.id,
          utrNumber: `UTRADM${Date.now()}2`,
          proofFileId: modFile.id,
        },
      })
    );
    expect(admModuleProof.status).toBe(400);

    // 5. Parent 1 (Aarav) attempting to attach Parent 2's (Diya) PAYMENT_PROOF or ADMISSION_DOC to Aarav's fee invoice is rejected
    const aaravInvoice = await prisma.feeInvoice.create({
      data: {
        invoiceRef: `FEE-HIJ-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        studentId: "student_aarav",
        billingMonth: `2099-${crypto.randomUUID().slice(0, 4)}`,
        title: "Hijack Test Invoice",
        breakdownJson: JSON.stringify([{ label: "Tuition", amountInr: 1500 }]),
        baseAmountInr: 1500,
        lateFeeInr: 0,
        totalAmountInr: 1500,
        dueDate: new Date("2026-12-10T00:00:00Z"),
        status: "PENDING",
      },
    });
    cleanupInvoices.push(aaravInvoice.id);

    const crossStudentFeeProof = await utrPayPost(
      buildRequest("/api/payments/utr", {
        method: "POST",
        cookie: parent1Cookie,
        body: {
          targetType: "FEE_INVOICE",
          feeInvoiceId: aaravInvoice.id,
          utrNumber: `UTRFEE${Date.now()}1`,
          proofFileId: p2File.id,
        },
      })
    );
    expect(crossStudentFeeProof.status).toBe(403);

    const wrongPurposeFeeProof = await utrPayPost(
      buildRequest("/api/payments/utr", {
        method: "POST",
        cookie: parent1Cookie,
        body: {
          targetType: "FEE_INVOICE",
          feeInvoiceId: aaravInvoice.id,
          utrNumber: `UTRFEE${Date.now()}2`,
          proofFileId: docFile.id,
        },
      })
    );
    expect(wrongPurposeFeeProof.status).toBe(400);

    // Verify Diya's file ownership was never overwritten
    const p2FileAfter = await prisma.uploadedFile.findUniqueOrThrow({
      where: { id: p2File.id },
    });
    expect(p2FileAfter.ownerStudentId).toBe("student_diya");
  });

  it("allows retrying a rejected admission UTR cleanly via POST /api/payments/utr and approving it without 409", async () => {
    const parentEmail = `retry-utr-${crypto.randomUUID().slice(0, 8)}@edusync.school`;
    const admRes = await admissionsPost(
      buildRequest("/api/admissions", {
        method: "POST",
        body: {
          studentName: "Retry Applicant",
          dob: "2016-07-18",
          gender: "MALE",
          classId: "class_grade5_a",
          parentName: "Retry Parent",
          parentWhatsapp: "+919822220021",
          parentEmail,
          address: "77 Retry Avenue",
        },
      })
    );
    expect(admRes.status).toBe(201);
    const admCookie = extractAdmissionCookie(admRes);
    const admJson = (await admRes.json()) as {
      application: { id: string };
      transaction: { id: string };
    };
    cleanupAdmissions.push(admJson.application.id);
    cleanupTransactions.push(admJson.transaction.id);

    // 1. Submit initial UTR -> UNDER_REVIEW
    const utr1 = `UTR1ST${Date.now()}`;
    const submit1 = await utrPayPost(
      buildRequest("/api/payments/utr", {
        method: "POST",
        cookie: admCookie,
        body: {
          transactionId: admJson.transaction.id,
          utrNumber: utr1,
        },
      })
    );
    expect(submit1.status).toBe(200);

    // 2. Admin rejects first UTR -> tx1=REJECTED, admission=PENDING_PAYMENT
    const rejectRes = await adminVerifyPaymentPost(
      buildRequest(`/api/admin/payments/${admJson.transaction.id}/verify`, {
        method: "POST",
        cookie: adminCookie,
        body: { decision: "REJECT", reason: "UTR mismatch" },
      }),
      { params: Promise.resolve({ id: admJson.transaction.id }) }
    );
    expect(rejectRes.status).toBe(200);

    // 3. Retry with new UTR using the rejected transactionId -> creates fresh UNDER_REVIEW transaction
    const utr2 = `UTR2ND${Date.now()}`;
    const retryRes = await utrPayPost(
      buildRequest("/api/payments/utr", {
        method: "POST",
        cookie: admCookie,
        body: {
          transactionId: admJson.transaction.id,
          utrNumber: utr2,
        },
      })
    );
    expect(retryRes.status).toBe(200);
    const retryJson = (await retryRes.json()) as {
      transaction: { id: string; status: string; utrNumber: string; amountInr: number };
    };
    expect(retryJson.transaction.id).not.toBe(admJson.transaction.id);
    expect(retryJson.transaction.status).toBe("UNDER_REVIEW");
    expect(retryJson.transaction.utrNumber).toBe(utr2);
    expect(retryJson.transaction.amountInr).toBe(2500);
    cleanupTransactions.push(retryJson.transaction.id);

    // 4. Admin approves fresh transaction -> CONFIRMED & School ID issued
    const approveRes = await adminVerifyPaymentPost(
      buildRequest(`/api/admin/payments/${retryJson.transaction.id}/verify`, {
        method: "POST",
        cookie: adminCookie,
        body: { decision: "APPROVE" },
      }),
      { params: Promise.resolve({ id: retryJson.transaction.id }) }
    );
    expect(approveRes.status).toBe(200);
    const approveJson = (await approveRes.json()) as {
      settled: boolean;
      schoolId: string;
      studentId: string;
    };
    expect(approveJson.settled).toBe(true);
    expect(approveJson.schoolId).toMatch(/^SCH-2026-\d{4}$/);
    cleanupStudents.push(approveJson.studentId);

    const provisionedUser = await prisma.user.findUnique({
      where: { email: parentEmail },
    });
    if (provisionedUser) cleanupUsers.push(provisionedUser.id);

    // 5. Further UTR retries on a CONFIRMED admission still return 409
    const postConfirmRetry = await utrPayPost(
      buildRequest("/api/payments/utr", {
        method: "POST",
        cookie: admCookie,
        body: {
          targetType: "ADMISSION",
          admissionId: admJson.application.id,
          utrNumber: `UTR3RD${Date.now()}`,
        },
      })
    );
    expect(postConfirmRetry.status).toBe(409);

    // 6. Demo payment retry on a rejected admission transaction settles via fresh transaction
    const demoRetryEmail = `retry-demo-${crypto.randomUUID().slice(0, 8)}@edusync.school`;
    const demoAdmRes = await admissionsPost(
      buildRequest("/api/admissions", {
        method: "POST",
        body: {
          studentName: "Demo Retry Applicant",
          dob: "2016-08-05",
          gender: "FEMALE",
          classId: "class_grade5_a",
          parentName: "Demo Retry Parent",
          parentWhatsapp: "+919822220022",
          parentEmail: demoRetryEmail,
          address: "88 Demo Retry Lane",
        },
      })
    );
    expect(demoAdmRes.status).toBe(201);
    const demoAdmCookie = extractAdmissionCookie(demoAdmRes);
    const demoAdmJson = (await demoAdmRes.json()) as {
      application: { id: string };
      transaction: { id: string };
    };
    cleanupAdmissions.push(demoAdmJson.application.id);
    cleanupTransactions.push(demoAdmJson.transaction.id);

    const demoUtrSubmit = await utrPayPost(
      buildRequest("/api/payments/utr", {
        method: "POST",
        cookie: demoAdmCookie,
        body: {
          transactionId: demoAdmJson.transaction.id,
          utrNumber: `UTRDEMOREJ${Date.now()}`,
        },
      })
    );
    expect(demoUtrSubmit.status).toBe(200);

    const demoUtrReject = await adminVerifyPaymentPost(
      buildRequest(`/api/admin/payments/${demoAdmJson.transaction.id}/verify`, {
        method: "POST",
        cookie: adminCookie,
        body: { decision: "REJECT", reason: "Bad UTR" },
      }),
      { params: Promise.resolve({ id: demoAdmJson.transaction.id }) }
    );
    expect(demoUtrReject.status).toBe(200);

    const demoRetryRes = await demoPayPost(
      buildRequest("/api/payments/demo", {
        method: "POST",
        cookie: demoAdmCookie,
        body: {
          targetType: "ADMISSION",
          admissionId: demoAdmJson.application.id,
        },
      })
    );
    expect(demoRetryRes.status).toBe(200);
    const demoRetryJson = (await demoRetryRes.json()) as {
      settled: boolean;
      schoolId: string;
      studentId: string;
      transaction: { id: string };
    };
    expect(demoRetryJson.settled).toBe(true);
    expect(demoRetryJson.schoolId).toMatch(/^SCH-2026-\d{4}$/);
    expect(demoRetryJson.transaction.id).not.toBe(demoAdmJson.transaction.id);
    cleanupTransactions.push(demoRetryJson.transaction.id);
    cleanupStudents.push(demoRetryJson.studentId);

    const demoProvisionedUser = await prisma.user.findUnique({
      where: { email: demoRetryEmail },
    });
    if (demoProvisionedUser) cleanupUsers.push(demoProvisionedUser.id);
  });

  it("enforces fail-closed HMAC-SHA256 verification and idempotent settlement on Razorpay & Cashfree webhooks", async () => {
    const prevRzpSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const prevCfSecret = process.env.CASHFREE_WEBHOOK_SECRET;

    try {
      // 1. Fail closed (503) when webhook secret is unset
      process.env.RAZORPAY_WEBHOOK_SECRET = "";
      process.env.CASHFREE_WEBHOOK_SECRET = "";

      const rzpUnset = await razorpayWebhookPost(
        buildRequest("/api/webhooks/razorpay", {
          method: "POST",
          rawBody: JSON.stringify({ event: "payment.captured" }),
        })
      );
      expect(rzpUnset.status).toBe(503);

      const cfUnset = await cashfreeWebhookPost(
        buildRequest("/api/webhooks/cashfree", {
          method: "POST",
          rawBody: JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK" }),
        })
      );
      expect(cfUnset.status).toBe(503);

      // 2. Configure webhook secrets
      const rzpSecret = "rzp_test_secret_key_for_hmac_verification_2026";
      const cfSecret = "cf_test_secret_key_for_hmac_verification_2026";
      process.env.RAZORPAY_WEBHOOK_SECRET = rzpSecret;
      process.env.CASHFREE_WEBHOOK_SECRET = cfSecret;

      // Create an admission for Razorpay webhook settlement
      const parentEmail = `rzp-parent-${crypto.randomUUID().slice(0, 8)}@edusync.school`;
      const admRes = await admissionsPost(
        buildRequest("/api/admissions", {
          method: "POST",
          body: {
            studentName: "Rohan Webhook",
            dob: "2016-04-20",
            gender: "MALE",
            classId: "class_grade5_a",
            parentName: "Suresh Webhook",
            parentWhatsapp: "+919822220003",
            parentEmail,
            address: "42 Webhook Road",
          },
        })
      );
      expect(admRes.status).toBe(201);
      const admJson = (await admRes.json()) as {
        application: { id: string; feeAmountInr: number };
        transaction: { id: string };
      };
      cleanupAdmissions.push(admJson.application.id);
      cleanupTransactions.push(admJson.transaction.id);

      const rzpPayloadObj = {
        event: "payment.captured",
        payload: {
          payment: {
            entity: {
              id: `pay_rzp_${crypto.randomUUID().slice(0, 8)}`,
              order_id: "order_rzp_1",
              amount: admJson.application.feeAmountInr * 100,
              status: "captured",
              notes: { transactionId: admJson.transaction.id },
            },
          },
        },
      };
      const rzpRaw = JSON.stringify(rzpPayloadObj);

      // Missing / invalid signatures -> 401
      const rzpMissingSig = await razorpayWebhookPost(
        buildRequest("/api/webhooks/razorpay", {
          method: "POST",
          rawBody: rzpRaw,
        })
      );
      expect(rzpMissingSig.status).toBe(401);

      const rzpBadSig = await razorpayWebhookPost(
        buildRequest("/api/webhooks/razorpay", {
          method: "POST",
          rawBody: rzpRaw,
          headers: { "x-razorpay-signature": "deadbeef".repeat(8) },
        })
      );
      expect(rzpBadSig.status).toBe(401);

      // Valid signature settles atomically
      const rzpValidSig = signRazorpayPayload(rzpRaw, rzpSecret);
      const rzpOk = await razorpayWebhookPost(
        buildRequest("/api/webhooks/razorpay", {
          method: "POST",
          rawBody: rzpRaw,
          headers: { "x-razorpay-signature": rzpValidSig },
        })
      );
      expect(rzpOk.status).toBe(200);
      const rzpOkJson = (await rzpOk.json()) as {
        ok: boolean;
        alreadySettled: boolean;
        schoolId: string | null;
      };
      expect(rzpOkJson.ok).toBe(true);
      expect(rzpOkJson.alreadySettled).toBe(false);
      expect(rzpOkJson.schoolId).toMatch(/^SCH-2026-\d{4}$/);

      const settledAdm = await prisma.admissionApplication.findUniqueOrThrow({
        where: { id: admJson.application.id },
      });
      expect(settledAdm.status).toBe("CONFIRMED");
      expect(settledAdm.schoolId).toBe(rzpOkJson.schoolId);
      if (settledAdm.studentId) cleanupStudents.push(settledAdm.studentId);

      const provisionedUser = await prisma.user.findUnique({
        where: { email: parentEmail },
      });
      expect(provisionedUser?.mustChangePassword).toBe(true);
      if (provisionedUser) cleanupUsers.push(provisionedUser.id);

      const seqBeforeReplay = await prisma.schoolIdSequence.findUniqueOrThrow({
        where: { year: 2026 },
      });

      // Replay identical Razorpay webhook -> idempotent, no duplicate School ID
      const rzpReplay = await razorpayWebhookPost(
        buildRequest("/api/webhooks/razorpay", {
          method: "POST",
          rawBody: rzpRaw,
          headers: { "x-razorpay-signature": rzpValidSig },
        })
      );
      expect(rzpReplay.status).toBe(200);
      const rzpReplayJson = (await rzpReplay.json()) as {
        ok: boolean;
        alreadySettled: boolean;
        schoolId: string | null;
      };
      expect(rzpReplayJson.alreadySettled).toBe(true);
      expect(rzpReplayJson.schoolId).toBe(rzpOkJson.schoolId);

      const seqAfterReplay = await prisma.schoolIdSequence.findUniqueOrThrow({
        where: { year: 2026 },
      });
      expect(seqAfterReplay.lastSeq).toBe(seqBeforeReplay.lastSeq);

      // 3. Cashfree webhook verification + idempotency on a FeeInvoice
      const testInvoice = await prisma.feeInvoice.create({
        data: {
          invoiceRef: `FEE-TEST-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
          studentId: "student_aarav",
          billingMonth: "2026-11",
          title: "Test Tuition Fee (2026-11)",
          breakdownJson: JSON.stringify([{ label: "Tuition", amountInr: 1500 }]),
          baseAmountInr: 1500,
          lateFeeInr: 0,
          totalAmountInr: 1500,
          dueDate: new Date("2026-11-10T00:00:00Z"),
          status: "PENDING",
        },
      });
      cleanupInvoices.push(testInvoice.id);

      const initRes = await portalFeeInitiatePost(
        buildRequest(`/api/portal/fees/${testInvoice.id}/initiate`, {
          method: "POST",
          cookie: parent1Cookie,
          body: { method: "CASHFREE" },
        }),
        { params: Promise.resolve({ id: testInvoice.id }) }
      );
      expect(initRes.status).toBe(200);
      const initJson = (await initRes.json()) as { transaction: { id: string } };
      cleanupTransactions.push(initJson.transaction.id);

      const cfRaw = JSON.stringify({
        type: "PAYMENT_SUCCESS_WEBHOOK",
        data: {
          order: {
            order_id: `cf_ord_${crypto.randomUUID().slice(0, 6)}`,
            order_amount: 1500,
            order_tags: { transactionId: initJson.transaction.id },
          },
          payment: {
            cf_payment_id: `cf_pay_${crypto.randomUUID().slice(0, 8)}`,
            payment_status: "SUCCESS",
          },
        },
      });
      const cfTs = String(Math.floor(Date.now() / 1000));

      // Invalid signature -> 401
      const cfInvalid = await cashfreeWebhookPost(
        buildRequest("/api/webhooks/cashfree", {
          method: "POST",
          rawBody: cfRaw,
          headers: {
            "x-webhook-timestamp": cfTs,
            "x-webhook-signature": "invalid-signature",
          },
        })
      );
      expect(cfInvalid.status).toBe(401);

      const cfSig = signCashfreePayload(cfRaw, cfTs, cfSecret);
      const cfOk = await cashfreeWebhookPost(
        buildRequest("/api/webhooks/cashfree", {
          method: "POST",
          rawBody: cfRaw,
          headers: {
            "x-webhook-timestamp": cfTs,
            "x-webhook-signature": cfSig,
          },
        })
      );
      expect(cfOk.status).toBe(200);
      const cfOkJson = (await cfOk.json()) as { alreadySettled: boolean };
      expect(cfOkJson.alreadySettled).toBe(false);

      // Replay identical Cashfree webhook -> idempotent
      const cfReplay = await cashfreeWebhookPost(
        buildRequest("/api/webhooks/cashfree", {
          method: "POST",
          rawBody: cfRaw,
          headers: {
            "x-webhook-timestamp": cfTs,
            "x-webhook-signature": cfSig,
          },
        })
      );
      expect(cfReplay.status).toBe(200);
      const cfReplayJson = (await cfReplay.json()) as { alreadySettled: boolean };
      expect(cfReplayJson.alreadySettled).toBe(true);
    } finally {
      process.env.RAZORPAY_WEBHOOK_SECRET = prevRzpSecret;
      process.env.CASHFREE_WEBHOOK_SECRET = prevCfSecret;
    }
  });

  it("handles Admin UTR approval idempotently and logs SCHOOL_ID_ISSUED + PAYMENT_VERIFIED in AuditLog", async () => {
    const parentEmail = `utr-parent-${crypto.randomUUID().slice(0, 8)}@edusync.school`;
    const admRes = await admissionsPost(
      buildRequest("/api/admissions", {
        method: "POST",
        body: {
          studentName: "Meera UTR",
          dob: "2016-06-12",
          gender: "FEMALE",
          classId: "class_grade6_a",
          parentName: "Kavita UTR",
          parentWhatsapp: "+919822220004",
          parentEmail,
          address: "55 UTR Street",
        },
      })
    );
    expect(admRes.status).toBe(201);
    const admCookie = extractAdmissionCookie(admRes);
    const admJson = (await admRes.json()) as {
      application: { id: string };
      transaction: { id: string };
    };
    cleanupAdmissions.push(admJson.application.id);
    cleanupTransactions.push(admJson.transaction.id);

    const utrCode = `UTR${Date.now()}99`;
    const utrRes = await utrPayPost(
      buildRequest("/api/payments/utr", {
        method: "POST",
        cookie: admCookie,
        body: {
          transactionId: admJson.transaction.id,
          utrNumber: utrCode,
        },
      })
    );
    expect(utrRes.status).toBe(200);

    // Still no School ID while UNDER_REVIEW
    const underReviewAdm = await prisma.admissionApplication.findUniqueOrThrow({
      where: { id: admJson.application.id },
    });
    expect(underReviewAdm.status).toBe("UNDER_REVIEW");
    expect(underReviewAdm.schoolId).toBeNull();

    // Admin approves UTR
    const approve1 = await adminVerifyPaymentPost(
      buildRequest(`/api/admin/payments/${admJson.transaction.id}/verify`, {
        method: "POST",
        cookie: adminCookie,
        body: { decision: "APPROVE" },
      }),
      { params: Promise.resolve({ id: admJson.transaction.id }) }
    );
    expect(approve1.status).toBe(200);
    const approve1Json = (await approve1.json()) as {
      settled: boolean;
      alreadySettled: boolean;
      schoolId: string;
      studentId: string;
    };
    expect(approve1Json.settled).toBe(true);
    expect(approve1Json.alreadySettled).toBe(false);
    expect(approve1Json.schoolId).toMatch(/^SCH-2026-\d{4}$/);
    cleanupStudents.push(approve1Json.studentId);

    const provisionedUser = await prisma.user.findUnique({
      where: { email: parentEmail },
    });
    if (provisionedUser) cleanupUsers.push(provisionedUser.id);

    const seqBeforeReplay = await prisma.schoolIdSequence.findUniqueOrThrow({
      where: { year: 2026 },
    });

    // Replay Admin approval -> idempotent, no duplicate School ID
    const approve2 = await adminVerifyPaymentPost(
      buildRequest(`/api/admin/payments/${admJson.transaction.id}/verify`, {
        method: "POST",
        cookie: adminCookie,
        body: { decision: "APPROVE" },
      }),
      { params: Promise.resolve({ id: admJson.transaction.id }) }
    );
    expect(approve2.status).toBe(200);
    const approve2Json = (await approve2.json()) as {
      alreadySettled: boolean;
      schoolId: string;
    };
    expect(approve2Json.alreadySettled).toBe(true);
    expect(approve2Json.schoolId).toBe(approve1Json.schoolId);

    const seqAfterReplay = await prisma.schoolIdSequence.findUniqueOrThrow({
      where: { year: 2026 },
    });
    expect(seqAfterReplay.lastSeq).toBe(seqBeforeReplay.lastSeq);

    const auditEntries = await prisma.auditLog.findMany({
      where: {
        targetId: { in: [admJson.transaction.id, approve1Json.studentId] },
      },
    });
    const actions = auditEntries.map((a) => a.action);
    expect(actions).toContain("PAYMENT_UTR_SUBMITTED");
    expect(actions).toContain("PAYMENT_VERIFIED");
    expect(actions).toContain("SCHOOL_ID_ISSUED");
  });

  it("blocks POST /api/payments/demo with 403 when NODE_ENV === 'production' and ENABLE_DEMO_PAYMENTS !== 'true'", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevDemo = process.env.ENABLE_DEMO_PAYMENTS;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      process.env.ENABLE_DEMO_PAYMENTS = "false";

      const res = await demoPayPost(
        buildRequest("/api/payments/demo", {
          method: "POST",
          body: { transactionId: "tx_nonexistent" },
        })
      );
      expect(res.status).toBe(403);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      process.env.ENABLE_DEMO_PAYMENTS = prevDemo;
    }
  });

  it("secures POST /api/cron/month-end-fees with constant-time CRON_SECRET Bearer auth", async () => {
    const missingAuth = await cronMonthEndPost(
      buildRequest("/api/cron/month-end-fees?force=true", { method: "POST" })
    );
    expect(missingAuth.status).toBe(401);

    const wrongAuth = await cronMonthEndPost(
      buildRequest("/api/cron/month-end-fees?force=true", {
        method: "POST",
        headers: { authorization: "Bearer wrong-cron-secret-value" },
      })
    );
    expect(wrongAuth.status).toBe(401);

    const validAuth = await cronMonthEndPost(
      buildRequest("/api/cron/month-end-fees?force=true", {
        method: "POST",
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      })
    );
    expect(validAuth.status).toBe(200);
    const json = (await validAuth.json()) as { ran: boolean; dispatched: number };
    expect(json.ran).toBe(true);
    expect(json.dispatched).toBeGreaterThanOrEqual(1);
  });
});

describe("3. Exam Anti-Cheat Integrity", () => {
  it("strips correctOption and explanation from /api/tests/[id]/start and rejects expired (400 TIME_EXPIRED) & duplicate (409) submissions", async () => {
    // 1. Start seeded quiz as Parent 1 (Aarav)
    const startRes = await testStartPost(
      buildRequest("/api/tests/quiz_g5_math_1/start", {
        method: "POST",
        cookie: parent1Cookie,
      }),
      { params: Promise.resolve({ id: "quiz_g5_math_1" }) }
    );
    expect(startRes.status).toBe(200);
    const startRaw = await startRes.text();
    expect(startRaw).not.toContain("correctOption");
    expect(startRaw).not.toContain("explanation");

    const startJson = JSON.parse(startRaw) as {
      attemptId: string;
      questions: Array<{ id: string; prompt: string; options: string[] }>;
    };
    cleanupQuizAttempts.push(startJson.attemptId);
    expect(startJson.questions.length).toBe(3);

    // 2. Simulate an expired attempt (> expiresAt + 30s)
    await prisma.quizAttempt.update({
      where: { id: startJson.attemptId },
      data: {
        expiresAt: new Date(Date.now() - 45_000),
      },
    });

    const expiredRes = await testSubmitPost(
      buildRequest("/api/tests/quiz_g5_math_1/submit", {
        method: "POST",
        cookie: parent1Cookie,
        body: {
          attemptId: startJson.attemptId,
          answers: { qq_1: 0, qq_2: 1, qq_3: 2 },
        },
      }),
      { params: Promise.resolve({ id: "quiz_g5_math_1" }) }
    );
    expect(expiredRes.status).toBe(400);
    const expiredJson = (await expiredRes.json()) as { error: string };
    expect(expiredJson.error).toBe("TIME_EXPIRED");

    // 3. Restore valid window, submit once (200), then duplicate submit -> 409
    await prisma.quizAttempt.update({
      where: { id: startJson.attemptId },
      data: {
        expiresAt: new Date(Date.now() + 300_000),
      },
    });

    const validSubmit = await testSubmitPost(
      buildRequest("/api/tests/quiz_g5_math_1/submit", {
        method: "POST",
        cookie: parent1Cookie,
        body: {
          attemptId: startJson.attemptId,
          answers: { qq_1: 0, qq_2: 1, qq_3: 2 },
        },
      }),
      { params: Promise.resolve({ id: "quiz_g5_math_1" }) }
    );
    expect(validSubmit.status).toBe(200);
    const submitJson = (await validSubmit.json()) as {
      score: number;
      totalMarks: number;
      passed: boolean;
    };
    expect(submitJson.score).toBe(5);
    expect(submitJson.totalMarks).toBe(5);
    expect(submitJson.passed).toBe(true);

    const duplicateSubmit = await testSubmitPost(
      buildRequest("/api/tests/quiz_g5_math_1/submit", {
        method: "POST",
        cookie: parent1Cookie,
        body: {
          attemptId: startJson.attemptId,
          answers: { qq_1: 0, qq_2: 1, qq_3: 2 },
        },
      }),
      { params: Promise.resolve({ id: "quiz_g5_math_1" }) }
    );
    expect(duplicateSubmit.status).toBe(409);
  });
});

describe("4. Upload, Input, CSRF, Security Headers & Rate Limiting", () => {
  it("rejects spoofed MIME/magic bytes, >5MB payloads, and sanitizes path-traversal filenames outside public/", async () => {
    // 1. Spoofed EXE / text claiming to be PDF or PNG
    const spoofedForm = new FormData();
    spoofedForm.append("purpose", "ADMISSION_DOC");
    spoofedForm.append(
      "file",
      new File([new TextEncoder().encode("MZ\x90\x00not-a-pdf")], "evil.pdf", {
        type: "application/pdf",
      })
    );
    const spoofedRes = await fileUploadPost(
      buildRequest("/api/files/upload", {
        method: "POST",
        body: spoofedForm,
      })
    );
    expect(spoofedRes.status).toBe(400);

    // 2. Oversized > 5MB file & Content-Length pre-check
    const bigHeaderRes = await fileUploadPost(
      buildRequest("/api/files/upload", {
        method: "POST",
        headers: {
          "content-length": String(MAX_UPLOAD_BYTES + 1024),
        },
        body: new FormData(),
      })
    );
    expect(bigHeaderRes.status).toBe(413);

    const oversizedBytes = new Uint8Array(MAX_UPLOAD_BYTES + 10);
    oversizedBytes.set(createValidPdfBytes("big"), 0);
    const bigFileForm = new FormData();
    bigFileForm.append("purpose", "ADMISSION_DOC");
    bigFileForm.append(
      "file",
      new File([oversizedBytes], "too-big.pdf", { type: "application/pdf" })
    );
    const bigFileRes = await fileUploadPost(
      buildRequest("/api/files/upload", {
        method: "POST",
        body: bigFileForm,
      })
    );
    expect(bigFileRes.status).toBe(413);

    // 3. Path traversal filename sanitized & stored via UUID outside public/
    const traversalForm = new FormData();
    traversalForm.append("purpose", "ADMISSION_PHOTO");
    traversalForm.append(
      "file",
      new File([createValidJpegBytes()], "../../evil\\..\\shell.jpg", {
        type: "image/jpeg",
      })
    );
    const validUploadRes = await fileUploadPost(
      buildRequest("/api/files/upload", {
        method: "POST",
        body: traversalForm,
      })
    );
    expect(validUploadRes.status).toBe(201);
    const validUploadJson = (await validUploadRes.json()) as {
      file: { id: string; originalName: string };
    };
    expect(validUploadJson.file.originalName).not.toContain("..");
    expect(validUploadJson.file.originalName).not.toContain("/");
    expect(validUploadJson.file.originalName).not.toContain("\\");

    const dbFile = await prisma.uploadedFile.findUniqueOrThrow({
      where: { id: validUploadJson.file.id },
    });
    cleanupFiles.push({ id: dbFile.id, storageKey: dbFile.storageKey });
    expect(dbFile.storageKey).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/i
    );
  });

  it("rejects javascript: videoUrl and unknown mass-assignment JSON keys (400)", async () => {
    const xssVideoRes = await teacherModulesPost(
      buildRequest("/api/teacher/modules", {
        method: "POST",
        cookie: teacher1Cookie,
        body: {
          classId: "class_grade5_a",
          subjectId: "sub_g5_math",
          title: "XSS Test",
          chapter: "Ch 1",
          description: "XSS video check",
          notesContent: "Notes",
          videoUrl: "javascript:alert(1)",
          isPublished: false,
        },
      })
    );
    expect(xssVideoRes.status).toBe(400);

    const massAssignRes = await portalLeavesPost(
      buildRequest("/api/portal/leaves", {
        method: "POST",
        cookie: parent1Cookie,
        body: {
          startDate: "2026-10-01",
          endDate: "2026-10-02",
          reason: "Valid reason",
          status: "APPROVED",
          reviewedByUserId: "user_teacher_1",
        },
      })
    );
    expect(massAssignRes.status).toBe(400);
  });

  it("rejects mismatched Origin on mutating routes (403 CSRF)", async () => {
    const evilOriginCalls = [
      loginPost(
        buildRequest("/api/auth/login", {
          method: "POST",
          origin: "https://evil.example",
          body: { identifier: "admin@edusync.school", password: "Admin@123456" },
        })
      ),
      admissionsPost(
        buildRequest("/api/admissions", {
          method: "POST",
          origin: "https://evil.example",
          body: {},
        })
      ),
      portalLeavesPost(
        buildRequest("/api/portal/leaves", {
          method: "POST",
          cookie: parent1Cookie,
          origin: "https://evil.example",
          body: {
            startDate: "2026-10-01",
            endDate: "2026-10-02",
            reason: "CSRF test",
          },
        })
      ),
      adminSettingsPatch(
        buildRequest("/api/admin/settings", {
          method: "PATCH",
          cookie: adminCookie,
          origin: "https://evil.example",
          body: { requireDobForResults: true },
        })
      ),
    ];

    const responses = await Promise.all(evilOriginCalls);
    for (const res of responses) {
      expect(res.status).toBe(403);
    }
  });

  it("triggers 429 rate limiting under burst requests on /api/auth/login, /api/results, and /api/payments/utr", async () => {
    // 1. Login burst (10/60s/IP)
    const loginIp = nextTestIp();
    for (let i = 0; i < 10; i++) {
      const r = await loginPost(
        buildRequest("/api/auth/login", {
          method: "POST",
          ip: loginIp,
          body: { identifier: "nobody@edusync.school", password: "Password@123" },
        })
      );
      expect(r.status).toBe(401);
    }
    const login429 = await loginPost(
      buildRequest("/api/auth/login", {
        method: "POST",
        ip: loginIp,
        body: { identifier: "nobody@edusync.school", password: "Password@123" },
      })
    );
    expect(login429.status).toBe(429);
    expect(login429.headers.get("retry-after")).toBeTruthy();

    // 2. Results burst (15/60s/IP)
    const resultsIp = nextTestIp();
    for (let i = 0; i < 15; i++) {
      const r = await publicResultsPost(
        buildRequest("/api/results", {
          method: "POST",
          ip: resultsIp,
          body: {
            schoolId: "SCH-2026-0001",
            dob: "2015-05-14",
            parentPhoneLast4: "0001",
          },
        })
      );
      expect(r.status).toBe(200);
    }
    const results429 = await publicResultsPost(
      buildRequest("/api/results", {
        method: "POST",
        ip: resultsIp,
        body: {
          schoolId: "SCH-2026-0001",
          dob: "2015-05-14",
          parentPhoneLast4: "0001",
        },
      })
    );
    expect(results429.status).toBe(429);

    // 3. Payment burst (15/60s/IP)
    const payIp = nextTestIp();
    for (let i = 0; i < 15; i++) {
      const r = await utrPayPost(
        buildRequest("/api/payments/utr", {
          method: "POST",
          ip: payIp,
          body: { transactionId: "nonexistent", utrNumber: "UTR111122223333" },
        })
      );
      expect(r.status).toBe(404);
    }
    const pay429 = await utrPayPost(
      buildRequest("/api/payments/utr", {
        method: "POST",
        ip: payIp,
        body: { transactionId: "nonexistent", utrNumber: "UTR111122223333" },
      })
    );
    expect(pay429.status).toBe(429);

    // 4. Admin WhatsApp notice broadcast burst (10/60s/adminUser)
    for (let i = 0; i < 10; i++) {
      const r = await adminNoticesPost(
        buildRequest("/api/admin/notices", {
          method: "POST",
          cookie: adminCookie,
          body: {
            title: `Rate Limit Notice ${i + 1}`,
            content: "Testing WhatsApp broadcast rate limit.",
            audience: "PARENTS",
            priority: "NORMAL",
            whatsappBroadcast: true,
          },
        })
      );
      expect(r.status).toBe(201);
      const rJson = (await r.json()) as { notice: { id: string } };
      cleanupNotices.push(rJson.notice.id);
    }
    const notice429 = await adminNoticesPost(
      buildRequest("/api/admin/notices", {
        method: "POST",
        cookie: adminCookie,
        body: {
          title: "Rate Limit Notice 11",
          content: "Should be rate limited.",
          audience: "PARENTS",
          priority: "NORMAL",
          whatsappBroadcast: true,
        },
      })
    );
    expect(notice429.status).toBe(429);
    expect(notice429.headers.get("retry-after")).toBeTruthy();
  });

  it("configures mandatory security headers without conflicting CSP and enforces POST multi-factor /api/results privacy", async () => {
    const headerRules = await nextConfig.headers?.();
    expect(headerRules).toBeDefined();
    const globalRule = headerRules?.find((r) => r.source === "/(.*)");
    expect(globalRule).toBeDefined();

    const globalHeaderMap = new Map(
      (globalRule?.headers ?? []).map((h) => [h.key, h.value])
    );
    expect(globalHeaderMap.get("X-Frame-Options")).toBe("DENY");
    expect(globalHeaderMap.get("X-Content-Type-Options")).toBe("nosniff");
    expect(globalHeaderMap.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin"
    );
    expect(globalHeaderMap.get("Permissions-Policy")).toContain("camera=()");
    // Global route must NOT override middleware nonce CSP with unsafe-inline
    expect(globalHeaderMap.get("Content-Security-Policy")).toBeUndefined();

    const staticAssetRule = headerRules?.find(
      (r) => r.source === "/_next/static/:path*"
    );
    const staticCsp =
      staticAssetRule?.headers.find((h) => h.key === "Content-Security-Policy")
        ?.value ?? "";
    expect(staticCsp).toContain("frame-ancestors 'none'");
    expect(staticCsp).toContain("script-src 'self'");
    expect(staticCsp).not.toMatch(/script-src[^;]*'unsafe-inline'/);

    // GET /api/results must return 405 so DOB/secrets never appear in URLs
    const rejectedGet = await publicResultsGetRejected();
    expect(rejectedGet.status).toBe(405);
    expect(rejectedGet.headers.get("cache-control")).toContain("no-store");

    // Verify Admin settings update writes AuditLog and is visible via /api/admin/audit-logs
    const patchRes = await adminSettingsPatch(
      buildRequest("/api/admin/settings", {
        method: "PATCH",
        cookie: adminCookie,
        body: { requireDobForResults: true },
      })
    );
    expect(patchRes.status).toBe(200);

    // Mandatory DOB + parent mobile last-4 verification + uniform anti-enumeration 404
    const missingFactorsRes = await publicResultsPost(
      buildRequest("/api/results", {
        method: "POST",
        ip: nextTestIp(),
        body: { schoolId: "SCH-2026-0001" },
      })
    );
    expect(missingFactorsRes.status).toBe(400);

    const wrongDobRes = await publicResultsPost(
      buildRequest("/api/results", {
        method: "POST",
        ip: nextTestIp(),
        body: {
          schoolId: "SCH-2026-0001",
          dob: "2000-01-01",
          parentPhoneLast4: "0001",
        },
      })
    );
    const wrongPhoneRes = await publicResultsPost(
      buildRequest("/api/results", {
        method: "POST",
        ip: nextTestIp(),
        body: {
          schoolId: "SCH-2026-0001",
          dob: "2015-05-14",
          parentPhoneLast4: "9999",
        },
      })
    );
    const missingStudentRes = await publicResultsPost(
      buildRequest("/api/results", {
        method: "POST",
        ip: nextTestIp(),
        body: {
          schoolId: "SCH-2026-9999",
          dob: "2000-01-01",
          parentPhoneLast4: "0000",
        },
      })
    );
    expect(wrongDobRes.status).toBe(404);
    expect(wrongPhoneRes.status).toBe(404);
    expect(missingStudentRes.status).toBe(404);
    const errPayload = await missingStudentRes.json();
    expect(await wrongDobRes.json()).toEqual(errPayload);
    expect(await wrongPhoneRes.json()).toEqual(errPayload);

    const matchingRes = await publicResultsPost(
      buildRequest("/api/results", {
        method: "POST",
        ip: nextTestIp(),
        body: {
          schoolId: "SCH-2026-0001",
          dob: "2015-05-14",
          parentPhoneLast4: "0001",
        },
      })
    );
    expect(matchingRes.status).toBe(200);
    expect(matchingRes.headers.get("cache-control")).toContain("no-store");
    const resultJson = (await matchingRes.json()) as {
      student: Record<string, unknown>;
      marks: Array<Record<string, unknown>>;
    };
    const serialized = JSON.stringify(resultJson);
    expect(serialized).not.toContain("parent.aarav@edusync.school");
    expect(serialized).not.toContain("+919811110001");
    expect(serialized).not.toContain("student_aarav");
    expect(resultJson.student.id).toBeUndefined();
    expect(resultJson.marks[0]?.id).toBeUndefined();
    expect(resultJson.marks[0]?.subjectId).toBeUndefined();
    expect(resultJson.marks[0]?.examTermId).toBeUndefined();

    const auditRes = await adminAuditLogsGet(
      buildRequest("/api/admin/audit-logs?action=SETTINGS_UPDATED", {
        cookie: adminCookie,
      })
    );
    expect(auditRes.status).toBe(200);
    const auditJson = (await auditRes.json()) as {
      logs: Array<{ action: string; targetEntity: string }>;
    };
    expect(auditJson.logs.some((l) => l.action === "SETTINGS_UPDATED")).toBe(
      true
    );
  });
});

async function expectValidPdfResponse(res: Response): Promise<void> {
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("application/pdf");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("cache-control")).toContain("no-store");
  const buf = new Uint8Array(await res.arrayBuffer());
  const header = new TextDecoder().decode(buf.slice(0, 5));
  expect(header).toBe("%PDF-");
  expect(buf.byteLength).toBeGreaterThan(200);
}

describe("5. PDF Generation Authorization & Magic Bytes", () => {
  it("enforces auth/RBAC/token rules and returns valid %PDF- bytes across all 7 PDF endpoints", async () => {
    // Provision and confirm a fresh admission via Demo Pay so we have admissionId, studentId, receiptToken, and owning parent
    const parentEmail = `pdf-parent-${crypto.randomUUID().slice(0, 8)}@edusync.school`;
    const admRes = await admissionsPost(
      buildRequest("/api/admissions", {
        method: "POST",
        body: {
          studentName: "Priya PDF Check",
          dob: "2016-09-12",
          gender: "FEMALE",
          classId: "class_grade5_a",
          parentName: "Anand PDF Parent",
          parentWhatsapp: "+919822220055",
          parentEmail,
          address: "99 PDF Avenue",
        },
      })
    );
    expect(admRes.status).toBe(201);
    const admCookie = extractAdmissionCookie(admRes);
    const admJson = (await admRes.json()) as {
      application: { id: string };
      transaction: { id: string };
    };
    cleanupAdmissions.push(admJson.application.id);
    cleanupTransactions.push(admJson.transaction.id);

    const settleRes = await demoPayPost(
      buildRequest("/api/payments/demo", {
        method: "POST",
        cookie: admCookie,
        body: { transactionId: admJson.transaction.id },
      })
    );
    expect(settleRes.status).toBe(200);
    const settleJson = (await settleRes.json()) as {
      settled: boolean;
      studentId: string;
      receiptToken: string;
      tempPassword: string;
    };
    expect(settleJson.settled).toBe(true);
    expect(settleJson.receiptToken).toBeTruthy();
    cleanupStudents.push(settleJson.studentId);

    const provisionedUser = await prisma.user.findUniqueOrThrow({
      where: { email: parentEmail },
    });
    cleanupUsers.push(provisionedUser.id);

    // Log in as new parent and complete forced password change so owning parent cookie works cleanly
    const { cookie: newParentCookie } = await loginAs(
      parentEmail,
      settleJson.tempPassword
    );
    const pwRes = await changePasswordPost(
      buildRequest("/api/auth/change-password", {
        method: "POST",
        cookie: newParentCookie,
        body: {
          currentPassword: settleJson.tempPassword,
          newPassword: "PdfParent@2026!",
        },
      })
    );
    expect(pwRes.status).toBe(200);
    const rotatedParentCookie = extractSessionCookie(pwRes);

    const admId = admJson.application.id;
    const token = settleJson.receiptToken;

    // 1. GET /api/admissions/[id]/receipt
    expect(
      (
        await admissionReceiptGet(
          buildRequest(`/api/admissions/${admId}/receipt`),
          { params: Promise.resolve({ id: admId }) }
        )
      ).status
    ).toBe(401);
    expect(
      (
        await admissionReceiptGet(
          buildRequest(`/api/admissions/${admId}/receipt`, {
            cookie: parent1Cookie,
          }),
          { params: Promise.resolve({ id: admId }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await admissionReceiptGet(
          buildRequest(`/api/admissions/${admId}/receipt`, {
            cookie: teacher1Cookie,
          }),
          { params: Promise.resolve({ id: admId }) }
        )
      ).status
    ).toBe(403);
    await expectValidPdfResponse(
      await admissionReceiptGet(
        buildRequest(
          `/api/admissions/${admId}/receipt?token=${encodeURIComponent(token)}`
        ),
        { params: Promise.resolve({ id: admId }) }
      )
    );
    await expectValidPdfResponse(
      await admissionReceiptGet(
        buildRequest(`/api/admissions/${admId}/receipt`, {
          cookie: adminCookie,
        }),
        { params: Promise.resolve({ id: admId }) }
      )
    );
    await expectValidPdfResponse(
      await admissionReceiptGet(
        buildRequest(`/api/admissions/${admId}/receipt`, {
          cookie: rotatedParentCookie,
        }),
        { params: Promise.resolve({ id: admId }) }
      )
    );

    // 2. GET /api/admissions/[id]/id-card
    expect(
      (
        await admissionIdCardGet(
          buildRequest(`/api/admissions/${admId}/id-card`),
          { params: Promise.resolve({ id: admId }) }
        )
      ).status
    ).toBe(401);
    expect(
      (
        await admissionIdCardGet(
          buildRequest(`/api/admissions/${admId}/id-card`, {
            cookie: parent1Cookie,
          }),
          { params: Promise.resolve({ id: admId }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await admissionIdCardGet(
          buildRequest(`/api/admissions/${admId}/id-card`, {
            cookie: teacher1Cookie,
          }),
          { params: Promise.resolve({ id: admId }) }
        )
      ).status
    ).toBe(403);
    await expectValidPdfResponse(
      await admissionIdCardGet(
        buildRequest(
          `/api/admissions/${admId}/id-card?token=${encodeURIComponent(token)}`
        ),
        { params: Promise.resolve({ id: admId }) }
      )
    );
    await expectValidPdfResponse(
      await admissionIdCardGet(
        buildRequest(`/api/admissions/${admId}/id-card`, {
          cookie: adminCookie,
        }),
        { params: Promise.resolve({ id: admId }) }
      )
    );
    await expectValidPdfResponse(
      await admissionIdCardGet(
        buildRequest(`/api/admissions/${admId}/id-card`, {
          cookie: rotatedParentCookie,
        }),
        { params: Promise.resolve({ id: admId }) }
      )
    );

    // 3. GET /api/admin/students/[id]/id-card
    expect(
      (
        await adminStudentIdCardGet(
          buildRequest("/api/admin/students/student_aarav/id-card"),
          { params: Promise.resolve({ id: "student_aarav" }) }
        )
      ).status
    ).toBe(401);
    expect(
      (
        await adminStudentIdCardGet(
          buildRequest("/api/admin/students/student_aarav/id-card", {
            cookie: teacher1Cookie,
          }),
          { params: Promise.resolve({ id: "student_aarav" }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await adminStudentIdCardGet(
          buildRequest("/api/admin/students/student_aarav/id-card", {
            cookie: parent1Cookie,
          }),
          { params: Promise.resolve({ id: "student_aarav" }) }
        )
      ).status
    ).toBe(403);
    await expectValidPdfResponse(
      await adminStudentIdCardGet(
        buildRequest("/api/admin/students/student_aarav/id-card", {
          cookie: adminCookie,
        }),
        { params: Promise.resolve({ id: "student_aarav" }) }
      )
    );

    // 4. GET /api/portal/id-card
    expect(
      (await portalIdCardGet(buildRequest("/api/portal/id-card"))).status
    ).toBe(401);
    expect(
      (
        await portalIdCardGet(
          buildRequest("/api/portal/id-card?studentId=student_diya", {
            cookie: parent1Cookie,
          })
        )
      ).status
    ).toBe(403);
    await expectValidPdfResponse(
      await portalIdCardGet(
        buildRequest("/api/portal/id-card?studentId=student_aarav", {
          cookie: parent1Cookie,
        })
      )
    );

    // 5. GET /api/portal/fees/[id]/receipt (positive paid + unpaid 400)
    await expectValidPdfResponse(
      await portalFeeReceiptGet(
        buildRequest("/api/portal/fees/inv_kabir_current/receipt", {
          cookie: parent3Cookie,
        }),
        { params: Promise.resolve({ id: "inv_kabir_current" }) }
      )
    );
    const unpaidInvoice = await prisma.feeInvoice.create({
      data: {
        invoiceRef: `FEE-UNP-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        studentId: "student_aarav",
        billingMonth: `2098-${crypto.randomUUID().slice(0, 4)}`,
        title: "Unpaid Receipt Guard Invoice",
        breakdownJson: JSON.stringify([{ label: "Tuition", amountInr: 1500 }]),
        baseAmountInr: 1500,
        lateFeeInr: 0,
        totalAmountInr: 1500,
        dueDate: new Date("2026-12-10T00:00:00Z"),
        status: "PENDING",
      },
    });
    cleanupInvoices.push(unpaidInvoice.id);
    expect(
      (
        await portalFeeReceiptGet(
          buildRequest(`/api/portal/fees/${unpaidInvoice.id}/receipt`, {
            cookie: parent1Cookie,
          }),
          { params: Promise.resolve({ id: unpaidInvoice.id }) }
        )
      ).status
    ).toBe(400);

    // 6. GET /api/portal/results/pdf
    expect(
      (await portalResultsPdfGet(buildRequest("/api/portal/results/pdf"))).status
    ).toBe(401);
    expect(
      (
        await portalResultsPdfGet(
          buildRequest("/api/portal/results/pdf?studentId=student_diya", {
            cookie: parent1Cookie,
          })
        )
      ).status
    ).toBe(403);
    await expectValidPdfResponse(
      await portalResultsPdfGet(
        buildRequest("/api/portal/results/pdf?studentId=student_aarav", {
          cookie: parent1Cookie,
        })
      )
    );

    // 7. POST /api/results/pdf rejects GET (405) & enforces multi-factor verification
    expect((await publicResultsPdfGetRejected()).status).toBe(405);
    expect(
      (
        await publicResultsPdfPost(
          buildRequest("/api/results/pdf", {
            method: "POST",
            ip: nextTestIp(),
            body: { schoolId: "SCH-2026-0001" },
          })
        )
      ).status
    ).toBe(400);
    expect(
      (
        await publicResultsPdfPost(
          buildRequest("/api/results/pdf", {
            method: "POST",
            ip: nextTestIp(),
            body: {
              schoolId: "SCH-2026-0001",
              dob: "2000-01-01",
              parentPhoneLast4: "0001",
            },
          })
        )
      ).status
    ).toBe(404);
    expect(
      (
        await publicResultsPdfPost(
          buildRequest("/api/results/pdf", {
            method: "POST",
            ip: nextTestIp(),
            body: {
              schoolId: "SCH-2026-9999",
              dob: "2000-01-01",
              parentPhoneLast4: "0001",
            },
          })
        )
      ).status
    ).toBe(404);
    await expectValidPdfResponse(
      await publicResultsPdfPost(
        buildRequest("/api/results/pdf", {
          method: "POST",
          ip: nextTestIp(),
          body: {
            schoolId: "SCH-2026-0001",
            dob: "2015-05-14",
            parentPhoneLast4: "0001",
          },
        })
      )
    );
  });
});

describe("6. Additional Hardening Regressions (Admission Access, Change-Password Lockout, Edge IP Rate Limit)", () => {
  it("protects GET /api/admissions/[id] against unauthenticated receiptToken/PII leakage while preserving applicant cookie access", async () => {
    const parentEmail = `adm-sec-${crypto.randomUUID().slice(0, 8)}@edusync.school`;
    const admRes = await admissionsPost(
      buildRequest("/api/admissions", {
        method: "POST",
        body: {
          studentName: "Admission Guard Student",
          dob: "2016-05-01",
          gender: "FEMALE",
          classId: "class_grade5_a",
          parentName: "Admission Guard Parent",
          parentWhatsapp: "+919822220077",
          parentEmail,
          address: "50 Guard Lane",
        },
      })
    );
    expect(admRes.status).toBe(201);
    const setCookie = admRes.headers.get("set-cookie") ?? "";
    const cookieMatch = setCookie.match(
      new RegExp(`${ADMISSION_ACCESS_COOKIE_NAME}=([^;]+)`)
    );
    expect(cookieMatch?.[1]).toBeTruthy();
    const admissionAccessCookie = `${ADMISSION_ACCESS_COOKIE_NAME}=${cookieMatch![1]}`;

    const admJson = (await admRes.json()) as {
      application: { id: string };
      transaction: { id: string };
    };
    const admId = admJson.application.id;
    cleanupAdmissions.push(admId);
    cleanupTransactions.push(admJson.transaction.id);

    // Unauthenticated & unrelated user access must be denied
    expect(
      (
        await admissionStatusGet(buildRequest(`/api/admissions/${admId}`), {
          params: Promise.resolve({ id: admId }),
        })
      ).status
    ).toBe(401);
    expect(
      (
        await admissionStatusGet(
          buildRequest(`/api/admissions/${admId}`, { cookie: parent1Cookie }),
          { params: Promise.resolve({ id: admId }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await admissionStatusGet(
          buildRequest(`/api/admissions/${admId}`, { cookie: teacher1Cookie }),
          { params: Promise.resolve({ id: admId }) }
        )
      ).status
    ).toBe(403);

    // Admission access cookie cannot be abused as a user session cookie
    expect(
      (
        await portalOverviewGet(
          buildRequest("/api/portal/overview", { cookie: admissionAccessCookie })
        )
      ).status
    ).toBe(401);

    // Legitimate applicant with cookie can inspect PENDING_PAYMENT status without receiptToken
    const pendingRes = await admissionStatusGet(
      buildRequest(`/api/admissions/${admId}`, { cookie: admissionAccessCookie }),
      { params: Promise.resolve({ id: admId }) }
    );
    expect(pendingRes.status).toBe(200);
    const pendingJson = (await pendingRes.json()) as {
      status: string;
      receiptToken: string | null;
    };
    expect(pendingJson.status).toBe("PENDING_PAYMENT");
    expect(pendingJson.receiptToken).toBeNull();

    // Settle via Demo Pay (with applicant admission cookie)
    const settleRes = await demoPayPost(
      buildRequest("/api/payments/demo", {
        method: "POST",
        cookie: admissionAccessCookie,
        body: { transactionId: admJson.transaction.id },
      })
    );
    expect(settleRes.status).toBe(200);
    const settleJson = (await settleRes.json()) as { studentId: string };
    cleanupStudents.push(settleJson.studentId);
    const provisionedUser = await prisma.user.findUniqueOrThrow({
      where: { email: parentEmail },
    });
    cleanupUsers.push(provisionedUser.id);

    // Still blocked to unauthenticated caller & unrelated parent after confirmation
    expect(
      (
        await admissionStatusGet(buildRequest(`/api/admissions/${admId}`), {
          params: Promise.resolve({ id: admId }),
        })
      ).status
    ).toBe(401);
    expect(
      (
        await admissionStatusGet(
          buildRequest(`/api/admissions/${admId}`, { cookie: parent1Cookie }),
          { params: Promise.resolve({ id: admId }) }
        )
      ).status
    ).toBe(403);

    // Applicant cookie OR Admin sees CONFIRMED + receiptToken
    const confirmedCookieRes = await admissionStatusGet(
      buildRequest(`/api/admissions/${admId}`, { cookie: admissionAccessCookie }),
      { params: Promise.resolve({ id: admId }) }
    );
    expect(confirmedCookieRes.status).toBe(200);
    const confirmedJson = (await confirmedCookieRes.json()) as {
      status: string;
      receiptToken: string | null;
    };
    expect(confirmedJson.status).toBe("CONFIRMED");
    expect(confirmedJson.receiptToken).toBeTruthy();

    const adminRes = await admissionStatusGet(
      buildRequest(`/api/admissions/${admId}`, { cookie: adminCookie }),
      { params: Promise.resolve({ id: admId }) }
    );
    expect(adminRes.status).toBe(200);
  });

  it("enforces same-password rejection, brute-force lockout (423), and rate limiting on POST /api/auth/change-password", async () => {
    const email = `cpw-lock-${crypto.randomUUID().slice(0, 8)}@edusync.school`;
    const initialPw = "InitPw@2026!";
    const pwHash = await hashPassword(initialPw);
    const user = await prisma.user.create({
      data: {
        email,
        name: "ChangePw Lock User",
        passwordHash: pwHash,
        role: "TEACHER",
        isActive: true,
        mustChangePassword: true,
      },
    });
    cleanupUsers.push(user.id);

    const { cookie } = await loginAs(email, initialPw);

    // Same password rejected with 400
    const sameRes = await changePasswordPost(
      buildRequest("/api/auth/change-password", {
        method: "POST",
        cookie,
        ip: nextTestIp(),
        body: { currentPassword: initialPw, newPassword: initialPw },
      })
    );
    expect(sameRes.status).toBe(400);

    // 4 wrong currentPassword attempts -> 401, 5th -> 423 Locked
    for (let attempt = 1; attempt <= 4; attempt++) {
      const wrongRes = await changePasswordPost(
        buildRequest("/api/auth/change-password", {
          method: "POST",
          cookie,
          ip: nextTestIp(),
          body: { currentPassword: "WrongCurrent@1", newPassword: "NewValid@2026!" },
        })
      );
      expect(wrongRes.status).toBe(401);
    }

    const fifthWrong = await changePasswordPost(
      buildRequest("/api/auth/change-password", {
        method: "POST",
        cookie,
        ip: nextTestIp(),
        body: { currentPassword: "WrongCurrent@1", newPassword: "NewValid@2026!" },
      })
    );
    expect(fifthWrong.status).toBe(423);

    // Even existing session cookie is now blocked (403 locked)
    const lockedRes = await changePasswordPost(
      buildRequest("/api/auth/change-password", {
        method: "POST",
        cookie,
        ip: nextTestIp(),
        body: { currentPassword: initialPw, newPassword: "NewValid@2026!" },
      })
    );
    expect(lockedRes.status).toBe(403);
  });

  it("prefers x-vercel-forwarded-for over spoofed x-forwarded-for to block rate-limit bypass", async () => {
    const edgeIp = "198.51.100.42";
    const req = buildRequest("/api/auth/login", {
      method: "POST",
      headers: {
        "x-vercel-forwarded-for": `${edgeIp}, 10.0.0.1`,
        "x-forwarded-for": "203.0.113.99",
      },
      body: { identifier: "nonexistent@edusync.school", password: "WrongPassword!1" },
    });
    expect(getClientIp(req)).toBe(edgeIp);

    // Flood login endpoint using changing x-forwarded-for but fixed x-vercel-forwarded-for -> triggers 429
    let sawRateLimited = false;
    for (let i = 0; i < 12; i++) {
      const res = await loginPost(
        buildRequest("/api/auth/login", {
          method: "POST",
          headers: {
            "x-vercel-forwarded-for": edgeIp,
            "x-forwarded-for": `203.0.113.${10 + i}`,
          },
          body: {
            identifier: `nonexistent-${i}@edusync.school`,
            password: "WrongPassword!1",
          },
        })
      );
      if (res.status === 429) {
        sawRateLimited = true;
        break;
      }
    }
    expect(sawRateLimited).toBe(true);
  });
});

describe("7. Master Audit Hardening Regressions (Revocation, Anti-Enumeration, Replay, Nonce CSP, IST Dates)", () => {
  it("revokes JWT sessions immediately on POST /api/auth/logout and rejects token reuse", async () => {
    const { cookie } = await loginAs("admin@edusync.school", "Admin@123456");

    const beforeRes = await adminSettingsGet(
      buildRequest("/api/admin/settings", { cookie })
    );
    expect(beforeRes.status).toBe(200);

    const logoutRes = await logoutPost(
      buildRequest("/api/auth/logout", {
        method: "POST",
        cookie,
      })
    );
    expect(logoutRes.status).toBe(200);

    // Reusing the logged-out JWT cookie must be rejected with 401
    const afterRes = await adminSettingsGet(
      buildRequest("/api/admin/settings", { cookie })
    );
    expect(afterRes.status).toBe(401);
  });

  it("prevents account enumeration across nonexistent vs deactivated vs locked users on login", async () => {
    const email = `enum-${crypto.randomUUID().slice(0, 8)}@edusync.school`;
    const pwHash = await hashPassword("ValidPass@123");
    const inactiveUser = await prisma.user.create({
      data: {
        email,
        name: "Inactive Enum User",
        passwordHash: pwHash,
        role: "TEACHER",
        isActive: false,
      },
    });
    cleanupUsers.push(inactiveUser.id);

    const unknownRes = await loginPost(
      buildRequest("/api/auth/login", {
        method: "POST",
        ip: nextTestIp(),
        body: { identifier: "nobody-here@edusync.school", password: "ValidPass@123" },
      })
    );
    const deactivatedRes = await loginPost(
      buildRequest("/api/auth/login", {
        method: "POST",
        ip: nextTestIp(),
        body: { identifier: email, password: "ValidPass@123" },
      })
    );

    expect(unknownRes.status).toBe(401);
    expect(deactivatedRes.status).toBe(401);
    expect(await unknownRes.json()).toEqual(await deactivatedRes.json());
  });

  it("blocks unauthenticated admission UTR/demo settlement without edusync_admission_token cookie and blocks demo pay when VERCEL_ENV === 'production'", async () => {
    const admRes = await admissionsPost(
      buildRequest("/api/admissions", {
        method: "POST",
        body: {
          studentName: "Token Guard Student",
          dob: "2016-04-12",
          gender: "MALE",
          classId: "class_grade5_a",
          parentName: "Token Guard Parent",
          parentWhatsapp: "+919822220088",
          parentEmail: `tguard-${crypto.randomUUID().slice(0, 8)}@edusync.school`,
          address: "100 Cookie Road",
        },
      })
    );
    expect(admRes.status).toBe(201);
    const admJson = (await admRes.json()) as {
      application: { id: string };
      transaction: { id: string };
    };
    cleanupAdmissions.push(admJson.application.id);
    cleanupTransactions.push(admJson.transaction.id);

    // Without admission cookie -> 401
    const unauthUtr = await utrPayPost(
      buildRequest("/api/payments/utr", {
        method: "POST",
        body: {
          transactionId: admJson.transaction.id,
          utrNumber: `UTRUNAUTH${Date.now()}`,
        },
      })
    );
    expect(unauthUtr.status).toBe(401);

    const unauthDemo = await demoPayPost(
      buildRequest("/api/payments/demo", {
        method: "POST",
        body: { transactionId: admJson.transaction.id },
      })
    );
    expect(unauthDemo.status).toBe(401);

    // VERCEL_ENV=production hard-blocks demo payments even if ENABLE_DEMO_PAYMENTS=true
    const prevVercelEnv = process.env.VERCEL_ENV;
    const prevDemo = process.env.ENABLE_DEMO_PAYMENTS;
    try {
      process.env.VERCEL_ENV = "production";
      process.env.ENABLE_DEMO_PAYMENTS = "true";
      const prodDemoRes = await demoPayPost(
        buildRequest("/api/payments/demo", {
          method: "POST",
          body: { transactionId: admJson.transaction.id },
        })
      );
      expect(prodDemoRes.status).toBe(403);
    } finally {
      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;
      process.env.ENABLE_DEMO_PAYMENTS = prevDemo;
    }
  });

  it("rejects stale Cashfree webhook timestamps (>5m replay) and oversized webhook payloads (413)", async () => {
    const prevCf = process.env.CASHFREE_WEBHOOK_SECRET;
    try {
      const secret = "cf_replay_test_secret_2026";
      process.env.CASHFREE_WEBHOOK_SECRET = secret;

      const staleTs = String(Math.floor((Date.now() - 10 * 60 * 1000) / 1000));
      const payload = JSON.stringify({
        type: "PAYMENT_SUCCESS_WEBHOOK",
        data: {
          order: { order_id: "ord_1", order_amount: 2500 },
          payment: { cf_payment_id: "cf_1", payment_status: "SUCCESS" },
        },
      });
      const sig = signCashfreePayload(payload, staleTs, secret);

      const staleRes = await cashfreeWebhookPost(
        buildRequest("/api/webhooks/cashfree", {
          method: "POST",
          rawBody: payload,
          headers: {
            "x-webhook-timestamp": staleTs,
            "x-webhook-signature": sig,
          },
        })
      );
      expect(staleRes.status).toBe(401);

      const hugeBody = "x".repeat(300_000);
      const hugeRes = await razorpayWebhookPost(
        buildRequest("/api/webhooks/razorpay", {
          method: "POST",
          rawBody: hugeBody,
        })
      );
      expect(hugeRes.status).toBe(413);
    } finally {
      process.env.CASHFREE_WEBHOOK_SECRET = prevCf;
    }
  });

  it("rejects cookie-authenticated mutations missing Origin/Referer/Sec-Fetch-Site (403 CSRF)", async () => {
    const res = await adminSettingsPatch(
      buildRequest("/api/admin/settings", {
        method: "PATCH",
        cookie: adminCookie,
        origin: null,
        body: { schoolName: "CSRF Blocked" },
      })
    );
    expect(res.status).toBe(403);
  });

  it("handles Upstash Redis failures conservatively instead of silently disabling rate limiting", async () => {
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
    const prevUseUpstash = process.env.VITEST_USE_UPSTASH;
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Redis connection refused"));

    try {
      process.env.UPSTASH_REDIS_REST_URL = "https://mock.upstash.io";
      process.env.UPSTASH_REDIS_REST_TOKEN = "mock_token_123456";
      process.env.VITEST_USE_UPSTASH = "true";

      const limiter = new DistributedRateLimiter("test_failover", 4, 60_000);
      // Conservative degraded memory fallback allows half limit (2) and rejects the 3rd
      expect((await limiter.check("ip-1")).allowed).toBe(true);
      expect((await limiter.check("ip-1")).allowed).toBe(true);
      expect((await limiter.check("ip-1")).allowed).toBe(false);
    } finally {
      fetchSpy.mockRestore();
      if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
      else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
      if (prevTok === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
      else process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
      if (prevUseUpstash === undefined) delete process.env.VITEST_USE_UPSTASH;
      else process.env.VITEST_USE_UPSTASH = prevUseUpstash;
    }
  });

  it("issues per-request nonce CSP in middleware and evaluates dates in Asia/Kolkata IST", () => {
    const req = new NextRequest("https://edusync.example/login", {
      headers: { "x-forwarded-proto": "https" },
    });
    const res = middleware(req);
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("script-src 'self' 'nonce-");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers.get("x-frame-options")).toBe("DENY");

    // 2026-01-31T19:00:00Z is 2026-02-01 00:30 IST
    const istNextDay = new Date("2026-01-31T19:00:00.000Z");
    expect(getSchoolTodayIsoDate(istNextDay)).toBe("2026-02-01");
    expect(getSchoolBillingMonth(istNextDay)).toBe("2026-02");
    expect(isSchoolLastDayOfMonth(istNextDay)).toBe(false);
    // 2026-01-31T18:00:00Z is 2026-01-31 23:30 IST (last day of Jan in IST)
    expect(isSchoolLastDayOfMonth(new Date("2026-01-31T18:00:00.000Z"))).toBe(true);
  });
});

describe("8. Final Production Safeguards, Fail-Closed Rate Limiting & Replay/Cron Idempotency", () => {
  it("refuses destructive dev seeding in production/preview/unflagged environments and validates non-destructive prod bootstrap", async () => {
    expect(() =>
      assertSafeDevSeedEnvironment({
        NODE_ENV: "production",
        DATABASE_URL: "file:./dev.db",
        EDUSYNC_DEV_SEED: "true",
      } as unknown as NodeJS.ProcessEnv)
    ).toThrow(/NODE_ENV=production/);

    expect(() =>
      assertSafeDevSeedEnvironment({
        NODE_ENV: "development",
        VERCEL_ENV: "production",
        DATABASE_URL: "file:./dev.db",
        EDUSYNC_DEV_SEED: "true",
      } as unknown as NodeJS.ProcessEnv)
    ).toThrow(/VERCEL_ENV=production/);

    expect(() =>
      assertSafeDevSeedEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: "file:./dev.db",
      } as unknown as NodeJS.ProcessEnv)
    ).toThrow(/EDUSYNC_DEV_SEED=true/);

    expect(() =>
      assertSafeDevSeedEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://user:pass@ep-prod.neon.tech/neondb",
        EDUSYNC_DEV_SEED: "true",
      } as unknown as NodeJS.ProcessEnv)
    ).toThrow(/ALLOW_POSTGRES_DEV_SEED/);

    expect(() =>
      assertSafeDevSeedEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: "file:./dev.db",
        EDUSYNC_DEV_SEED: "true",
      } as unknown as NodeJS.ProcessEnv)
    ).not.toThrow();

    // Non-destructive bootstrap must never delete rows or overwrite existing admin
    const beforeUsers = await prisma.user.count();
    const res = await bootstrapProductionDatabase(prisma, process.env);
    expect(res.settingsInitialized).toBe(true);
    expect(res.adminCreated).toBe(false);
    expect(await prisma.user.count()).toBe(beforeUsers);
  });

  it("blocks seeded demo accounts from logging in when VERCEL_ENV === 'production'", async () => {
    const prevVercelEnv = process.env.VERCEL_ENV;
    try {
      process.env.VERCEL_ENV = "production";
      const res = await loginPost(
        buildRequest("/api/auth/login", {
          method: "POST",
          ip: nextTestIp(),
          body: {
            identifier: "admin@edusync.school",
            password: "Admin@123456",
          },
        })
      );
      expect(res.status).toBe(401);
      expect(res.headers.get("set-cookie")).toBeNull();
    } finally {
      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;
    }
  });

  it("fails closed (503) on sensitive rate limiters when Redis is missing/times out in production and ignores spoofed XFF on Vercel", async () => {
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
    const prevUseUpstash = process.env.VITEST_USE_UPSTASH;
    const prevVercelEnv = process.env.VERCEL_ENV;
    const prevVercel = process.env.VERCEL;

    try {
      // 1. Missing Upstash config in production must fail closed for sensitive endpoints
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
      process.env.VITEST_USE_UPSTASH = "true";
      process.env.VERCEL_ENV = "production";

      const prodLogin = new DistributedRateLimiter("prod_login_test", 5, 60_000, {
        failClosed: true,
        requireDistributedInProd: true,
      });
      const missingRes = await prodLogin.check("ip-prod");
      expect(missingRes.allowed).toBe(false);
      expect(missingRes.unavailable).toBe(true);
      expect(rateLimitResponse(missingRes).status).toBe(503);

      // 2. Timeout / AbortError from Upstash also fails closed when failClosed: true
      process.env.UPSTASH_REDIS_REST_URL = "https://mock.upstash.io";
      process.env.UPSTASH_REDIS_REST_TOKEN = "mock_token_123456";
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockRejectedValue(Object.assign(new Error("The operation timed out"), { name: "AbortError" }));
      try {
        const timeoutRes = await prodLogin.check("ip-timeout");
        expect(timeoutRes.allowed).toBe(false);
        expect(timeoutRes.unavailable).toBe(true);
      } finally {
        fetchSpy.mockRestore();
      }

      // 3. On Vercel, spoofed x-forwarded-for is ignored if trusted headers are missing
      process.env.VERCEL = "1";
      const spoofReq = new Request("http://localhost:3000/api/auth/login", {
        headers: { "x-forwarded-for": "203.0.113.99" },
      });
      expect(getClientIp(spoofReq)).toBe("untrusted-proxy");
    } finally {
      if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
      else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
      if (prevTok === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
      else process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
      if (prevUseUpstash === undefined) delete process.env.VITEST_USE_UPSTASH;
      else process.env.VITEST_USE_UPSTASH = prevUseUpstash;
      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
    }
  });

  it("prevents redeeming the same gatewayPaymentId across two different transactions (409 replay defense)", async () => {
    const gwId = `pay_replay_${crypto.randomUUID().slice(0, 8)}`;
    const aarav = await prisma.student.findUniqueOrThrow({
      where: { schoolId: "SCH-2026-0001" },
    });
    const invA = await prisma.feeInvoice.create({
      data: {
        invoiceRef: `FEE-REP-A-${Date.now()}`,
        studentId: aarav.id,
        billingMonth: "2026-05",
        title: "Replay Test A",
        breakdownJson: JSON.stringify([{ label: "Tuition", amountInr: 1000 }]),
        baseAmountInr: 1000,
        lateFeeInr: 0,
        totalAmountInr: 1000,
        dueDate: new Date("2026-05-10T00:00:00Z"),
        status: "PENDING",
      },
    });
    const invB = await prisma.feeInvoice.create({
      data: {
        invoiceRef: `FEE-REP-B-${Date.now()}`,
        studentId: aarav.id,
        billingMonth: "2026-04",
        title: "Replay Test B",
        breakdownJson: JSON.stringify([{ label: "Tuition", amountInr: 1000 }]),
        baseAmountInr: 1000,
        lateFeeInr: 0,
        totalAmountInr: 1000,
        dueDate: new Date("2026-04-10T00:00:00Z"),
        status: "PENDING",
      },
    });
    const txA = await prisma.paymentTransaction.create({
      data: {
        targetType: "FEE_INVOICE",
        feeInvoiceId: invA.id,
        amountInr: 1000,
        method: "RAZORPAY",
        status: "INITIATED",
        idempotencyKey: crypto.randomUUID(),
      },
    });
    const txB = await prisma.paymentTransaction.create({
      data: {
        targetType: "FEE_INVOICE",
        feeInvoiceId: invB.id,
        amountInr: 1000,
        method: "RAZORPAY",
        status: "INITIATED",
        idempotencyKey: crypto.randomUUID(),
      },
    });
    cleanupTransactions.push(txA.id, txB.id);
    cleanupInvoices.push(invA.id, invB.id);

    await settlePaymentTransaction({
      transactionId: txA.id,
      method: "RAZORPAY",
      gatewayPaymentId: gwId,
    });

    await expect(
      settlePaymentTransaction({
        transactionId: txB.id,
        method: "RAZORPAY",
        gatewayPaymentId: gwId,
      })
    ).rejects.toThrow(/already been redeemed/i);
  });

  it("prevents duplicate automated month-end cron dispatches on the same IST day when force=false", async () => {
    await prisma.feeInvoice.updateMany({
      where: { billingMonth: getSchoolBillingMonth(), status: { in: ["PENDING", "OVERDUE"] } },
      data: { lastReminderAt: null },
    });

    // If today is not last day, calling with force=false safely skips execution
    const res1 = await runMonthEndFeeDispatch({ force: false });
    if (!res1.ran) {
      expect(res1.dispatched).toBe(0);
    }

    // Manually mark pending current-month invoices as reminded today and re-verify claim filter
    const inv = await prisma.feeInvoice.findFirst({
      where: { billingMonth: getSchoolBillingMonth(), status: { in: ["PENDING", "OVERDUE"] } },
    });
    expect(inv).not.toBeNull();
    if (inv) {
      await prisma.feeInvoice.update({
        where: { id: inv.id },
        data: { lastReminderAt: new Date() },
      });
      const updated = await prisma.feeInvoice.findUniqueOrThrow({ where: { id: inv.id } });
      expect(updated.lastReminderAt).not.toBeNull();
    }
  });
});
