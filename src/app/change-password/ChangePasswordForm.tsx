"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  ShieldCheck,
} from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";

function getRoleRedirect(role: string): string {
  if (role === "ADMIN") return "/admin";
  if (role === "TEACHER") return "/teacher";
  return "/portal";
}

export function ChangePasswordForm({
  user,
}: {
  user: {
    name: string;
    email: string;
    role: string;
    mustChangePassword: boolean;
  };
}) {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checks = [
    {
      label: "At least 8 characters (max 128)",
      met: newPassword.length >= 8 && newPassword.length <= 128,
    },
    { label: "At least one uppercase letter (A-Z)", met: /[A-Z]/.test(newPassword) },
    { label: "At least one lowercase letter (a-z)", met: /[a-z]/.test(newPassword) },
    { label: "At least one digit (0-9)", met: /\d/.test(newPassword) },
    {
      label: "At least one special character (!@#$%^&*)",
      met: /[^A-Za-z0-9]/.test(newPassword),
    },
    {
      label: "Matches confirmation password",
      met: newPassword.length > 0 && newPassword === confirmPassword,
    },
  ];

  const allMet = checks.every((c) => c.met);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!allMet) {
      setError("Please satisfy all password complexity requirements.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to update password.");
        return;
      }

      router.push(getRoleRedirect(user.role));
      router.refresh();
    } catch {
      setError("Network error while updating password.");
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-12 sm:px-6">
      <Card>
        <CardHeader
          title="Update Your Password"
          description={`Signed in as ${user.name} (${user.email})`}
          action={
            user.mustChangePassword ? (
              <Badge variant="warning">Action Required</Badge>
            ) : (
              <Badge variant="indigo">{user.role}</Badge>
            )
          }
        />
        <CardBody className="space-y-5">
          {user.mustChangePassword && (
            <Alert variant="warning" title="Temporary Password Detected">
              For account security, you must replace your temporary onboarding
              password before accessing your portal dashboard.
            </Alert>
          )}

          {error && <Alert variant="error">{error}</Alert>}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="currentPassword"
                className="block text-sm font-medium text-slate-700"
              >
                Current / Temporary Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="currentPassword"
                  name="currentPassword"
                  type={showPasswords ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 pr-10 text-sm text-slate-900 shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswords((p) => !p)}
                  aria-label={showPasswords ? "Hide passwords" : "Show passwords"}
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600"
                >
                  {showPasswords ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="newPassword"
                className="block text-sm font-medium text-slate-700"
              >
                New Password
              </label>
              <input
                id="newPassword"
                name="newPassword"
                type={showPasswords ? "text" : "password"}
                required
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="confirmPassword"
                className="block text-sm font-medium text-slate-700"
              >
                Confirm New Password
              </label>
              <input
                id="confirmPassword"
                name="confirmPassword"
                type={showPasswords ? "text" : "password"}
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>

            {/* Password Complexity Checklist */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <ShieldCheck className="h-4 w-4 text-indigo-600" />
                Password Complexity Checklist
              </p>
              <ul className="space-y-1.5">
                {checks.map((item) => (
                  <li
                    key={item.label}
                    className={`flex items-center gap-2 text-xs ${
                      item.met ? "text-emerald-700 font-medium" : "text-slate-500"
                    }`}
                  >
                    {item.met ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-slate-300" />
                    )}
                    <span>{item.label}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </button>
              <button
                type="submit"
                disabled={loading || !allMet}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <KeyRound className="h-4 w-4" />
                {loading ? "Updating..." : "Save Password & Continue"}
              </button>
            </div>
          </form>
        </CardBody>
      </Card>
    </div>
  );
}
