import path from "node:path";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import { assertSafeDevSeedEnvironment } from "../src/lib/seed-safety";

const prisma = new PrismaClient();

function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(base: Date, deltaDays: number): Date {
  const copy = new Date(base);
  copy.setDate(copy.getDate() + deltaDays);
  return copy;
}

function getBillingMonth(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export async function runDevSeed() {
  assertSafeDevSeedEnvironment(process.env);

  // Ensure SQLite WAL mode if applicable
  if ((process.env.DATABASE_URL ?? "").startsWith("file:")) {
    await prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
    await prisma.$queryRawUnsafe("PRAGMA busy_timeout = 5000;");
  }

  // Clear existing data in reverse foreign-key order for clean idempotent re-seeding
  await prisma.auditLog.deleteMany();
  await prisma.whatsAppLog.deleteMany();
  await prisma.notice.deleteMany();
  await prisma.timetableEntry.deleteMany();
  await prisma.homework.deleteMany();
  await prisma.quizAttempt.deleteMany();
  await prisma.quizQuestion.deleteMany();
  await prisma.quizTest.deleteMany();
  await prisma.moduleProgress.deleteMany();
  await prisma.studyModule.deleteMany();
  await prisma.examMark.deleteMany();
  await prisma.examTerm.deleteMany();
  await prisma.leaveApplication.deleteMany();
  await prisma.attendanceRecord.deleteMany();
  await prisma.paymentTransaction.deleteMany();
  await prisma.feeInvoice.deleteMany();
  await prisma.admissionApplication.deleteMany();
  await prisma.student.deleteMany();
  await prisma.uploadedFile.deleteMany();
  await prisma.schoolIdSequence.deleteMany();
  await prisma.teacherAssignment.deleteMany();
  await prisma.subject.deleteMany();
  await prisma.schoolClass.deleteMany();
  await prisma.user.deleteMany();
  await prisma.schoolSettings.deleteMany();

  // 1. School Settings
  await prisma.schoolSettings.create({
    data: {
      id: "default",
      schoolName: "EduSync Academy",
      schoolCode: "SCH",
      upiId: "edusync@upi",
      payeeName: "EduSync Academy",
      requireDobForResults: true,
      lateFeePerDay: 20,
      monthlyDueDay: 10,
    },
  });

  // 2. Users (bcryptjs cost 12)
  const [adminHash, teacherHash, parentHash] = await Promise.all([
    bcrypt.hash("Admin@123456", 12),
    bcrypt.hash("Teacher@1234", 12),
    bcrypt.hash("Parent@1234", 12),
  ]);

  const adminUser = await prisma.user.create({
    data: {
      id: "user_admin_1",
      email: "admin@edusync.school",
      name: "Dr. Meera Krishnan",
      phone: "+919800000001",
      passwordHash: adminHash,
      role: "ADMIN",
      isActive: true,
      mustChangePassword: false,
    },
  });

  const teacher1 = await prisma.user.create({
    data: {
      id: "user_teacher_1",
      email: "anita.sharma@edusync.school",
      name: "Anita Sharma",
      phone: "+919800000002",
      passwordHash: teacherHash,
      role: "TEACHER",
      isActive: true,
      mustChangePassword: false,
    },
  });

  const teacher2 = await prisma.user.create({
    data: {
      id: "user_teacher_2",
      email: "rahul.verma@edusync.school",
      name: "Rahul Verma",
      phone: "+919800000003",
      passwordHash: teacherHash,
      role: "TEACHER",
      isActive: true,
      mustChangePassword: false,
    },
  });

  const parent1 = await prisma.user.create({
    data: {
      id: "user_parent_1",
      email: "parent.aarav@edusync.school",
      name: "Rajesh Patel",
      phone: "+919811110001",
      passwordHash: parentHash,
      role: "PARENT_STUDENT",
      isActive: true,
      mustChangePassword: false,
    },
  });

  const parent2 = await prisma.user.create({
    data: {
      id: "user_parent_2",
      email: "parent.diya@edusync.school",
      name: "Lakshmi Nair",
      phone: "+919811110002",
      passwordHash: parentHash,
      role: "PARENT_STUDENT",
      isActive: true,
      mustChangePassword: false,
    },
  });

  const parent3 = await prisma.user.create({
    data: {
      id: "user_parent_3",
      email: "parent.kabir@edusync.school",
      name: "Vikram Singh",
      phone: "+919811110003",
      passwordHash: parentHash,
      role: "PARENT_STUDENT",
      isActive: true,
      mustChangePassword: false,
    },
  });

  // 3. Classes & Subjects
  const grade5 = await prisma.schoolClass.create({
    data: {
      id: "class_grade5_a",
      name: "Grade 5",
      section: "A",
      displayName: "Grade 5 - A",
      academicYear: "2026",
      admissionFeeInr: 2500,
      monthlyFeeInr: 1500,
    },
  });

  const grade6 = await prisma.schoolClass.create({
    data: {
      id: "class_grade6_a",
      name: "Grade 6",
      section: "A",
      displayName: "Grade 6 - A",
      academicYear: "2026",
      admissionFeeInr: 3000,
      monthlyFeeInr: 1800,
    },
  });

  const math5 = await prisma.subject.create({
    data: {
      id: "sub_g5_math",
      name: "Mathematics",
      code: "MATH",
      classId: grade5.id,
    },
  });

  const sci5 = await prisma.subject.create({
    data: {
      id: "sub_g5_sci",
      name: "Science",
      code: "SCI",
      classId: grade5.id,
    },
  });

  const eng6 = await prisma.subject.create({
    data: {
      id: "sub_g6_eng",
      name: "English",
      code: "ENG",
      classId: grade6.id,
    },
  });

  const cs6 = await prisma.subject.create({
    data: {
      id: "sub_g6_cs",
      name: "Computer Science",
      code: "CS",
      classId: grade6.id,
    },
  });

  // 4. Teacher Assignments
  await prisma.teacherAssignment.createMany({
    data: [
      {
        teacherId: teacher1.id,
        classId: grade5.id,
        subjectId: math5.id,
        isClassTeacher: true,
      },
      {
        teacherId: teacher1.id,
        classId: grade5.id,
        subjectId: sci5.id,
        isClassTeacher: false,
      },
      {
        teacherId: teacher2.id,
        classId: grade6.id,
        subjectId: eng6.id,
        isClassTeacher: true,
      },
      {
        teacherId: teacher2.id,
        classId: grade6.id,
        subjectId: cs6.id,
        isClassTeacher: false,
      },
    ],
  });

  // 5. School ID Sequence (next generated ID will be SCH-2026-0004)
  await prisma.schoolIdSequence.create({
    data: {
      year: 2026,
      lastSeq: 3,
    },
  });

  // 6. Students
  const studentAarav = await prisma.student.create({
    data: {
      id: "student_aarav",
      schoolId: "SCH-2026-0001",
      name: "Aarav Patel",
      dob: "2015-05-14",
      gender: "MALE",
      classId: grade5.id,
      parentUserId: parent1.id,
      parentName: "Rajesh Patel",
      parentWhatsapp: "+919811110001",
      parentEmail: "parent.aarav@edusync.school",
      address: "14 MG Road, Bengaluru 560001",
      status: "ACTIVE",
    },
  });

  const studentDiya = await prisma.student.create({
    data: {
      id: "student_diya",
      schoolId: "SCH-2026-0002",
      name: "Diya Nair",
      dob: "2015-08-22",
      gender: "FEMALE",
      classId: grade5.id,
      parentUserId: parent2.id,
      parentName: "Lakshmi Nair",
      parentWhatsapp: "+919811110002",
      parentEmail: "parent.diya@edusync.school",
      address: "22 Indiranagar 2nd Stage, Bengaluru 560038",
      status: "ACTIVE",
    },
  });

  const studentKabir = await prisma.student.create({
    data: {
      id: "student_kabir",
      schoolId: "SCH-2026-0003",
      name: "Kabir Singh",
      dob: "2014-11-03",
      gender: "MALE",
      classId: grade6.id,
      parentUserId: parent3.id,
      parentName: "Vikram Singh",
      parentWhatsapp: "+919811110003",
      parentEmail: "parent.kabir@edusync.school",
      address: "88 Koramangala 4th Block, Bengaluru 560034",
      status: "ACTIVE",
    },
  });

  // 7. Exam Terms & Published Marks
  const unitTest1 = await prisma.examTerm.create({
    data: {
      id: "term_ut1_2026",
      name: "Unit Test 1",
      academicYear: "2026",
      isActive: true,
    },
  });

  const midTerm = await prisma.examTerm.create({
    data: {
      id: "term_mid_2026",
      name: "Mid-Term 2026",
      academicYear: "2026",
      isActive: true,
    },
  });

  const now = new Date();
  await prisma.examMark.createMany({
    data: [
      // Aarav Patel (Grade 5 - A)
      {
        studentId: studentAarav.id,
        classId: grade5.id,
        subjectId: math5.id,
        examTermId: unitTest1.id,
        marksObtained: 46,
        maxMarks: 50,
        grade: "A+",
        remarks: "Excellent problem-solving speed",
        status: "PUBLISHED",
        enteredByUserId: teacher1.id,
        publishedAt: now,
      },
      {
        studentId: studentAarav.id,
        classId: grade5.id,
        subjectId: sci5.id,
        examTermId: unitTest1.id,
        marksObtained: 42,
        maxMarks: 50,
        grade: "A",
        remarks: "Strong conceptual clarity",
        status: "PUBLISHED",
        enteredByUserId: teacher1.id,
        publishedAt: now,
      },
      {
        studentId: studentAarav.id,
        classId: grade5.id,
        subjectId: math5.id,
        examTermId: midTerm.id,
        marksObtained: 91,
        maxMarks: 100,
        grade: "A+",
        remarks: "Consistent top performer",
        status: "PUBLISHED",
        enteredByUserId: teacher1.id,
        publishedAt: now,
      },
      {
        studentId: studentAarav.id,
        classId: grade5.id,
        subjectId: sci5.id,
        examTermId: midTerm.id,
        marksObtained: 86,
        maxMarks: 100,
        grade: "A",
        remarks: "Great lab observations",
        status: "PUBLISHED",
        enteredByUserId: teacher1.id,
        publishedAt: now,
      },
      // Diya Nair (Grade 5 - A)
      {
        studentId: studentDiya.id,
        classId: grade5.id,
        subjectId: math5.id,
        examTermId: unitTest1.id,
        marksObtained: 39,
        maxMarks: 50,
        grade: "B+",
        remarks: "Good effort in fractions",
        status: "PUBLISHED",
        enteredByUserId: teacher1.id,
        publishedAt: now,
      },
      {
        studentId: studentDiya.id,
        classId: grade5.id,
        subjectId: sci5.id,
        examTermId: unitTest1.id,
        marksObtained: 45,
        maxMarks: 50,
        grade: "A+",
        remarks: "Outstanding science project",
        status: "PUBLISHED",
        enteredByUserId: teacher1.id,
        publishedAt: now,
      },
      // Kabir Singh (Grade 6 - A)
      {
        studentId: studentKabir.id,
        classId: grade6.id,
        subjectId: eng6.id,
        examTermId: unitTest1.id,
        marksObtained: 41,
        maxMarks: 50,
        grade: "A",
        remarks: "Articulate essay writing",
        status: "PUBLISHED",
        enteredByUserId: teacher2.id,
        publishedAt: now,
      },
      {
        studentId: studentKabir.id,
        classId: grade6.id,
        subjectId: cs6.id,
        examTermId: unitTest1.id,
        marksObtained: 48,
        maxMarks: 50,
        grade: "A+",
        remarks: "Strong algorithmic thinking",
        status: "PUBLISHED",
        enteredByUserId: teacher2.id,
        publishedAt: now,
      },
    ],
  });

  // 8. Attendance Records (recent days)
  const dayMinus3 = formatIsoDate(addDays(now, -3));
  const dayMinus2 = formatIsoDate(addDays(now, -2));
  const dayMinus1 = formatIsoDate(addDays(now, -1));

  await prisma.attendanceRecord.createMany({
    data: [
      {
        studentId: studentAarav.id,
        classId: grade5.id,
        date: dayMinus3,
        status: "PRESENT",
        markedByUserId: teacher1.id,
      },
      {
        studentId: studentAarav.id,
        classId: grade5.id,
        date: dayMinus2,
        status: "PRESENT",
        markedByUserId: teacher1.id,
      },
      {
        studentId: studentAarav.id,
        classId: grade5.id,
        date: dayMinus1,
        status: "LATE",
        markedByUserId: teacher1.id,
        remarks: "Bus delay",
      },
      {
        studentId: studentDiya.id,
        classId: grade5.id,
        date: dayMinus3,
        status: "PRESENT",
        markedByUserId: teacher1.id,
      },
      {
        studentId: studentDiya.id,
        classId: grade5.id,
        date: dayMinus2,
        status: "ABSENT",
        markedByUserId: teacher1.id,
        notifiedAt: now,
      },
      {
        studentId: studentDiya.id,
        classId: grade5.id,
        date: dayMinus1,
        status: "PRESENT",
        markedByUserId: teacher1.id,
      },
      {
        studentId: studentKabir.id,
        classId: grade6.id,
        date: dayMinus3,
        status: "PRESENT",
        markedByUserId: teacher2.id,
      },
      {
        studentId: studentKabir.id,
        classId: grade6.id,
        date: dayMinus2,
        status: "PRESENT",
        markedByUserId: teacher2.id,
      },
      {
        studentId: studentKabir.id,
        classId: grade6.id,
        date: dayMinus1,
        status: "PRESENT",
        markedByUserId: teacher2.id,
      },
    ],
  });

  // 9. Fee Invoices & Paid Transaction for SCH-2026-0003
  const currentMonth = getBillingMonth(now);
  const dueDatePending = addDays(now, 5);
  const dueDateOverdue = addDays(now, -5);

  await prisma.feeInvoice.create({
    data: {
      id: "inv_aarav_current",
      invoiceRef: `FEE-${currentMonth.replace("-", "")}-0001`,
      studentId: studentAarav.id,
      billingMonth: currentMonth,
      title: `Monthly Tuition Fee (${currentMonth})`,
      breakdownJson: JSON.stringify([
        { label: "Tuition Fee (Grade 5 - A)", amountInr: 1500 },
      ]),
      baseAmountInr: 1500,
      lateFeeInr: 0,
      totalAmountInr: 1500,
      dueDate: dueDatePending,
      status: "PENDING",
    },
  });

  const overdueInvoice = await prisma.feeInvoice.create({
    data: {
      id: "inv_diya_current",
      invoiceRef: `FEE-${currentMonth.replace("-", "")}-0002`,
      studentId: studentDiya.id,
      billingMonth: currentMonth,
      title: `Monthly Tuition Fee (${currentMonth})`,
      breakdownJson: JSON.stringify([
        { label: "Tuition Fee (Grade 5 - A)", amountInr: 1500 },
        { label: "Late Fee", amountInr: 100 },
      ]),
      baseAmountInr: 1500,
      lateFeeInr: 100,
      totalAmountInr: 1600,
      dueDate: dueDateOverdue,
      status: "OVERDUE",
    },
  });

  const paidInvoice = await prisma.feeInvoice.create({
    data: {
      id: "inv_kabir_current",
      invoiceRef: `FEE-${currentMonth.replace("-", "")}-0003`,
      studentId: studentKabir.id,
      billingMonth: currentMonth,
      title: `Monthly Tuition Fee (${currentMonth})`,
      breakdownJson: JSON.stringify([
        { label: "Tuition Fee (Grade 6 - A)", amountInr: 1800 },
      ]),
      baseAmountInr: 1800,
      lateFeeInr: 0,
      totalAmountInr: 1800,
      dueDate: dueDatePending,
      status: "PAID",
      paidAt: addDays(now, -1),
    },
  });

  await prisma.paymentTransaction.create({
    data: {
      id: "tx_kabir_paid",
      targetType: "FEE_INVOICE",
      feeInvoiceId: paidInvoice.id,
      amountInr: 1800,
      method: "UPI_UTR",
      status: "PAID",
      utrNumber: "UTR202600031800",
      idempotencyKey: "seed_tx_kabir_paid",
      verifiedByUserId: adminUser.id,
      verifiedAt: addDays(now, -1),
    },
  });

  // 10. Study Modules (2 published for Grade 5 - A)
  await prisma.studyModule.create({
    data: {
      id: "mod_g5_math_1",
      classId: grade5.id,
      subjectId: math5.id,
      teacherId: teacher1.id,
      title: "Fractions & Equivalent Ratios",
      chapter: "Chapter 3: Fractions",
      description:
        "Learn how to simplify fractions, compare unlike denominators, and solve word problems.",
      notesContent:
        "Key Concepts:\n1. A fraction represents equal parts of a whole.\n2. Equivalent fractions have the same value even with different numerators and denominators.\n3. Always find the Least Common Multiple (LCM) when adding unlike fractions.",
      videoUrl: "https://www.youtube.com/embed/dQw4w9WgXcQ",
      isPublished: true,
      sortOrder: 1,
    },
  });

  await prisma.studyModule.create({
    data: {
      id: "mod_g5_sci_1",
      classId: grade5.id,
      subjectId: sci5.id,
      teacherId: teacher1.id,
      title: "Photosynthesis & Plant Nutrition",
      chapter: "Chapter 2: Plant Life",
      description:
        "Understand how chlorophyll, sunlight, water, and carbon dioxide produce glucose and oxygen.",
      notesContent:
        "Summary:\nPlants convert light energy into chemical energy inside chloroplasts. Stomata on the underside of leaves regulate gas exchange during daylight.",
      videoUrl: "https://www.youtube.com/embed/UPBMG5EYydo",
      isPublished: true,
      sortOrder: 2,
    },
  });

  // 11. Published QuizTest (Grade 5 - A, Mathematics, 10 mins, 3 MCQ questions)
  const quiz = await prisma.quizTest.create({
    data: {
      id: "quiz_g5_math_1",
      classId: grade5.id,
      subjectId: math5.id,
      teacherId: teacher1.id,
      title: "Fractions Quick Check",
      description: "10-minute formative quiz on equivalent fractions and addition.",
      durationMinutes: 10,
      passingScorePct: 40,
      maxAttempts: 2,
      isPublished: true,
    },
  });

  await prisma.quizQuestion.createMany({
    data: [
      {
        id: "qq_1",
        testId: quiz.id,
        prompt: "Which fraction is equivalent to 3/4?",
        optionsJson: JSON.stringify(["6/8", "4/6", "9/16", "5/8"]),
        correctOption: 0,
        explanation: "Multiplying both numerator and denominator of 3/4 by 2 gives 6/8.",
        marks: 2,
        sortOrder: 1,
      },
      {
        id: "qq_2",
        testId: quiz.id,
        prompt: "What is 1/3 + 1/6?",
        optionsJson: JSON.stringify(["2/9", "1/2", "1/3", "2/6"]),
        correctOption: 1,
        explanation: "1/3 = 2/6, so 2/6 + 1/6 = 3/6 = 1/2.",
        marks: 2,
        sortOrder: 2,
      },
      {
        id: "qq_3",
        testId: quiz.id,
        prompt: "In the fraction 5/8, what is the denominator?",
        optionsJson: JSON.stringify(["5", "3", "8", "13"]),
        correctOption: 2,
        explanation: "The denominator is the bottom number indicating total equal parts: 8.",
        marks: 1,
        sortOrder: 3,
      },
    ],
  });

  // 12. Sample Homework
  await prisma.homework.createMany({
    data: [
      {
        id: "hw_g5_math_1",
        classId: grade5.id,
        subjectId: math5.id,
        teacherId: teacher1.id,
        title: "Exercise 3.2 Problems 1-10",
        description: "Solve fraction addition problems in your notebook and show LCM steps.",
        dueDate: formatIsoDate(addDays(now, 2)),
      },
      {
        id: "hw_g6_cs_1",
        classId: grade6.id,
        subjectId: cs6.id,
        teacherId: teacher2.id,
        title: "Flowchart for Prime Number Check",
        description: "Draw a clean flowchart checking whether N is prime.",
        dueDate: formatIsoDate(addDays(now, 3)),
      },
    ],
  });

  // 13. Sample Timetable Entries
  await prisma.timetableEntry.createMany({
    data: [
      {
        classId: grade5.id,
        subjectId: math5.id,
        teacherId: teacher1.id,
        dayOfWeek: 1,
        startTime: "09:00",
        endTime: "09:45",
        room: "Room 201",
      },
      {
        classId: grade5.id,
        subjectId: sci5.id,
        teacherId: teacher1.id,
        dayOfWeek: 1,
        startTime: "10:00",
        endTime: "10:45",
        room: "Lab 1",
      },
      {
        classId: grade6.id,
        subjectId: eng6.id,
        teacherId: teacher2.id,
        dayOfWeek: 1,
        startTime: "09:00",
        endTime: "09:45",
        room: "Room 302",
      },
      {
        classId: grade6.id,
        subjectId: cs6.id,
        teacherId: teacher2.id,
        dayOfWeek: 1,
        startTime: "10:00",
        endTime: "10:45",
        room: "Computer Lab",
      },
    ],
  });

  // 14. Sample Notices
  await prisma.notice.createMany({
    data: [
      {
        id: "notice_1",
        title: "Annual Science Exhibition — Registration Open",
        content:
          "Students of Grades 5 and 6 may submit project proposals to their Science or CS teachers by Friday.",
        audience: "ALL",
        priority: "HIGH",
        publishedByUserId: adminUser.id,
        whatsappBroadcast: false,
      },
      {
        id: "notice_2",
        title: "Monthly Fee UPI Payment Window",
        content:
          "Parents can pay monthly tuition fees directly via the Parent Portal UPI QR code or submit UTR references for instant verification.",
        audience: "PARENTS",
        priority: "NORMAL",
        publishedByUserId: adminUser.id,
        whatsappBroadcast: false,
      },
    ],
  });

  // 15. Sample WhatsAppLog (Sandbox Simulator entry with UPI QR)
  const sampleUpiDeepLink = `upi://pay?pa=edusync@upi&pn=EduSync%20Academy&am=${overdueInvoice.totalAmountInr}.00&cu=INR&tn=${encodeURIComponent(overdueInvoice.invoiceRef)}`;
  const sampleQrDataUrl = await QRCode.toDataURL(sampleUpiDeepLink, {
    width: 240,
    margin: 1,
  });

  await prisma.whatsAppLog.create({
    data: {
      id: "wa_seed_1",
      recipientPhone: studentDiya.parentWhatsapp,
      recipientName: studentDiya.parentName,
      templateName: "monthly_fee_upi_notice",
      renderedMessage: `Hello ${studentDiya.parentName}, fee notice for ${studentDiya.name} (ID: ${studentDiya.schoolId}) for ${currentMonth}: Total Due ₹${overdueInvoice.totalAmountInr}. Pay via UPI: ${sampleUpiDeepLink} - EduSync Academy`,
      qrImageDataUrl: sampleQrDataUrl,
      upiDeepLink: sampleUpiDeepLink,
      providerMode: "SANDBOX",
      status: "SIMULATED",
      relatedEntityType: "FeeInvoice",
      relatedEntityId: overdueInvoice.id,
    },
  });

  console.log("EduSync development database seeded successfully.");
}

const isDirectSeedRun =
  typeof process.argv[1] === "string" &&
  path.basename(process.argv[1]).toLowerCase() === "seed.ts";

if (isDirectSeedRun) {
  runDevSeed()
    .catch((err) => {
      console.error("Seed error:", err instanceof Error ? err.message : err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
