"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarCheck,
  CheckCheck,
  CheckCircle2,
  Clock,
  Loader2,
  MessageSquare,
  Save,
  ShieldCheck,
  UserCheck,
  UserX,
} from "lucide-react";
import type {
  AttendanceRow,
  AttendanceStatus,
  TeacherAssignedClass,
} from "./types";

interface AttendanceManagerProps {
  classes: TeacherAssignedClass[];
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const STATUS_OPTIONS: Array<{
  value: AttendanceStatus;
  label: string;
  activeClass: string;
  idleClass: string;
}> = [
  {
    value: "PRESENT",
    label: "Present",
    activeClass: "bg-emerald-600 text-white border-emerald-600 shadow-sm",
    idleClass:
      "bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50",
  },
  {
    value: "ABSENT",
    label: "Absent",
    activeClass: "bg-rose-600 text-white border-rose-600 shadow-sm",
    idleClass:
      "bg-white text-slate-700 border-slate-200 hover:border-rose-300 hover:bg-rose-50",
  },
  {
    value: "LATE",
    label: "Late",
    activeClass: "bg-amber-500 text-white border-amber-500 shadow-sm",
    idleClass:
      "bg-white text-slate-700 border-slate-200 hover:border-amber-300 hover:bg-amber-50",
  },
  {
    value: "ON_LEAVE",
    label: "On Leave",
    activeClass: "bg-sky-600 text-white border-sky-600 shadow-sm",
    idleClass:
      "bg-white text-slate-700 border-slate-200 hover:border-sky-300 hover:bg-sky-50",
  },
];

export function AttendanceManager({ classes }: AttendanceManagerProps) {
  const [selectedClassId, setSelectedClassId] = useState<string>(
    classes[0]?.id ?? ""
  );
  const [date, setDate] = useState<string>(getTodayIsoDate);
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedClassId && classes[0]?.id) {
      setSelectedClassId(classes[0].id);
    }
  }, [classes, selectedClassId]);

  const loadAttendance = useCallback(
    async (options?: { preserveSuccess?: boolean }) => {
      if (!selectedClassId || !date) return;
      setLoading(true);
      setError(null);
      if (!options?.preserveSuccess) {
        setSuccessMsg(null);
      }
    try {
      const params = new URLSearchParams({ classId: selectedClassId, date });
      const res = await fetch(`/api/teacher/attendance?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load attendance");
      }
      setRows(Array.isArray(data.students) ? data.students : []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load attendance"
      );
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [selectedClassId, date]);

  useEffect(() => {
    void loadAttendance();
  }, [loadAttendance]);

  const summary = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let onLeave = 0;
    let unmarked = 0;
    for (const r of rows) {
      if (r.status === "PRESENT") present++;
      else if (r.status === "ABSENT") absent++;
      else if (r.status === "LATE") late++;
      else if (r.status === "ON_LEAVE") onLeave++;
      else unmarked++;
    }
    return { present, absent, late, onLeave, unmarked, total: rows.length };
  }, [rows]);

  const setStudentStatus = (studentId: string, status: AttendanceStatus) => {
    setSuccessMsg(null);
    setError(null);
    setRows((prev) =>
      prev.map((row) =>
        row.studentId === studentId ? { ...row, status } : row
      )
    );
  };

  const setStudentRemarks = (studentId: string, remarks: string) => {
    setRows((prev) =>
      prev.map((row) =>
        row.studentId === studentId ? { ...row, remarks } : row
      )
    );
  };

  const handleMarkAllPresent = () => {
    setSuccessMsg(null);
    setError(null);
    setRows((prev) =>
      prev.map((row) =>
        row.approvedLeave
          ? { ...row, status: "ON_LEAVE" }
          : { ...row, status: "PRESENT" }
      )
    );
  };

  const handleSave = async (notifyParents: boolean) => {
    if (!selectedClassId || !date) return;

    const markedRows = rows.filter(
      (r): r is AttendanceRow & { status: AttendanceStatus } =>
        r.status !== null
    );
    if (markedRows.length === 0) {
      setError(
        "Please mark attendance status for at least one student (or click Mark All Present)."
      );
      return;
    }

    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/teacher/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classId: selectedClassId,
          date,
          notifyParents,
          records: markedRows.map((r) => ({
            studentId: r.studentId,
            status: r.status,
            remarks: r.remarks?.trim() ? r.remarks.trim() : null,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to save attendance");
      }

      if (notifyParents) {
        const skippedNote =
          data.skippedOnLeaveCount > 0
            ? `, ${data.skippedOnLeaveCount} skipped (On Leave)`
            : "";
        setSuccessMsg(
          `Saved ${data.savedCount} attendance record(s). Dispatched ${data.notifiedCount} WhatsApp notification(s)${skippedNote}.`
        );
      } else {
        setSuccessMsg(
          `Saved ${data.savedCount} attendance record(s) for ${date}.`
        );
      }
      await loadAttendance({ preserveSuccess: true });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save attendance"
      );
    } finally {
      setSaving(false);
    }
  };

  if (classes.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-600">
        No classes are currently assigned to your account.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Controls Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:items-end lg:gap-4">
            <div>
              <label
                htmlFor="attendance-class"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                Assigned Class
              </label>
              <select
                id="attendance-class"
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 sm:w-56"
              >
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.displayName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="attendance-date"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                Attendance Date
              </label>
              <input
                id="attendance-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 sm:w-44"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleMarkAllPresent}
              disabled={loading || saving || rows.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CheckCheck className="h-4 w-4" />
              Mark All Present
            </button>

            <button
              type="button"
              onClick={() => void handleSave(false)}
              disabled={loading || saving || rows.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Save Only
            </button>

            <button
              type="button"
              onClick={() => void handleSave(true)}
              disabled={loading || saving || rows.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <MessageSquare className="h-4 w-4" />
              )}
              Save &amp; Notify Parents on WhatsApp
            </button>
          </div>
        </div>

        {/* Summary Chips */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs font-medium">
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-slate-700">
            <CalendarCheck className="h-3.5 w-3.5" />
            Total: {summary.total}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">
            <UserCheck className="h-3.5 w-3.5" />
            Present: {summary.present}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-rose-700">
            <UserX className="h-3.5 w-3.5" />
            Absent: {summary.absent}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-amber-700">
            <Clock className="h-3.5 w-3.5" />
            Late: {summary.late}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-1 text-sky-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            On Leave: {summary.onLeave}
          </span>
          {summary.unmarked > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-slate-500">
              Unmarked: {summary.unmarked}
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Attendance List */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
            Loading attendance roster...
          </div>
        ) : rows.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            No active students enrolled in this class.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {rows.map((row) => (
              <div
                key={row.studentId}
                className={`flex flex-col gap-3 p-4 transition lg:flex-row lg:items-center lg:justify-between ${
                  row.approvedLeave ? "bg-sky-50/40" : "hover:bg-slate-50/60"
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">
                      {row.studentName}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-medium text-slate-600">
                      {row.schoolId}
                    </span>
                    {row.approvedLeave && (
                      <span
                        title={
                          row.leaveReason
                            ? `Approved Leave: ${row.leaveReason}`
                            : "Approved Leave"
                        }
                        className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-100 px-2.5 py-0.5 text-xs font-semibold text-sky-800"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Approved Leave
                      </span>
                    )}
                    {row.notifiedAt && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                        <MessageSquare className="h-3 w-3" />
                        Notified
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    Parent: {row.parentName} ({row.parentWhatsapp})
                    {row.approvedLeave && row.leaveReason
                      ? ` • Leave reason: ${row.leaveReason}`
                      : ""}
                  </p>
                </div>

                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                  <div
                    className="grid grid-cols-2 gap-1.5 sm:flex sm:items-center"
                    role="group"
                    aria-label={`Attendance status for ${row.studentName}`}
                  >
                    {STATUS_OPTIONS.map((opt) => {
                      const active = row.status === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setStudentStatus(row.studentId, opt.value)
                          }
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                            active ? opt.activeClass : opt.idleClass
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <input
                    type="text"
                    value={row.remarks ?? ""}
                    onChange={(e) =>
                      setStudentRemarks(row.studentId, e.target.value)
                    }
                    placeholder="Optional remarks..."
                    maxLength={300}
                    aria-label={`Remarks for ${row.studentName}`}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 sm:w-48"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
