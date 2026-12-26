import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as adminStudentsPost } from "../src/app/api/admin/students/route";
import { POST as adminStudentsImportPost } from "../src/app/api/admin/students/import/route";
import {
  GET as adminStudentGet,
  PATCH as adminStudentPatch,
} from "../src/app/api/admin/students/[id]/route";
import { PATCH as adminStudentStatusPatch } from "../src/app/api/admin/students/[id]/status/route";
import { PATCH as adminTeacherPatch } from "../src/app/api/admin/teachers/[id]/route";
import { POST as adminTeacherArchivePost } from "../src/app/api/admin/teachers/[id]/archive/route";
import { POST as portalLeavesPost } from "../src/app/api/portal/leaves/route";
import {
  buildSafeCsv,
  normalizePhoneToE164,
  parseCsvText,
  sanitizeCsvCell,
} from "../src/lib/csv";
import { resetRateLimiter } from "../src/lib/rate-limit";
import { buildRequest, loginAs, resetSeedBaselineState } from "./helpers/test-utils";
import { convexInternal, convexMutation } from "../src/lib/convex-server";

let adminCookie = "";
let teacherCookie = "";
let parentCookie = "";

describe("Student & Teacher Lifecycle Management", () => {
  beforeAll(async () => {
    await resetSeedBaselineState();
    adminCookie = (await loginAs("admin@skolora.school", "Admin@123456")).cookie;
    teacherCookie = (await loginAs("anita.sharma@skolora.school", "Teacher@1234")).cookie;
    parentCookie = (await loginAs("parent.aarav@skolora.school", "Parent@1234")).cookie;
  });

  beforeEach(() => {
    resetRateLimiter();
  });

  afterAll(async () => {
    resetRateLimiter();
    await resetSeedBaselineState();
  });

  it("sanitizes CSV formulas, parses quoted rows, and normalizes 10-digit/E.164 phones", () => {
    expect(sanitizeCsvCell("=CMD|'/C calc'!A0")).toBe('"\'=CMD|\'/C calc\'!A0"');
    expect(sanitizeCsvCell("+919876543210")).toBe('"\'+919876543210"');
    expect(sanitizeCsvCell("Normal Name")).toBe('"Normal Name"');

    const csv = buildSafeCsv(["studentName", "address"], [["Riya, \"A\"", "12 MG Road"]]);
    const parsed = parseCsvText(csv);
    expect(parsed.length).toBe(1);
    expect(parsed[0]!.studentname).toBe('Riya, "A"');

    expect(normalizePhoneToE164("9876543210")).toBe("+919876543210");
    expect(normalizePhoneToE164("+919876543210")).toBe("+919876543210");
    expect(normalizePhoneToE164("12345")).toBeNull();
  });

  it("enforces Admin RBAC and CSRF across lifecycle endpoints", async () => {
    const csrfRes = await adminStudentsPost(
      buildRequest("/api/admin/students", {
        method: "POST",
        cookie: adminCookie,
        origin: "https://evil.example",
        body: {},
      })
    );
    expect(csrfRes.status).toBe(403);

    const teacherRes = await adminStudentsPost(
      buildRequest("/api/admin/students", {
        method: "POST",
        cookie: teacherCookie,
        body: {},
      })
    );
    expect(teacherRes.status).toBe(403);

    const parentEditRes = await adminStudentPatch(
      buildRequest("/api/admin/students/student_aarav", {
        method: "PATCH",
        cookie: parentCookie,
        body: { fullName: "Tampered" },
      }),
      { params: Promise.resolve({ id: "student_aarav" }) }
    );
    expect(parentEditRes.status).toBe(403);
  });

  it("supports legacy enrollment (portal disabled vs enabled), rejects staff email collisions, and links siblings", async () => {
    const ts = Date.now();
    const staffCollision = await adminStudentsPost(
      buildRequest("/api/admin/students", {
        method: "POST",
        cookie: adminCookie,
        body: {
          studentName: "Bad Collision",
          dob: "2015-03-10",
          gender: "MALE",
          classId: "class_grade5_a",
          parentName: "Staff Person",
          parentPhone: "9876500001",
          parentEmail: "anita.sharma@skolora.school",
          enablePortalAccess: false,
        },
      })
    );
    expect(staffCollision.status).toBe(409);

    // 1. Create legacy student with portal disabled -> no credentials returned
    const parentEmail = `legacy.parent.${ts}@example.com`;
    const firstRes = await adminStudentsPost(
      buildRequest("/api/admin/students", {
        method: "POST",
        cookie: adminCookie,
        body: {
          studentName: "Legacy One",
          dob: "2015-01-15",
          gender: "FEMALE",
          classId: "class_grade5_a",
          existingSchoolId: `LEG-${String(ts).slice(-6)}`,
          rollNumber: "14",
          bloodGroup: "B+",
          parentName: "Legacy Parent",
          parentPhone: "9876500011",
          parentEmail,
          enablePortalAccess: false,
        },
      })
    );
    expect(firstRes.status).toBe(201);
    expect(firstRes.headers.get("Cache-Control")).toBe("no-store");
    const firstJson = (await firstRes.json()) as {
      student: { id: string; schoolId: string; status: string };
      oneTimeCredentials: { email: string; tempPassword: string } | null;
    };
    expect(firstJson.student.status).toBe("ACTIVE");
    expect(firstJson.oneTimeCredentials).toBeNull();

    // 2. Link sibling to SAME parent email with enablePortalAccess: true
    const sibRes = await adminStudentsPost(
      buildRequest("/api/admin/students", {
        method: "POST",
        cookie: adminCookie,
        body: {
          studentName: "Legacy Sibling",
          dob: "2017-05-20",
          gender: "MALE",
          classId: "class_grade5_a",
          parentName: "Legacy Parent",
          parentPhone: "9876500011",
          parentEmail,
          enablePortalAccess: true,
        },
      })
    );
    expect(sibRes.status).toBe(201);
    const sibJson = (await sibRes.json()) as {
      student: { id: string; schoolId: string };
      linkedExistingSibling: boolean;
    };
    expect(sibJson.linkedExistingSibling).toBe(true);

    // 3. Edit student profile + transfer class + check GET
    const patchRes = await adminStudentPatch(
      buildRequest(`/api/admin/students/${firstJson.student.id}`, {
        method: "PATCH",
        cookie: adminCookie,
        body: {
          fullName: "Legacy One Updated",
          classId: "class_grade6_a",
          rollNumber: "09",
        },
      }),
      { params: Promise.resolve({ id: firstJson.student.id }) }
    );
    expect(patchRes.status).toBe(200);
    const getRes = await adminStudentGet(
      buildRequest(`/api/admin/students/${firstJson.student.id}`, {
        method: "GET",
        cookie: adminCookie,
      }),
      { params: Promise.resolve({ id: firstJson.student.id }) }
    );
    const getJson = (await getRes.json()) as {
      student: { name: string; rollNumber: string; schoolClass: { id: string } };
      otherActiveSiblingCount: number;
    };
    expect(getJson.student.name).toBe("Legacy One Updated");
    expect(getJson.student.rollNumber).toBe("09");
    expect(getJson.otherActiveSiblingCount).toBe(1);

    // 4. Smart sibling-aware withdrawal: withdraw 1 of 2 siblings -> KEEP parent active
    const w1Res = await adminStudentStatusPatch(
      buildRequest(`/api/admin/students/${firstJson.student.id}/status`, {
        method: "PATCH",
        cookie: adminCookie,
        body: { status: "WITHDRAWN", reason: "Transferred to new city" },
      }),
      { params: Promise.resolve({ id: firstJson.student.id }) }
    );
    expect(w1Res.status).toBe(200);
    const w1Json = (await w1Res.json()) as {
      parentAccountAction: string;
      activeSiblingCount: number;
    };
    expect(w1Json.parentAccountAction).toBe("KEPT_ACTIVE_FOR_SIBLINGS");
    expect(w1Json.activeSiblingCount).toBe(1);

    // 5. Withdraw remaining sibling -> DEACTIVATED_AND_REVOKED
    const w2Res = await adminStudentStatusPatch(
      buildRequest(`/api/admin/students/${sibJson.student.id}/status`, {
        method: "PATCH",
        cookie: adminCookie,
        body: { status: "ALUMNI", reason: "Graduated" },
      }),
      { params: Promise.resolve({ id: sibJson.student.id }) }
    );
    expect(w2Res.status).toBe(200);
    const w2Json = (await w2Res.json()) as { parentAccountAction: string };
    expect(w2Json.parentAccountAction).toBe("DEACTIVATED_AND_REVOKED");
  });

  it("handles CSV dry-run preview (no writes) and commit with sibling parent reuse", async () => {
    const ts = Date.now();
    const sibEmail = `csv.sib.${ts}@example.com`;
    const csvText = buildSafeCsv(
      [
        "studentName",
        "dob",
        "gender",
        "className",
        "parentName",
        "parentPhone",
        "parentEmail",
      ],
      [
        ["CSV Kid A", "2015-02-01", "FEMALE", "Grade 5 - A", "CSV Parent", "9876540001", sibEmail],
        ["CSV Kid B", "2016-06-02", "MALE", "Grade 5 - A", "CSV Parent", "9876540001", sibEmail],
        ["CSV Bad Row", "bad-date", "UNKNOWN", "Nonexistent Class", "Bad Parent", "123", "not-an-email"],
      ]
    );

    const previewRes = await adminStudentsImportPost(
      buildRequest("/api/admin/students/import", {
        method: "POST",
        cookie: adminCookie,
        body: { csvText, mode: "preview", enablePortalAccess: true },
      })
    );
    expect(previewRes.status).toBe(200);
    const previewJson = (await previewRes.json()) as {
      totalRows: number;
      validCount: number;
      errorCount: number;
    };
    expect(previewJson.totalRows).toBe(3);
    expect(previewJson.validCount).toBe(2);
    expect(previewJson.errorCount).toBe(1);

    const commitRes = await adminStudentsImportPost(
      buildRequest("/api/admin/students/import", {
        method: "POST",
        cookie: adminCookie,
        body: { csvText, mode: "commit", enablePortalAccess: true },
      })
    );
    expect(commitRes.status).toBe(200);
    expect(commitRes.headers.get("Cache-Control")).toBe("no-store");
    const commitJson = (await commitRes.json()) as {
      importedCount: number;
      skippedCount: number;
      newlyCreatedCredentials: Array<{ parentEmail: string; tempPassword: string }>;
    };
    expect(commitJson.importedCount).toBe(2);
    expect(commitJson.skippedCount).toBe(1);
    // Only 1 parent account created across both siblings in same CSV
    expect(commitJson.newlyCreatedCredentials.length).toBe(1);
    expect(commitJson.newlyCreatedCredentials[0]!.parentEmail).toBe(sibEmail);
  });

  it("blocks portal leave writes for a withdrawn student and handles teacher edit + archive/reactivate", async () => {
    // Temporarily withdraw Aarav -> verify leave submission blocked (403) -> reactivate
    const wRes = await adminStudentStatusPatch(
      buildRequest("/api/admin/students/student_aarav/status", {
        method: "PATCH",
        cookie: adminCookie,
        body: { status: "WITHDRAWN", reason: "Lifecycle test" },
      }),
      { params: Promise.resolve({ id: "student_aarav" }) }
    );
    expect(wRes.status).toBe(200);

    const leaveRes = await portalLeavesPost(
      buildRequest("/api/portal/leaves", {
        method: "POST",
        cookie: parentCookie,
        body: {
          startDate: "2026-12-28",
          endDate: "2026-12-29",
          reason: "Should be blocked",
        },
      })
    );
    // Either 401 (parent session revoked!) or 403 (withdrawn read-only)
    expect([401, 403]).toContain(leaveRes.status);

    await adminStudentStatusPatch(
      buildRequest("/api/admin/students/student_aarav/status", {
        method: "PATCH",
        cookie: adminCookie,
        body: { status: "ACTIVE" },
      }),
      { params: Promise.resolve({ id: "student_aarav" }) }
    );

    // Teacher profile edit + archive + reactivate
    const editTRes = await adminTeacherPatch(
      buildRequest("/api/admin/teachers/user_teacher_2", {
        method: "PATCH",
        cookie: adminCookie,
        body: {
          qualification: "M.Sc., B.Ed.",
          designation: "Senior Faculty",
        },
      }),
      { params: Promise.resolve({ id: "user_teacher_2" }) }
    );
    expect(editTRes.status).toBe(200);
    const editTJson = (await editTRes.json()) as {
      teacher: { qualification: string; designation: string };
    };
    expect(editTJson.teacher.qualification).toBe("M.Sc., B.Ed.");

    const archRes = await adminTeacherArchivePost(
      buildRequest("/api/admin/teachers/user_teacher_2/archive", {
        method: "POST",
        cookie: adminCookie,
        body: { action: "archive", reason: "Resigned in test" },
      }),
      { params: Promise.resolve({ id: "user_teacher_2" }) }
    );
    expect(archRes.status).toBe(200);
    const archJson = (await archRes.json()) as { teacher: { isActive: boolean } };
    expect(archJson.teacher.isActive).toBe(false);

    const reactRes = await adminTeacherArchivePost(
      buildRequest("/api/admin/teachers/user_teacher_2/archive", {
        method: "POST",
        cookie: adminCookie,
        body: { action: "reactivate" },
      }),
      { params: Promise.resolve({ id: "user_teacher_2" }) }
    );
    expect(reactRes.status).toBe(200);
    const reactJson = (await reactRes.json()) as { teacher: { isActive: boolean } };
    expect(reactJson.teacher.isActive).toBe(true);

    // Restore teacher_2's seeded Grade 6 assignment cleanly
    await convexMutation(convexInternal.dataAdmin.updateAdminTeacher, {
      actorUserId: "user_admin_1",
      teacherId: "user_teacher_2",
      assignments: [
        { classId: "class_grade6_a", subjectId: "sub_g6_eng", isClassTeacher: true },
        { classId: "class_grade6_a", subjectId: "sub_g6_cs", isClassTeacher: false },
      ],
    });
  });
});
