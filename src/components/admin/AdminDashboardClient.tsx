"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  GraduationCap,
  IndianRupee,
  LogOut,
  Megaphone,
  MessageSquare,
  Shield,
  UserCheck,
  X,
} from "lucide-react";
import AcademicsTab from "./AcademicsTab";
import AdmissionsTab from "./AdmissionsTab";
import FeesConfigTab from "./FeesConfigTab";
import NoticesTab from "./NoticesTab";
import OverviewTab from "./OverviewTab";
import SecurityAuditTab from "./SecurityAuditTab";
import WhatsAppOutboxTab from "./WhatsAppOutboxTab";
import { AdminTabKey, AdminUserInfo } from "./types";

interface AdminDashboardClientProps {
  adminUser: AdminUserInfo;
  schoolName: string;
}

const TABS: Array<{
  key: AdminTabKey;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    key: "overview",
    label: "Executive Overview",
    shortLabel: "Overview",
    icon: BarChart3,
  },
  {
    key: "admissions",
    label: "Admissions & UTR",
    shortLabel: "Admissions",
    icon: UserCheck,
  },
  {
    key: "academics",
    label: "Academics & Teachers",
    shortLabel: "Academics",
    icon: GraduationCap,
  },
  {
    key: "fees",
    label: "Fees & UPI Blast",
    shortLabel: "Fees & UPI",
    icon: IndianRupee,
  },
  {
    key: "whatsapp",
    label: "WhatsApp Outbox",
    shortLabel: "WhatsApp",
    icon: MessageSquare,
  },
  {
    key: "notices",
    label: "Notice Board",
    shortLabel: "Notices",
    icon: Megaphone,
  },
  {
    key: "security",
    label: "Security & Audit",
    shortLabel: "Security",
    icon: Shield,
  },
];

export default function AdminDashboardClient({
  adminUser,
  schoolName,
}: AdminDashboardClientProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<AdminTabKey>("overview");
  const [loggingOut, setLoggingOut] = useState(false);
  const [toast, setToast] = useState<{
    id: number;
    type: "success" | "error";
    message: string;
  } | null>(null);

  const handleNotify = useCallback(
    (type: "success" | "error", message: string) => {
      setToast({ id: Date.now(), type, message });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      setToast((prev) => (prev?.id === toast.id ? null : prev));
    }, 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // still redirect to login
    } finally {
      router.push("/login");
      router.refresh();
    }
  };

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Shield className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-base font-bold text-slate-900 sm:text-lg">
                  {schoolName}
                </h1>
                <span className="hidden rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200 sm:inline-flex">
                  ADMIN CONSOLE
                </span>
              </div>
              <p className="truncate text-xs text-slate-500">
                Signed in as {adminUser.name} ({adminUser.email})
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <a
              href="/results"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 md:inline-flex"
            >
              Public Results
            </a>
            <a
              href="/admission"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 md:inline-flex"
            >
              Admission Portal
            </a>
            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
            >
              <LogOut className="h-4 w-4" />
              <span>{loggingOut ? "Signing out..." : "Logout"}</span>
            </button>
          </div>
        </div>

        {/* Mobile-Responsive Tab Navigation */}
        <nav
          aria-label="Admin dashboard sections"
          className="border-t border-slate-100 bg-white"
        >
          <div className="mx-auto flex max-w-7xl gap-1.5 overflow-x-auto px-4 py-2.5 sm:px-6 lg:px-8">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                    isActive
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="sm:hidden">{tab.shortLabel}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {toast && (
          <div
            role="status"
            className={`mb-5 flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm font-medium shadow-sm ${
              toast.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-rose-200 bg-rose-50 text-rose-900"
            }`}
          >
            <div className="flex items-center gap-2.5">
              {toast.type === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
              )}
              <span>{toast.message}</span>
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setToast(null)}
              className="rounded-lg p-1 opacity-70 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {activeTab === "overview" && (
          <OverviewTab
            onNavigateTab={setActiveTab}
            onNotify={handleNotify}
          />
        )}
        {activeTab === "admissions" && <AdmissionsTab onNotify={handleNotify} />}
        {activeTab === "academics" && <AcademicsTab onNotify={handleNotify} />}
        {activeTab === "fees" && <FeesConfigTab onNotify={handleNotify} />}
        {activeTab === "whatsapp" && (
          <WhatsAppOutboxTab onNotify={handleNotify} />
        )}
        {activeTab === "notices" && <NoticesTab onNotify={handleNotify} />}
        {activeTab === "security" && (
          <SecurityAuditTab
            currentAdminId={adminUser.id}
            onNotify={handleNotify}
          />
        )}
      </main>
    </div>
  );
}
