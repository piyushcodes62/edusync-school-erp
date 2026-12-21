import React from "react";
import { Navbar } from "@/components/ui/Navbar";
import { Footer } from "@/components/ui/Footer";
import { getPublicSchoolContext } from "@/components/ui/server-context";
import { convexInternal, convexQuery } from "@/lib/convex-server";
import { isDemoPaymentsEnabled } from "@/lib/env";
import { AdmissionFlow } from "./AdmissionFlow";

export const dynamic = "force-dynamic";

export default async function AdmissionPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const [{ id }, ctx, classes] = await Promise.all([
    searchParams,
    getPublicSchoolContext(),
    convexQuery(convexInternal.dataCore.getPublicClassesList, {}),
  ]);

  const demoPaymentsEnabled = isDemoPaymentsEnabled();

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar schoolName={ctx.schoolName} user={ctx.user} />
      <main className="flex-1">
        <AdmissionFlow
          initialClasses={classes}
          demoPaymentsEnabled={demoPaymentsEnabled}
          initialApplicationId={typeof id === "string" && id.trim() ? id.trim() : null}
          schoolName={ctx.schoolName}
        />
      </main>
      <Footer schoolName={ctx.schoolName} />
    </div>
  );
}
