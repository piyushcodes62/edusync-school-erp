import { expect, Page, test } from "@playwright/test";

let e2eIpCounter = 40;

function nextE2eIp(): string {
  e2eIpCounter += 1;
  return `198.51.100.${e2eIpCounter}`;
}

test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({
    "x-forwarded-for": nextE2eIp(),
  });
});

function createValidPdfUpload(name: string, label: string, minBytes = 256) {
  const prefix = `%PDF-1.4\n% ${label}\n`;
  const suffix = "\n%%EOF\n";
  const padLen = Math.max(0, minBytes - prefix.length - suffix.length);
  const content = `${prefix}${"% ".repeat(Math.ceil(padLen / 2)).slice(0, padLen)}${suffix}`;
  return {
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from(content, "utf8"),
  };
}

function createValidPngUpload(name: string) {
  return {
    name,
    mimeType: "image/png",
    buffer: Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      0x49, 0x48, 0x44, 0x52,
    ]),
  };
}

async function expectPdfResponse(page: Page, url: string) {
  const res = await page.request.get(url);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("application/pdf");
  const body = await res.body();
  expect(body.subarray(0, 5).toString("utf8")).toBe("%PDF-");
  expect(body.byteLength).toBeGreaterThan(200);
}

async function loginThroughUi(page: Page, identifier: string, password: string) {
  await page.goto("/login");
  await page.locator("#identifier").fill(identifier);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: /Sign In to Portal/i }).click();
}

async function logoutThroughUi(page: Page) {
  const logoutBtn = page.getByRole("button", { name: /Logout|Sign Out/i }).first();
  if (await logoutBtn.isVisible().catch(() => false)) {
    await logoutBtn.click();
    await page.waitForURL(/\/login/, { timeout: 10_000 });
    return;
  }
  await page.request.post("/api/auth/logout");
  await page.goto("/login");
}

test.describe.serial("Skolora End-to-End Workflows", () => {
  test("1. Public Admission -> PENDING_PAYMENT -> Demo Pay -> School ID generated + WhatsApp Welcome in Admin Outbox", async ({
    page,
  }) => {
    const uniqueEmail = `e2e.parent.${Date.now()}@skolora.school`;

    await page.goto("/admission");
    await expect(
      page.getByRole("heading", { name: /Apply to/i })
    ).toBeVisible();

    await page.locator("#studentName").fill("Ananya E2E Rao");
    await page.locator("#dob").fill("2016-04-18");
    await page.locator("#gender").selectOption("FEMALE");
    await page.locator("#classId").selectOption({ index: 0 });
    await page.locator("#parentName").fill("Suresh E2E Rao");
    await page.locator("#parentWhatsapp").fill("+919876543219");
    await page.locator("#parentEmail").fill(uniqueEmail);
    await page.locator("#address").fill("101 Brigade Road, Bengaluru");

    await page
      .getByRole("button", { name: /Proceed to Fee Checkout/i })
      .click();

    // Verify PENDING_PAYMENT checkout screen with UPI QR and no School ID yet
    await expect(page.getByText("PENDING_PAYMENT")).toBeVisible();
    await expect(page.getByText("Pending Payment")).toBeVisible();
    await expect(
      page.getByAltText(/NPCI UPI Admission Fee QR Code/i)
    ).toBeVisible();

    // Click Dev Demo Pay
    await page
      .getByRole("button", { name: /Pay .* via Dev Demo Pay/i })
      .click();

    await expect(page.getByText("CONFIRMED", { exact: true })).toBeVisible();
    const schoolIdLocator = page.locator("text=/SCH-2026-\\d{4}/").first();
    await expect(schoolIdLocator).toBeVisible();
    const generatedSchoolId = (await schoolIdLocator.innerText()).trim();
    expect(generatedSchoolId).toMatch(/^SCH-2026-\d{4}$/);

    // Verify WhatsApp Welcome message appears in Admin Outbox
    await loginThroughUi(page, "admin@skolora.school", "Admin@123456");
    await page.waitForURL(/\/admin/);

    await page.getByRole("tab", { name: /WhatsApp/i }).click();
    const welcomeCard = page
      .locator("article")
      .filter({ hasText: generatedSchoolId })
      .first();
    await expect(welcomeCard).toBeVisible();
    await expect(welcomeCard).toContainText("admission_confirmed");

    await logoutThroughUi(page);
  });

  test("2. Teacher marks student Absent (WhatsApp alert in Outbox) & publishes marks (/results lookup)", async ({
    page,
  }) => {
    await loginThroughUi(page, "anita.sharma@skolora.school", "Teacher@1234");
    await page.waitForURL(/\/teacher/);

    // Attendance tab is active by default
    await expect(
      page.getByRole("button", { name: /Save & Notify Parents on WhatsApp/i })
    ).toBeVisible();

    // Wait for Diya Nair row to load and mark Absent
    await expect(page.getByText("Diya Nair")).toBeVisible();
    const diyaGroup = page.getByRole("group", {
      name: "Attendance status for Diya Nair",
    });
    await diyaGroup.getByRole("button", { name: "Absent" }).click();

    // Mark Aarav Patel Present so all marked rows are explicit
    const aaravGroup = page.getByRole("group", {
      name: "Attendance status for Aarav Patel",
    });
    await aaravGroup.getByRole("button", { name: "Present" }).click();

    await page
      .getByRole("button", { name: /Save & Notify Parents on WhatsApp/i })
      .click();
    await expect(
      page.getByText(/Saved .* attendance record\(s\)/i)
    ).toBeVisible();

    // Switch to Marks & Results tab and publish marks
    await page.getByRole("button", { name: /Marks & Results/i }).click();
    await expect(page.getByText("Aarav Patel")).toBeVisible();

    const aaravMarksInput = page.getByLabel("Marks obtained for Aarav Patel");
    await aaravMarksInput.fill("49");
    const aaravMaxInput = page.getByLabel("Max marks for Aarav Patel");
    await aaravMaxInput.fill("50");

    await page.getByRole("button", { name: /Publish Results/i }).click();
    await expect(
      page.getByText(/Published .* marksheet entry/i)
    ).toBeVisible();

    await logoutThroughUi(page);

    // Public /results lookup via POST verification (School ID + DOB + Parent Mobile last 4)
    await page.goto("/results");
    await page.locator("#schoolId").fill("SCH-2026-0001");
    await page.locator("#dob").fill("2015-05-14");
    await page.locator("#parentPhoneLast4").fill("0001");
    await page.getByRole("button", { name: /View Result/i }).click();

    await expect(page.getByText("Aarav Patel")).toBeVisible();
    await expect(page.getByText("Mathematics")).toBeVisible();
    await expect(page.getByText(/PASS/i).first()).toBeVisible();

    // Confirm WhatsApp Absent alert is in Admin Outbox
    await loginThroughUi(page, "admin@skolora.school", "Admin@123456");
    await page.waitForURL(/\/admin/);
    await page.getByRole("tab", { name: /WhatsApp/i }).click();
    const absentCard = page
      .locator("article")
      .filter({ hasText: "Diya Nair" })
      .filter({ hasText: "ABSENT" })
      .first();
    await expect(absentCard).toBeVisible();

    await logoutThroughUi(page);
  });

  test("3. Admin triggers Month-End Fee Blast -> UPI QR fee notice in WhatsApp Outbox", async ({
    page,
  }) => {
    await loginThroughUi(page, "admin@skolora.school", "Admin@123456");
    await page.waitForURL(/\/admin/);

    await page.getByRole("tab", { name: /Fees & UPI/i }).click();
    await page
      .getByRole("button", { name: /Trigger Month-End Fee Blast Now/i })
      .click();

    await expect(
      page.getByText(/Month-End Fee Blast complete/i).first()
    ).toBeVisible();

    await page.getByRole("tab", { name: /WhatsApp/i }).click();
    const feeNoticeCard = page
      .locator("article")
      .filter({ hasText: "monthly_fee_upi_notice" })
      .first();
    await expect(feeNoticeCard).toBeVisible();
    await expect(
      feeNoticeCard.locator('img[src^="data:image/png;base64,"]')
    ).toBeVisible();

    await logoutThroughUi(page);
  });

  test("4. Parent opens Module & marks completed, submits Leave (reflected ON_LEAVE in Teacher attendance), and completes timed MCQ Test", async ({
    page,
  }) => {
    await loginThroughUi(page, "parent.aarav@skolora.school", "Parent@1234");
    await page.waitForURL(/\/portal/);

    // 4a. Open /portal/modules and mark a module completed
    await page.goto("/portal/modules");
    await expect(
      page.getByRole("heading", { name: /Learning Modules/i })
    ).toBeVisible();
    await expect(
      page.getByText("Fractions & Equivalent Ratios")
    ).toBeVisible();

    const markCompletedBtn = page
      .getByRole("button", { name: /Mark Completed/i })
      .first();
    if (await markCompletedBtn.isVisible().catch(() => false)) {
      await markCompletedBtn.click();
      await expect(
        page.getByRole("button", { name: /^Completed$/i }).first()
      ).toBeVisible();
    }

    // 4b. Submit Leave Request for a specific future date
    const leaveDate = "2026-12-22";
    await page.goto("/portal");
    await page.getByRole("tab", { name: /Attendance & Leave/i }).click();
    await page.locator("#leave-start").fill(leaveDate);
    await page.locator("#leave-end").fill(leaveDate);
    await page.locator("#leave-reason").fill("Family travel E2E leave test");
    await page
      .getByRole("button", { name: /Submit Leave Application/i })
      .click();

    await expect(
      page.getByText(/Leave application submitted for teacher review/i)
    ).toBeVisible();
    await expect(
      page.getByText("Family travel E2E leave test")
    ).toBeVisible();

    // 4c. Complete timed MCQ Test on /portal/tests
    await page.goto("/portal/tests");
    await expect(
      page.getByRole("heading", { name: /Online Timed Tests/i })
    ).toBeVisible();
    await expect(page.getByText("Fractions Quick Check")).toBeVisible();

    await page
      .getByRole("button", { name: /Start Test|Resume Active Test/i })
      .first()
      .click();

    // Answer all 3 questions using Next Question + Submit Test
    await expect(page.getByText(/Question 1 of 3/i)).toBeVisible();
    await page.locator('input[type="radio"]').first().check();
    await page.getByRole("button", { name: /Next Question/i }).click();

    await expect(page.getByText(/Question 2 of 3/i)).toBeVisible();
    await page.locator('input[type="radio"]').nth(1).check();
    await page.getByRole("button", { name: /Next Question/i }).click();

    await expect(page.getByText(/Question 3 of 3/i)).toBeVisible();
    await page.locator('input[type="radio"]').nth(2).check();
    await page.getByRole("button", { name: /Submit Test/i }).click();

    await expect(page.getByText(/Test Submitted & Graded/i)).toBeVisible();
    await expect(
      page.getByText(/Answer Key & Explanations/i)
    ).toBeVisible();

    await logoutThroughUi(page);

    // 4d. Teacher approves leave and verifies ON_LEAVE pre-fill in Attendance
    await loginThroughUi(page, "anita.sharma@skolora.school", "Teacher@1234");
    await page.waitForURL(/\/teacher/);

    await page.getByRole("button", { name: /Leave Requests/i }).click();
    await expect(
      page.getByText("Family travel E2E leave test")
    ).toBeVisible();
    await page.getByRole("button", { name: /^Approve$/i }).first().click();
    await expect(
      page.getByText(/marked as APPROVED/i)
    ).toBeVisible();

    await page.getByRole("button", { name: /^Attendance$/i }).click();
    await page.locator("#attendance-date").fill(leaveDate);

    // Aarav Patel row should show Approved Leave badge and On Leave button pressed
    await expect(page.getByText(/Approved Leave/i).first()).toBeVisible();
    const aaravAttGroup = page.getByRole("group", {
      name: "Attendance status for Aarav Patel",
    });
    await expect(
      aaravAttGroup.getByRole("button", { name: "On Leave" })
    ).toHaveAttribute("aria-pressed", "true");

    await logoutThroughUi(page);
  });

  test("5. Admin Secondary Console: Class/Subject/Term/Teacher CRUD, Notice Board & WhatsApp Broadcast, Lock/Unlock, DOB Privacy Enforcement & AuditLog Viewer", async ({
    page,
    browser,
  }) => {
    const runId = Date.now();
    const shortCode = String(runId).slice(-5);
    const className = `Grade 7-${runId}`;
    const classDisplay = `${className} - A`;
    const subjectName = `History ${runId}`;
    const subjectCode = `H${shortCode}`;
    const termName = `Final Exam ${runId}`;
    const teacherEmail = `teacher.${runId}@skolora.school`;
    const noticeTitle = `E2E PTM Notice ${runId}`;

    await loginThroughUi(page, "admin@skolora.school", "Admin@123456");
    await page.waitForURL(/\/admin/);

    let dobEnabled = false;
    let rahulLocked = false;

    try {
      // 5a. Academics & Teachers Tab
      await page.getByRole("tab", { name: /Academics/i }).click();

      // Class CRUD
      const classSection = page.locator("section", {
        hasText: "Classes & Fee Structure",
      });
      const classForm = classSection.locator("form");
      await classForm.locator('input[placeholder="e.g. Grade 7"]').fill(className);
      await classForm.locator('input[placeholder="A"]').fill("A");
      await classForm.locator('input[type="number"]').nth(0).fill("3200");
      await classForm.locator('input[type="number"]').nth(1).fill("1900");
      await classForm.locator('input[type="text"]').nth(2).fill("2026");
      await classForm.getByRole("button", { name: /^Add$/i }).click();

      const classRow = classSection
        .locator("tbody tr")
        .filter({ hasText: classDisplay })
        .first();
      await expect(classRow).toBeVisible();

      await classRow.getByRole("button", { name: /Edit Fees/i }).click();
      await classRow.locator('input[type="number"]').nth(0).fill("3400");
      await classRow.locator('input[type="number"]').nth(1).fill("2100");
      await classRow.getByRole("button", { name: /^Save$/i }).click();
      await expect(classRow).toContainText("3,400");

      // Subject CRUD
      const subjectSection = page.locator("section", {
        hasText: "Subjects",
      }).filter({ has: page.getByLabel("Subject class") });
      await subjectSection
        .getByLabel("Subject class")
        .selectOption({ label: classDisplay });
      await subjectSection
        .locator('input[placeholder="Subject name"]')
        .fill(subjectName);
      await subjectSection
        .locator('input[placeholder="Code (e.g. HIST)"]')
        .fill(subjectCode);
      await subjectSection.getByRole("button", { name: /^Add$/i }).click();
      await expect(subjectSection).toContainText(subjectName);
      await expect(subjectSection).toContainText(subjectCode);

      // ExamTerm CRUD
      const termSection = page.locator("section", {
        hasText: "Exam Terms",
      }).filter({ has: page.getByRole("button", { name: /Create Term/i }) });
      await termSection
        .locator('input[placeholder="e.g. Final Exam 2026"]')
        .fill(termName);
      await termSection.getByRole("button", { name: /Create Term/i }).click();
      const termRow = termSection
        .locator("div.flex.items-center.justify-between")
        .filter({ hasText: termName })
        .first();
      await expect(termRow).toBeVisible();
      await expect(termRow).toContainText("ACTIVE");

      // Teacher CRUD
      const teacherSection = page.locator("section", {
        hasText: "Teachers & Class-Subject Assignments",
      });
      const teacherForm = teacherSection.locator("form");
      await teacherForm
        .locator('input[placeholder="Full Name"]')
        .fill(`Vikram Teacher ${runId}`);
      await teacherForm
        .locator('input[placeholder="Email (teacher@skolora.school)"]')
        .fill(teacherEmail);
      await teacherForm
        .locator('input[placeholder="WhatsApp (+9198...)"]')
        .fill("+919800009911");
      await teacherForm
        .locator('input[placeholder="Temp password (optional auto)"]')
        .fill("TempTeach@123");
      await teacherForm
        .getByLabel("New teacher class")
        .selectOption({ label: classDisplay });
      await teacherForm
        .getByLabel("New teacher subject")
        .selectOption({ label: `${subjectName} (${subjectCode})` });
      await teacherForm.locator('input[type="checkbox"]').check();
      await teacherForm.getByRole("button", { name: /\+ Add Pair/i }).click();
      await teacherForm.getByRole("button", { name: /Create Teacher/i }).click();

      const teacherRow = teacherSection
        .locator("div.divide-y > div")
        .filter({ hasText: teacherEmail })
        .first();
      await expect(teacherRow).toBeVisible();
      await expect(teacherRow).toContainText(classDisplay);

      await teacherRow.getByRole("button", { name: /Assign Classes/i }).click();
      await teacherRow.getByRole("button", { name: /Save Assignments/i }).click();
      await expect(
        page.getByText(/Teacher assignments updated/i)
      ).toBeVisible();

      await teacherRow.getByRole("button", { name: /^Deactivate$/i }).click();
      await expect(teacherRow).toContainText("INACTIVE");
      await teacherRow.getByRole("button", { name: /^Activate$/i }).click();
      await expect(teacherRow).toContainText("ACTIVE");

      // 5b. Notice Board & WhatsApp Broadcast
      await page.getByRole("tab", { name: /Notice/i }).click();
      const publishSection = page.locator("section", {
        hasText: "Publish Notice & Broadcast",
      });
      const noticeForm = publishSection.locator("form");
      await noticeForm
        .locator('input[placeholder*="Parent-Teacher"]')
        .fill(noticeTitle);
      await noticeForm.locator("select").nth(0).selectOption("PARENTS");
      await noticeForm.locator("select").nth(1).selectOption("HIGH");
      await noticeForm
        .locator("textarea")
        .fill("Mandatory parent orientation on Friday at 10 AM.");
      await noticeForm.locator('input[type="checkbox"]').check();
      await noticeForm
        .getByRole("button", { name: /Publish Announcement/i })
        .click();

      const boardSection = page.locator("section", {
        hasText: "School Notice Board",
      });
      const noticeArticle = boardSection
        .locator("article")
        .filter({ hasText: noticeTitle })
        .first();
      await expect(noticeArticle).toBeVisible();
      await expect(noticeArticle).toContainText("HIGH PRIORITY");
      await expect(noticeArticle).toContainText("WhatsApp Sent");

      await page.getByRole("tab", { name: /WhatsApp/i }).click();
      const broadcastCard = page
        .locator("article")
        .filter({ hasText: noticeTitle })
        .filter({ hasText: "school_announcement" })
        .first();
      await expect(broadcastCard).toBeVisible();

      // 5c. Security & Audit Console
      await page.getByRole("tab", { name: /Security/i }).click();
      const lockSection = page.locator("section", {
        hasText: "User Account Lock & Security Controls",
      });
      const rahulRow = lockSection
        .locator("tbody tr")
        .filter({ hasText: "rahul.verma@skolora.school" })
        .first();
      await expect(rahulRow).toBeVisible();

      // Lock user -> verify login fails -> unlock user
      await rahulRow.getByRole("button", { name: /^Lock$/i }).click();
      rahulLocked = true;
      await expect(rahulRow).toContainText(/LOCKED until/i);

      const lockedContext = await browser.newContext();
      try {
        const lockedPage = await lockedContext.newPage();
        await lockedPage.setExtraHTTPHeaders({
          "x-forwarded-for": nextE2eIp(),
        });
        await loginThroughUi(
          lockedPage,
          "rahul.verma@skolora.school",
          "Teacher@1234"
        );
        await expect(
          lockedPage.getByText(/Invalid email\/School ID or password/i).first()
        ).toBeVisible();
      } finally {
        await lockedContext.close();
      }

      await rahulRow.getByRole("button", { name: /^Unlock$/i }).click();
      rahulLocked = false;
      await expect(rahulRow).toContainText("UNLOCKED");

      // Public /results lookup enforces POST multi-factor verification (no DOB in URLs)
      await page.goto("/results");
      await expect(page.locator("#dob")).toHaveAttribute("required", "");
      await expect(page.locator("#parentPhoneLast4")).toHaveAttribute("required", "");
      const rejectedGetRes = await page.request.get(
        "/api/results?schoolId=SCH-2026-0001"
      );
      expect(rejectedGetRes.status()).toBe(405);

      await page.locator("#schoolId").fill("SCH-2026-0001");
      await page.locator("#dob").fill("2000-01-01");
      await page.locator("#parentPhoneLast4").fill("0001");
      await page.getByRole("button", { name: /View Result/i }).click();
      await expect(
        page.getByText(/No published results found matching/i)
      ).toBeVisible();

      await page.locator("#dob").fill("2015-05-14");
      await page.locator("#parentPhoneLast4").fill("0001");
      await page.getByRole("button", { name: /View Result/i }).click();
      await expect(page.getByText("Aarav Patel")).toBeVisible();

      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page
          .getByRole("button", { name: /Download Printable Marksheet PDF/i })
          .click(),
      ]);
      expect(download.suggestedFilename()).toContain("SCH-2026-0001");

      const pdfRes = await page.request.post("/api/results/pdf", {
        headers: { origin: "http://localhost:3000" },
        data: {
          schoolId: "SCH-2026-0001",
          dob: "2015-05-14",
          parentPhoneLast4: "0001",
        },
      });
      expect(pdfRes.status()).toBe(200);
      expect(pdfRes.headers()["content-type"]).toContain("application/pdf");
      const pdfBuf = await pdfRes.body();
      expect(pdfBuf.subarray(0, 5).toString("utf8")).toBe("%PDF-");
      expect(pdfBuf.byteLength).toBeGreaterThan(200);

      // Verify Admin settings toggle & AuditLog filter
      await page.goto("/admin");
      await page.getByRole("tab", { name: /Security/i }).click();
      const dobSwitch = page.getByRole("switch");
      await dobSwitch.click();
      dobEnabled = true;

      const auditSection = page.locator("section", {
        hasText: "Immutable Security & Payment Audit Trail",
      });
      await auditSection
        .getByLabel("Filter audit logs by action")
        .selectOption("SETTINGS_UPDATED");
      await expect(auditSection.locator("tbody tr").first()).toContainText(
        "SETTINGS_UPDATED"
      );

      await auditSection
        .getByLabel("Filter audit logs by action")
        .selectOption("USER_LOCK_UPDATED");
      await expect(auditSection.locator("tbody tr").first()).toContainText(
        "USER_LOCK_UPDATED"
      );
    } finally {
      if (dobEnabled) {
        await page.request
          .patch("/api/admin/settings", {
            data: { requireDobForResults: true },
          })
          .catch(() => undefined);
      }
      if (rahulLocked) {
        await page.request
          .post("/api/admin/users/user_teacher_2/lock", {
            data: { locked: false },
          })
          .catch(() => undefined);
      }
      await logoutThroughUi(page);
    }
  });

  test("6. Admission UTR Rejection -> Re-submission -> Approval + Document Preview + Receipt/ID PDFs + Forced /change-password Flow", async ({
    page,
    browser,
  }) => {
    const runId = Date.now();
    const shortId = String(runId).slice(-8);
    const uniqueEmail = `e2e.utr.${runId}@skolora.school`;
    const firstUtr = `UTRREJ${shortId}`;
    const secondUtr = `UTROK${shortId}`;

    const publicContext = await browser.newContext();
    const publicPage = await publicContext.newPage();
    await publicPage.setExtraHTTPHeaders({
      "x-forwarded-for": nextE2eIp(),
    });

    try {
      // 6a. Public /admission: upload Birth Cert + Student Photo & submit initial UTR
      await publicPage.goto("/admission");
      await publicPage
        .locator("#birthCertUpload")
        .setInputFiles(createValidPdfUpload("birth-cert.pdf", "Birth Cert"));
      await expect(
        publicPage.getByText(/Uploaded: birth-cert\.pdf/i)
      ).toBeVisible();

      await publicPage
        .locator("#photoUpload")
        .setInputFiles(createValidPngUpload("student-photo.png"));
      await expect(
        publicPage.getByText(/Uploaded: student-photo\.png/i)
      ).toBeVisible();

      await publicPage.locator("#studentName").fill("Riya UTR E2E");
      await publicPage.locator("#dob").fill("2016-06-20");
      await publicPage.locator("#gender").selectOption("FEMALE");
      await publicPage.locator("#classId").selectOption("class_grade5_a");
      await publicPage.locator("#parentName").fill("Meenakshi UTR Parent");
      await publicPage.locator("#parentWhatsapp").fill("+919876543288");
      await publicPage.locator("#parentEmail").fill(uniqueEmail);
      await publicPage.locator("#address").fill("44 Residency Road, Bengaluru");
      await publicPage
        .getByRole("button", { name: /Proceed to Fee Checkout/i })
        .click();

      await expect(publicPage.getByText("PENDING_PAYMENT")).toBeVisible();
      const appId = new URL(publicPage.url()).searchParams.get("id");
      expect(appId).toBeTruthy();

      await publicPage.locator("#utrNumber").fill(firstUtr);
      await publicPage
        .getByRole("button", { name: /Submit UTR for Admin Verification/i })
        .click();
      await expect(publicPage.getByText("UNDER_REVIEW")).toBeVisible();

      // 6b. Admin inspects uploaded documents & rejects initial UTR
      await loginThroughUi(page, "admin@skolora.school", "Admin@123456");
      await page.waitForURL(/\/admin/);
      await page.getByRole("tab", { name: /Admissions/i }).click();

      const appRow = page
        .locator("tbody tr")
        .filter({ hasText: uniqueEmail })
        .first();
      await expect(appRow).toBeVisible();

      const birthCertHref = await appRow
        .getByRole("link", { name: /Birth Cert/i })
        .getAttribute("href");
      expect(birthCertHref).toMatch(/^\/api\/files\//);
      await expectPdfResponse(page, birthCertHref!);

      const photoHref = await appRow
        .getByRole("link", { name: /Student Photo/i })
        .getAttribute("href");
      expect(photoHref).toMatch(/^\/api\/files\//);
      const photoRes = await page.request.get(photoHref!);
      expect(photoRes.status()).toBe(200);

      await appRow.getByRole("button", { name: /Reject UTR/i }).click();
      await appRow
        .locator('input[placeholder*="UTR mismatch"]')
        .fill("UTR mismatch E2E");
      await appRow.getByRole("button", { name: /Confirm Reject/i }).click();
      await expect(appRow).toContainText("PENDING_PAYMENT");

      // 6c. Public applicant reloads /admission?id=... -> sees rejection -> submits corrected UTR
      await publicPage.goto(`/admission?id=${encodeURIComponent(appId!)}`);
      await expect(publicPage.getByText("UTR mismatch E2E")).toBeVisible();
      await publicPage.locator("#utrNumber").fill(secondUtr);
      await publicPage
        .getByRole("button", { name: /Submit UTR for Admin Verification/i })
        .click();
      await expect(publicPage.getByText("UNDER_REVIEW")).toBeVisible();

      // 6d. Admin refreshes & approves UTR -> verifies Receipt PDF, ID Card PDF & Directory Reprint PDF
      await page
        .locator("section", {
          hasText: "Admission Applications & UTR Verification",
        })
        .getByRole("button", { name: /Refresh/i })
        .click();

      const updatedRow = page
        .locator("tbody tr")
        .filter({ hasText: uniqueEmail })
        .first();
      await expect(updatedRow).toContainText(secondUtr);
      await updatedRow.getByRole("button", { name: /Approve UTR/i }).click();

      const issuedBanner = page
        .locator("div.rounded-2xl.border.border-emerald-200")
        .filter({ hasText: /School ID Issued:/i })
        .first();
      await expect(issuedBanner).toBeVisible();

      const tempPassword = (
        await issuedBanner.locator("code").innerText()
      ).trim();
      expect(tempPassword.length).toBeGreaterThanOrEqual(8);

      const receiptHref = await issuedBanner
        .getByRole("link", { name: /Download Admission Receipt PDF/i })
        .getAttribute("href");
      expect(receiptHref).toContain("/api/admissions/");
      await expectPdfResponse(page, receiptHref!);

      const idCardHref = await issuedBanner
        .getByRole("link", { name: /Print Digital ID Card PDF/i })
        .getAttribute("href");
      expect(idCardHref).toContain("/api/admissions/");
      await expectPdfResponse(page, idCardHref!);

      const directorySection = page.locator("section", {
        hasText: "Students Directory & Digital ID Cards",
      });
      const studentDirRow = directorySection
        .locator("tbody tr")
        .filter({ hasText: "Riya UTR E2E" })
        .first();
      await expect(studentDirRow).toBeVisible();
      const dirIdCardHref = await studentDirRow
        .getByRole("link", { name: /Download \/ Reprint ID Card/i })
        .getAttribute("href");
      expect(dirIdCardHref).toContain("/api/admin/students/");
      await expectPdfResponse(page, dirIdCardHref!);

      await logoutThroughUi(page);

      // 6e. New parent logs in with temporary password -> forced /change-password -> /portal
      await loginThroughUi(publicPage, uniqueEmail, tempPassword);
      await publicPage.waitForURL(/\/change-password/);
      await expect(
        publicPage.getByText(/Temporary Password Detected/i)
      ).toBeVisible();

      // Verify /portal redirects back to /change-password while mustChangePassword=true
      await publicPage.goto("/portal");
      await publicPage.waitForURL(/\/change-password/);

      await publicPage.locator("#currentPassword").fill(tempPassword);
      await publicPage.locator("#newPassword").fill("ParentNew@2026!");
      await publicPage.locator("#confirmPassword").fill("ParentNew@2026!");
      await publicPage
        .getByRole("button", { name: /Save Password & Continue/i })
        .click();

      await publicPage.waitForURL(/\/portal/);
      await expect(publicPage.getByText("Riya UTR E2E").first()).toBeVisible();
      await logoutThroughUi(publicPage);
    } finally {
      await publicContext.close();
    }
  });

  test("7. Teacher Secondary Console: Module Publisher (PDF upload + edit + publish/unpublish + delete), Test Builder & Analytics, Homework & Timetable", async ({
    page,
  }) => {
    const runId = Date.now();
    const modTitle = `E2E Decimals ${runId}`;
    const updatedModTitle = `E2E Decimals Updated ${runId}`;
    const quizTitle = `E2E Timed Quiz ${runId}`;
    const hwTitle = `E2E Temp Homework ${runId}`;

    await loginThroughUi(page, "anita.sharma@skolora.school", "Teacher@1234");
    await page.waitForURL(/\/teacher/);

    // 7a. Module Publisher UI
    await page.getByRole("button", { name: /^Modules$/i }).click();
    await page.getByRole("button", { name: /New Study Module/i }).click();

    const modForm = page.locator("form", {
      hasText: /Publish New Study Module|Edit Study Module/i,
    });
    await modForm
      .locator('input[placeholder*="Chapter 4"]')
      .fill("Chapter 9: E2E Decimals");
    await modForm
      .locator('input[placeholder*="Introduction to Decimal"]')
      .fill(modTitle);
    await modForm
      .locator('textarea[placeholder*="Brief overview"]')
      .fill("E2E decimal place value overview.");
    await modForm
      .locator('textarea[placeholder*="Key formulas"]')
      .fill("Tenths, hundredths, and place value chart.");
    await modForm
      .locator('input[type="file"][accept="application/pdf"]')
      .setInputFiles(createValidPdfUpload("e2e-module.pdf", "Module PDF", 5120));

    await expect(modForm.getByText("e2e-module.pdf")).toBeVisible();
    await modForm.getByRole("button", { name: /Create Module/i }).click();

    const modCard = page
      .locator("div.flex.flex-col.justify-between")
      .filter({ hasText: modTitle })
      .first();
    await expect(modCard).toBeVisible();
    await expect(modCard).toContainText("Published");

    const modPdfHref = await modCard
      .getByRole("link", { name: /Open PDF/i })
      .getAttribute("href");
    expect(modPdfHref).toMatch(/^\/api\/files\//);
    await expectPdfResponse(page, modPdfHref!);

    await modCard.getByRole("button", { name: /^Unpublish$/i }).click();
    await expect(modCard).toContainText("Draft");
    await modCard.getByRole("button", { name: /^Publish$/i }).click();
    await expect(modCard).toContainText("Published");

    await modCard.getByRole("button", { name: /^Edit$/i }).click();
    await page
      .locator('form input[placeholder*="Introduction to Decimal"]')
      .fill(updatedModTitle);
    await page.getByRole("button", { name: /Save Changes/i }).click();

    const updatedModCard = page
      .locator("div.flex.flex-col.justify-between")
      .filter({ hasText: updatedModTitle })
      .first();
    await expect(updatedModCard).toBeVisible();

    page.once("dialog", (d) => d.accept());
    await updatedModCard.getByRole("button", { name: /^Delete$/i }).click();
    await expect(updatedModCard).toHaveCount(0);

    // 7b. Test/Quiz Builder & Analytics UI
    await page.getByRole("button", { name: /Tests & Analytics/i }).click();
    await page.getByRole("button", { name: /Create Timed MCQ Test/i }).click();

    const testForm = page.locator("form", {
      hasText: /Build New Timed MCQ Test|Edit MCQ Test/i,
    });
    await testForm
      .locator('input[placeholder="e.g. Chapter 3 Assessment"]')
      .fill(quizTitle);
    await testForm.locator('input[type="number"]').nth(0).fill("12");
    await testForm.locator('input[type="number"]').nth(1).fill("50");
    await testForm.locator('input[type="number"]').nth(2).fill("1");
    await testForm
      .locator('label:has-text("Publish test to students immediately") input[type="checkbox"]')
      .check();

    // Question 1
    const q1Card = testForm
      .locator("div.rounded-xl.border.border-slate-200")
      .filter({ hasText: "Question 1" })
      .first();
    await q1Card
      .locator('input[placeholder="Enter question prompt..."]')
      .fill("What is 2 + 2?");
    await q1Card.locator('input[placeholder="Option A"]').fill("4");
    await q1Card.locator('input[placeholder="Option B"]').fill("3");
    await q1Card.locator('input[placeholder="Option C"]').fill("5");
    await q1Card.locator('input[placeholder="Option D"]').fill("6");
    await q1Card
      .locator('input[placeholder*="Explanation shown"]')
      .fill("2 + 2 equals 4.");

    // Question 2
    await testForm.getByRole("button", { name: /Add Question/i }).click();
    const q2Card = testForm
      .locator("div.rounded-xl.border.border-slate-200")
      .filter({ hasText: "Question 2" })
      .first();
    await q2Card
      .locator('input[placeholder="Enter question prompt..."]')
      .fill("What is 5 x 3?");
    await q2Card.locator('input[placeholder="Option A"]').fill("15");
    await q2Card.locator('input[placeholder="Option B"]').fill("12");
    await q2Card.locator('input[placeholder="Option C"]').fill("18");
    await q2Card.locator('input[placeholder="Option D"]').fill("20");
    await q2Card
      .locator('input[placeholder*="Explanation shown"]')
      .fill("5 multiplied by 3 equals 15.");

    await testForm.getByRole("button", { name: /Create Test/i }).click();

    const newQuizCard = page
      .locator("div.flex.flex-col.justify-between")
      .filter({ hasText: quizTitle })
      .first();
    await expect(newQuizCard).toBeVisible();
    await expect(newQuizCard).toContainText("2 Qs");

    page.once("dialog", (d) => d.accept());
    await newQuizCard.getByRole("button", { name: /^Delete$/i }).click();
    await expect(newQuizCard).toHaveCount(0);

    // View Analytics on seeded "Fractions Quick Check"
    const seededQuizCard = page
      .locator("div.flex.flex-col.justify-between")
      .filter({ hasText: "Fractions Quick Check" })
      .first();
    await seededQuizCard
      .getByRole("button", { name: /View Analytics/i })
      .click();

    const analyticsPanel = page
      .locator("div.rounded-xl.border.border-indigo-200.bg-white")
      .filter({ hasText: "Test Analytics" })
      .first();
    await expect(analyticsPanel).toBeVisible();
    await expect(analyticsPanel).toContainText("Class Average");
    await expect(analyticsPanel).toContainText("Pass Rate");
    await expect(analyticsPanel).toContainText("High / Low Score");
    await expect(analyticsPanel).toContainText("Total Attempts");
    await expect(analyticsPanel.locator("tbody")).toContainText("Aarav Patel");

    // 7c. Homework Manager
    await page.getByRole("button", { name: /^Homework$/i }).click();
    const hwForm = page.locator("form", { hasText: "Assign Daily Homework" });
    await hwForm
      .locator('input[placeholder="e.g. Exercise 4.1 Questions 1-8"]')
      .fill(hwTitle);
    await hwForm
      .locator('textarea[placeholder="Write instructions and submission notes..."]')
      .fill("Solve problems 1 to 5 in notebook.");
    await hwForm.getByRole("button", { name: /Post Homework/i }).click();

    const hwRow = page
      .locator("div.divide-y > div")
      .filter({ hasText: hwTitle })
      .first();
    await expect(hwRow).toBeVisible();

    page.once("dialog", (d) => d.accept());
    await hwRow.getByRole("button", { name: /^Delete$/i }).click();
    await expect(hwRow).toHaveCount(0);

    // 7d. Timetable Manager
    await page.getByRole("button", { name: /^Timetable$/i }).click();
    const ttForm = page.locator("form", {
      hasText: "Add Class Timetable Slot",
    });
    await ttForm.locator("select").nth(2).selectOption("2");
    await ttForm.locator('input[type="time"]').nth(0).fill("11:00");
    await ttForm.locator('input[type="time"]').nth(1).fill("11:45");
    await ttForm.locator('input[placeholder="e.g. Room 201"]').fill("Room 205");
    await ttForm.getByRole("button", { name: /Add Slot/i }).click();

    const tuesdayCard = page
      .locator("div.rounded-xl.border.border-slate-200")
      .filter({ has: page.getByRole("heading", { name: /^Tuesday$/i }) })
      .first();
    const addedSlot = tuesdayCard
      .locator("div.rounded-lg.border.border-slate-200.bg-white")
      .filter({ hasText: "Room 205" })
      .first();
    await expect(addedSlot).toBeVisible();
    await expect(addedSlot).toContainText("11:00 – 11:45");

    page.once("dialog", (d) => d.accept());
    await addedSlot.locator("button").click();
    await expect(addedSlot).toHaveCount(0);

    await logoutThroughUi(page);
  });

  test("8. Parent Portal Secondary Workflows: Digital ID Card PDF, Fee Ledger UPI QR + UTR Approval + Receipt PDF, Marksheet PDF & Homework/Timetable Tabs", async ({
    page,
    browser,
  }) => {
    const runId = Date.now();
    const feeUtr = `UTRAARAV${String(runId).slice(-8)}`;

    await loginThroughUi(page, "parent.aarav@skolora.school", "Parent@1234");
    await page.waitForURL(/\/portal/);

    // 8a. Digital Student ID Card PDF
    await expect(page.getByText("SCH-2026-0001").first()).toBeVisible();
    await expect(page.getByText("Aarav Patel").first()).toBeVisible();

    const portalIdCardHref = await page
      .getByRole("link", { name: /Download ID Card PDF/i })
      .getAttribute("href");
    expect(portalIdCardHref).toContain("/api/portal/id-card");
    await expectPdfResponse(page, portalIdCardHref!);

    // 8b. Fee Ledger + UPI QR + UTR Submission + Admin Approval + Fee Receipt PDF
    await page.getByRole("tab", { name: /Fees & UPI/i }).click();
    await expect(
      page.getByRole("heading", { name: /Monthly Fee Ledger & UPI Pay/i })
    ).toBeVisible();

    const receiptLink = page
      .getByRole("link", { name: /Download Fee Receipt PDF/i })
      .first();
    const alreadyPaid = await receiptLink.isVisible().catch(() => false);

    if (!alreadyPaid) {
      const utrInput = page.locator("#utr-inv_aarav_current");
      if (!(await utrInput.isVisible().catch(() => false))) {
        await page
          .getByRole("button", { name: /Pay via UPI \/ UTR/i })
          .first()
          .click();
      }

      const upiQrImg = page.locator('img[alt*="UPI QR"]').first();
      await expect(upiQrImg).toBeVisible();
      const qrSrc = await upiQrImg.getAttribute("src");
      expect(qrSrc).toMatch(/^data:image\/png;base64,/);

      await page
        .locator("#proof-inv_aarav_current")
        .setInputFiles(createValidPngUpload("aarav-fee-proof.png"));
      await expect(page.getByText("aarav-fee-proof.png")).toBeVisible();

      await utrInput.fill(feeUtr);
      await page
        .getByRole("button", { name: /Submit UTR for Verification/i })
        .first()
        .click();

      await expect(
        page.getByText(/UTR submitted! Invoice is now under admin verification/i)
      ).toBeVisible();
      await expect(page.getByText("UNDER_REVIEW").first()).toBeVisible();

      // Approve Aarav's Fee UTR via Admin in an isolated browser context
      const adminContext = await browser.newContext();
      try {
        const adminPage = await adminContext.newPage();
        await adminPage.setExtraHTTPHeaders({
          "x-forwarded-for": nextE2eIp(),
        });
        await loginThroughUi(adminPage, "admin@skolora.school", "Admin@123456");
        await adminPage.waitForURL(/\/admin/);
        await adminPage.getByRole("tab", { name: /Admissions/i }).click();

        const pendingFeesSection = adminPage.locator("section", {
          hasText: "Pending Monthly Fee UTR Verifications",
        });
        const aaravFeeRow = pendingFeesSection
          .locator("div.flex.flex-wrap.items-center.justify-between")
          .filter({ hasText: "Aarav Patel" })
          .first();
        await expect(aaravFeeRow).toBeVisible();
        await aaravFeeRow
          .getByRole("button", { name: /Approve Fee UTR/i })
          .click();
        await expect(
          adminPage.getByText(/Payment verified for Aarav Patel/i)
        ).toBeVisible();
        await logoutThroughUi(adminPage);
      } finally {
        await adminContext.close();
      }

      await page.reload();
      await page.getByRole("tab", { name: /Fees & UPI/i }).click();
    }

    await expect(page.getByText("PAID").first()).toBeVisible();
    const feeReceiptHref = await page
      .getByRole("link", { name: /Download Fee Receipt PDF/i })
      .first()
      .getAttribute("href");
    expect(feeReceiptHref).toContain("/api/portal/fees/");
    expect(feeReceiptHref).toContain("/receipt");
    await expectPdfResponse(page, feeReceiptHref!);

    // 8c. Results Tab -> Marksheet PDF
    await page.getByRole("tab", { name: /^Results$/i }).click();
    await expect(
      page.getByRole("heading", { name: /Multi-Exam Performance Trend/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Term Marksheet/i })
    ).toBeVisible();

    const marksheetHref = await page
      .getByRole("link", { name: /Download Marksheet PDF/i })
      .getAttribute("href");
    expect(marksheetHref).toContain("/api/portal/results/pdf");
    await expectPdfResponse(page, marksheetHref!);

    // 8d. Homework & Schedule Tab
    await page.getByRole("tab", { name: /Homework & Schedule/i }).click();
    await expect(
      page.getByRole("heading", { name: /Homework Checklist/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Weekly Class Timetable/i })
    ).toBeVisible();
    await expect(page.getByText("Monday").first()).toBeVisible();

    const hwBtn = page
      .locator("button")
      .filter({ hasText: "Exercise 3.2 Problems 1-10" })
      .first();
    await expect(hwBtn).toBeVisible();
    await hwBtn.click();
    await expect(hwBtn.locator("p.line-through")).toBeVisible();
    await hwBtn.click();
    await expect(hwBtn.locator("p.line-through")).toHaveCount(0);

    const subjectSelect = page.getByLabel("Filter homework by subject");
    if (await subjectSelect.isVisible().catch(() => false)) {
      await subjectSelect.selectOption("sub_g5_math");
      await expect(hwBtn).toBeVisible();
      await subjectSelect.selectOption("ALL");
    }

    await logoutThroughUi(page);
  });
});
