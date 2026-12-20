"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Send,
  XCircle,
} from "lucide-react";

interface AttendanceRecordItem {
  id: string;
  date: string;
  status: "PRESENT" | "ABSENT" | "LATE" | "ON_LEAVE";
  remarks: string | null;
}

interface ApprovedLeaveItem {
  id: string;
  startDate: string;
  endDate: string;
  reason: string;
  status: string;
}

interface AttendanceResponse {
  month: string;
  records: AttendanceRecordItem[];
  approvedLeaves: ApprovedLeaveItem[];
  summary: {
    present: number;
    absent: number;
    late: number;
    onLeave: number;
    totalMarked: number;
    attendancePct: number;
  };
}

interface LeaveApplicationItem {
  id: string;
  startDate: string;
  endDate: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewRemarks: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

function getCurrentMonth(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatMonthLabel(ym: string): string {
  const parts = ym.split("-");
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function AttendanceLeaveTab({ studentId }: { studentId: string }) {
  const [month, setMonth] = useState<string>(getCurrentMonth);
  const [attendance, setAttendance] = useState<AttendanceResponse | null>(null);
  const [leaves, setLeaves] = useState<LeaveApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Leave form state
  const [startDate, setStartDate] = useState<string>(getTodayIso);
  const [endDate, setEndDate] = useState<string>(getTodayIso);
  const [reason, setReason] = useState<string>("");
  const [submittingLeave, setSubmittingLeave] = useState(false);
  const [leaveFeedback, setLeaveFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [attRes, leavesRes] = await Promise.all([
        fetch(
          `/api/portal/attendance?month=${encodeURIComponent(
            month
          )}&studentId=${encodeURIComponent(studentId)}`
        ),
        fetch(`/api/portal/leaves?studentId=${encodeURIComponent(studentId)}`),
      ]);

      if (!attRes.ok) {
        const errJson = (await attRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errJson.error ?? "Failed to load attendance");
      }
      if (!leavesRes.ok) {
        const errJson = (await leavesRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errJson.error ?? "Failed to load leave applications");
      }

      const attJson = (await attRes.json()) as AttendanceResponse;
      const leavesJson = (await leavesRes.json()) as {
        leaves: LeaveApplicationItem[];
      };

      setAttendance(attJson);
      setLeaves(leavesJson.leaves ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load data");
    } finally {
      setLoading(false);
    }
  }, [month, studentId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleSubmitLeave(e: React.FormEvent) {
    e.preventDefault();
    setLeaveFeedback(null);

    if (reason.trim().length < 3) {
      setLeaveFeedback({
        type: "error",
        text: "Please enter a reason (at least 3 characters).",
      });
      return;
    }
    if (endDate < startDate) {
      setLeaveFeedback({
        type: "error",
        text: "End date must be on or after start date.",
      });
      return;
    }

    setSubmittingLeave(true);
    try {
      const res = await fetch("/api/portal/leaves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId,
          startDate,
          endDate,
          reason: reason.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        leave?: LeaveApplicationItem;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to submit leave request");
      }
      setReason("");
      setLeaveFeedback({
        type: "success",
        text: "Leave application submitted for teacher review.",
      });
      await loadData();
    } catch (err) {
      setLeaveFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Submission failed",
      });
    } finally {
      setSubmittingLeave(false);
    }
  }

  const calendarCells = useMemo(() => {
    const parts = month.split("-");
    const year = Number(parts[0]);
    const mon = Number(parts[1]);
    if (!year || !mon) return [];

    const daysInMonth = new Date(year, mon, 0).getDate();
    // Monday=0 .. Sunday=6
    const jsFirstDay = new Date(year, mon - 1, 1).getDay();
    const leadingBlanks = (jsFirstDay + 6) % 7;

    const recordByDate = new Map<string, AttendanceRecordItem>();
    for (const r of attendance?.records ?? []) {
      recordByDate.set(r.date, r);
    }

    const approvedLeaves = attendance?.approvedLeaves ?? [];

    const cells: Array<{
      key: string;
      day: number | null;
      isoDate?: string;
      status?: "PRESENT" | "ABSENT" | "LATE" | "ON_LEAVE" | null;
      remarks?: string | null;
    }> = [];

    for (let i = 0; i < leadingBlanks; i++) {
      cells.push({ key: `blank-${i}`, day: null });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const isoDate = `${month}-${String(day).padStart(2, "0")}`;
      const rec = recordByDate.get(isoDate);
      let status: "PRESENT" | "ABSENT" | "LATE" | "ON_LEAVE" | null =
        rec?.status ?? null;
      let remarks: string | null = rec?.remarks ?? null;

      if (!status) {
        const leaveMatch = approvedLeaves.find(
          (l) => isoDate >= l.startDate && isoDate <= l.endDate
        );
        if (leaveMatch) {
          status = "ON_LEAVE";
          remarks = leaveMatch.reason;
        }
      }

      cells.push({
        key: isoDate,
        day,
        isoDate,
        status,
        remarks,
      });
    }

    return cells;
  }, [month, attendance]);

  const pct = attendance?.summary.attendancePct ?? 0;
  const clampedPct = Math.max(0, Math.min(100, pct));
  const circumference = 2 * Math.PI * 36;
  const dashOffset = circumference * (1 - clampedPct / 100);

  return (
    <div className="space-y-6">
      {/* Attendance Percentage Gauge & Calendar Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Calendar className="h-5 w-5 text-indigo-600" />
              <span>Monthly Attendance</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">
              {formatMonthLabel(month)} • Color-coded daily record
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label
              htmlFor="attendance-month"
              className="text-xs font-medium text-slate-600"
            >
              Month:
            </label>
            <input
              id="attendance-month"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="mt-6 flex h-44 items-center justify-center text-sm text-slate-500">
            Loading attendance records...
          </div>
        ) : (
          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            {/* Gauge + Summary Stats */}
            <div className="flex flex-col items-center justify-center rounded-xl border border-slate-100 bg-slate-50/70 p-5">
              <div className="relative flex h-28 w-28 items-center justify-center">
                <svg className="h-28 w-28 -rotate-90" viewBox="0 0 88 88">
                  <circle
                    cx="44"
                    cy="44"
                    r="36"
                    fill="none"
                    stroke="#e2e8f0"
                    strokeWidth="8"
                  />
                  <circle
                    cx="44"
                    cy="44"
                    r="36"
                    fill="none"
                    stroke={
                      clampedPct >= 75
                        ? "#10b981"
                        : clampedPct >= 50
                        ? "#f59e0b"
                        : "#ef4444"
                    }
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                  />
                </svg>
                <div className="absolute text-center">
                  <p className="text-xl font-bold text-slate-900">
                    {pct.toFixed(0)}%
                  </p>
                  <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                    Attendance
                  </p>
                </div>
              </div>

              <div className="mt-4 grid w-full grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">
                  <span className="block text-[11px] text-emerald-600">
                    Present
                  </span>
                  <span className="text-base font-bold">
                    {attendance?.summary.present ?? 0}
                  </span>
                </div>
                <div className="rounded-lg bg-rose-50 px-3 py-2 text-rose-800">
                  <span className="block text-[11px] text-rose-600">
                    Absent
                  </span>
                  <span className="text-base font-bold">
                    {attendance?.summary.absent ?? 0}
                  </span>
                </div>
                <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">
                  <span className="block text-[11px] text-amber-600">Late</span>
                  <span className="text-base font-bold">
                    {attendance?.summary.late ?? 0}
                  </span>
                </div>
                <div className="rounded-lg bg-sky-50 px-3 py-2 text-sky-800">
                  <span className="block text-[11px] text-sky-600">
                    On Leave
                  </span>
                  <span className="text-base font-bold">
                    {attendance?.summary.onLeave ?? 0}
                  </span>
                </div>
              </div>
            </div>

            {/* Monthly Calendar Grid */}
            <div className="lg:col-span-2">
              <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-2">
                {WEEKDAYS.map((d) => (
                  <div key={d} className="py-1">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {calendarCells.map((cell) => {
                  if (cell.day === null) {
                    return (
                      <div
                        key={cell.key}
                        className="h-12 sm:h-14 rounded-lg bg-slate-50/50"
                      />
                    );
                  }

                  const statusStyles =
                    cell.status === "PRESENT"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : cell.status === "ABSENT"
                      ? "border-rose-200 bg-rose-50 text-rose-900"
                      : cell.status === "LATE"
                      ? "border-amber-200 bg-amber-50 text-amber-900"
                      : cell.status === "ON_LEAVE"
                      ? "border-sky-200 bg-sky-50 text-sky-900"
                      : "border-slate-200 bg-white text-slate-700";

                  const badgeText =
                    cell.status === "PRESENT"
                      ? "P"
                      : cell.status === "ABSENT"
                      ? "A"
                      : cell.status === "LATE"
                      ? "L"
                      : cell.status === "ON_LEAVE"
                      ? "LV"
                      : null;

                  return (
                    <div
                      key={cell.key}
                      title={
                        cell.status
                          ? `${cell.isoDate}: ${cell.status}${
                              cell.remarks ? ` (${cell.remarks})` : ""
                            }`
                          : cell.isoDate
                      }
                      className={`flex h-12 sm:h-14 flex-col items-center justify-between rounded-lg border p-1.5 text-xs ${statusStyles}`}
                    >
                      <span className="font-semibold self-start leading-none">
                        {cell.day}
                      </span>
                      {badgeText ? (
                        <span className="rounded px-1 text-[10px] font-bold">
                          {badgeText}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-300">-</span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Legend */}
              <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded bg-emerald-200 border border-emerald-400" />
                  Present (P)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded bg-rose-200 border border-rose-400" />
                  Absent (A)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded bg-amber-200 border border-amber-400" />
                  Late (L)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded bg-sky-200 border border-sky-400" />
                  On Leave (LV)
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Apply for Leave & Leave History */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Apply for Leave Form */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Send className="h-4 w-4 text-indigo-600" />
            <span>Apply for Leave</span>
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Approved leaves automatically mark the student as On Leave in daily
            attendance.
          </p>

          <form onSubmit={handleSubmitLeave} className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="leave-start"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Start Date
                </label>
                <input
                  id="leave-start"
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                />
              </div>
              <div>
                <label
                  htmlFor="leave-end"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  End Date
                </label>
                <input
                  id="leave-end"
                  type="date"
                  required
                  min={startDate}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="leave-reason"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Reason for Leave
              </label>
              <textarea
                id="leave-reason"
                rows={3}
                required
                minLength={3}
                maxLength={1000}
                placeholder="e.g., Family function / Medical checkup"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </div>

            {leaveFeedback && (
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                  leaveFeedback.type === "success"
                    ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border border-rose-200 bg-rose-50 text-rose-700"
                }`}
              >
                {leaveFeedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={submittingLeave}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              <span>
                {submittingLeave ? "Submitting..." : "Submit Leave Application"}
              </span>
            </button>
          </form>
        </div>

        {/* Leave Status Tracker */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <FileText className="h-4 w-4 text-indigo-600" />
            <span>Leave Application Status</span>
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Track teacher approval decisions for your submitted requests.
          </p>

          <div className="mt-4 space-y-3 max-h-[340px] overflow-y-auto pr-1">
            {leaves.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500">
                No leave applications submitted yet.
              </div>
            ) : (
              leaves.map((lv) => {
                const badge =
                  lv.status === "APPROVED"
                    ? {
                        cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
                        icon: CheckCircle2,
                      }
                    : lv.status === "REJECTED"
                    ? {
                        cls: "bg-rose-50 text-rose-700 border-rose-200",
                        icon: XCircle,
                      }
                    : {
                        cls: "bg-amber-50 text-amber-700 border-amber-200",
                        icon: Clock,
                      };
                const Icon = badge.icon;

                return (
                  <div
                    key={lv.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          {lv.startDate === lv.endDate
                            ? lv.startDate
                            : `${lv.startDate} → ${lv.endDate}`}
                        </p>
                        <p className="mt-1 text-sm text-slate-700">
                          {lv.reason}
                        </p>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                      >
                        <Icon className="h-3 w-3" />
                        <span>{lv.status}</span>
                      </span>
                    </div>
                    {lv.reviewRemarks && (
                      <p className="mt-2 rounded-lg bg-white px-2.5 py-1.5 text-xs text-slate-600 border border-slate-100">
                        Teacher note: {lv.reviewRemarks}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
