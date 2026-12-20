"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  IndianRupee,
  QrCode,
  Sparkles,
  Upload,
} from "lucide-react";

interface InvoiceBreakdownItem {
  label: string;
  amountInr: number;
}

interface PaymentTxSummary {
  id: string;
  amountInr: number;
  method: string;
  status: string;
  utrNumber: string | null;
  gatewayPaymentId: string | null;
  proofFileId: string | null;
  rejectionReason: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

interface FeeInvoiceItem {
  id: string;
  invoiceRef: string;
  studentId: string;
  billingMonth: string;
  title: string;
  breakdown: InvoiceBreakdownItem[];
  baseAmountInr: number;
  lateFeeInr: number;
  totalAmountInr: number;
  dueDate: string;
  status: "PENDING" | "UNDER_REVIEW" | "OVERDUE" | "PAID";
  paidAt: string | null;
  latestTransaction: PaymentTxSummary | null;
  upi: {
    upiUri: string;
    upiDeepLink: string;
    qrDataUrl: string;
    qrImageDataUrl: string;
  } | null;
}

interface FeesResponse {
  upiConfig: {
    upiId: string;
    payeeName: string;
  };
  invoices: FeeInvoiceItem[];
}

export function FeesLedgerTab({
  studentId,
  demoPaymentsEnabled,
  onFeesUpdated,
}: {
  studentId: string;
  demoPaymentsEnabled: boolean;
  onFeesUpdated?: () => void;
}) {
  const [data, setData] = useState<FeesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Per-invoice UTR input & proof file state
  const [activePayInvoiceId, setActivePayInvoiceId] = useState<string | null>(
    null
  );
  const [utrByInvoice, setUtrByInvoice] = useState<Record<string, string>>({});
  const [proofFileByInvoice, setProofFileByInvoice] = useState<
    Record<string, { id: string; name: string }>
  >({});
  const [uploadingFor, setUploadingFor] = useState<string | null>(null);
  const [submittingFor, setSubmittingFor] = useState<string | null>(null);
  const [demoPayingFor, setDemoPayingFor] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    invoiceId: string;
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadFees = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/portal/fees?studentId=${encodeURIComponent(studentId)}`
      );
      const json = (await res.json().catch(() => ({}))) as FeesResponse & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to load fee ledger");
      }
      setData(json);
      // Auto-expand first unpaid invoice if none expanded yet
      const firstUnpaid = json.invoices.find((inv) => inv.status !== "PAID");
      if (firstUnpaid) {
        setActivePayInvoiceId((prev) => prev ?? firstUnpaid.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load fees");
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    void loadFees();
  }, [loadFees]);

  async function handleProofUpload(invoiceId: string, file: File) {
    setFeedback(null);
    setUploadingFor(invoiceId);
    try {
      const formData = new FormData();
      formData.append("purpose", "PAYMENT_PROOF");
      formData.append("studentId", studentId);
      formData.append("file", file);

      const res = await fetch("/api/files/upload", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        file?: { id: string; originalName: string };
      };
      if (!res.ok || !json.file) {
        throw new Error(json.error ?? "Failed to upload payment proof");
      }
      setProofFileByInvoice((prev) => ({
        ...prev,
        [invoiceId]: { id: json.file!.id, name: json.file!.originalName },
      }));
    } catch (err) {
      setFeedback({
        invoiceId,
        type: "error",
        text: err instanceof Error ? err.message : "Proof upload failed",
      });
    } finally {
      setUploadingFor(null);
    }
  }

  async function handleUtrSubmit(e: React.FormEvent, invoiceId: string) {
    e.preventDefault();
    setFeedback(null);
    const rawUtr = (utrByInvoice[invoiceId] ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9]{8,32}$/.test(rawUtr)) {
      setFeedback({
        invoiceId,
        type: "error",
        text: "UTR must be 8 to 32 alphanumeric characters (e.g. UTR12345678).",
      });
      return;
    }

    setSubmittingFor(invoiceId);
    try {
      const proof = proofFileByInvoice[invoiceId];
      const payload: {
        targetType: "FEE_INVOICE";
        feeInvoiceId: string;
        utrNumber: string;
        proofFileId?: string;
      } = {
        targetType: "FEE_INVOICE",
        feeInvoiceId: invoiceId,
        utrNumber: rawUtr,
      };
      if (proof?.id) {
        payload.proofFileId = proof.id;
      }

      const res = await fetch("/api/payments/utr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to submit UTR");
      }

      setFeedback({
        invoiceId,
        type: "success",
        text: "UTR submitted! Invoice is now under admin verification.",
      });
      setUtrByInvoice((prev) => ({ ...prev, [invoiceId]: "" }));
      await loadFees();
      onFeesUpdated?.();
    } catch (err) {
      setFeedback({
        invoiceId,
        type: "error",
        text: err instanceof Error ? err.message : "UTR submission failed",
      });
    } finally {
      setSubmittingFor(null);
    }
  }

  async function handleDemoPay(invoiceId: string) {
    setFeedback(null);
    setDemoPayingFor(invoiceId);
    try {
      const res = await fetch("/api/payments/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType: "FEE_INVOICE",
          feeInvoiceId: invoiceId,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        settled?: boolean;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Demo payment failed");
      }

      setFeedback({
        invoiceId,
        type: "success",
        text: "Fee settled via Demo Pay! Receipt PDF is ready.",
      });
      await loadFees();
      onFeesUpdated?.();
    } catch (err) {
      setFeedback({
        invoiceId,
        type: "error",
        text: err instanceof Error ? err.message : "Demo payment failed",
      });
    } finally {
      setDemoPayingFor(null);
    }
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading fee ledger...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {error}
      </div>
    );
  }

  const invoices = data?.invoices ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <IndianRupee className="h-5 w-5 text-indigo-600" />
            <span>Monthly Fee Ledger & UPI Pay</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500">
            School UPI ID:{" "}
            <span className="font-mono font-semibold text-slate-800">
              {data?.upiConfig.upiId}
            </span>{" "}
            ({data?.upiConfig.payeeName})
          </p>
        </div>
      </div>

      {invoices.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          No fee invoices found for this student yet.
        </div>
      ) : (
        <div className="space-y-4">
          {invoices.map((inv) => {
            const isPaid = inv.status === "PAID";
            const isExpanded = activePayInvoiceId === inv.id;
            const statusStyle =
              inv.status === "PAID"
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : inv.status === "UNDER_REVIEW"
                ? "bg-sky-50 text-sky-700 border-sky-200"
                : inv.status === "OVERDUE"
                ? "bg-rose-50 text-rose-700 border-rose-200"
                : "bg-amber-50 text-amber-800 border-amber-200";

            const StatusIcon =
              inv.status === "PAID"
                ? CheckCircle2
                : inv.status === "UNDER_REVIEW"
                ? Clock
                : AlertCircle;

            const invFeedback =
              feedback?.invoiceId === inv.id ? feedback : null;

            return (
              <div
                key={inv.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-500">
                        {inv.invoiceRef}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusStyle}`}
                      >
                        <StatusIcon className="h-3 w-3" />
                        <span>{inv.status}</span>
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900">
                      {inv.title}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Billing Month: {inv.billingMonth} • Due:{" "}
                      {new Date(inv.dueDate).toLocaleDateString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })}
                    </p>
                  </div>

                  <div className="flex flex-col sm:items-end gap-2">
                    <p className="text-2xl font-extrabold text-slate-900">
                      ₹{inv.totalAmountInr.toLocaleString("en-IN")}
                    </p>
                    {isPaid ? (
                      <a
                        href={`/api/portal/fees/${encodeURIComponent(
                          inv.id
                        )}/receipt?studentId=${encodeURIComponent(studentId)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download Fee Receipt PDF</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setActivePayInvoiceId(isExpanded ? null : inv.id)
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        <span>
                          {isExpanded ? "Hide Payment Panel" : "Pay via UPI / UTR"}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Itemized breakdown */}
                {inv.breakdown.length > 0 && (
                  <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs space-y-1">
                    {inv.breakdown.map((b, idx) => (
                      <div
                        key={`${b.label}-${idx}`}
                        className="flex items-center justify-between text-slate-700"
                      >
                        <span>{b.label}</span>
                        <span className="font-semibold">
                          ₹{b.amountInr.toLocaleString("en-IN")}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Transaction status alert */}
                {inv.latestTransaction && !isPaid && (
                  <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                    <span className="font-semibold">Latest Transaction:</span>{" "}
                    {inv.latestTransaction.method} •{" "}
                    <span className="font-semibold">
                      {inv.latestTransaction.status}
                    </span>
                    {inv.latestTransaction.utrNumber && (
                      <>
                        {" "}
                        • UTR:{" "}
                        <span className="font-mono font-bold">
                          {inv.latestTransaction.utrNumber}
                        </span>
                      </>
                    )}
                    {inv.latestTransaction.rejectionReason && (
                      <p className="mt-1 text-rose-700 font-medium">
                        Rejection reason: {inv.latestTransaction.rejectionReason}
                      </p>
                    )}
                  </div>
                )}

                {invFeedback && (
                  <div
                    className={`mt-3 rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                      invFeedback.type === "success"
                        ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border border-rose-200 bg-rose-50 text-rose-700"
                    }`}
                  >
                    {invFeedback.text}
                  </div>
                )}

                {/* Payment Panel (QR + UTR + Demo Pay) */}
                {!isPaid && isExpanded && inv.upi && (
                  <div className="mt-5 grid gap-5 border-t border-slate-100 pt-5 md:grid-cols-2">
                    {/* UPI QR Column */}
                    <div className="flex flex-col items-center rounded-xl border border-indigo-100 bg-indigo-50/40 p-4 text-center">
                      <p className="text-xs font-bold uppercase tracking-wide text-indigo-700">
                        Scan & Pay with Any UPI App
                      </p>
                      <div className="mt-3 rounded-xl bg-white p-2.5 shadow-sm border border-slate-200">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={inv.upi.qrDataUrl}
                          alt={`UPI QR for ${inv.invoiceRef}`}
                          className="h-44 w-44 object-contain"
                        />
                      </div>
                      <p className="mt-2.5 font-mono text-xs text-slate-700">
                        {data?.upiConfig.upiId}
                      </p>
                      <a
                        href={inv.upi.upiDeepLink}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 shadow-sm hover:bg-indigo-50"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Open UPI App (₹{inv.totalAmountInr})</span>
                      </a>
                    </div>

                    {/* UTR Submission & Demo Pay Column */}
                    <div className="space-y-4">
                      <form
                        onSubmit={(e) => handleUtrSubmit(e, inv.id)}
                        className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                      >
                        <h4 className="text-sm font-bold text-slate-900">
                          Submit UPI UTR Reference
                        </h4>
                        <p className="text-xs text-slate-500">
                          After paying via UPI, enter the 8–32 character
                          transaction reference (UTR) for admin verification.
                        </p>

                        <div>
                          <label
                            htmlFor={`utr-${inv.id}`}
                            className="block text-xs font-semibold text-slate-700 mb-1"
                          >
                            UTR / Reference Number
                          </label>
                          <input
                            id={`utr-${inv.id}`}
                            type="text"
                            required
                            placeholder="e.g. UTR429103849201"
                            value={utrByInvoice[inv.id] ?? ""}
                            onChange={(e) =>
                              setUtrByInvoice((prev) => ({
                                ...prev,
                                [inv.id]: e.target.value,
                              }))
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`proof-${inv.id}`}
                            className="block text-xs font-semibold text-slate-700 mb-1"
                          >
                            Payment Screenshot / PDF (Optional)
                          </label>
                          <div className="flex items-center gap-2">
                            <label
                              htmlFor={`proof-${inv.id}`}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Upload className="h-3.5 w-3.5" />
                              <span>
                                {uploadingFor === inv.id
                                  ? "Uploading..."
                                  : "Upload Proof"}
                              </span>
                            </label>
                            <input
                              id={`proof-${inv.id}`}
                              type="file"
                              accept=".pdf,image/jpeg,image/png,image/webp"
                              className="hidden"
                              disabled={uploadingFor === inv.id}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  void handleProofUpload(inv.id, file);
                                }
                              }}
                            />
                            {proofFileByInvoice[inv.id] && (
                              <span className="truncate text-xs text-emerald-700 font-medium">
                                {proofFileByInvoice[inv.id]!.name}
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="submit"
                          disabled={
                            submittingFor === inv.id || uploadingFor === inv.id
                          }
                          className="w-full rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
                        >
                          {submittingFor === inv.id
                            ? "Submitting UTR..."
                            : "Submit UTR for Verification"}
                        </button>
                      </form>

                      {demoPaymentsEnabled && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
                          <p className="text-[11px] font-semibold text-amber-900">
                            Sandbox / Dev Testing Mode
                          </p>
                          <button
                            type="button"
                            disabled={demoPayingFor === inv.id}
                            onClick={() => handleDemoPay(inv.id)}
                            className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-amber-700 disabled:opacity-60"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>
                              {demoPayingFor === inv.id
                                ? "Settling..."
                                : `Demo Pay ₹${inv.totalAmountInr} Now`}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
