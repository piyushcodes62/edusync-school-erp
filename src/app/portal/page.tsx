import React from "react";
import { isDemoPaymentsEnabled } from "@/lib/env";
import { PortalOverviewClient } from "@/components/portal/PortalOverviewClient";

export const dynamic = "force-dynamic";

export default async function PortalPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const resolvedParams = await searchParams;
  const demoPaymentsEnabled = isDemoPaymentsEnabled();

  return (
    <PortalOverviewClient
      demoPaymentsEnabled={demoPaymentsEnabled}
      initialTab={resolvedParams.tab}
    />
  );
}
