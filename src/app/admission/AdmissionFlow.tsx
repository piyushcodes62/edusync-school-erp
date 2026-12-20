"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  IdCard,
  Loader2,
  Lock,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  UserPlus,
} from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";

export interface PublicClassOption {
  id: string;
  name: string;
  section: string;
  displayName: string;
  academicYear: string;
  admissionFeeInr: number;
  monthlyFeeInr: number;
}

interface UpiPayload {
  upiUri: string;
  upiDeepLink: string;
  qrDataUrl: string;
  qrImageDataUrl: string;
  upiId: string;
  payeeName: string;
}

interface ApplicationState {
  id: string;
  applicationNumber: string;
  studentName: string;
  classDisplayName: string;
  feeAmountInr: number;
  status: string;
  schoolId: string | null;
  rejectionReason?: string | null;
  transactionId: string | null;
  transactionStatus?: string | null;
  upi: UpiPayload;
  receiptToken: string | null;
  tempPassword: string | null;
}

interface UploadedDocInfo {
  id: string;
  originalName: string;
  sizeBytes: number;
}

export function AdmissionFlow({
  initialClasses,
  demoPaymentsEnabled,
  initialApplicationId,
  schoolName,
}: {
  initialClasses: PublicClassOption[];
  demoPaymentsEnabled: boolean;
  initialApplicationId: string | null;
  schoolName: string;
}) {
  const [classes, setClasses] = useState<PublicClassOption[]>(initialClasses);
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1 form fields
  const [studentName, setStudentName] = useState("");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState<"MALE" | "FEMALE" | "OTHER">("MALE");
  const [classId, setClassId] = useState(initialClasses[0]?.id ?? "");
  const [parentName, setParentName] = useState("");
  const [parentWhatsapp, setParentWhatsapp] = useState("");
  const [parentEmail, setParentEmail] = useState("");
  const [address, setAddress] = useState("");

  const [birthCert, setBirthCert] = useState<UploadedDocInfo | null>(null);
  const [photoDoc, setPhotoDoc] = useState<UploadedDocInfo | null>(null);
  const [uploadingCert, setUploadingCert] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [submittingForm, setSubmittingForm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 2 & 3 checkout/confirmation state
  const [application, setApplication] = useState<ApplicationState | null>(null);
  const [utrNumber, setUtrNumber] = useState("");
  const [submittingUtr, setSubmittingUtr] = useState(false);
  const [submittingDemo, setSubmittingDemo] = useState(false);
  const [refreshingStatus, setRefreshingStatus] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Fetch live classes from GET /api/public/classes
  useEffect(() => {
    let active = true;
    fetch("/api/public/classes")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { classes?: PublicClassOption[] } | null) => {
        if (!active || !data?.classes || data.classes.length === 0) return;
        setClasses(data.classes);
        setClassId((prev) => prev || data.classes![0]?.id || "");
      })
      .catch(() => {
        // Initial SSR classes already loaded
      });
    return () => {
      active = false;
    };
  }, []);

  // Hydrate existing application if ?id=... is present
  useEffect(() => {
    if (!initialApplicationId) return;
    void loadApplicationStatus(initialApplicationId);
  }, [initialApplicationId]);

  const selectedClass = classes.find((c) => c.id === classId) ?? classes[0];

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard API fallback ignored
    }
  }

  async function handleFileUpload(
    file: File | undefined,
    purpose: "ADMISSION_DOC" | "ADMISSION_PHOTO"
  ) {
    if (!file) return;
    setError(null);

    if (file.size > 5 * 1024 * 1024) {
      setError("Uploaded file exceeds the 5 MB size limit.");
      return;
    }

    if (purpose === "ADMISSION_DOC") setUploadingCert(true);
    else setUploadingPhoto(true);

    try {
      const formData = new FormData();
      formData.append("purpose", purpose);
      formData.append("file", file);

      const res = await fetch("/api/files/upload", {
        method: "POST",
        body: formData,
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        file?: UploadedDocInfo;
      };

      if (!res.ok || !data.file) {
        setError(data.error ?? "File upload failed.");
        return;
      }

      if (purpose === "ADMISSION_DOC") {
        setBirthCert(data.file);
      } else {
        setPhotoDoc(data.file);
      }
    } catch {
      setError("Network error while uploading file.");
    } finally {
      if (purpose === "ADMISSION_DOC") setUploadingCert(false);
      else setUploadingPhoto(false);
    }
  }

  async function loadApplicationStatus(appId: string) {
    setRefreshingStatus(true);
    setError(null);
    try {
      const res = await fetch(`/api/admissions/${encodeURIComponent(appId)}`);
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        id?: string;
        applicationNumber?: string;
        studentName?: string;
        classDisplayName?: string;
        feeAmountInr?: number;
        status?: string;
        schoolId?: string | null;
        rejectionReason?: string | null;
        latestTransactionId?: string | null;
        latestTransactionStatus?: string | null;
        upi?: UpiPayload;
        receiptToken?: string | null;
      };

      if (!res.ok || !data.id || !data.upi) {
        setError(data.error ?? "Unable to load application status.");
        return;
      }

      setApplication((prev) => ({
        id: data.id!,
        applicationNumber: data.applicationNumber ?? "",
        studentName: data.studentName ?? "",
        classDisplayName: data.classDisplayName ?? "",
        feeAmountInr: data.feeAmountInr ?? 0,
        status: data.status ?? "PENDING_PAYMENT",
        schoolId: data.schoolId ?? null,
        rejectionReason: data.rejectionReason ?? null,
        transactionId: data.latestTransactionId ?? prev?.transactionId ?? null,
        transactionStatus: data.latestTransactionStatus ?? null,
        upi: data.upi!,
        receiptToken: data.receiptToken ?? prev?.receiptToken ?? null,
        tempPassword: prev?.tempPassword ?? null,
      }));

      setStep(data.status === "CONFIRMED" ? 3 : 2);
    } catch {
      setError("Network error while checking application status.");
    } finally {
      setRefreshingStatus(false);
    }
  }

  async function handleSubmitAdmission(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmittingForm(true);

    try {
      const payload: Record<string, unknown> = {
        studentName: studentName.trim(),
        dob,
        gender,
        classId,
        parentName: parentName.trim(),
        parentWhatsapp: parentWhatsapp.trim(),
        parentEmail: parentEmail.trim().toLowerCase(),
        address: address.trim(),
      };
      if (birthCert?.id) payload.birthCertFileId = birthCert.id;
      if (photoDoc?.id) payload.photoFileId = photoDoc.id;

      const res = await fetch("/api/admissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        application?: {
          id: string;
          applicationNumber: string;
          studentName: string;
          classDisplayName: string;
          feeAmountInr: number;
          status: string;
          schoolId: string | null;
        };
        transaction?: {
          id: string;
          status: string;
        };
        upi?: UpiPayload;
      };

      if (!res.ok || !data.application || !data.transaction || !data.upi) {
        setError(data.error ?? "Failed to submit admission application.");
        return;
      }

      setApplication({
        id: data.application.id,
        applicationNumber: data.application.applicationNumber,
        studentName: data.application.studentName,
        classDisplayName: data.application.classDisplayName,
        feeAmountInr: data.application.feeAmountInr,
        status: data.application.status,
        schoolId: data.application.schoolId,
        rejectionReason: null,
        transactionId: data.transaction.id,
        transactionStatus: data.transaction.status,
        upi: data.upi,
        receiptToken: null,
        tempPassword: null,
      });
      setStep(2);

      if (typeof window !== "undefined") {
        window.history.replaceState(
          null,
          "",
          `/admission?id=${encodeURIComponent(data.application.id)}`
        );
      }
    } catch {
      setError("Network error while submitting admission.");
    } finally {
      setSubmittingForm(false);
    }
  }

  async function handleSubmitUtr(e: React.FormEvent) {
    e.preventDefault();
    if (!application) return;
    if (
      application.transactionStatus !== "REJECTED" &&
      !application.transactionId
    ) {
      return;
    }
    setError(null);
    setSubmittingUtr(true);

    try {
      const payload =
        application.transactionStatus === "REJECTED"
          ? {
              targetType: "ADMISSION",
              admissionId: application.id,
              utrNumber: utrNumber.trim().toUpperCase(),
            }
          : {
              transactionId: application.transactionId,
              utrNumber: utrNumber.trim().toUpperCase(),
            };

      const res = await fetch("/api/payments/utr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        transaction?: { id?: string; status: string };
      };

      if (!res.ok) {
        setError(data.error ?? "Failed to submit UTR reference.");
        return;
      }

      setApplication((prev) =>
        prev
          ? {
              ...prev,
              status: "UNDER_REVIEW",
              rejectionReason: null,
              transactionId: data.transaction?.id ?? prev.transactionId,
              transactionStatus: data.transaction?.status ?? "UNDER_REVIEW",
            }
          : prev
      );
      setUtrNumber("");
    } catch {
      setError("Network error while submitting UTR.");
    } finally {
      setSubmittingUtr(false);
    }
  }

  async function handleDemoPay() {
    if (!application) return;
    if (
      application.transactionStatus !== "REJECTED" &&
      !application.transactionId
    ) {
      return;
    }
    setError(null);
    setSubmittingDemo(true);

    try {
      const payload =
        application.transactionStatus === "REJECTED"
          ? {
              targetType: "ADMISSION",
              admissionId: application.id,
            }
          : {
              transactionId: application.transactionId,
            };

      const res = await fetch("/api/payments/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        settled?: boolean;
        schoolId?: string | null;
        receiptToken?: string | null;
        tempPassword?: string | null;
        transaction?: { id?: string; status: string };
      };

      if (!res.ok || !data.settled) {
        setError(data.error ?? "Demo payment failed.");
        return;
      }

      setApplication((prev) =>
        prev
          ? {
              ...prev,
              status: "CONFIRMED",
              rejectionReason: null,
              schoolId: data.schoolId ?? prev.schoolId,
              receiptToken: data.receiptToken ?? prev.receiptToken,
              tempPassword: data.tempPassword ?? prev.tempPassword,
              transactionId: data.transaction?.id ?? prev.transactionId,
              transactionStatus: data.transaction?.status ?? "PAID",
            }
          : prev
      );
      setStep(3);
    } catch {
      setError("Network error during demo payment.");
    } finally {
      setSubmittingDemo(false);
    }
  }

  function resetToNewApplication() {
    setApplication(null);
    setStep(1);
    setError(null);
    setUtrNumber("");
    setBirthCert(null);
    setPhotoDoc(null);
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", "/admission");
    }
  }

  const steps = [
    { num: 1, title: "Student & Parent Details" },
    { num: 2, title: "Admission Fee Checkout" },
    { num: 3, title: "School ID & Documents" },
  ] as const;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8 space-y-8">
      {/* Header & Stepper */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Badge variant="indigo">Online Admission Portal</Badge>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Apply to {schoolName}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Complete the admission form and pay the server-verified admission
              fee to generate your official School ID.
            </p>
          </div>
          {application && (
            <button
              type="button"
              onClick={resetToNewApplication}
              className="text-xs font-semibold text-indigo-700 hover:underline"
            >
              + New Application
            </button>
          )}
        </div>

        {/* 3-Step Indicator */}
        <nav aria-label="Admission progress" className="grid grid-cols-3 gap-2 sm:gap-4">
          {steps.map((s) => {
            const active = step === s.num;
            const completed = step > s.num;
            return (
              <div
                key={s.num}
                className={`rounded-xl border px-3 py-2.5 text-xs sm:text-sm transition-colors ${
                  active
                    ? "border-indigo-600 bg-indigo-50 text-indigo-900 font-semibold"
                    : completed
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800 font-medium"
                      : "border-slate-200 bg-white text-slate-500"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      active
                        ? "bg-indigo-700 text-white"
                        : completed
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {completed ? "✓" : s.num}
                  </span>
                  <span className="truncate">{s.title}</span>
                </div>
              </div>
            );
          })}
        </nav>
      </div>

      {error && <Alert variant="error">{error}</Alert>}

      {/* STEP 1: ADMISSION FORM */}
      {step === 1 && (
        <Card>
          <CardHeader
            title="Step 1: Student & Guardian Application"
            description="Fee amounts are derived automatically from the selected class schedule."
          />
          <CardBody>
            <form onSubmit={handleSubmitAdmission} className="space-y-6">
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="studentName"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Student Full Name <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="studentName"
                    name="studentName"
                    type="text"
                    required
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="e.g. Ananya Rao"
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="dob"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Date of Birth <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="dob"
                    name="dob"
                    type="date"
                    required
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="gender"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Gender <span className="text-rose-600">*</span>
                  </label>
                  <select
                    id="gender"
                    name="gender"
                    value={gender}
                    onChange={(e) =>
                      setGender(e.target.value as "MALE" | "FEMALE" | "OTHER")
                    }
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                  >
                    <option value="MALE">Male</option>
                    <option value="FEMALE">Female</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="classId"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Class Applying For <span className="text-rose-600">*</span>
                  </label>
                  <select
                    id="classId"
                    name="classId"
                    required
                    value={classId}
                    onChange={(e) => setClassId(e.target.value)}
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                  >
                    {classes.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.displayName} — Admission Fee ₹{cls.admissionFeeInr}
                      </option>
                    ))}
                  </select>
                  {selectedClass && (
                    <p className="mt-1.5 text-xs text-indigo-700 font-medium">
                      Admission Fee: ₹{selectedClass.admissionFeeInr} · Monthly
                      Tuition: ₹{selectedClass.monthlyFeeInr}/mo
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="parentName"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Parent / Guardian Name <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="parentName"
                    name="parentName"
                    type="text"
                    required
                    value={parentName}
                    onChange={(e) => setParentName(e.target.value)}
                    placeholder="e.g. Suresh Rao"
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="parentWhatsapp"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Parent WhatsApp Number <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="parentWhatsapp"
                    name="parentWhatsapp"
                    type="tel"
                    required
                    value={parentWhatsapp}
                    onChange={(e) => setParentWhatsapp(e.target.value)}
                    placeholder="+919876543210"
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    Use E.164 international format starting with country code
                    (e.g., <span className="font-mono">+919876543210</span>).
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="parentEmail"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Parent Email Address <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="parentEmail"
                    name="parentEmail"
                    type="email"
                    required
                    value={parentEmail}
                    onChange={(e) => setParentEmail(e.target.value)}
                    placeholder="parent@example.com"
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="address"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Residential Address <span className="text-rose-600">*</span>
                  </label>
                  <textarea
                    id="address"
                    name="address"
                    rows={2}
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="House No, Street, Locality, City, PIN"
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                  />
                </div>
              </div>

              {/* Optional Document Uploads */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Supporting Documents (Optional, max 5 MB each)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Accepted formats: PDF, JPEG, PNG, or WebP. Files are
                    validated via binary signatures and stored privately.
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  {/* Birth Certificate */}
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                    <label
                      htmlFor="birthCertUpload"
                      className="block text-xs font-semibold uppercase tracking-wider text-slate-600"
                    >
                      Birth Certificate (ADMISSION_DOC)
                    </label>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        id="birthCertUpload"
                        type="file"
                        accept=".pdf,image/jpeg,image/png,image/webp"
                        onChange={(e) =>
                          void handleFileUpload(
                            e.target.files?.[0],
                            "ADMISSION_DOC"
                          )
                        }
                        className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-indigo-700 hover:file:bg-indigo-100"
                      />
                      {uploadingCert && (
                        <Loader2 className="h-4 w-4 animate-spin text-indigo-600 shrink-0" />
                      )}
                    </div>
                    {birthCert && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        Uploaded: {birthCert.originalName}
                      </p>
                    )}
                  </div>

                  {/* Student Photo */}
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                    <label
                      htmlFor="photoUpload"
                      className="block text-xs font-semibold uppercase tracking-wider text-slate-600"
                    >
                      Student Photo (ADMISSION_PHOTO)
                    </label>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        id="photoUpload"
                        type="file"
                        accept="image/jpeg,image/png,image/webp,.pdf"
                        onChange={(e) =>
                          void handleFileUpload(
                            e.target.files?.[0],
                            "ADMISSION_PHOTO"
                          )
                        }
                        className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-indigo-700 hover:file:bg-indigo-100"
                      />
                      {uploadingPhoto && (
                        <Loader2 className="h-4 w-4 animate-spin text-indigo-600 shrink-0" />
                      )}
                    </div>
                    {photoDoc && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        Uploaded: {photoDoc.originalName}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4">
                <p className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Lock className="h-3.5 w-3.5 text-slate-400" />
                  School ID is issued strictly after admission fee verification.
                </p>
                <button
                  type="submit"
                  disabled={submittingForm || uploadingCert || uploadingPhoto || !classId}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-800 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                >
                  {submittingForm ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Submitting Application...
                    </>
                  ) : (
                    <>
                      <UserPlus className="h-4 w-4" />
                      Proceed to Fee Checkout
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          </CardBody>
        </Card>
      )}

      {/* STEP 2: PAYMENT CHECKOUT */}
      {step === 2 && application && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Application Summary + UPI QR */}
          <div className="lg:col-span-6 space-y-6">
            <Card>
              <CardHeader
                title="Application Summary"
                description={`Ref: ${application.applicationNumber}`}
                action={
                  <Badge
                    variant={
                      application.status === "UNDER_REVIEW"
                        ? "info"
                        : application.status === "REJECTED"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {application.status}
                  </Badge>
                }
              />
              <CardBody className="space-y-4">
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Student Name</dt>
                    <dd className="font-semibold text-slate-900">
                      {application.studentName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Class</dt>
                    <dd className="font-semibold text-slate-900">
                      {application.classDisplayName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Admission Fee Due</dt>
                    <dd className="text-lg font-bold text-indigo-700">
                      ₹{application.feeAmountInr.toLocaleString("en-IN")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">School ID</dt>
                    <dd className="font-mono text-xs font-medium text-amber-700">
                      Pending Payment
                    </dd>
                  </div>
                </dl>

                {application.status === "UNDER_REVIEW" && (
                  <Alert variant="info" title="UTR Submitted — Under Admin Review">
                    Your UTR reference has been recorded. An administrator will
                    verify it shortly, or you can refresh status below.
                  </Alert>
                )}

                {(application.status === "REJECTED" ||
                  application.transactionStatus === "REJECTED" ||
                  Boolean(application.rejectionReason)) && (
                  <Alert
                    variant="error"
                    title={
                      application.status === "REJECTED"
                        ? "Application / Payment Rejected"
                        : "Payment / UTR Rejected"
                    }
                  >
                    <p>
                      {application.rejectionReason ??
                        "Your previous payment reference was rejected by school administration."}
                    </p>
                    {application.status !== "REJECTED" && (
                      <p className="mt-1 font-medium">
                        You can submit a corrected UTR number or retry payment
                        below.
                      </p>
                    )}
                  </Alert>
                )}

                <button
                  type="button"
                  onClick={() => void loadApplicationStatus(application.id)}
                  disabled={refreshingStatus}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${refreshingStatus ? "animate-spin" : ""}`}
                  />
                  Refresh Application Status
                </button>
              </CardBody>
            </Card>

            {/* NPCI UPI QR Card */}
            <Card>
              <CardHeader
                title="Scan & Pay via NPCI UPI"
                description="Pay exact admission fee via any UPI app (GPay, PhonePe, Paytm, BHIM)."
                action={<QrCode className="h-5 w-5 text-indigo-700" />}
              />
              <CardBody className="flex flex-col items-center text-center space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={application.upi.qrDataUrl}
                    alt="NPCI UPI Admission Fee QR Code"
                    className="h-52 w-52 object-contain"
                  />
                </div>

                <div className="w-full rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-left">
                  <p className="text-xs text-slate-500">School UPI ID</p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold text-slate-900">
                      {application.upi.upiId}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText("upiId", application.upi.upiId)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      {copiedKey === "upiId" ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <a
                  href={application.upi.upiDeepLink}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors"
                >
                  <ExternalLink className="h-4 w-4" />
                  Open in UPI App (₹{application.feeAmountInr})
                </a>
              </CardBody>
            </Card>
          </div>

          {/* Right Column: Manual UTR Submission + Demo Pay */}
          <div className="lg:col-span-6 space-y-6">
            <Card>
              <CardHeader
                title="Submit UPI UTR / Reference Number"
                description="After scanning and completing payment in your UPI app, submit the 12-digit UTR number for verification."
              />
              <CardBody>
                <form onSubmit={handleSubmitUtr} className="space-y-4">
                  <div>
                    <label
                      htmlFor="utrNumber"
                      className="block text-sm font-medium text-slate-700"
                    >
                      UTR / Transaction Reference Number
                    </label>
                    <input
                      id="utrNumber"
                      name="utrNumber"
                      type="text"
                      required
                      minLength={8}
                      maxLength={32}
                      value={utrNumber}
                      onChange={(e) => setUtrNumber(e.target.value.toUpperCase())}
                      placeholder="e.g. 412345678901"
                      disabled={application.status === "UNDER_REVIEW"}
                      className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm uppercase shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20 disabled:bg-slate-100"
                    />
                    <p className="mt-1 text-xs text-slate-500">
                      8 to 32 alphanumeric characters. Duplicate UTRs are
                      automatically rejected.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={
                      submittingUtr ||
                      application.status === "UNDER_REVIEW" ||
                      application.status === "REJECTED"
                    }
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    <Upload className="h-4 w-4" />
                    {submittingUtr
                      ? "Submitting UTR..."
                      : application.status === "UNDER_REVIEW"
                        ? "UTR Submitted (Under Review)"
                        : "Submit UTR for Admin Verification"}
                  </button>
                </form>
              </CardBody>
            </Card>

            {demoPaymentsEnabled && (
              <Card className="border-indigo-200 bg-gradient-to-b from-indigo-50/50 to-white">
                <CardHeader
                  title="Sandbox / Dev Demo Payment"
                  description="Instantly simulates a verified payment settlement to test atomic School ID generation and PDF generation."
                  action={
                    <Badge variant="indigo">
                      <Sparkles className="h-3 w-3" />
                      Dev Demo Mode
                    </Badge>
                  }
                />
                <CardBody className="space-y-4">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Disabled automatically in production unless{" "}
                    <span className="font-mono">ENABLE_DEMO_PAYMENTS=true</span>.
                    Settles transaction server-side inside an atomic Prisma
                    transaction.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleDemoPay()}
                    disabled={submittingDemo}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-700 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-800 disabled:opacity-60 transition-colors"
                  >
                    {submittingDemo ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Settling &amp; Generating School ID...
                      </>
                    ) : (
                      <>
                        <CreditCard className="h-4 w-4" />
                        Pay ₹{application.feeAmountInr} via Dev Demo Pay
                      </>
                    )}
                  </button>
                </CardBody>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* STEP 3: CONFIRMED — SCHOOL ID + PDF RECEIPT & ID CARD */}
      {step === 3 && application && (
        <Card className="border-emerald-200">
          <CardHeader
            title="Admission Confirmed!"
            description={`Application ${application.applicationNumber} has been verified and enrolled.`}
            action={
              <Badge variant="success">
                <CheckCircle2 className="h-3.5 w-3.5" />
                CONFIRMED
              </Badge>
            }
          />
          <CardBody className="space-y-6">
            <div className="rounded-2xl border-2 border-indigo-200 bg-white p-6 text-slate-900 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
                    Official Student School ID
                  </p>
                  <p className="mt-1 font-mono text-3xl font-extrabold tracking-wide text-slate-900">
                    {application.schoolId ?? "ISSUED"}
                  </p>
                  <p className="mt-2 text-sm text-slate-600">
                    {application.studentName} · {application.classDisplayName}
                  </p>
                </div>

                {application.schoolId && (
                  <button
                    type="button"
                    onClick={() =>
                      void copyText("schoolId", application.schoolId!)
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                  >
                    {copiedKey === "schoolId" ? (
                      <>
                        <Check className="h-4 w-4 text-emerald-600" />
                        Copied ID
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        Copy School ID
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {application.tempPassword && (
              <Alert variant="warning" title="One-Time Parent Portal Password">
                <div className="space-y-2">
                  <p>
                    A parent portal account has been provisioned. Save this
                    temporary password now—it is shown only once (and sent to
                    WhatsApp). You will be asked to change it on first login.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 rounded-lg bg-white/80 px-3 py-2 border border-amber-200">
                    <span className="font-mono text-sm font-bold text-slate-900">
                      {application.tempPassword}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText("tempPw", application.tempPassword!)
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      {copiedKey === "tempPw" ? "Copied" : "Copy Password"}
                    </button>
                  </div>
                </div>
              </Alert>
            )}

            {/* Official PDF Downloads (new tab, no iframe) */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                Official Admission Documents (PDF)
              </h3>
              {application.receiptToken ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <a
                    href={`/api/admissions/${encodeURIComponent(
                      application.id
                    )}/receipt?token=${encodeURIComponent(
                      application.receiptToken
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3.5 text-sm font-semibold text-indigo-800 hover:bg-indigo-100 transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <FileText className="h-5 w-5" />
                      Admission Receipt PDF
                    </span>
                    <Download className="h-4 w-4" />
                  </a>

                  <a
                    href={`/api/admissions/${encodeURIComponent(
                      application.id
                    )}/id-card?token=${encodeURIComponent(
                      application.receiptToken
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <IdCard className="h-5 w-5" />
                      Digital Student ID Card PDF
                    </span>
                    <Download className="h-4 w-4" />
                  </a>
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void loadApplicationStatus(application.id)}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Generate Document Download Links
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={resetToNewApplication}
                className="text-sm font-medium text-slate-600 hover:text-slate-900"
              >
                Submit Another Admission
              </button>
              <div className="flex flex-wrap gap-3">
                <Link
                  href="/results"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Award className="h-4 w-4" />
                  Result Lookup
                </Link>
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800"
                >
                  Sign In to Parent Portal
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
