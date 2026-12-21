import React from "react";
import { Navbar } from "@/components/ui/Navbar";
import { Footer } from "@/components/ui/Footer";
import { getPublicSchoolContext } from "@/components/ui/server-context";
import { convexInternal, convexQuery } from "@/lib/convex-server";
import { isDemoPaymentsEnabled } from "@/lib/env";
import { computePublicTermRef } from "@/lib/public-results";
import { ResultsLookup } from "./ResultsLookup";

export const dynamic = "force-dynamic";

export default async function ResultsPage() {
  const [ctx, rawTerms] = await Promise.all([
    getPublicSchoolContext(),
    convexQuery(convexInternal.dataPortal.getActiveTermsList, {}),
  ]);

  const terms = rawTerms.map((t) => ({
    termRef: computePublicTermRef(t.id),
    name: t.name,
    academicYear: t.academicYear,
  }));

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar schoolName={ctx.schoolName} user={ctx.user} />
      <main className="flex-1">
        <ResultsLookup
          schoolName={ctx.schoolName}
          initialTerms={terms}
          showSampleHint={isDemoPaymentsEnabled()}
        />
      </main>
      <Footer schoolName={ctx.schoolName} />
    </div>
  );
}
