"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CalendarRange,
  Check,
  CheckCircle2,
  Inbox,
  Loader2,
  X,
} from "lucide-react";
import type { LeaveApplicationItem, TeacherAssignedClass } from "./types";

interface LeaveApprovalsManagerProps {
  classes: TeacherAssignedClass[];
  onLeavesChanged?: () => void;
}

export function LeaveApprovalsManager({
  classes,
  onLeavesChanged,
}: LeaveApprovalsManagerProps) {
  const [leaves, setLeaves] = useState<LeaveApplicationItem[]>([]);
  const [filterClassId, setFilterClassId] = useState<string>("");
  const [filterStatus, setFilterStatus] = useState<string>("");
  const [remarksMap, setRemarksMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<boolean>(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadLeaves = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterClassId) params.set("classId", filterClassId);
      if (filterStatus) params.set("status", filterStatus);
      const q = params.toString();
      const res = await fetch(`/api/teacher/leaves${q ? `?${q}` : ""}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load leave applications");
      }
      setLeaves(Array.isArray(data.leaves) ? data.leaves : []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load leave applications"
      );
    } finally {
      setLoading(false);
    }
  }, [filterClassId, filterStatus]);

  useEffect(() => {
    void loadLeaves();
  }, [loadLeaves]);

  const handleReview = async (
    leaveId: string,
    decision: "APPROVED" | "REJECTED"
  ) => {
    setReviewingId(leaveId);
    setError(null);
    setSuccessMsg(null);
    try {
      const remarks = remarksMap[leaveId]?.trim() || null;
      const res = await fetch(`/api/teacher/leaves/${leaveId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, remarks }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to review leave application");
      }
      setSuccessMsg(
        `Leave request for ${data.leave.student.name} marked as ${decision}.`
      );
      await loadLeaves();
      onLeavesChanged?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to review leave application"
      );
    } finally {
      setReviewingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            Parent Leave Applications
          </h3>
          <p className="text-xs text-slate-500">
            Approved leaves automatically pre-fill students as ON_LEAVE in Daily
            Attendance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={filterClassId}
            onChange={(e) => setFilterClassId(e.target.value)}
            aria-label="Filter leaves by class"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900"
          >
            <option value="">All Assigned Classes</option>
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.displayName}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            aria-label="Filter leaves by status"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900"
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
          </select>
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

      {/* Leaves List */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-14 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
          Loading leave applications...
        </div>
      ) : leaves.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white py-12 text-center">
          <Inbox className="mx-auto mb-2 h-8 w-8 text-slate-300" />
          <p className="text-sm font-medium text-slate-600">
            No leave applications match the current filter.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {leaves.map((leave) => {
            const isPending = leave.status === "PENDING";
            const isBusy = reviewingId === leave.id;
            return (
              <div
                key={leave.id}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">
                        {leave.student.name}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">
                        {leave.student.schoolId}
                      </span>
                      <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                        {leave.schoolClass.displayName}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          leave.status === "APPROVED"
                            ? "bg-emerald-50 text-emerald-700"
                            : leave.status === "REJECTED"
                            ? "bg-rose-50 text-rose-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {leave.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <CalendarRange className="h-3.5 w-3.5 text-slate-400" />
                        {leave.startDate} to {leave.endDate}
                      </span>
                      <span>•</span>
                      <span>
                        Parent: {leave.student.parentName} (
                        {leave.student.parentWhatsapp})
                      </span>
                    </div>

                    <p className="text-sm text-slate-700">
                      <span className="font-semibold">Reason:</span>{" "}
                      {leave.reason}
                    </p>

                    {!isPending && leave.reviewRemarks && (
                      <p className="text-xs text-slate-500">
                        <span className="font-semibold">Teacher Remarks:</span>{" "}
                        {leave.reviewRemarks}
                      </p>
                    )}
                  </div>

                  {isPending && (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={remarksMap[leave.id] ?? ""}
                        onChange={(e) =>
                          setRemarksMap((prev) => ({
                            ...prev,
                            [leave.id]: e.target.value,
                          }))
                        }
                        placeholder="Optional review remarks..."
                        maxLength={500}
                        aria-label={`Review remarks for ${leave.student.name}`}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none sm:w-52"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReview(leave.id, "APPROVED")}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReview(leave.id, "REJECTED")}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <X className="h-3.5 w-3.5" />
                          )}
                          Reject
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
