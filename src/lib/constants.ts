export const ROLES = {
  ADMIN: "ADMIN",
  TEACHER: "TEACHER",
  PARENT_STUDENT: "PARENT_STUDENT",
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];
export const ROLE_VALUES: readonly Role[] = [
  ROLES.ADMIN,
  ROLES.TEACHER,
  ROLES.PARENT_STUDENT,
];

export const GENDERS = {
  MALE: "MALE",
  FEMALE: "FEMALE",
  OTHER: "OTHER",
} as const;

export type Gender = (typeof GENDERS)[keyof typeof GENDERS];
export const GENDER_VALUES: readonly Gender[] = [
  GENDERS.MALE,
  GENDERS.FEMALE,
  GENDERS.OTHER,
];

export const STUDENT_STATUSES = {
  ACTIVE: "ACTIVE",
  INACTIVE: "INACTIVE",
  WITHDRAWN: "WITHDRAWN",
  ALUMNI: "ALUMNI",
} as const;
export type StudentStatus =
  (typeof STUDENT_STATUSES)[keyof typeof STUDENT_STATUSES];

export const ENROLLMENT_SOURCES = {
  ADMISSION: "ADMISSION",
  LEGACY_DIRECT: "LEGACY_DIRECT",
  CSV_IMPORT: "CSV_IMPORT",
} as const;
export type EnrollmentSource =
  (typeof ENROLLMENT_SOURCES)[keyof typeof ENROLLMENT_SOURCES];

export function isStudentActive(student: { status?: string }): boolean {
  return !student.status || student.status === STUDENT_STATUSES.ACTIVE;
}

export const ADMISSION_STATUSES = {
  PENDING_PAYMENT: "PENDING_PAYMENT",
  UNDER_REVIEW: "UNDER_REVIEW",
  CONFIRMED: "CONFIRMED",
  REJECTED: "REJECTED",
} as const;
export type AdmissionStatus =
  (typeof ADMISSION_STATUSES)[keyof typeof ADMISSION_STATUSES];

export const INVOICE_STATUSES = {
  PENDING: "PENDING",
  UNDER_REVIEW: "UNDER_REVIEW",
  OVERDUE: "OVERDUE",
  PAID: "PAID",
} as const;
export type InvoiceStatus =
  (typeof INVOICE_STATUSES)[keyof typeof INVOICE_STATUSES];

export const PAYMENT_TARGET_TYPES = {
  ADMISSION: "ADMISSION",
  FEE_INVOICE: "FEE_INVOICE",
} as const;
export type PaymentTargetType =
  (typeof PAYMENT_TARGET_TYPES)[keyof typeof PAYMENT_TARGET_TYPES];

export const PAYMENT_METHODS = {
  UPI_UTR: "UPI_UTR",
  RAZORPAY: "RAZORPAY",
  CASHFREE: "CASHFREE",
  DEMO: "DEMO",
} as const;
export type PaymentMethod =
  (typeof PAYMENT_METHODS)[keyof typeof PAYMENT_METHODS];

export const PAYMENT_STATUSES = {
  INITIATED: "INITIATED",
  UNDER_REVIEW: "UNDER_REVIEW",
  PAID: "PAID",
  FAILED: "FAILED",
  REJECTED: "REJECTED",
} as const;
export type PaymentStatus =
  (typeof PAYMENT_STATUSES)[keyof typeof PAYMENT_STATUSES];

export const ATTENDANCE_STATUSES = {
  PRESENT: "PRESENT",
  ABSENT: "ABSENT",
  LATE: "LATE",
  ON_LEAVE: "ON_LEAVE",
} as const;
export type AttendanceStatus =
  (typeof ATTENDANCE_STATUSES)[keyof typeof ATTENDANCE_STATUSES];
export const ATTENDANCE_STATUS_VALUES: readonly AttendanceStatus[] = [
  ATTENDANCE_STATUSES.PRESENT,
  ATTENDANCE_STATUSES.ABSENT,
  ATTENDANCE_STATUSES.LATE,
  ATTENDANCE_STATUSES.ON_LEAVE,
];

export const LEAVE_STATUSES = {
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
} as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[keyof typeof LEAVE_STATUSES];

export const EXAM_MARK_STATUSES = {
  DRAFT: "DRAFT",
  PUBLISHED: "PUBLISHED",
} as const;
export type ExamMarkStatus =
  (typeof EXAM_MARK_STATUSES)[keyof typeof EXAM_MARK_STATUSES];

export const QUIZ_ATTEMPT_STATUSES = {
  IN_PROGRESS: "IN_PROGRESS",
  SUBMITTED: "SUBMITTED",
} as const;
export type QuizAttemptStatus =
  (typeof QUIZ_ATTEMPT_STATUSES)[keyof typeof QUIZ_ATTEMPT_STATUSES];

export const NOTICE_AUDIENCES = {
  ALL: "ALL",
  TEACHERS: "TEACHERS",
  PARENTS: "PARENTS",
} as const;
export type NoticeAudience =
  (typeof NOTICE_AUDIENCES)[keyof typeof NOTICE_AUDIENCES];
export const NOTICE_AUDIENCE_VALUES: readonly NoticeAudience[] = [
  NOTICE_AUDIENCES.ALL,
  NOTICE_AUDIENCES.TEACHERS,
  NOTICE_AUDIENCES.PARENTS,
];

export const NOTICE_PRIORITIES = {
  NORMAL: "NORMAL",
  HIGH: "HIGH",
} as const;
export type NoticePriority =
  (typeof NOTICE_PRIORITIES)[keyof typeof NOTICE_PRIORITIES];

export const UPLOAD_PURPOSES = {
  ADMISSION_DOC: "ADMISSION_DOC",
  ADMISSION_PHOTO: "ADMISSION_PHOTO",
  PAYMENT_PROOF: "PAYMENT_PROOF",
  MODULE_PDF: "MODULE_PDF",
} as const;
export type UploadPurpose =
  (typeof UPLOAD_PURPOSES)[keyof typeof UPLOAD_PURPOSES];
export const UPLOAD_PURPOSE_VALUES: readonly UploadPurpose[] = [
  UPLOAD_PURPOSES.ADMISSION_DOC,
  UPLOAD_PURPOSES.ADMISSION_PHOTO,
  UPLOAD_PURPOSES.PAYMENT_PROOF,
  UPLOAD_PURPOSES.MODULE_PDF,
];

export const WHATSAPP_TEMPLATES = {
  ATTENDANCE_UPDATE: "attendance_update",
  MONTHLY_FEE_UPI_NOTICE: "monthly_fee_upi_notice",
  ADMISSION_CONFIRMED: "admission_confirmed",
  FEE_RECEIPT_CONFIRMED: "fee_receipt_confirmed",
  SCHOOL_ANNOUNCEMENT: "school_announcement",
} as const;
export type WhatsAppTemplateName =
  (typeof WHATSAPP_TEMPLATES)[keyof typeof WHATSAPP_TEMPLATES];

export const WHATSAPP_PROVIDER_MODES = {
  SANDBOX: "SANDBOX",
  META_CLOUD: "META_CLOUD",
} as const;
export type WhatsAppProviderMode =
  (typeof WHATSAPP_PROVIDER_MODES)[keyof typeof WHATSAPP_PROVIDER_MODES];

export const WHATSAPP_STATUSES = {
  SIMULATED: "SIMULATED",
  SENT: "SENT",
  FAILED: "FAILED",
} as const;
export type WhatsAppStatus =
  (typeof WHATSAPP_STATUSES)[keyof typeof WHATSAPP_STATUSES];

export const AUDIT_ACTIONS = {
  AUTH_SUCCESS: "AUTH_SUCCESS",
  AUTH_FAILURE: "AUTH_FAILURE",
  AUTH_LOCKOUT: "AUTH_LOCKOUT",
  AUTH_LOGOUT: "AUTH_LOGOUT",
  PASSWORD_CHANGED: "PASSWORD_CHANGED",
  SCHOOL_ID_ISSUED: "SCHOOL_ID_ISSUED",
  ADMISSION_SUBMITTED: "ADMISSION_SUBMITTED",
  PAYMENT_UTR_SUBMITTED: "PAYMENT_UTR_SUBMITTED",
  PAYMENT_VERIFIED: "PAYMENT_VERIFIED",
  PAYMENT_REJECTED: "PAYMENT_REJECTED",
  WEBHOOK_SETTLED: "WEBHOOK_SETTLED",
  MARKS_UPDATED: "MARKS_UPDATED",
  MARKS_PUBLISHED: "MARKS_PUBLISHED",
  SETTINGS_UPDATED: "SETTINGS_UPDATED",
  WHATSAPP_BROADCAST: "WHATSAPP_BROADCAST",
  WHATSAPP_RETRY: "WHATSAPP_RETRY",
  USER_LOCK_UPDATED: "USER_LOCK_UPDATED",
  USER_PASSWORD_RESET: "USER_PASSWORD_RESET",
  STUDENT_LEGACY_ENROLLED: "STUDENT_LEGACY_ENROLLED",
  STUDENT_BULK_IMPORTED: "STUDENT_BULK_IMPORTED",
  STUDENT_UPDATED: "STUDENT_UPDATED",
  STUDENT_STATUS_CHANGED: "STUDENT_STATUS_CHANGED",
  TEACHER_CREATED: "TEACHER_CREATED",
  TEACHER_UPDATED: "TEACHER_UPDATED",
  TEACHER_ARCHIVED: "TEACHER_ARCHIVED",
  TEACHER_REACTIVATED: "TEACHER_REACTIVATED",
  ATTENDANCE_SAVED: "ATTENDANCE_SAVED",
  LEAVE_REVIEWED: "LEAVE_REVIEWED",
} as const;

export const SESSION_COOKIE_NAME = "skolora_session";
export const ADMISSION_ACCESS_COOKIE_NAME = "skolora_admission_token";
export const SESSION_MAX_AGE_SECONDS = 28800; // 8 hours
export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const QUIZ_SUBMIT_GRACE_MS = 30_000; // 30 seconds

export const ALLOWED_UPLOAD_MIMES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type AllowedUploadMime = (typeof ALLOWED_UPLOAD_MIMES)[number];

export function computeGrade(marksObtained: number, maxMarks: number): string {
  if (maxMarks <= 0) return "F";
  const pct = (marksObtained / maxMarks) * 100;
  if (pct >= 90) return "A+";
  if (pct >= 80) return "A";
  if (pct >= 70) return "B+";
  if (pct >= 60) return "B";
  if (pct >= 50) return "C";
  if (pct >= 40) return "D";
  return "F";
}
