import React from "react";
import { Navbar } from "@/components/ui/Navbar";
import { Footer } from "@/components/ui/Footer";
import { getPublicSchoolContext } from "@/components/ui/server-context";
import { isDemoPaymentsEnabled } from "@/lib/env";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const ctx = await getPublicSchoolContext();
  const showDemoCredentials = isDemoPaymentsEnabled();

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar schoolName={ctx.schoolName} user={ctx.user} />
      <main className="flex-1">
        <LoginForm
          showDemoCredentials={showDemoCredentials}
          currentUser={ctx.user}
          schoolName={ctx.schoolName}
        />
      </main>
      <Footer schoolName={ctx.schoolName} />
    </div>
  );
}
