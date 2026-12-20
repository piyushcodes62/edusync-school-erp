"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Eye,
  Lock,
  RefreshCw,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import { extractApiError, formatDateTime } from "./format";
import {
  AuditLogItem,
  SchoolSettingsItem,
  SecurityUserItem,
} from "./types";

interface SecurityAuditTabProps {
  currentAdminId: string;
  onNotify: (type: "success" | "error", message: string) => void;
}

const AUDIT_ACTION_OPTIONS = [
  "",
  "AUTH_SUCCESS",
  "AUTH_FAILURE",
  "AUTH_LOCKOUT",
  "PASSWORD_CHANGED",
  "ADMISSION_SUBMITTED",
  "SCHOOL_ID_ISSUED",
  "PAYMENT_UTR_SUBMITTED",
  "PAYMENT_VERIFIED",
  "PAYMENT_REJECTED",
  "WEBHOOK_SETTLED",
  "MARKS_UPDATED",
  "MARKS_PUBLISHED",
  "SETTINGS_UPDATED",
  "WHATSAPP_BROADCAST",
  "WHATSAPP_RETRY",
  "USER_LOCK_UPDATED",
  "TEACHER_CREATED",
  "TEACHER_UPDATED",
  "ATTENDANCE_SAVED",
  "LEAVE_REVIEWED",
];

function summarizeDetails(detailsJson: string | null): string {
  if (!detailsJson) return "—";
  try {
    const parsed = JSON.parse(detailsJson) as Record<string, unknown>;
    return Object.entries(parsed)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
      .join(" · ");
  } catch {
    return detailsJson;
  }
}

export default function SecurityAuditTab({
  currentAdminId,
  onNotify,
}: SecurityAuditTabProps) {
  const [requireDobForResults, setRequireDobForResults] = useState(false);
  const [togglingDob, setTogglingDob] = useState(false);

  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [users, setUsers] = useState<SecurityUserItem[]>([]);
  const [actionFilter, setActionFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [lockingUserId, setLockingUserId] = useState<string | null>(null);

  const fetchSecurityData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("limit", "150");
      if (actionFilter) params.set("action", actionFilter);

      const [auditRes, settingsRes] = await Promise.all([
        fetch(`/api/admin/audit-logs?${params.toString()}`, {
          cache: "no-store",
        }),
        fetch("/api/admin/settings", { cache: "no-store" }),
      ]);

      if (auditRes.ok) {
        const j = (await auditRes.json()) as {
          logs: AuditLogItem[];
          users: SecurityUserItem[];
        };
        setLogs(j.logs ?? []);
        setUsers(j.users ?? []);
      } else {
        onNotify("error", await extractApiError(auditRes));
      }

      if (settingsRes.ok) {
        const s = (await settingsRes.json()) as {
          settings: SchoolSettingsItem;
        };
        setRequireDobForResults(Boolean(s.settings?.requireDobForResults));
      }
    } catch {
      onNotify("error", "Failed to load security & audit records");
    } finally {
      setLoading(false);
    }
  }, [actionFilter, onNotify]);

  useEffect(() => {
    void fetchSecurityData();
  }, [fetchSecurityData]);

  const handleToggleRequireDob = async () => {
    const nextValue = !requireDobForResults;
    setTogglingDob(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requireDobForResults: nextValue }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      setRequireDobForResults(nextValue);
      onNotify(
        "success",
        `Public result DOB verification ${nextValue ? "enabled" : "disabled"}`
      );
      await fetchSecurityData();
    } catch {
      onNotify("error", "Failed to update result privacy setting");
    } finally {
      setTogglingDob(false);
    }
  };

  const handleToggleUserLock = async (
    user: SecurityUserItem,
    currentlyLocked: boolean
  ) => {
    setLockingUserId(user.id);
    try {
      const res = await fetch(`/api/admin/users/${user.id}/lock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locked: !currentlyLocked }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      onNotify(
        "success",
        `User ${user.email} ${currentlyLocked ? "unlocked" : "locked for 24h"}`
      );
      await fetchSecurityData();
    } catch {
      onNotify("error", "Failed to update user lock state");
    } finally {
      setLockingUserId(null);
    }
  };

  const nowMs = Date.now();

  return (
    <div className="space-y-8">
      {/* Privacy Toggle Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="rounded-xl bg-indigo-50 p-2.5 text-indigo-600">
              <Eye className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Public Results Privacy Control (REQUIRE_DOB_FOR_RESULTS)
              </h2>
              <p className="mt-0.5 text-sm text-slate-500">
                When enabled, <code>/results</code> requires both School ID and
                matching Student Date of Birth before displaying marksheets.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={requireDobForResults}
            disabled={togglingDob}
            onClick={() => void handleToggleRequireDob()}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold shadow-sm transition disabled:opacity-50 ${
              requireDobForResults
                ? "bg-emerald-600 text-white hover:bg-emerald-700"
                : "border border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200"
            }`}
          >
            {requireDobForResults ? (
              <>
                <ShieldCheck className="h-4 w-4" />
                DOB Verification: ON
              </>
            ) : (
              <>
                <ShieldAlert className="h-4 w-4" />
                DOB Verification: OFF
              </>
            )}
          </button>
        </div>
      </section>

      {/* User Account Lock / Unlock Table */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="h-5 w-5 text-indigo-600" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                User Account Lock &amp; Security Controls
              </h3>
              <p className="text-xs text-slate-500">
                Lock compromised accounts immediately or clear automatic
                5-failure login lockouts.
              </p>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Failed Logins</th>
                <th className="px-4 py-3">Lock Status</th>
                <th className="px-4 py-3">Last Login</th>
                <th className="px-4 py-3 text-right">Lock / Unlock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => {
                const isLocked = Boolean(
                  u.lockedUntil && new Date(u.lockedUntil).getTime() > nowMs
                );
                const isSelf = u.id === currentAdminId;
                const isBusy = lockingUserId === u.id;

                return (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{u.name}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                        {u.role}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {u.failedLoginAttempts}
                    </td>
                    <td className="px-4 py-3">
                      {isLocked ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
                          LOCKED until {formatDateTime(u.lockedUntil)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                          UNLOCKED
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {formatDateTime(u.lastLoginAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={isBusy || (isSelf && !isLocked)}
                        onClick={() => void handleToggleUserLock(u, isLocked)}
                        className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold disabled:opacity-40 ${
                          isLocked
                            ? "bg-emerald-600 text-white hover:bg-emerald-700"
                            : "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                        }`}
                      >
                        {isLocked ? (
                          <>
                            <Unlock className="h-3.5 w-3.5" />
                            Unlock
                          </>
                        ) : (
                          <>
                            <Lock className="h-3.5 w-3.5" />
                            Lock
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Immutable AuditLog Viewer */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ScrollText className="h-5 w-5 text-indigo-600" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Immutable Security &amp; Payment Audit Trail
              </h3>
              <p className="text-xs text-slate-500">
                Append-only log of authentication, UTR verifications, School ID
                issuance, and configuration changes.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter audit logs by action"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
            >
              <option value="">All Actions</option>
              {AUDIT_ACTION_OPTIONS.filter(Boolean).map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void fetchSecurityData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
          </div>
        </div>

        {loading && logs.length === 0 ? (
          <div className="h-44 animate-pulse rounded-xl bg-slate-100" />
        ) : logs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500">
            No audit log entries match the selected filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3.5 py-3">Timestamp</th>
                  <th className="px-3.5 py-3">Action</th>
                  <th className="px-3.5 py-3">Actor</th>
                  <th className="px-3.5 py-3">Target</th>
                  <th className="px-3.5 py-3">IP Address</th>
                  <th className="px-3.5 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((entry) => (
                  <tr key={entry.id} className="align-top hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-slate-600">
                      {formatDateTime(entry.createdAt)}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span className="inline-flex rounded-md bg-indigo-50 px-2 py-0.5 font-mono font-semibold text-indigo-700 ring-1 ring-indigo-200">
                        {entry.action}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-700">
                      <span className="font-medium">
                        {entry.actorRole ?? "SYSTEM"}
                      </span>
                      {entry.actorUserId && (
                        <span className="block font-mono text-[11px] text-slate-400">
                          {entry.actorUserId}
                        </span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-700">
                      <span className="font-medium">{entry.targetEntity}</span>
                      {entry.targetId && (
                        <span className="block font-mono text-[11px] text-slate-400">
                          {entry.targetId}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-slate-500">
                      {entry.ipAddress ?? "—"}
                    </td>
                    <td className="max-w-md break-words px-3.5 py-2.5 text-slate-600">
                      {summarizeDetails(entry.detailsJson)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
