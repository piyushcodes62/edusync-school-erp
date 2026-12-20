"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BookMarked,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  GraduationCap,
  Inbox,
  Loader2,
  LogOut,
  RefreshCw,
} from "lucide-react";
import { AttendanceManager } from "./AttendanceManager";
import { HomeworkManager } from "./HomeworkManager";
import { LeaveApprovalsManager } from "./LeaveApprovalsManager";
import { MarksEntryManager } from "./MarksEntryManager";
import { ModulePublisher } from "./ModulePublisher";
import { TestBuilderManager } from "./TestBuilderManager";
import { TimetableManager } from "./TimetableManager";
import type {
  ExamTermItem,
  TeacherAssignedClass,
  TeacherAssignmentItem,
} from "./types";

interface TeacherDashboardShellProps {
  teacher: {
    id: string;
    name: string;
    email: string;
  };
}

type TeacherTab =
  | "attendance"
  | "marks"
  | "modules"
  | "tests"
  | "homework"
  | "timetable"
  | "leaves";

const TABS: Array<{
  id: TeacherTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "attendance", label: "Attendance", icon: CalendarCheck },
  { id: "marks", label: "Marks & Results", icon: ClipboardCheck },
  { id: "modules", label: "Modules", icon: BookOpen },
  { id: "tests", label: "Tests & Analytics", icon: ClipboardList },
  { id: "homework", label: "Homework", icon: BookMarked },
  { id: "timetable", label: "Timetable", icon: CalendarDays },
  { id: "leaves", label: "Leave Requests", icon: Inbox },
];

export function TeacherDashboardShell({ teacher }: TeacherDashboardShellProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TeacherTab>("attendance");
  const [classes, setClasses] = useState<TeacherAssignedClass[]>([]);
  const [assignments, setAssignments] = useState<TeacherAssignmentItem[]>([]);
  const [examTerms, setExamTerms] = useState<ExamTermItem[]>([]);
  const [pendingLeaveCount, setPendingLeaveCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState<boolean>(false);

  const fetchPendingLeaveCount = useCallback(async () => {
    try {
      const res = await fetch("/api/teacher/leaves?status=PENDING", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.leaves)) {
        setPendingLeaveCount(data.leaves.length);
      }
    } catch {
      // non-fatal badge fetch
    }
  }, []);

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/teacher/classes", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        if (data?.error === "PASSWORD_CHANGE_REQUIRED") {
          router.push("/change-password");
          return;
        }
        throw new Error(data.error ?? "Failed to load teacher workspace");
      }
      setClasses(Array.isArray(data.classes) ? data.classes : []);
      setAssignments(Array.isArray(data.assignments) ? data.assignments : []);
      setExamTerms(Array.isArray(data.examTerms) ? data.examTerms : []);
      await fetchPendingLeaveCount();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load teacher workspace"
      );
    } finally {
      setLoading(false);
    }
  }, [fetchPendingLeaveCount, router]);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
                <GraduationCap className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-base font-bold text-slate-900 sm:text-lg">
                    EduSync Teacher Workspace
                  </h1>
                  <span className="hidden rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 sm:inline-block">
                    Faculty
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  {teacher.name} • {teacher.email}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void loadInitialData()}
                disabled={loading}
                title="Refresh assigned classes"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
                <span className="hidden sm:inline">Refresh</span>
              </button>

              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={loggingOut}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
              >
                {loggingOut ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <LogOut className="h-3.5 w-3.5" />
                )}
                Logout
              </button>
            </div>
          </div>

          {/* Assigned Class/Subject Scope Pills */}
          {assignments.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pb-2.5 text-xs">
              <span className="font-semibold text-slate-500">Assigned:</span>
              {assignments.map((a) => (
                <span
                  key={a.id}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-medium text-slate-700"
                >
                  <span className="font-semibold text-indigo-700">
                    {a.classDisplayName}
                  </span>
                  <span>•</span>
                  <span>{a.subjectName}</span>
                </span>
              ))}
            </div>
          )}

          {/* Mobile-Responsive Tab Navigation */}
          <nav
            aria-label="Teacher dashboard sections"
            className="-mb-px flex gap-1 overflow-x-auto pb-1 sm:gap-2"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  aria-current={isActive ? "page" : undefined}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-t-lg border-b-2 px-3 py-2.5 text-xs font-semibold transition sm:px-3.5 sm:text-sm ${
                    isActive
                      ? "border-indigo-600 bg-indigo-50/50 text-indigo-700"
                      : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.id === "leaves" && pendingLeaveCount > 0 && (
                    <span className="ml-0.5 inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {pendingLeaveCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {loading ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-20 text-sm text-slate-500 shadow-sm">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
            Loading your assigned classes &amp; academic data...
          </div>
        ) : error ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-5 w-5 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadInitialData()}
              className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            {activeTab === "attendance" && (
              <AttendanceManager classes={classes} />
            )}
            {activeTab === "marks" && (
              <MarksEntryManager classes={classes} examTerms={examTerms} />
            )}
            {activeTab === "modules" && <ModulePublisher classes={classes} />}
            {activeTab === "tests" && <TestBuilderManager classes={classes} />}
            {activeTab === "homework" && <HomeworkManager classes={classes} />}
            {activeTab === "timetable" && (
              <TimetableManager classes={classes} />
            )}
            {activeTab === "leaves" && (
              <LeaveApprovalsManager
                classes={classes}
                onLeavesChanged={() => void fetchPendingLeaveCount()}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
