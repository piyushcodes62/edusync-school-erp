"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Award,
  Bell,
  BookOpen,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Home,
  IdCard,
  IndianRupee,
  Users,
} from "lucide-react";
import { AttendanceLeaveTab } from "@/components/portal/AttendanceLeaveTab";
import { FeesLedgerTab } from "@/components/portal/FeesLedgerTab";
import { HomeworkTimetableTab } from "@/components/portal/HomeworkTimetableTab";
import type { PortalOverviewData } from "@/components/portal/PortalTypes";
import { ResultsTab } from "@/components/portal/ResultsTab";

type PortalTabKey =
  | "overview"
  | "attendance"
  | "fees"
  | "results"
  | "homework";

const TABS: Array<{
  key: PortalTabKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: "overview", label: "Overview", icon: Home },
  { key: "attendance", label: "Attendance & Leave", icon: Calendar },
  { key: "fees", label: "Fees & UPI", icon: IndianRupee },
  { key: "results", label: "Results", icon: Award },
  { key: "homework", label: "Homework & Schedule", icon: CalendarClock },
];

export function PortalOverviewClient({
  demoPaymentsEnabled,
  initialTab,
}: {
  demoPaymentsEnabled: boolean;
  initialTab?: string;
}) {
  const validTab = TABS.some((t) => t.key === initialTab)
    ? (initialTab as PortalTabKey)
    : "overview";

  const [activeTab, setActiveTab] = useState<PortalTabKey>(validTab);
  const [selectedStudentId, setSelectedStudentId] = useState<
    string | undefined
  >(undefined);
  const [overview, setOverview] = useState<PortalOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = selectedStudentId
        ? `?studentId=${encodeURIComponent(selectedStudentId)}`
        : "";
      const res = await fetch(`/api/portal/overview${qs}`);
      const json = (await res.json().catch(() => ({}))) as PortalOverviewData & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to load portal overview");
      }
      setOverview(json);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load portal overview"
      );
    } finally {
      setLoading(false);
    }
  }, [selectedStudentId]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  if (loading && !overview) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading your student portal...
      </div>
    );
  }

  if (error || !overview) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {error ?? "Unable to load student profile."}
      </div>
    );
  }

  const { student, siblings, todayAttendance, feesSummary, notices } = overview;
  const studentQuery = student?.id
    ? `?studentId=${encodeURIComponent(student.id)}`
    : "";
  const modulesHref = `/portal/modules${studentQuery}`;
  const testsHref = `/portal/tests${studentQuery}`;

  const attendanceBadge =
    todayAttendance.status === "PRESENT"
      ? {
          label: "Present Today",
          cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
          icon: CheckCircle2,
        }
      : todayAttendance.status === "ABSENT"
      ? {
          label: "Absent Today",
          cls: "bg-rose-50 text-rose-700 border-rose-200",
          icon: AlertTriangle,
        }
      : todayAttendance.status === "LATE"
      ? {
          label: "Late Today",
          cls: "bg-amber-50 text-amber-800 border-amber-200",
          icon: Clock,
        }
      : todayAttendance.status === "ON_LEAVE"
      ? {
          label: "On Approved Leave",
          cls: "bg-sky-50 text-sky-700 border-sky-200",
          icon: Calendar,
        }
      : {
          label: "Not Marked Yet",
          cls: "bg-slate-100 text-slate-600 border-slate-200",
          icon: Clock,
        };

  const AttIcon = attendanceBadge.icon;

  return (
    <div className="space-y-5">
      {/* Sibling Switcher (only shown if parent has >1 linked student) */}
      {siblings.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <Users className="h-4 w-4 text-indigo-600" />
            <span>Switch Student:</span>
          </span>
          {siblings.map((sib) => (
            <button
              key={sib.id}
              type="button"
              onClick={() => setSelectedStudentId(sib.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                sib.id === student.id
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {sib.name} ({sib.schoolId})
            </button>
          ))}
        </div>
      )}

      {/* Mobile-First Horizontal Scrollable Tab Switcher */}
      <div
        role="tablist"
        aria-label="Portal sections"
        className="flex gap-2 overflow-x-auto pb-1 no-scrollbar"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-semibold transition ${
                active
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              {tab.key === "fees" && feesSummary.pendingCount > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    active
                      ? "bg-white/20 text-white"
                      : "bg-rose-100 text-rose-700"
                  }`}
                >
                  {feesSummary.pendingCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          {/* Pending Fee Alert Banner */}
          {feesSummary.pendingCount > 0 && (
            <div className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-amber-950">
                    {feesSummary.pendingCount} Pending Fee Invoice
                    {feesSummary.pendingCount > 1 ? "s" : ""} • ₹
                    {feesSummary.totalPendingInr.toLocaleString("en-IN")} Due
                  </p>
                  <p className="text-xs text-amber-800">
                    Pay instantly via dynamic School UPI QR or submit your UTR
                    reference.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab("fees")}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-amber-700"
              >
                <IndianRupee className="h-3.5 w-3.5" />
                <span>Pay Fees Now</span>
              </button>
            </div>
          )}

          {/* Top Grid: Digital Student ID Card + Quick Status & Actions */}
          <div className="grid gap-6 lg:grid-cols-5">
            {/* Digital Student ID Card Preview */}
            <div className="lg:col-span-3 rounded-2xl border-2 border-indigo-200 bg-white p-5 sm:p-6 text-slate-900 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-indigo-700">
                    {overview.schoolName}
                  </p>
                  <h1 className="mt-1 text-xl font-extrabold text-slate-900 sm:text-2xl">
                    {student.name}
                  </h1>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
                  <IdCard className="h-3.5 w-3.5" />
                  <span>Digital ID</span>
                </span>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 text-xs">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-slate-500 text-[11px]">School ID</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                    {student.schoolId}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-slate-500 text-[11px]">Class</p>
                  <p className="mt-0.5 text-sm font-bold text-slate-900">
                    {student.classDisplayName}
                  </p>
                </div>
                <div className="col-span-2 sm:col-span-1 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-slate-500 text-[11px]">Date of Birth</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                    {student.dob}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                <div className="text-xs text-slate-600">
                  Guardian:{" "}
                  <span className="font-semibold text-slate-900">
                    {student.parentName}
                  </span>
                </div>
                <a
                  href={`/api/portal/id-card?studentId=${encodeURIComponent(
                    student.id
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download ID Card PDF</span>
                </a>
              </div>
            </div>

            {/* Today's Attendance & Quick Learning Links */}
            <div className="lg:col-span-2 flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Today&apos;s Status ({todayAttendance.date})
                </p>
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${attendanceBadge.cls}`}
                  >
                    <AttIcon className="h-3.5 w-3.5" />
                    <span>{attendanceBadge.label}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab("attendance")}
                    className="text-xs font-semibold text-indigo-600 hover:underline"
                  >
                    View Calendar →
                  </button>
                </div>
                {todayAttendance.remarks && (
                  <p className="mt-2 text-xs text-slate-600">
                    Note: {todayAttendance.remarks}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
                <Link
                  href={modulesHref}
                  className="flex flex-col gap-1 rounded-xl border border-slate-200 bg-slate-50/70 p-3 transition hover:border-indigo-300 hover:bg-indigo-50/40"
                >
                  <BookOpen className="h-4 w-4 text-indigo-600" />
                  <span className="text-xs font-bold text-slate-900">
                    Study Modules
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Notes & Video
                  </span>
                </Link>
                <Link
                  href={testsHref}
                  className="flex flex-col gap-1 rounded-xl border border-slate-200 bg-slate-50/70 p-3 transition hover:border-indigo-300 hover:bg-indigo-50/40"
                >
                  <ClipboardCheck className="h-4 w-4 text-indigo-600" />
                  <span className="text-xs font-bold text-slate-900">
                    Online Tests
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {overview.availableTests.length} Available
                  </span>
                </Link>
              </div>
            </div>
          </div>

          {/* Upcoming Tests, Upcoming Homework & Latest Notices */}
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Available Tests */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ClipboardCheck className="h-4 w-4 text-indigo-600" />
                  <span>Available Tests</span>
                </h2>
                <Link
                  href={testsHref}
                  className="text-xs font-semibold text-indigo-600 hover:underline"
                >
                  Open All
                </Link>
              </div>
              <div className="mt-3 space-y-2.5">
                {overview.availableTests.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No active tests published.
                  </p>
                ) : (
                  overview.availableTests.map((t) => (
                    <Link
                      key={t.id}
                      href={testsHref}
                      className="block rounded-xl border border-slate-100 bg-slate-50/70 p-3 transition hover:border-indigo-200 hover:bg-white"
                    >
                      <div className="flex items-center justify-between text-[11px] font-semibold text-indigo-700">
                        <span>{t.subject.name}</span>
                        <span>{t.durationMinutes} mins</span>
                      </div>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {t.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {t.questionCount} questions • Pass {t.passingScorePct}%
                      </p>
                    </Link>
                  ))
                )}
              </div>
            </div>

            {/* Upcoming Homework */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-indigo-600" />
                  <span>Upcoming Homework</span>
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab("homework")}
                  className="text-xs font-semibold text-indigo-600 hover:underline"
                >
                  Checklist
                </button>
              </div>
              <div className="mt-3 space-y-2.5">
                {overview.upcomingHomework.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No upcoming homework due.
                  </p>
                ) : (
                  overview.upcomingHomework.map((hw) => (
                    <div
                      key={hw.id}
                      className="rounded-xl border border-slate-100 bg-slate-50/70 p-3"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-indigo-700">
                          {hw.subject.name}
                        </span>
                        <span className="font-mono text-slate-500">
                          Due {hw.dueDate}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {hw.title}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">
                        {hw.description}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* School Notices */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Bell className="h-4 w-4 text-indigo-600" />
                <span>School Notices</span>
              </h2>
              <div className="mt-3 space-y-2.5">
                {notices.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No school notices yet.
                  </p>
                ) : (
                  notices.map((n) => (
                    <div
                      key={n.id}
                      className={`rounded-xl border p-3 ${
                        n.priority === "HIGH"
                          ? "border-rose-200 bg-rose-50/50"
                          : "border-slate-100 bg-slate-50/70"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900">
                          {n.title}
                        </p>
                        {n.priority === "HIGH" && (
                          <span className="shrink-0 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                            IMPORTANT
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-600">{n.content}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === "attendance" && (
        <AttendanceLeaveTab studentId={student.id} />
      )}

      {activeTab === "fees" && (
        <FeesLedgerTab
          studentId={student.id}
          demoPaymentsEnabled={demoPaymentsEnabled}
          onFeesUpdated={() => {
            void loadOverview();
          }}
        />
      )}

      {activeTab === "results" && <ResultsTab studentId={student.id} />}

      {activeTab === "homework" && (
        <HomeworkTimetableTab studentId={student.id} />
      )}
    </div>
  );
}
