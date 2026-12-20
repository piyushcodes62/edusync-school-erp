export type AttendanceStatusType = "PRESENT" | "ABSENT" | "LATE" | "ON_LEAVE";

export interface PortalStudentSummary {
  id: string;
  schoolId: string;
  name: string;
  dob: string;
  gender: string;
  classId: string;
  classDisplayName: string;
  academicYear: string;
  parentName: string;
  parentWhatsapp: string;
  status: string;
}

export interface PortalSiblingSummary {
  id: string;
  schoolId: string;
  name: string;
  classDisplayName: string;
  status: string;
}

export interface PortalOverviewData {
  schoolName: string;
  student: PortalStudentSummary;
  siblings: PortalSiblingSummary[];
  todayAttendance: {
    date: string;
    status: AttendanceStatusType | null;
    remarks: string | null;
    marked: boolean;
  };
  feesSummary: {
    pendingCount: number;
    totalPendingInr: number;
    invoices: Array<{
      id: string;
      invoiceRef: string;
      billingMonth: string;
      title: string;
      totalAmountInr: number;
      dueDate: string;
      status: string;
    }>;
  };
  upcomingHomework: Array<{
    id: string;
    title: string;
    description: string;
    dueDate: string;
    subject: { id: string; name: string; code: string };
    teacher: { id: string; name: string };
  }>;
  availableTests: Array<{
    id: string;
    title: string;
    description: string | null;
    durationMinutes: number;
    passingScorePct: number;
    maxAttempts: number;
    questionCount: number;
    subject: { id: string; name: string; code: string };
  }>;
  notices: Array<{
    id: string;
    title: string;
    content: string;
    audience: string;
    priority: string;
    createdAt: string;
  }>;
}
