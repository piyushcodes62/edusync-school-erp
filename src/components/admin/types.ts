export type AdminTabKey =
  | "overview"
  | "admissions"
  | "academics"
  | "fees"
  | "whatsapp"
  | "notices"
  | "security";

export interface AdminUserInfo {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface AnalyticsTransactionSummary {
  id: string;
  status: string;
  method: string;
  utrNumber: string | null;
  proofFileId: string | null;
}

export interface RecentAdmissionItem {
  id: string;
  applicationNumber: string;
  studentName: string;
  parentName: string;
  parentWhatsapp: string;
  feeAmountInr: number;
  status: string;
  schoolId: string | null;
  createdAt: string;
  schoolClass: {
    id: string;
    displayName: string;
  };
  transactions: AnalyticsTransactionSummary[];
}

export interface DefaulterInvoiceItem {
  id: string;
  invoiceRef: string;
  billingMonth: string;
  title: string;
  baseAmountInr: number;
  lateFeeInr: number;
  totalAmountInr: number;
  dueDate: string;
  status: string;
  lastReminderAt: string | null;
  student: {
    id: string;
    schoolId: string;
    name: string;
    parentName: string;
    parentWhatsapp: string;
    parentEmail: string;
    schoolClass: {
      id: string;
      displayName: string;
    };
  };
  transactions: AnalyticsTransactionSummary[];
}

export interface MonthlySeriesPoint {
  billingMonth: string;
  collectedInr: number;
  pendingInr: number;
  paidCount: number;
  unpaidCount: number;
}

export interface AdminAnalyticsResponse {
  activeStudentsCount: number;
  pendingVerificationsCount: number;
  todayAttendance: {
    date: string;
    totalMarked: number;
    presentCount: number;
    lateCount: number;
    absentCount: number;
    onLeaveCount: number;
    attendancePct: number;
  };
  feesSummary: {
    billingMonth: string;
    collectedInr: number;
    pendingInr: number;
    totalInr: number;
  };
  monthlySeries: MonthlySeriesPoint[];
  recentAdmissions: RecentAdmissionItem[];
  defaulters: DefaulterInvoiceItem[];
}

export interface AdmissionTransactionItem {
  id: string;
  targetType: string;
  amountInr: number;
  method: string;
  status: string;
  utrNumber: string | null;
  proofFileId: string | null;
  gatewayPaymentId: string | null;
  verifiedByUserId: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
}

export interface AdmissionApplicationItem {
  id: string;
  applicationNumber: string;
  studentName: string;
  dob: string;
  gender: string;
  classId: string;
  parentName: string;
  parentWhatsapp: string;
  parentEmail: string;
  address: string;
  birthCertFileId: string | null;
  photoFileId: string | null;
  feeAmountInr: number;
  status: string;
  schoolId: string | null;
  studentId: string | null;
  rejectionReason: string | null;
  createdAt: string;
  schoolClass: {
    id: string;
    name: string;
    section: string;
    displayName: string;
    academicYear: string;
    admissionFeeInr: number;
  };
  transactions: AdmissionTransactionItem[];
}

export interface AdminStudentItem {
  id: string;
  schoolId: string;
  name: string;
  dob: string;
  gender: string;
  classId: string;
  parentName: string;
  parentWhatsapp: string;
  parentEmail: string;
  address?: string;
  rollNumber?: string | null;
  bloodGroup?: string | null;
  photoFileId?: string | null;
  status: string;
  enrollmentSource?: string;
  portalAccessEnabled?: boolean;
  withdrawnAt?: string | null;
  withdrawalReason?: string | null;
  admittedAt: string;
  idCardUrl: string;
  schoolClass: {
    id: string;
    name: string;
    section: string;
    displayName: string;
    academicYear: string;
  };
}

export interface SubjectItem {
  id: string;
  name: string;
  code: string;
  classId: string;
  createdAt: string;
  schoolClass?: {
    id: string;
    displayName: string;
    academicYear?: string;
  };
}

export interface SchoolClassItem {
  id: string;
  name: string;
  section: string;
  displayName: string;
  academicYear: string;
  admissionFeeInr: number;
  monthlyFeeInr: number;
  subjects: SubjectItem[];
  _count: {
    students: number;
    subjects: number;
  };
}

export interface TeacherAssignmentItem {
  id: string;
  teacherId: string;
  classId: string;
  subjectId: string;
  isClassTeacher: boolean;
  schoolClass: {
    id: string;
    displayName: string;
    academicYear: string;
  };
  subject: {
    id: string;
    name: string;
    code: string;
  };
}

export interface TeacherItem {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  qualification?: string | null;
  designation?: string | null;
  archivedAt?: string | null;
  archiveReason?: string | null;
  role: string;
  isActive: boolean;
  mustChangePassword: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  teacherAssignments: TeacherAssignmentItem[];
}

export interface ExamTermItem {
  id: string;
  name: string;
  academicYear: string;
  isActive: boolean;
  createdAt: string;
}

export interface SchoolSettingsItem {
  id: string;
  schoolName: string;
  schoolCode: string;
  upiId: string;
  payeeName: string;
  requireDobForResults: boolean;
  lateFeePerDay: number;
  monthlyDueDay: number;
  updatedAt: string;
}

export interface FeeInvoiceItem {
  id: string;
  invoiceRef: string;
  studentId: string;
  billingMonth: string;
  title: string;
  breakdownJson: string;
  baseAmountInr: number;
  lateFeeInr: number;
  totalAmountInr: number;
  dueDate: string;
  status: string;
  paidAt: string | null;
  lastReminderAt: string | null;
  createdAt: string;
  student: {
    id: string;
    schoolId: string;
    name: string;
    parentName: string;
    parentWhatsapp: string;
    parentEmail: string;
    schoolClass: {
      id: string;
      displayName: string;
    };
  };
  transactions: Array<{
    id: string;
    amountInr: number;
    method: string;
    status: string;
    utrNumber: string | null;
    proofFileId: string | null;
    rejectionReason: string | null;
    verifiedAt: string | null;
    createdAt: string;
  }>;
}

export interface WhatsAppLogItem {
  id: string;
  recipientPhone: string;
  recipientName: string;
  templateName: string;
  renderedMessage: string;
  qrImageDataUrl: string | null;
  upiDeepLink: string | null;
  providerMode: string;
  status: string;
  providerMessageId: string | null;
  errorMessage: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  createdAt: string;
}

export interface NoticeItem {
  id: string;
  title: string;
  content: string;
  audience: string;
  priority: string;
  publishedByUserId: string;
  whatsappBroadcast: boolean;
  createdAt: string;
  publishedBy: {
    id: string;
    name: string;
    role: string;
  };
}

export interface AuditLogItem {
  id: string;
  actorUserId: string | null;
  actorRole: string | null;
  action: string;
  targetEntity: string;
  targetId: string | null;
  detailsJson: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface SecurityUserItem {
  id: string;
  email: string;
  name: string;
  role: string;
  isActive: boolean;
  lockedUntil: string | null;
  failedLoginAttempts: number;
  lastLoginAt: string | null;
  createdAt: string;
}
