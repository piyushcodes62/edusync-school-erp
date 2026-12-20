import React from "react";
import { redirect } from "next/navigation";
import { Navbar } from "@/components/ui/Navbar";
import { Footer } from "@/components/ui/Footer";
import { getPublicSchoolContext } from "@/components/ui/server-context";
import { getSessionFromCookies } from "@/lib/auth";
import { ChangePasswordForm } from "./ChangePasswordForm";

export const dynamic = "force-dynamic";

export default async function ChangePasswordPage() {
  const [authUser, ctx] = await Promise.all([
    getSessionFromCookies(),
    getPublicSchoolContext(),
  ]);

  if (!authUser) {
    redirect("/login");
  }

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar schoolName={ctx.schoolName} user={ctx.user} />
      <main className="flex-1">
        <ChangePasswordForm
          user={{
            name: authUser.name,
            email: authUser.email,
            role: authUser.role,
            mustChangePassword: authUser.mustChangePassword,
          }}
        />
      </main>
      <Footer schoolName={ctx.schoolName} />
    </div>
  );
}
