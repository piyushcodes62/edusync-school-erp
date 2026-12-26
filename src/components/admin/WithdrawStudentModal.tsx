"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, RotateCcw, X } from "lucide-react";
import { extractApiError } from "./format";
import { AdminStudentItem } from "./types";

interface WithdrawStudentModalProps {
  student: AdminStudentItem;
  onClose: () => void;
  onSuccess: () => void;
  onNotify: (type: "success" | "error", message: string) => void;
}

export default function WithdrawStudentModal({
  student,
  onClose,
  onSuccess,
  onNotify,
}: WithdrawStudentModalProps) {
  const isCurrentlyActive = !student.status || student.status === "ACTIVE";
  const [targetStatus, setTargetStatus] = useState<"ACTIVE" | "WITHDRAWN" | "ALUMNI">(
    isCurrentlyActive ? "WITHDRAWN" : "ACTIVE"
  );
  const [reason, setReason] = useState("");
  const [otherActiveSiblings, setOtherActiveSiblings] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch(`/api/admin/students/${student.id}`, { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as { otherActiveSiblingCount: number };
          setOtherActiveSiblings(data.otherActiveSiblingCount);
        }
      } catch {
        setOtherActiveSiblings(null);
      }
    })();
  }, [student.id]);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/students/${student.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: targetStatus,
          reason: targetStatus === "ACTIVE" ? undefined : reason,
        }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      const data = (await res.json()) as {
        parentAccountAction: string;
        activeSiblingCount: number;
      };
      onSuccess();
      if (targetStatus === "ACTIVE") {
        onNotify("success", `${student.name} reactivated cleanly.`);
      } else if (data.parentAccountAction === "KEPT_ACTIVE_FOR_SIBLINGS") {
        onNotify(
          "success",
          `${student.name} marked ${targetStatus}. Parent login kept active for ${data.activeSiblingCount} sibling(s).`
        );
      } else {
        onNotify(
          "success",
          `${student.name} marked ${targetStatus}. Parent portal login was immediately revoked.`
        );
      }
      onClose();
    } catch {
      onNotify("error", "Network error updating student status");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span
              className={`rounded-xl p-2 ${
                targetStatus === "ACTIVE"
                  ? "bg-emerald-50 text-emerald-600"
                  : "bg-amber-50 text-amber-600"
              }`}
            >
              {targetStatus === "ACTIVE" ? (
                <RotateCcw className="h-5 w-5" />
              ) : (
                <AlertTriangle className="h-5 w-5" />
              )}
            </span>
            <h3 className="text-lg font-semibold text-slate-900">
              {isCurrentlyActive ? "Withdraw / Archive Student" : "Reactivate Student"}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleConfirm(e)} className="space-y-4">
          <p className="text-sm text-slate-600">
            Student: <strong>{student.name}</strong> ({student.schoolId}). Historical marks,
            attendance logs, and fee receipts are <strong>never deleted</strong>.
          </p>

          {isCurrentlyActive ? (
            <>
              <label className="block text-xs font-medium text-slate-700">
                New Status
                <select
                  value={targetStatus}
                  onChange={(e) =>
                    setTargetStatus(e.target.value as "WITHDRAWN" | "ALUMNI")
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="WITHDRAWN">WITHDRAWN (Quit / Transfer Certificate)</option>
                  <option value="ALUMNI">ALUMNI (Graduated)</option>
                </select>
              </label>

              {otherActiveSiblings !== null && (
                <div
                  className={`rounded-xl border p-3 text-xs ${
                    otherActiveSiblings > 0
                      ? "border-indigo-200 bg-indigo-50 text-indigo-800"
                      : "border-rose-200 bg-rose-50 text-rose-800"
                  }`}
                >
                  {otherActiveSiblings > 0
                    ? `Sibling-aware check: Parent has ${otherActiveSiblings} other active child(ren). Their login will remain active, while ${student.name} becomes read-only.`
                    : "Parent has NO other active children. Their portal login will be deactivated and all active sessions revoked immediately."}
                </div>
              )}

              <label className="block text-xs font-medium text-slate-700">
                Reason *
                <textarea
                  required
                  minLength={3}
                  rows={2}
                  placeholder="e.g. Family relocated, Transfer Certificate #42 issued"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
            </>
          ) : (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              Reactivating restores {student.name} to active attendance, billing, and teacher
              rosters, and re-enables parent portal access (unless security-locked).
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700">
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${
                targetStatus === "ACTIVE"
                  ? "bg-emerald-600 hover:bg-emerald-700"
                  : "bg-rose-600 hover:bg-rose-700"
              }`}
            >
              {submitting
                ? "Updating..."
                : targetStatus === "ACTIVE"
                ? "Confirm Reactivation"
                : `Confirm ${targetStatus}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
