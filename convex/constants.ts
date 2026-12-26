export const ROLES = {
  ADMIN: "ADMIN",
  TEACHER: "TEACHER",
  PARENT_STUDENT: "PARENT_STUDENT",
} as const;

export const STUDENT_STATUSES = {
  ACTIVE: "ACTIVE",
  INACTIVE: "INACTIVE",
  WITHDRAWN: "WITHDRAWN",
  ALUMNI: "ALUMNI",
} as const;

export const ENROLLMENT_SOURCES = {
  ADMISSION: "ADMISSION",
  LEGACY_DIRECT: "LEGACY_DIRECT",
  CSV_IMPORT: "CSV_IMPORT",
} as const;

export function isStudentActive(student: { status?: string }): boolean {
  return !student.status || student.status === STUDENT_STATUSES.ACTIVE;
}

export const ADMISSION_STATUSES = {
  PENDING_PAYMENT: "PENDING_PAYMENT",
  UNDER_REVIEW: "UNDER_REVIEW",
  CONFIRMED: "CONFIRMED",
  REJECTED: "REJECTED",
} as const;

export const PAYMENT_TARGET_TYPES = {
  ADMISSION: "ADMISSION",
  FEE_INVOICE: "FEE_INVOICE",
} as const;

export const PAYMENT_METHODS = {
  UPI_UTR: "UPI_UTR",
  RAZORPAY: "RAZORPAY",
  CASHFREE: "CASHFREE",
  DEMO: "DEMO",
} as const;

export const UPLOAD_PURPOSES = {
  ADMISSION_DOC: "ADMISSION_DOC",
  ADMISSION_PHOTO: "ADMISSION_PHOTO",
  PAYMENT_PROOF: "PAYMENT_PROOF",
  MODULE_PDF: "MODULE_PDF",
} as const;

export const PAYMENT_STATUSES = {
  INITIATED: "INITIATED",
  UNDER_REVIEW: "UNDER_REVIEW",
  PAID: "PAID",
  FAILED: "FAILED",
  REJECTED: "REJECTED",
} as const;

export const INVOICE_STATUSES = {
  PENDING: "PENDING",
  UNDER_REVIEW: "UNDER_REVIEW",
  OVERDUE: "OVERDUE",
  PAID: "PAID",
} as const;

export const ATTENDANCE_STATUSES = {
  PRESENT: "PRESENT",
  ABSENT: "ABSENT",
  LATE: "LATE",
  ON_LEAVE: "ON_LEAVE",
} as const;

export const LEAVE_STATUSES = {
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
} as const;

export const EXAM_MARK_STATUSES = {
  DRAFT: "DRAFT",
  PUBLISHED: "PUBLISHED",
} as const;

export const QUIZ_ATTEMPT_STATUSES = {
  IN_PROGRESS: "IN_PROGRESS",
  SUBMITTED: "SUBMITTED",
} as const;

export const NOTICE_AUDIENCES = {
  ALL: "ALL",
  TEACHERS: "TEACHERS",
  PARENTS: "PARENTS",
} as const;

export const DEMO_RESERVED_EMAILS: readonly string[] = [
  "admin@skolora.school",
  "anita.sharma@skolora.school",
  "rahul.verma@skolora.school",
  "parent.aarav@skolora.school",
  "parent.diya@skolora.school",
  "parent.kabir@skolora.school",
];

export const MAX_PAGINATION_LIMIT = 100;

export function clampPageLimit(limit: number | undefined, fallback = 50): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) return fallback;
  return Math.min(Math.max(1, Math.floor(limit)), MAX_PAGINATION_LIMIT);
}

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
