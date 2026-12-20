"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  BookMarked,
  ExternalLink,
  MessageSquare,
  Phone,
  RefreshCw,
  RotateCw,
  Smartphone,
} from "lucide-react";
import {
  extractApiError,
  formatDateTime,
  getStatusBadgeClass,
} from "./format";
import { WhatsAppLogItem } from "./types";

interface WhatsAppOutboxTabProps {
  onNotify: (type: "success" | "error", message: string) => void;
}

const OFFICIAL_TEMPLATES = [
  {
    name: "attendance_update",
    category: "UTILITY",
    description:
      "Daily student attendance notification sent to parents when marked PRESENT, ABSENT, or LATE (skipped for ON_LEAVE).",
    params:
      "{{1}} parentName, {{2}} studentName, {{3}} schoolId, {{4}} date, {{5}} status, {{6}} schoolName",
  },
  {
    name: "monthly_fee_upi_notice",
    category: "UTILITY",
    description:
      "Month-end / reminder fee demand notice embedding itemized breakdown, due date, NPCI UPI QR image, and deep link.",
    params:
      "{{1}} parentName, {{2}} studentName, {{3}} schoolId, {{4}} billingMonth, {{5}} totalAmountInr, {{6}} dueDate, {{7}} upiDeepLink, {{8}} schoolName",
  },
  {
    name: "admission_confirmed",
    category: "UTILITY",
    description:
      "Welcome onboarding message sent atomically after payment settlement with issued SCH-YYYY-XXXX ID and temp password.",
    params:
      "{{1}} parentName, {{2}} studentName, {{3}} classDisplayName, {{4}} schoolId, {{5}} portalUrl, {{6}} tempPassword, {{7}} schoolName",
  },
  {
    name: "fee_receipt_confirmed",
    category: "UTILITY",
    description:
      "Payment confirmation receipt sent after fee UTR approval or payment gateway webhook settlement.",
    params:
      "{{1}} parentName, {{2}} studentName, {{3}} schoolId, {{4}} amountInr, {{5}} billingMonth, {{6}} invoiceRef, {{7}} schoolName",
  },
  {
    name: "school_announcement",
    category: "UTILITY",
    description:
      "Broadcast announcement triggered from Admin Notice Board to Parents, Teachers, or All recipients.",
    params: "{{1}} schoolName, {{2}} title, {{3}} content",
  },
];

export default function WhatsAppOutboxTab({
  onNotify,
}: WhatsAppOutboxTabProps) {
  const [logs, setLogs] = useState<WhatsAppLogItem[]>([]);
  const [providerMode, setProviderMode] = useState<string>("SANDBOX");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [templateFilter, setTemplateFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (templateFilter) params.set("templateName", templateFilter);
      const qs = params.toString() ? `?${params.toString()}` : "";

      const res = await fetch(`/api/admin/whatsapp${qs}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      const json = (await res.json()) as {
        logs: WhatsAppLogItem[];
        providerMode: string;
      };
      setLogs(json.logs ?? []);
      setProviderMode(json.providerMode ?? "SANDBOX");
    } catch {
      onNotify("error", "Failed to load WhatsApp outbox logs");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, templateFilter, onNotify]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  const handleRetry = async (logId: string) => {
    setRetryingId(logId);
    try {
      const res = await fetch(`/api/admin/whatsapp/${logId}/retry`, {
        method: "POST",
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      onNotify("success", "WhatsApp message retry processed");
      await fetchLogs();
    } catch {
      onNotify("error", "Failed to retry WhatsApp delivery");
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Outbox Header */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-emerald-100 p-2.5 text-emerald-700">
              <MessageSquare className="h-5 w-5" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-slate-900">
                  WhatsApp Outbox Simulator &amp; Delivery Logs
                </h2>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    providerMode === "META_CLOUD"
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                      : "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                  }`}
                >
                  <Smartphone className="h-3 w-3" />
                  Mode: {providerMode}
                </span>
              </div>
              <p className="text-sm text-slate-500">
                Inspect outgoing WhatsApp template messages, scannable UPI QR
                codes, and retry delivery.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter WhatsApp logs by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
            >
              <option value="">All Statuses</option>
              <option value="SIMULATED">SIMULATED</option>
              <option value="SENT">SENT</option>
              <option value="FAILED">FAILED</option>
            </select>
            <select
              aria-label="Filter WhatsApp logs by template"
              value={templateFilter}
              onChange={(e) => setTemplateFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
            >
              <option value="">All Templates</option>
              {OFFICIAL_TEMPLATES.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void fetchLogs()}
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
          <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500">
            No WhatsApp messages logged yet. Trigger a fee reminder, attendance
            alert, or notice broadcast to inspect messages here.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {logs.map((log) => (
              <article
                key={log.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-4 transition hover:border-slate-300"
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          {log.recipientName}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-xs text-slate-600">
                          <Phone className="h-3 w-3" />
                          {log.recipientPhone}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {formatDateTime(log.createdAt)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                        {log.templateName}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {log.providerMode}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${getStatusBadgeClass(
                          log.status
                        )}`}
                      >
                        {log.status}
                      </span>
                    </div>
                  </div>

                  {/* Simulated WhatsApp Bubble */}
                  <div className="mt-3 flex flex-col gap-3 rounded-xl border border-emerald-200 bg-white p-3.5 shadow-sm sm:flex-row sm:items-start">
                    <div className="min-w-0 flex-1">
                      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800">
                        {log.renderedMessage}
                      </p>

                      {log.upiDeepLink && (
                        <div className="mt-2.5">
                          <a
                            href={log.upiDeepLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
                          >
                            Pay via UPI Deep Link
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      )}

                      {log.errorMessage && (
                        <p className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">
                          Error: {log.errorMessage}
                        </p>
                      )}
                    </div>

                    {log.qrImageDataUrl && (
                      <div className="shrink-0 self-center rounded-xl border border-slate-200 bg-white p-2 text-center sm:self-start">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={log.qrImageDataUrl}
                          alt={`UPI QR Code for ${log.recipientName}`}
                          className="h-28 w-28 rounded-lg object-contain"
                        />
                        <span className="mt-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          NPCI UPI QR
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between pt-1 text-xs text-slate-500">
                  <span>
                    {log.relatedEntityType
                      ? `${log.relatedEntityType} (${log.relatedEntityId ?? "—"})`
                      : "Outbox Entry"}
                  </span>
                  <button
                    type="button"
                    disabled={retryingId === log.id}
                    onClick={() => void handleRetry(log.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RotateCw
                      className={`h-3 w-3 ${
                        retryingId === log.id ? "animate-spin" : ""
                      }`}
                    />
                    {retryingId === log.id ? "Retrying..." : "Retry"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Official Utility Template Reference */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <BookMarked className="h-5 w-5 text-indigo-600" />
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Official Meta WhatsApp Utility Templates Reference
            </h3>
            <p className="text-xs text-slate-500">
              Pre-mapped template names and ordered body parameters used in
              Live META_CLOUD mode.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {OFFICIAL_TEMPLATES.map((tpl) => (
            <div
              key={tpl.name}
              className="rounded-xl border border-slate-200 bg-slate-50 p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <code className="font-mono text-xs font-bold text-indigo-700">
                  {tpl.name}
                </code>
                <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                  {tpl.category}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-600">{tpl.description}</p>
              <p className="mt-2 font-mono text-[11px] text-slate-500">
                Params: {tpl.params}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
