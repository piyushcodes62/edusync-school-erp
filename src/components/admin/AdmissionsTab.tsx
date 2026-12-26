"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  BadgeCheck,
  CheckCircle2,
  ExternalLink,
  FileText,
  IdCard,
  Image as ImageIcon,
  RefreshCw,
  Search,
  ShieldCheck,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import AddLegacyStudentModal from "./AddLegacyStudentModal";
import BulkStudentImportModal from "./BulkStudentImportModal";
import EditStudentModal from "./EditStudentModal";
import WithdrawStudentModal from "./WithdrawStudentModal";
import {
  extractApiError,
  formatDateTime,
  formatInr,
  getStatusBadgeClass,
} from "./format";
import {
  AdminStudentItem,
  AdmissionApplicationItem,
  FeeInvoiceItem,
  SchoolClassItem,
} from "./types";

interface AdmissionsTabProps {
  onNotify: (type: "success" | "error", message: string) => void;
}

const ADMISSION_FILTER_OPTIONS = [
  { value: "", label: "All Applications" },
  { value: "UNDER_REVIEW", label: "Under Review (UTR)" },
  { value: "PENDING_PAYMENT", label: "Pending Payment" },
  { value: "CONFIRMED", label: "Confirmed" },
  { value: "REJECTED", label: "Rejected" },
];

export default function AdmissionsTab({ onNotify }: AdmissionsTabProps) {
  const [applications, setApplications] = useState<AdmissionApplicationItem[]>(
    []
  );
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [loadingApps, setLoadingApps] = useState(true);

  const [pendingFeeInvoices, setPendingFeeInvoices] = useState<
    FeeInvoiceItem[]
  >([]);
  const [students, setStudents] = useState<AdminStudentItem[]>([]);
  const [classes, setClasses] = useState<SchoolClassItem[]>([]);
  const [studentClassFilter, setStudentClassFilter] = useState<string>("");
  const [studentStatusFilter, setStudentStatusFilter] =
    useState<string>("ACTIVE");
  const [studentSearch, setStudentSearch] = useState<string>("");
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [showAddLegacyModal, setShowAddLegacyModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState<AdminStudentItem | null>(null);
  const [statusStudent, setStatusStudent] = useState<AdminStudentItem | null>(null);

  const [verifyingTxId, setVerifyingTxId] = useState<string | null>(null);
  const [rejectTargetTxId, setRejectTargetTxId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<string>("");
  const [lastIssuedBanner, setLastIssuedBanner] = useState<{
    schoolId: string;
    studentName: string;
    admissionId?: string;
    tempPassword?: string | null;
  } | null>(null);

  const fetchApplications = useCallback(async () => {
    setLoadingApps(true);
    try {
      const qs = statusFilter
        ? `?status=${encodeURIComponent(statusFilter)}`
        : "";
      const [admRes, feeRes] = await Promise.all([
        fetch(`/api/admin/admissions${qs}`, { cache: "no-store" }),
        fetch("/api/admin/fees/invoices?status=UNDER_REVIEW", {
          cache: "no-store",
        }),
      ]);

      if (!admRes.ok) {
        onNotify("error", await extractApiError(admRes));
      } else {
        const admJson = (await admRes.json()) as {
          applications: AdmissionApplicationItem[];
        };
        setApplications(admJson.applications ?? []);
      }

      if (feeRes.ok) {
        const feeJson = (await feeRes.json()) as {
          invoices: FeeInvoiceItem[];
        };
        setPendingFeeInvoices(feeJson.invoices ?? []);
      }
    } catch {
      onNotify("error", "Failed to load admissions and payment queue");
    } finally {
      setLoadingApps(false);
    }
  }, [statusFilter, onNotify]);

  const fetchStudentsAndClasses = useCallback(async () => {
    setLoadingStudents(true);
    try {
      const params = new URLSearchParams();
      if (studentClassFilter) params.set("classId", studentClassFilter);
      if (studentStatusFilter) params.set("status", studentStatusFilter);
      if (studentSearch.trim()) params.set("search", studentSearch.trim());
      const qs = params.toString() ? `?${params.toString()}` : "";

      const [stuRes, clsRes] = await Promise.all([
        fetch(`/api/admin/students${qs}`, { cache: "no-store" }),
        fetch("/api/admin/classes", { cache: "no-store" }),
      ]);

      if (!stuRes.ok) {
        onNotify("error", await extractApiError(stuRes));
      } else {
        const stuJson = (await stuRes.json()) as {
          students: AdminStudentItem[];
        };
        setStudents(stuJson.students ?? []);
      }

      if (clsRes.ok) {
        const clsJson = (await clsRes.json()) as {
          classes: SchoolClassItem[];
        };
        setClasses(clsJson.classes ?? []);
      }
    } catch {
      onNotify("error", "Failed to load student directory");
    } finally {
      setLoadingStudents(false);
    }
  }, [studentClassFilter, studentStatusFilter, studentSearch, onNotify]);

  useEffect(() => {
    void fetchApplications();
  }, [fetchApplications]);

  useEffect(() => {
    void fetchStudentsAndClasses();
  }, [fetchStudentsAndClasses]);

  const handleVerifyPayment = async (
    transactionId: string,
    decision: "APPROVE" | "REJECT",
    studentLabel: string,
    admissionId?: string,
    reason?: string
  ) => {
    setVerifyingTxId(transactionId);
    try {
      const payload: { decision: "APPROVE" | "REJECT"; reason?: string } = {
        decision,
      };
      if (decision === "REJECT" && reason && reason.trim().length > 0) {
        payload.reason = reason.trim();
      }

      const res = await fetch(`/api/admin/payments/${transactionId}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }

      const result = (await res.json()) as {
        settled?: boolean;
        alreadySettled?: boolean;
        rejected?: boolean;
        schoolId?: string | null;
        tempPassword?: string | null;
        transaction?: { targetType?: string };
      };

      if (decision === "APPROVE") {
        if (
          result.transaction?.targetType === "ADMISSION" &&
          result.schoolId
        ) {
          setLastIssuedBanner({
            schoolId: result.schoolId,
            studentName: studentLabel,
            admissionId,
            tempPassword: result.tempPassword ?? null,
          });
          onNotify(
            "success",
            `Payment verified! School ID issued: ${result.schoolId}`
          );
        } else {
          onNotify("success", `Payment verified for ${studentLabel}`);
        }
      } else {
        onNotify("success", `Payment UTR rejected for ${studentLabel}`);
        setRejectTargetTxId(null);
        setRejectReason("");
      }

      await Promise.all([fetchApplications(), fetchStudentsAndClasses()]);
    } catch {
      onNotify("error", "Network error verifying payment transaction");
    } finally {
      setVerifyingTxId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Newly Issued School ID Banner */}
      {lastIssuedBanner && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-emerald-100 p-2.5 text-emerald-700">
                <BadgeCheck className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-emerald-950">
                  School ID Issued: {lastIssuedBanner.schoolId}
                </h3>
                <p className="mt-0.5 text-sm text-emerald-800">
                  Student <strong>{lastIssuedBanner.studentName}</strong> is
                  now enrolled and confirmed. WhatsApp welcome message logged.
                </p>
                {lastIssuedBanner.tempPassword && (
                  <p className="mt-2 inline-flex items-center gap-2 rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-emerald-900 ring-1 ring-emerald-200">
                    One-time Parent Temp Password:{" "}
                    <code className="font-mono font-bold">
                      {lastIssuedBanner.tempPassword}
                    </code>
                  </p>
                )}
                {lastIssuedBanner.admissionId && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <a
                      href={`/api/admissions/${lastIssuedBanner.admissionId}/receipt`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Download Admission Receipt PDF
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      href={`/api/admissions/${lastIssuedBanner.admissionId}/id-card`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                    >
                      <IdCard className="h-3.5 w-3.5" />
                      Print Digital ID Card PDF
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLastIssuedBanner(null)}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-900"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Admissions & UTR Queue */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Admission Applications &amp; UTR Verification
            </h2>
            <p className="text-sm text-slate-500">
              Inspect submitted documents in a new tab and approve or reject
              pending UTR references.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter admission applications by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              {ADMISSION_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void fetchApplications()}
              disabled={loadingApps}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${loadingApps ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
          </div>
        </div>

        {loadingApps && applications.length === 0 ? (
          <div className="h-40 animate-pulse rounded-xl bg-slate-100" />
        ) : applications.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500">
            No admission applications match the selected filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Applicant &amp; Class</th>
                  <th className="px-4 py-3">Parent Contact</th>
                  <th className="px-4 py-3">Documents</th>
                  <th className="px-4 py-3">Payment / UTR</th>
                  <th className="px-4 py-3">Status &amp; School ID</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {applications.map((app) => {
                  const latestTx = app.transactions[0] ?? null;
                  const canVerify =
                    latestTx &&
                    (latestTx.status === "UNDER_REVIEW" ||
                      latestTx.status === "INITIATED") &&
                    app.status !== "CONFIRMED";
                  const isBusy = latestTx
                    ? verifyingTxId === latestTx.id
                    : false;

                  return (
                    <tr key={app.id} className="align-top hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {app.studentName}
                        </p>
                        <p className="text-xs text-slate-500">
                          {app.applicationNumber} &middot;{" "}
                          {app.schoolClass.displayName}
                        </p>
                        <p className="text-xs text-slate-400">
                          DOB: {app.dob} &middot; {app.gender}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-800">
                          {app.parentName}
                        </p>
                        <p className="text-xs text-slate-500">
                          {app.parentWhatsapp}
                        </p>
                        <p className="text-xs text-slate-400">
                          {app.parentEmail}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-col gap-1.5">
                          {app.birthCertFileId ? (
                            <a
                              href={`/api/files/${app.birthCertFileId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              Birth Cert
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-xs text-slate-400">
                              No birth cert
                            </span>
                          )}
                          {app.photoFileId ? (
                            <a
                              href={`/api/files/${app.photoFileId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                            >
                              <ImageIcon className="h-3.5 w-3.5" />
                              Student Photo
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-xs text-slate-400">
                              No photo
                            </span>
                          )}
                          {latestTx?.proofFileId && (
                            <a
                              href={`/api/files/${latestTx.proofFileId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:text-amber-900"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Payment Proof
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {formatInr(app.feeAmountInr)}
                        </p>
                        {latestTx ? (
                          <div className="mt-1 space-y-0.5 text-xs">
                            <p className="text-slate-600">
                              {latestTx.method} &middot;{" "}
                              <span className="font-medium">
                                {latestTx.status}
                              </span>
                            </p>
                            {latestTx.utrNumber && (
                              <p className="inline-block rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200">
                                UTR: {latestTx.utrNumber}
                              </p>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400">
                            No transaction
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${getStatusBadgeClass(
                            app.status
                          )}`}
                        >
                          {app.status}
                        </span>
                        {app.schoolId ? (
                          <p className="mt-1.5 font-mono text-xs font-bold text-emerald-700">
                            {app.schoolId}
                          </p>
                        ) : (
                          <p className="mt-1 text-[11px] text-slate-400">
                            ID issued after confirmation
                          </p>
                        )}
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {formatDateTime(app.createdAt)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="flex flex-col items-end gap-2">
                          {canVerify && latestTx && (
                            <div className="flex flex-wrap justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleVerifyPayment(
                                    latestTx.id,
                                    "APPROVE",
                                    app.studentName,
                                    app.id
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {isBusy ? "Verifying..." : "Approve UTR"}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setRejectTargetTxId(latestTx.id);
                                  setRejectReason("");
                                }}
                                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Reject UTR
                              </button>
                            </div>
                          )}

                          {rejectTargetTxId === latestTx?.id && latestTx && (
                            <div className="mt-1 w-64 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-left">
                              <label className="block text-[11px] font-semibold text-rose-900">
                                Rejection Reason
                              </label>
                              <input
                                type="text"
                                value={rejectReason}
                                onChange={(e) =>
                                  setRejectReason(e.target.value)
                                }
                                placeholder="e.g. UTR mismatch in bank statement"
                                className="mt-1 w-full rounded-lg border border-rose-200 bg-white px-2 py-1 text-xs text-slate-800 focus:outline-none"
                              />
                              <div className="mt-2 flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setRejectTargetTxId(null)}
                                  className="rounded-lg px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-white"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleVerifyPayment(
                                      latestTx.id,
                                      "REJECT",
                                      app.studentName,
                                      app.id,
                                      rejectReason
                                    )
                                  }
                                  className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                                >
                                  Confirm Reject
                                </button>
                              </div>
                            </div>
                          )}

                          {app.status === "CONFIRMED" && (
                            <div className="flex flex-wrap justify-end gap-1.5">
                              <a
                                href={`/api/admissions/${app.id}/receipt`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                Receipt PDF
                                <ExternalLink className="h-3 w-3" />
                              </a>
                              <a
                                href={`/api/admissions/${app.id}/id-card`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                              >
                                ID Card PDF
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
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

      {/* Pending Fee Invoice UTR Verifications */}
      {pendingFeeInvoices.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50/40 p-5 shadow-sm">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">
              Pending Monthly Fee UTR Verifications ({pendingFeeInvoices.length})
            </h3>
            <p className="text-xs text-slate-600">
              Parent-submitted UTR numbers awaiting verification.
            </p>
          </div>
          <div className="divide-y divide-amber-200/70 rounded-xl border border-amber-200 bg-white">
            {pendingFeeInvoices.map((inv) => {
              const latestTx = inv.transactions.find(
                (t) => t.status === "UNDER_REVIEW"
              ) ?? inv.transactions[0];
              const isBusy = latestTx ? verifyingTxId === latestTx.id : false;

              return (
                <div
                  key={inv.id}
                  className="flex flex-wrap items-center justify-between gap-4 p-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">
                        {inv.student.name}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
                        {inv.student.schoolId}
                      </span>
                      <span className="text-xs text-slate-500">
                        {inv.invoiceRef} &middot; {inv.billingMonth}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      Amount: <strong>{formatInr(inv.totalAmountInr)}</strong>
                      {latestTx?.utrNumber && (
                        <>
                          {" "}
                          &middot; UTR:{" "}
                          <code className="rounded bg-amber-50 px-1.5 py-0.5 font-mono font-semibold text-amber-900">
                            {latestTx.utrNumber}
                          </code>
                        </>
                      )}
                      {latestTx?.proofFileId && (
                        <>
                          {" "}
                          &middot;{" "}
                          <a
                            href={`/api/files/${latestTx.proofFileId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline"
                          >
                            View Proof <ExternalLink className="h-3 w-3" />
                          </a>
                        </>
                      )}
                    </p>
                  </div>

                  {latestTx && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleVerifyPayment(
                            latestTx.id,
                            "APPROVE",
                            inv.student.name
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Approve Fee UTR
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleVerifyPayment(
                            latestTx.id,
                            "REJECT",
                            inv.student.name,
                            undefined,
                            "Fee UTR could not be reconciled"
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Active Students Directory & Digital ID Cards */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <Users className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Students Directory &amp; Digital ID Cards
              </h2>
              <p className="text-sm text-slate-500">
                Download or reprint QR-verified Digital Student ID Card PDFs.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAddLegacyModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add Existing Student
            </button>
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              <Upload className="h-3.5 w-3.5" />
              Import CSV
            </button>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                aria-label="Search students by name, School ID, or parent phone"
                placeholder="Search name / ID / phone"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                className="w-48 rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <select
              aria-label="Filter students by class"
              value={studentClassFilter}
              onChange={(e) => setStudentClassFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">All Classes</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.displayName} ({cls.academicYear})
                </option>
              ))}
            </select>
            <select
              aria-label="Filter students by status"
              value={studentStatusFilter}
              onChange={(e) => setStudentStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="ACTIVE">Active Students</option>
              <option value="WITHDRAWN">Withdrawn</option>
              <option value="ALUMNI">Alumni</option>
              <option value="INACTIVE">Inactive (Legacy)</option>
              <option value="ALL">All Statuses</option>
            </select>
          </div>
        </div>

        {loadingStudents && students.length === 0 ? (
          <div className="h-36 animate-pulse rounded-xl bg-slate-100" />
        ) : students.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500">
            No students found matching the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">School ID</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Class</th>
                  <th className="px-4 py-3">Parent &amp; WhatsApp</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Digital ID Card</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {students.map((stu) => (
                  <tr key={stu.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-indigo-700">
                      {stu.schoolId}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{stu.name}</p>
                      <p className="text-xs text-slate-500">
                        DOB: {stu.dob} &middot; {stu.gender}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {stu.schoolClass.displayName}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-800">{stu.parentName}</p>
                      <p className="text-xs text-slate-500">
                        {stu.parentWhatsapp}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${getStatusBadgeClass(
                          stu.status
                        )}`}
                      >
                        {stu.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingStudent(stu)}
                          className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setStatusStudent(stu)}
                          className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
                        >
                          <UserMinus className="h-3 w-3" />
                          {stu.status === "ACTIVE" ? "Withdraw" : "Reactivate"}
                        </button>
                        <a
                          href={`/api/admin/students/${stu.id}/id-card`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          <IdCard className="h-3.5 w-3.5" />
                          Download / Reprint ID Card
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showAddLegacyModal && (
        <AddLegacyStudentModal
          classes={classes}
          onClose={() => setShowAddLegacyModal(false)}
          onSuccess={() => void fetchStudentsAndClasses()}
          onNotify={onNotify}
        />
      )}
      {showImportModal && (
        <BulkStudentImportModal
          onClose={() => setShowImportModal(false)}
          onSuccess={() => void fetchStudentsAndClasses()}
          onNotify={onNotify}
        />
      )}
      {editingStudent && (
        <EditStudentModal
          student={editingStudent}
          classes={classes}
          onClose={() => setEditingStudent(null)}
          onSuccess={() => void fetchStudentsAndClasses()}
          onNotify={onNotify}
        />
      )}
      {statusStudent && (
        <WithdrawStudentModal
          student={statusStudent}
          onClose={() => setStatusStudent(null)}
          onSuccess={() => void fetchStudentsAndClasses()}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
