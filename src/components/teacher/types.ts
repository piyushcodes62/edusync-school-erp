export interface TeacherStudentSummary {
  id: string;
  schoolId: string;
  name: string;
  dob: string;
  gender: string;
  status: string;
  parentName: string;
  parentWhatsapp: string;
}

export interface TeacherSubjectSummary {
  id: string;
  name: string;
  code: string;
  isClassTeacher: boolean;
}

export interface TeacherAssignedClass {
  id: string;
  name: string;
  section: string;
  displayName: string;
  academicYear: string;
  isClassTeacher: boolean;
  subjects: TeacherSubjectSummary[];
  students: TeacherStudentSummary[];
}

export interface TeacherAssignmentItem {
  id: string;
  classId: string;
  classDisplayName: string;
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  isClassTeacher: boolean;
}

export interface ExamTermItem {
  id: string;
  name: string;
  academicYear: string;
  isActive: boolean;
}

export type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "ON_LEAVE";

export interface AttendanceRow {
  studentId: string;
  schoolId: string;
  studentName: string;
  parentName: string;
  parentWhatsapp: string;
  status: AttendanceStatus | null;
  remarks: string | null;
  marked: boolean;
  notifiedAt: string | null;
  approvedLeave: boolean;
  leaveReason: string | null;
}

export interface MarkRow {
  studentId: string;
  schoolId: string;
  studentName: string;
  markId: string | null;
  marksObtained: number | null;
  maxMarks: number;
  grade: string | null;
  remarks: string | null;
  status: "DRAFT" | "PUBLISHED" | null;
  publishedAt: string | null;
}

export interface StudyModuleItem {
  id: string;
  classId: string;
  subjectId: string;
  teacherId: string;
  title: string;
  chapter: string;
  description: string;
  notesContent: string;
  pdfFileId: string | null;
  videoUrl: string | null;
  isPublished: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  completedCount?: number;
  schoolClass: { id: string; displayName: string };
  subject: { id: string; name: string; code: string };
}

export interface QuizQuestionItem {
  id?: string;
  testId?: string;
  prompt: string;
  options: [string, string, string, string];
  correctOption: number;
  explanation: string;
  marks: number;
  sortOrder?: number;
}

export interface QuizTestItem {
  id: string;
  classId: string;
  subjectId: string;
  teacherId: string;
  title: string;
  description: string | null;
  durationMinutes: number;
  passingScorePct: number;
  maxAttempts: number;
  isPublished: boolean;
  createdAt: string;
  attemptCount?: number;
  schoolClass: { id: string; displayName: string };
  subject: { id: string; name: string; code: string };
  questions: Array<{
    id: string;
    testId: string;
    prompt: string;
    options: string[];
    correctOption: number;
    explanation: string;
    marks: number;
    sortOrder: number;
  }>;
}

export interface TestAnalyticsResponse {
  test: {
    id: string;
    title: string;
    durationMinutes: number;
    passingScorePct: number;
    maxAttempts: number;
    isPublished: boolean;
    schoolClass: { id: string; displayName: string };
    subject: { id: string; name: string; code: string };
    questionCount: number;
    totalMarks: number;
  };
  analytics: {
    totalAttempts: number;
    submittedCount: number;
    inProgressCount: number;
    passCount: number;
    failCount: number;
    passRatePct: number;
    averageScore: number;
    averagePercentage: number;
    highestPercentage: number;
    lowestPercentage: number;
  };
  attempts: Array<{
    id: string;
    studentId: string;
    schoolId: string;
    studentName: string;
    status: "IN_PROGRESS" | "SUBMITTED";
    startedAt: string;
    expiresAt: string;
    submittedAt: string | null;
    score: number;
    totalMarks: number;
    percentage: number;
    passed: boolean;
    tabSwitchCount: number;
  }>;
}

export interface HomeworkItem {
  id: string;
  classId: string;
  subjectId: string;
  teacherId: string;
  title: string;
  description: string;
  dueDate: string;
  createdAt: string;
  schoolClass: { id: string; displayName: string };
  subject: { id: string; name: string; code: string };
}

export interface TimetableEntryItem {
  id: string;
  classId: string;
  subjectId: string;
  teacherId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  room: string | null;
  schoolClass: { id: string; displayName: string };
  subject: { id: string; name: string; code: string };
  teacher: { id: string; name: string };
}

export interface LeaveApplicationItem {
  id: string;
  studentId: string;
  classId: string;
  startDate: string;
  endDate: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewedByUserId: string | null;
  reviewRemarks: string | null;
  reviewedAt: string | null;
  createdAt: string;
  student: {
    id: string;
    schoolId: string;
    name: string;
    parentName: string;
    parentWhatsapp: string;
  };
  schoolClass: {
    id: string;
    displayName: string;
  };
}
