"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FilePlus2,
  IndianRupee,
  QrCode,
  RefreshCw,
  Rocket,
  Save,
  Send,
  XCircle,
} from "lucide-react";
import {
  extractApiError,
  formatDateOnly,
  formatInr,
  getStatusBadgeClass,
} from "./format";
import { FeeInvoiceItem, SchoolSettingsItem } from "./types";

interface FeesConfigTabProps {
  onNotify: (type: "success" | "error", message: string) => void;
}

function getDefaultBillingMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export default function FeesConfigTab({ onNotify }: FeesConfigTabProps) {
  const [settings, setSettings] = useState<SchoolSettingsItem | null>(null);
  const [schoolName, setSchoolName] = useState("");
  const [schoolCode, setSchoolCode] = useState("SCH");
  const [upiId, setUpiId] = useState("");
  const [payeeName, setPayeeName] = useState("");
  const [lateFeePerDay, setLateFeePerDay] = useState("20");
  const [monthlyDueDay, setMonthlyDueDay] = useState("10");
  const [savingSettings, setSavingSettings] = useState(false);

  const [billingMonth, setBillingMonth] = useState(getDefaultBillingMonth);
  const [generatingInvoices, setGeneratingInvoices] = useState(false);
  const [blasting, setBlasting] = useState(false);
  const [blastSummary, setBlastSummary] = useState<{
    billingMonth: string;
    createdInvoices: number;
    updatedOverdue: number;
    dispatched: number;
    skipped: number;
  } | null>(null);

  const [invoices, setInvoices] = useState<FeeInvoiceItem[]>([]);
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState("");
  const [invoiceMonthFilter, setInvoiceMonthFilter] = useState("");
  const [loadingInvoices, setLoadingInvoices] = useState(true);
  const [busyInvoiceId, setBusyInvoiceId] = useState<string | null>(null);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/settings", { cache: "no-store" });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      const json = (await res.json()) as { settings: SchoolSettingsItem };
      const s = json.settings;
      setSettings(s);
      setSchoolName(s.schoolName);
      setSchoolCode(s.schoolCode);
      setUpiId(s.upiId);
      setPayeeName(s.payeeName);
      setLateFeePerDay(String(s.lateFeePerDay));
      setMonthlyDueDay(String(s.monthlyDueDay));
    } catch {
      onNotify("error", "Failed to load school settings");
    }
  }, [onNotify]);

  const fetchInvoices = useCallback(async () => {
    setLoadingInvoices(true);
    try {
      const params = new URLSearchParams();
      if (invoiceStatusFilter) params.set("status", invoiceStatusFilter);
      if (invoiceMonthFilter.trim()) {
        params.set("billingMonth", invoiceMonthFilter.trim());
      }
      const qs = params.toString() ? `?${params.toString()}` : "";
      const res = await fetch(`/api/admin/fees/invoices${qs}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      const json = (await res.json()) as { invoices: FeeInvoiceItem[] };
      setInvoices(json.invoices ?? []);
    } catch {
      onNotify("error", "Failed to load fee invoices");
    } finally {
      setLoadingInvoices(false);
    }
  }, [invoiceStatusFilter, invoiceMonthFilter, onNotify]);

  useEffect(() => {
    void fetchSettings();
  }, [fetchSettings]);

  useEffect(() => {
    void fetchInvoices();
  }, [fetchInvoices]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schoolName: schoolName.trim(),
          schoolCode: schoolCode.trim().toUpperCase(),
          upiId: upiId.trim(),
          payeeName: payeeName.trim(),
          lateFeePerDay: Number(lateFeePerDay),
          monthlyDueDay: Number(monthlyDueDay),
        }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      const json = (await res.json()) as { settings: SchoolSettingsItem };
      setSettings(json.settings);
      onNotify("success", "Fee & UPI settings saved");
    } catch {
      onNotify("error", "Failed to save settings");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleGenerateInvoices = async () => {
    setGeneratingInvoices(true);
    try {
      const res = await fetch("/api/admin/fees/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ billingMonth }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      const json = (await res.json()) as {
        billingMonth: string;
        createdCount: number;
        skippedCount: number;
      };
      onNotify(
        "success",
        `Generated ${json.createdCount} invoices for ${json.billingMonth} (${json.skippedCount} existing skipped)`
      );
      await fetchInvoices();
    } catch {
      onNotify("error", "Failed to generate monthly invoices");
    } finally {
      setGeneratingInvoices(false);
    }
  };

  const handleTriggerBlast = async () => {
    setBlasting(true);
    try {
      const res = await fetch("/api/admin/fees/month-end-blast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ billingMonth }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      const json = (await res.json()) as {
        billingMonth: string;
        createdInvoices: number;
        updatedOverdue: number;
        dispatched: number;
        skipped: number;
      };
      setBlastSummary(json);
      onNotify(
        "success",
        `Month-End Fee Blast complete: ${json.dispatched} WhatsApp UPI QR notices dispatched!`
      );
      await fetchInvoices();
    } catch {
      onNotify("error", "Failed to execute Month-End Fee Blast");
    } finally {
      setBlasting(false);
    }
  };

  const handleRemindInvoice = async (invoice: FeeInvoiceItem) => {
    setBusyInvoiceId(invoice.id);
    try {
      const res = await fetch("/api/admin/fees/remind", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ feeInvoiceId: invoice.id }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      onNotify(
        "success",
        `WhatsApp UPI reminder logged for ${invoice.student.name}`
      );
      await fetchInvoices();
    } catch {
      onNotify("error", "Failed to send reminder");
    } finally {
      setBusyInvoiceId(null);
    }
  };

  const handleVerifyFeeUtr = async (
    txId: string,
    invoiceId: string,
    decision: "APPROVE" | "REJECT",
    studentName: string
  ) => {
    setBusyInvoiceId(invoiceId);
    try {
      const res = await fetch(`/api/admin/payments/${txId}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          ...(decision === "REJECT"
            ? { reason: "Fee UTR rejected by administrator" }
            : {}),
        }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      onNotify(
        "success",
        `Fee payment ${
          decision === "APPROVE" ? "verified & settled" : "rejected"
        } for ${studentName}`
      );
      await fetchInvoices();
    } catch {
      onNotify("error", "Failed to verify fee payment");
    } finally {
      setBusyInvoiceId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Top Grid: UPI Settings + Month-End Blast */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        {/* School & UPI Settings */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-3">
          <div className="mb-4 flex items-center gap-2">
            <QrCode className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                School UPI &amp; Fee Rules Configuration
              </h2>
              <p className="text-xs text-slate-500">
                Used dynamically to generate NPCI-compliant UPI QR codes and
                late fee calculations.
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  School Name
                </label>
                <input
                  type="text"
                  required
                  value={schoolName}
                  onChange={(e) => setSchoolName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  School ID Prefix Code
                </label>
                <input
                  type="text"
                  required
                  value={schoolCode}
                  onChange={(e) => setSchoolCode(e.target.value.toUpperCase())}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm uppercase focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  School UPI ID (VPA)
                </label>
                <input
                  type="text"
                  required
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="edusync@upi"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  UPI Payee Name
                </label>
                <input
                  type="text"
                  required
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Late Fee Per Day (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  required
                  value={lateFeePerDay}
                  onChange={(e) => setLateFeePerDay(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Monthly Due Day (1–28)
                </label>
                <input
                  type="number"
                  min={1}
                  max={28}
                  required
                  value={monthlyDueDay}
                  onChange={(e) => setMonthlyDueDay(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-slate-400">
                {settings
                  ? `Active VPA: ${settings.upiId}`
                  : "Loading settings..."}
              </span>
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {savingSettings ? "Saving..." : "Save UPI Settings"}
              </button>
            </div>
          </form>
        </section>

        {/* Month-End Fee Blast & Invoice Generator */}
        <section className="flex flex-col justify-between rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-emerald-50 p-5 shadow-sm lg:col-span-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-xl bg-indigo-600 p-2 text-white">
                <Rocket className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Month-End WhatsApp Fee Blast
                </h2>
                <p className="text-xs text-slate-600">
                  Generates missing invoices, calculates overdue late fees, and
                  sends UPI QR notices on WhatsApp.
                </p>
              </div>
            </div>

            <div className="mt-5">
              <label className="block text-xs font-semibold text-slate-700">
                Target Billing Month (YYYY-MM)
              </label>
              <input
                type="month"
                value={billingMonth}
                onChange={(e) => setBillingMonth(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {blastSummary && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <p className="font-semibold">
                  Dispatch Summary ({blastSummary.billingMonth})
                </p>
                <ul className="mt-1 space-y-0.5">
                  <li>Dispatched WhatsApp Notices: {blastSummary.dispatched}</li>
                  <li>New Invoices Created: {blastSummary.createdInvoices}</li>
                  <li>Overdue Updated: {blastSummary.updatedOverdue}</li>
                  <li>Skipped: {blastSummary.skipped}</li>
                </ul>
              </div>
            )}
          </div>

          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              disabled={blasting}
              onClick={() => void handleTriggerBlast()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-md transition hover:bg-emerald-700 disabled:opacity-50"
            >
              <Rocket className="h-4 w-4" />
              {blasting
                ? "Dispatching UPI QR Notices..."
                : "Trigger Month-End Fee Blast Now"}
            </button>
            <button
              type="button"
              disabled={generatingInvoices}
              onClick={() => void handleGenerateInvoices()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
            >
              <FilePlus2 className="h-4 w-4" />
              {generatingInvoices
                ? "Generating Invoices..."
                : "Generate Monthly Invoices Only"}
            </button>
          </div>
        </section>
      </div>

      {/* Invoices Ledger */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <IndianRupee className="h-5 w-5 text-indigo-600" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Monthly Fee Invoices Ledger
              </h3>
              <p className="text-xs text-slate-500">
                Review statuses, approve submitted UTRs, or send individual
                WhatsApp reminders.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              aria-label="Filter invoices by month"
              value={invoiceMonthFilter}
              onChange={(e) => setInvoiceMonthFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700"
            />
            <select
              aria-label="Filter invoices by status"
              value={invoiceStatusFilter}
              onChange={(e) => setInvoiceStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
            >
              <option value="">All Statuses</option>
              <option value="PENDING">PENDING</option>
              <option value="OVERDUE">OVERDUE</option>
              <option value="UNDER_REVIEW">UNDER_REVIEW</option>
              <option value="PAID">PAID</option>
            </select>
            <button
              type="button"
              onClick={() => void fetchInvoices()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${loadingInvoices ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
          </div>
        </div>

        {loadingInvoices && invoices.length === 0 ? (
          <div className="h-36 animate-pulse rounded-xl bg-slate-100" />
        ) : invoices.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500">
            No fee invoices match your filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Ref &amp; Month</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3">Status &amp; UTR</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => {
                  const reviewTx = inv.transactions.find(
                    (t) => t.status === "UNDER_REVIEW"
                  );
                  const isBusy = busyInvoiceId === inv.id;

                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold text-slate-900">
                          {inv.invoiceRef}
                        </p>
                        <p className="text-xs text-slate-500">
                          {inv.billingMonth}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">
                          {inv.student.name}{" "}
                          <span className="font-mono text-xs text-indigo-700">
                            ({inv.student.schoolId})
                          </span>
                        </p>
                        <p className="text-xs text-slate-500">
                          {inv.student.schoolClass.displayName} &middot;{" "}
                          {inv.student.parentWhatsapp}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">
                          {formatInr(inv.totalAmountInr)}
                        </p>
                        {inv.lateFeeInr > 0 && (
                          <p className="text-[11px] text-rose-600">
                            incl. {formatInr(inv.lateFeeInr)} late fee
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {formatDateOnly(inv.dueDate)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${getStatusBadgeClass(
                            inv.status
                          )}`}
                        >
                          {inv.status}
                        </span>
                        {reviewTx?.utrNumber && (
                          <div className="mt-1 flex items-center gap-2 text-xs">
                            <code className="rounded bg-amber-50 px-1.5 py-0.5 font-mono text-amber-900">
                              {reviewTx.utrNumber}
                            </code>
                            {reviewTx.proofFileId && (
                              <a
                                href={`/api/files/${reviewTx.proofFileId}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline"
                              >
                                Proof <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {reviewTx && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleVerifyFeeUtr(
                                    reviewTx.id,
                                    inv.id,
                                    "APPROVE",
                                    inv.student.name
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Approve UTR
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleVerifyFeeUtr(
                                    reviewTx.id,
                                    inv.id,
                                    "REJECT",
                                    inv.student.name
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Reject
                              </button>
                            </>
                          )}
                          {inv.status !== "PAID" && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRemindInvoice(inv)}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                            >
                              <Send className="h-3.5 w-3.5" />
                              WhatsApp Remind
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
