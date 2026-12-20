import type { Config } from "@netlify/functions";

/**
 * Triggers the protected EduSync month-end fee blast endpoint on days 28-31.
 * The endpoint itself verifies isLastDayOfMonth() so it executes only on the
 * exact last calendar day of each month.
 */
export default async () => {
  const baseUrl = (
    process.env.APP_URL ||
    process.env.URL ||
    ""
  ).replace(/\/+$/, "");
  const cronSecret = process.env.CRON_SECRET || "";

  if (!baseUrl || !cronSecret) {
    console.warn(
      "[month-end-fees] Skipping scheduled run: APP_URL/URL or CRON_SECRET not configured."
    );
    return;
  }

  const res = await fetch(`${baseUrl}/api/cron/month-end-fees`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cronSecret}`,
      "Content-Type": "application/json",
    },
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `[month-end-fees] Cron endpoint failed (${res.status}): ${text}`
    );
  }
  console.log(`[month-end-fees] Completed (${res.status}): ${text}`);
};

export const config: Config = {
  schedule: "0 12 28-31 * *",
};
