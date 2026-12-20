"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertCircle,
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  Clock,
  IndianRupee,
  MessageSquare,
  RefreshCw,
  Send,
  Users,
} from "lucide-react";
import {
  extractApiError,
  formatDateOnly,
  formatDateTime,
  formatInr,
  getStatusBadgeClass,
} from "./format";
import { AdminAnalyticsResponse, AdminTabKey } from "./types";

interface OverviewTabProps {
  onNavigateTab: (tab: AdminTabKey) => void;
  onNotify: (type: "success" | "error", message: string) => void;
}

const PIE_COLORS = ["#10b981", "#f59e0b"];

export default function OverviewTab({
  onNavigateTab,
  onNotify,
}: OverviewTabProps) {
  const [data, setData] = useState<AdminAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [remindingId, setRemindingId] = useState<string | null>(null);

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/analytics", { cache: "no-store" });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      const json = (await res.json()) as AdminAnalyticsResponse;
      setData(json);
    } catch {
      onNotify("error", "Failed to load executive analytics");
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void fetchAnalytics();
  }, [fetchAnalytics]);

  const handleSendReminder = async (feeInvoiceId: string, studentName: string) => {
    setRemindingId(feeInvoiceId);
    try {
      const res = await fetch("/api/admin/fees/remind", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ feeInvoiceId }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      onNotify(
        "success",
        `WhatsApp UPI fee reminder sent for ${studentName}`
      );
      await fetchAnalytics();
    } catch {
      onNotify("error", "Network error sending WhatsApp reminder");
    } finally {
      setRemindingId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
          />
        ))}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        Unable to load analytics. Please refresh.
      </div>
    );
  }

  const pieData = [
    { name: "Collected", value: data.feesSummary.collectedInr },
    { name: "Pending / Due", value: data.feesSummary.pendingInr },
  ];
  const hasPieValue = pieData.some((d) => d.value > 0);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Executive Overview
          </h2>
          <p className="text-sm text-slate-500">
            Real-time snapshot of enrollment, daily attendance, and fee recovery.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchAnalytics()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Active Students
            </span>
            <span className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <Users className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {data.activeStudentsCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Enrolled across active classes
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Today&apos;s Attendance
            </span>
            <span className="rounded-xl bg-emerald-50 p-2 text-emerald-600">
              <CalendarCheck className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {data.todayAttendance.attendancePct}%
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {data.todayAttendance.totalMarked > 0
              ? `${data.todayAttendance.presentCount} present, ${data.todayAttendance.lateCount} late, ${data.todayAttendance.absentCount} absent (${data.todayAttendance.date})`
              : `No attendance marked yet (${data.todayAttendance.date})`}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Fees ({data.feesSummary.billingMonth})
            </span>
            <span className="rounded-xl bg-teal-50 p-2 text-teal-600">
              <IndianRupee className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-bold text-slate-900">
            {formatInr(data.feesSummary.collectedInr)}
          </p>
          <p className="mt-1 text-xs text-amber-700">
            Pending: {formatInr(data.feesSummary.pendingInr)} of{" "}
            {formatInr(data.feesSummary.totalInr)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Pending UTR Verifications
            </span>
            <span className="rounded-xl bg-amber-50 p-2 text-amber-600">
              <Clock className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {data.pendingVerificationsCount}
          </p>
          <button
            type="button"
            onClick={() => onNavigateTab("admissions")}
            className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
          >
            Review UTR queue <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Monthly Fee Collection vs Pending
              </h3>
              <p className="text-xs text-slate-500">
                INR collected vs unpaid balances by billing month
              </p>
            </div>
          </div>
          <div className="h-72 w-full">
            {data.monthlySeries.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 text-sm text-slate-500">
                No invoice series recorded yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.monthlySeries}
                  margin={{ top: 10, right: 16, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="billingMonth"
                    tick={{ fill: "#64748b", fontSize: 12 }}
                  />
                  <YAxis tick={{ fill: "#64748b", fontSize: 12 }} />
                  <Tooltip
                    formatter={(value: number | string | Array<number | string> | undefined) => {
                      const num = typeof value === "number" ? value : Number(value ?? 0);
                      return formatInr(Number.isFinite(num) ? num : 0);
                    }}
                  />
                  <Legend />
                  <Bar
                    dataKey="collectedInr"
                    name="Collected (INR)"
                    fill="#10b981"
                    radius={[6, 6, 0, 0]}
                  />
                  <Bar
                    dataKey="pendingInr"
                    name="Pending (INR)"
                    fill="#f59e0b"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">
              Current Month Split
            </h3>
            <p className="text-xs text-slate-500">
              {data.feesSummary.billingMonth} fee recovery ratio
            </p>
          </div>
          <div className="h-72 w-full">
            {!hasPieValue ? (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 text-sm text-slate-500">
                No invoices for {data.feesSummary.billingMonth}.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="48%"
                    innerRadius={55}
                    outerRadius={85}
                    paddingAngle={4}
                  >
                    {pieData.map((entry, idx) => (
                      <Cell
                        key={entry.name}
                        fill={PIE_COLORS[idx % PIE_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: number | string | Array<number | string> | undefined) => {
                      const num = typeof value === "number" ? value : Number(value ?? 0);
                      return formatInr(Number.isFinite(num) ? num : 0);
                    }}
                  />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Panels: Recent Admissions & Fee Defaulters */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Recent Admissions */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Recent Admissions
              </h3>
              <p className="text-xs text-slate-500">
                Latest 10 online admission applications
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab("admissions")}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Manage all &rarr;
            </button>
          </div>

          {data.recentAdmissions.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              No recent admission applications found.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recentAdmissions.map((adm) => (
                <div
                  key={adm.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-900">
                        {adm.studentName}
                      </span>
                      <span className="text-xs text-slate-400">
                        {adm.applicationNumber}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      {adm.schoolClass.displayName} &middot; Parent:{" "}
                      {adm.parentName} &middot; {formatInr(adm.feeAmountInr)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {adm.schoolId && (
                      <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                        {adm.schoolId}
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${getStatusBadgeClass(
                        adm.status
                      )}`}
                    >
                      {adm.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Fee Defaulters List */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Fee Defaulter &amp; Unpaid Invoices
              </h3>
              <p className="text-xs text-slate-500">
                Send 1-click personalized WhatsApp UPI QR payment reminders
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab("fees")}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Fee Console &rarr;
            </button>
          </div>

          {data.defaulters.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <CheckCircle2 className="h-8 w-8 text-emerald-500" />
              <p className="mt-2 text-sm font-medium text-slate-700">
                All monthly fee invoices are settled!
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.defaulters.map((inv) => {
                const isSending = remindingId === inv.id;
                return (
                  <div
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-slate-900">
                          {inv.student.name}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
                          {inv.student.schoolId}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${getStatusBadgeClass(
                            inv.status
                          )}`}
                        >
                          {inv.status}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {inv.student.schoolClass.displayName} &middot;{" "}
                        {inv.billingMonth} &middot; Due:{" "}
                        {formatDateOnly(inv.dueDate)} &middot;{" "}
                        <strong className="text-slate-800">
                          {formatInr(inv.totalAmountInr)}
                        </strong>
                      </p>
                      {inv.lastReminderAt && (
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400">
                          <MessageSquare className="h-3 w-3" />
                          Last reminded: {formatDateTime(inv.lastReminderAt)}
                        </p>
                      )}
                      {inv.status === "UNDER_REVIEW" && (
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-amber-700">
                          <AlertCircle className="h-3 w-3" />
                          UTR submitted — verify in Admissions/Fees tab
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() =>
                        void handleSendReminder(inv.id, inv.student.name)
                      }
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {isSending ? "Sending..." : "Send WhatsApp Reminder"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
