import React from "react";
import { Navbar } from "@/components/ui/Navbar";
import { Footer } from "@/components/ui/Footer";
import { getPublicSchoolContext } from "@/components/ui/server-context";
import { isDemoPaymentsEnabled } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { ResultsLookup } from "./ResultsLookup";

export const dynamic = "force-dynamic";

export default async function ResultsPage({
  searchParams,
}: {
  searchParams: Promise<{ schoolId?: string; termId?: string }>;
}) {
  const [{ schoolId, termId }, ctx, terms] = await Promise.all([
    searchParams,
    getPublicSchoolContext(),
    prisma.examTerm.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        academicYear: true,
      },
    }),
  ]);

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar schoolName={ctx.schoolName} user={ctx.user} />
      <main className="flex-1">
        <ResultsLookup
          schoolName={ctx.schoolName}
          initialRequireDob={ctx.requireDobForResults}
          initialTerms={terms}
          initialSchoolId={typeof schoolId === "string" ? schoolId : ""}
          initialTermId={typeof termId === "string" ? termId : ""}
          showSampleHint={isDemoPaymentsEnabled()}
        />
      </main>
      <Footer schoolName={ctx.schoolName} />
    </div>
  );
}
