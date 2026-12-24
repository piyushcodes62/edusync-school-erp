"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  ClipboardCheck,
  GraduationCap,
  Home,
  LogOut,
  UserCheck,
} from "lucide-react";

export interface PortalShellProps {
  schoolName: string;
  userName: string;
  studentName: string | null;
  studentSchoolId: string | null;
  studentClass: string | null;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: "/portal", label: "Portal", mobileLabel: "Home", icon: Home },
  {
    href: "/portal/modules",
    label: "Modules",
    mobileLabel: "Modules",
    icon: BookOpen,
  },
  {
    href: "/portal/tests",
    label: "Tests",
    mobileLabel: "Tests",
    icon: ClipboardCheck,
  },
] as const;

export function PortalShell({
  schoolName,
  userName,
  studentName,
  studentSchoolId,
  studentClass,
  children,
}: PortalShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  const isActive = (href: string) => {
    if (href === "/portal") {
      return pathname === "/portal";
    }
    return pathname.startsWith(href);
  };

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
    } catch {
      // ignore network error and still redirect to login
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  return (
    <div className="min-h-screen bg-white text-slate-900 pb-20 md:pb-8">
      {/* Top Header Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/portal"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm"
              aria-label="Skolora Parent Portal Home"
            >
              <GraduationCap className="h-5 w-5" />
            </Link>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-900 sm:text-base">
                {schoolName}
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                <span className="truncate font-medium text-slate-700">
                  {studentName ?? userName}
                </span>
                {studentSchoolId && (
                  <span className="inline-flex items-center rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-700">
                    {studentSchoolId}
                  </span>
                )}
                {studentClass && (
                  <span className="hidden sm:inline text-slate-500">
                    • {studentClass}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Desktop Navigation */}
          <nav
            aria-label="Portal primary navigation"
            className="hidden md:flex items-center gap-1 rounded-xl bg-slate-100 p-1"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                    active
                      ? "bg-white text-indigo-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Right User & Logout */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="hidden lg:flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700">
              <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
              <span className="max-w-[140px] truncate">{userName}</span>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 hover:text-rose-600 disabled:opacity-60"
            >
              <LogOut className="h-4 w-4" />
              <span>{loggingOut ? "Signing out..." : "Logout"}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 py-5 sm:px-6">{children}</main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile portal navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-1 py-2.5 text-xs font-medium transition ${
                  active
                    ? "text-indigo-600"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <Icon
                  className={`h-5 w-5 ${
                    active ? "stroke-[2.25]" : "stroke-[1.75]"
                  }`}
                />
                <span>{item.mobileLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
