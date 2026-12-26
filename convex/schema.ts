import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  schoolSettings: defineTable({
    singletonKey: v.string(), // "default"
    schoolName: v.string(),
    schoolCode: v.string(),
    upiId: v.string(),
    payeeName: v.string(),
    requireDobForResults: v.boolean(),
    lateFeePerDay: v.number(),
    monthlyDueDay: v.number(),
    updatedAt: v.number(),
  }).index("by_singleton_key", ["singletonKey"]),

  users: defineTable({
    legacyId: v.optional(v.string()),
    email: v.string(),
    name: v.string(),
    phone: v.optional(v.string()),
    passwordHash: v.string(),
    role: v.union(
      v.literal("ADMIN"),
      v.literal("TEACHER"),
      v.literal("PARENT_STUDENT")
    ),
    isActive: v.boolean(),
    mustChangePassword: v.boolean(),
    failedLoginAttempts: v.number(),
    lockedUntil: v.optional(v.number()),
    lastLoginAt: v.optional(v.number()),
    sessionValidAfterMs: v.optional(v.number()),
    qualification: v.optional(v.string()),
    designation: v.optional(v.string()),
    archivedAt: v.optional(v.number()),
    archiveReason: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_email", ["email"])
    .index("by_role_active", ["role", "isActive"])
    .index("by_legacy_id", ["legacyId"]),

  revokedTokens: defineTable({
    jti: v.string(),
    userId: v.id("users"),
    expiresAtMs: v.number(),
    createdAt: v.number(),
  })
    .index("by_jti", ["jti"])
    .index("by_expires_at", ["expiresAtMs"]),

  schoolClasses: defineTable({
    legacyId: v.optional(v.string()),
    name: v.string(),
    section: v.string(),
    displayName: v.string(),
    academicYear: v.string(),
    admissionFeeInr: v.number(),
    monthlyFeeInr: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_name_section_year", ["name", "section", "academicYear"])
    .index("by_legacy_id", ["legacyId"]),

  subjects: defineTable({
    legacyId: v.optional(v.string()),
    name: v.string(),
    code: v.string(),
    classId: v.id("schoolClasses"),
    createdAt: v.number(),
  })
    .index("by_class_code", ["classId", "code"])
    .index("by_class", ["classId"])
    .index("by_legacy_id", ["legacyId"]),

  teacherAssignments: defineTable({
    legacyId: v.optional(v.string()),
    teacherId: v.id("users"),
    classId: v.id("schoolClasses"),
    subjectId: v.id("subjects"),
    isClassTeacher: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_teacher_class_subject", ["teacherId", "classId", "subjectId"])
    .index("by_teacher_class", ["teacherId", "classId"])
    .index("by_class", ["classId"])
    .index("by_legacy_id", ["legacyId"]),

  schoolIdSequences: defineTable({
    year: v.number(),
    lastSeq: v.number(),
    updatedAt: v.number(),
  }).index("by_year", ["year"]),

  uploadedFiles: defineTable({
    legacyId: v.optional(v.string()),
    storageKey: v.string(),
    convexStorageId: v.optional(v.id("_storage")),
    originalName: v.string(),
    mimeType: v.string(),
    sizeBytes: v.number(),
    purpose: v.string(),
    uploadedByUserId: v.optional(v.id("users")),
    ownerStudentId: v.optional(v.id("students")),
    ownerClassId: v.optional(v.id("schoolClasses")),
    linkedAdmissionId: v.optional(v.id("admissionApplications")),
    createdAt: v.number(),
  })
    .index("by_storage_key", ["storageKey"])
    .index("by_owner_student", ["ownerStudentId"])
    .index("by_owner_class", ["ownerClassId"])
    .index("by_purpose", ["purpose"])
    .index("by_purpose_created", ["purpose", "createdAt"])
    .index("by_legacy_id", ["legacyId"]),

  students: defineTable({
    legacyId: v.optional(v.string()),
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
    rollNumber: v.optional(v.string()),
    bloodGroup: v.optional(v.string()),
    status: v.optional(
      v.union(
        v.literal("ACTIVE"),
        v.literal("INACTIVE"),
        v.literal("WITHDRAWN"),
        v.literal("ALUMNI")
      )
    ),
    withdrawnAt: v.optional(v.number()),
    withdrawalReason: v.optional(v.string()),
    withdrawnByUserId: v.optional(v.id("users")),
    enrollmentSource: v.optional(
      v.union(
        v.literal("ADMISSION"),
        v.literal("LEGACY_DIRECT"),
        v.literal("CSV_IMPORT")
      )
    ),
    portalAccessEnabled: v.optional(v.boolean()),
    admittedAt: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_school_id", ["schoolId"])
    .index("by_status", ["status"])
    .index("by_class_status", ["classId", "status"])
    .index("by_parent", ["parentUserId"])
    .index("by_legacy_id", ["legacyId"]),

  admissionApplications: defineTable({
    legacyId: v.optional(v.string()),
    applicationNumber: v.string(),
    studentName: v.string(),
    dob: v.string(),
    gender: v.string(),
    classId: v.id("schoolClasses"),
    parentName: v.string(),
    parentWhatsapp: v.string(),
    parentEmail: v.string(),
    address: v.string(),
    birthCertFileId: v.optional(v.id("uploadedFiles")),
    photoFileId: v.optional(v.id("uploadedFiles")),
    feeAmountInr: v.number(),
    status: v.string(),
    schoolId: v.optional(v.string()),
    studentId: v.optional(v.id("students")),
    rejectionReason: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_application_number", ["applicationNumber"])
    .index("by_status_created", ["status", "createdAt"])
    .index("by_student", ["studentId"])
    .index("by_legacy_id", ["legacyId"]),

  feeInvoices: defineTable({
    legacyId: v.optional(v.string()),
    invoiceRef: v.string(),
    studentId: v.id("students"),
    billingMonth: v.string(),
    title: v.string(),
    breakdownItems: v.array(
      v.object({
        label: v.string(),
        amountInr: v.number(),
      })
    ),
    baseAmountInr: v.number(),
    lateFeeInr: v.number(),
    totalAmountInr: v.number(),
    dueDate: v.number(),
    status: v.string(),
    paidAt: v.optional(v.number()),
    lastReminderAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_invoice_ref", ["invoiceRef"])
    .index("by_student_month", ["studentId", "billingMonth"])
    .index("by_status_month", ["status", "billingMonth"])
    .index("by_legacy_id", ["legacyId"]),

  paymentTransactions: defineTable({
    legacyId: v.optional(v.string()),
    targetType: v.string(),
    admissionId: v.optional(v.id("admissionApplications")),
    feeInvoiceId: v.optional(v.id("feeInvoices")),
    amountInr: v.number(),
    method: v.string(),
    status: v.string(),
    utrNumber: v.optional(v.string()),
    gatewayOrderId: v.optional(v.string()),
    gatewayPaymentId: v.optional(v.string()),
    idempotencyKey: v.string(),
    proofFileId: v.optional(v.id("uploadedFiles")),
    verifiedByUserId: v.optional(v.id("users")),
    verifiedAt: v.optional(v.number()),
    rejectionReason: v.optional(v.string()),
    rawWebhookJson: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_utr", ["utrNumber"])
    .index("by_idempotency_key", ["idempotencyKey"])
    .index("by_gateway_order", ["gatewayOrderId"])
    .index("by_gateway_payment", ["gatewayPaymentId"])
    .index("by_target_status", ["targetType", "status"])
    .index("by_admission", ["admissionId"])
    .index("by_fee_invoice", ["feeInvoiceId"])
    .index("by_legacy_id", ["legacyId"]),

  attendanceRecords: defineTable({
    legacyId: v.optional(v.string()),
    studentId: v.id("students"),
    classId: v.id("schoolClasses"),
    date: v.string(),
    status: v.string(),
    markedByUserId: v.id("users"),
    remarks: v.optional(v.string()),
    notifiedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_student_date", ["studentId", "date"])
    .index("by_class_date", ["classId", "date"])
    .index("by_legacy_id", ["legacyId"]),

  leaveApplications: defineTable({
    legacyId: v.optional(v.string()),
    studentId: v.id("students"),
    classId: v.id("schoolClasses"),
    startDate: v.string(),
    endDate: v.string(),
    reason: v.string(),
    status: v.string(),
    reviewedByUserId: v.optional(v.id("users")),
    reviewRemarks: v.optional(v.string()),
    reviewedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_class_status", ["classId", "status"])
    .index("by_student_dates", ["studentId", "startDate", "endDate"])
    .index("by_legacy_id", ["legacyId"]),

  examTerms: defineTable({
    legacyId: v.optional(v.string()),
    name: v.string(),
    academicYear: v.string(),
    isActive: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_name_year", ["name", "academicYear"])
    .index("by_active", ["isActive"])
    .index("by_legacy_id", ["legacyId"]),

  examMarks: defineTable({
    legacyId: v.optional(v.string()),
    studentId: v.id("students"),
    classId: v.id("schoolClasses"),
    subjectId: v.id("subjects"),
    examTermId: v.id("examTerms"),
    marksObtained: v.number(),
    maxMarks: v.number(),
    grade: v.string(),
    remarks: v.optional(v.string()),
    status: v.string(),
    enteredByUserId: v.id("users"),
    publishedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_student_subject_term", ["studentId", "subjectId", "examTermId"])
    .index("by_class_subject_term", ["classId", "subjectId", "examTermId"])
    .index("by_student_status", ["studentId", "status"])
    .index("by_legacy_id", ["legacyId"]),

  studyModules: defineTable({
    legacyId: v.optional(v.string()),
    classId: v.id("schoolClasses"),
    subjectId: v.id("subjects"),
    teacherId: v.id("users"),
    title: v.string(),
    chapter: v.string(),
    description: v.string(),
    notesContent: v.string(),
    pdfFileId: v.optional(v.id("uploadedFiles")),
    videoUrl: v.optional(v.string()),
    isPublished: v.boolean(),
    sortOrder: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_class_subject_pub", ["classId", "subjectId", "isPublished"])
    .index("by_teacher", ["teacherId"])
    .index("by_legacy_id", ["legacyId"]),

  moduleProgress: defineTable({
    legacyId: v.optional(v.string()),
    studentId: v.id("students"),
    moduleId: v.id("studyModules"),
    completed: v.boolean(),
    completedAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_student_module", ["studentId", "moduleId"])
    .index("by_legacy_id", ["legacyId"]),

  quizTests: defineTable({
    legacyId: v.optional(v.string()),
    classId: v.id("schoolClasses"),
    subjectId: v.id("subjects"),
    teacherId: v.id("users"),
    title: v.string(),
    description: v.optional(v.string()),
    durationMinutes: v.number(),
    passingScorePct: v.number(),
    maxAttempts: v.number(),
    isPublished: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_class_pub", ["classId", "isPublished"])
    .index("by_teacher", ["teacherId"])
    .index("by_legacy_id", ["legacyId"]),

  quizQuestions: defineTable({
    legacyId: v.optional(v.string()),
    testId: v.id("quizTests"),
    prompt: v.string(),
    options: v.array(v.string()),
    correctOption: v.number(),
    explanation: v.string(),
    marks: v.number(),
    sortOrder: v.number(),
  })
    .index("by_test_sort", ["testId", "sortOrder"])
    .index("by_legacy_id", ["legacyId"]),

  quizAttempts: defineTable({
    legacyId: v.optional(v.string()),
    testId: v.id("quizTests"),
    studentId: v.id("students"),
    status: v.string(),
    startedAt: v.number(),
    expiresAt: v.number(),
    submittedAt: v.optional(v.number()),
    answersJson: v.optional(v.string()),
    score: v.number(),
    totalMarks: v.number(),
    percentage: v.number(),
    passed: v.boolean(),
    tabSwitchCount: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_test_student_status", ["testId", "studentId", "status"])
    .index("by_student", ["studentId"])
    .index("by_legacy_id", ["legacyId"]),

  homeworks: defineTable({
    legacyId: v.optional(v.string()),
    classId: v.id("schoolClasses"),
    subjectId: v.id("subjects"),
    teacherId: v.id("users"),
    title: v.string(),
    description: v.string(),
    dueDate: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_class_due", ["classId", "dueDate"])
    .index("by_teacher", ["teacherId"])
    .index("by_legacy_id", ["legacyId"]),

  timetableEntries: defineTable({
    legacyId: v.optional(v.string()),
    classId: v.id("schoolClasses"),
    subjectId: v.id("subjects"),
    teacherId: v.id("users"),
    dayOfWeek: v.number(),
    startTime: v.string(),
    endTime: v.string(),
    room: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_class_day_start", ["classId", "dayOfWeek", "startTime"])
    .index("by_teacher", ["teacherId"])
    .index("by_legacy_id", ["legacyId"]),

  notices: defineTable({
    legacyId: v.optional(v.string()),
    title: v.string(),
    content: v.string(),
    audience: v.string(),
    priority: v.string(),
    publishedByUserId: v.id("users"),
    whatsappBroadcast: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_audience_created", ["audience", "createdAt"])
    .index("by_created", ["createdAt"])
    .index("by_legacy_id", ["legacyId"]),

  whatsAppLogs: defineTable({
    legacyId: v.optional(v.string()),
    recipientPhone: v.string(),
    recipientName: v.string(),
    templateName: v.string(),
    templateParams: v.optional(v.array(v.string())),
    isRetryable: v.optional(v.boolean()),
    renderedMessage: v.string(),
    qrImageDataUrl: v.optional(v.string()),
    upiDeepLink: v.optional(v.string()),
    providerMode: v.string(),
    status: v.string(),
    providerMessageId: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    relatedEntityType: v.optional(v.string()),
    relatedEntityId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_status_created", ["status", "createdAt"])
    .index("by_template", ["templateName"])
    .index("by_legacy_id", ["legacyId"]),

  whatsappQueueItems: defineTable({
    recipientPhone: v.string(),
    recipientName: v.string(),
    templateName: v.string(),
    templateParams: v.array(v.string()),
    renderedMessage: v.string(),
    qrImageDataUrl: v.optional(v.string()),
    upiDeepLink: v.optional(v.string()),
    relatedEntityType: v.optional(v.string()),
    relatedEntityId: v.optional(v.string()),
    feeInvoiceIdToMark: v.optional(v.string()),
    status: v.string(),
    attempts: v.number(),
    createdAt: v.number(),
    processedAt: v.optional(v.number()),
  }).index("by_status_created", ["status", "createdAt"]),

  auditLogs: defineTable({
    legacyId: v.optional(v.string()),
    actorUserId: v.optional(v.id("users")),
    actorRole: v.optional(v.string()),
    action: v.string(),
    targetEntity: v.string(),
    targetId: v.optional(v.string()),
    detailsJson: v.optional(v.string()),
    ipAddress: v.optional(v.string()),
    userAgent: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_action_created", ["action", "createdAt"])
    .index("by_actor_created", ["actorUserId", "createdAt"])
    .index("by_legacy_id", ["legacyId"]),
});
