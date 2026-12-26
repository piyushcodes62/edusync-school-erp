import { cronJobs, makeFunctionReference } from "convex/server";

const crons = cronJobs();

// Single source of truth for month-end fee dispatch is Vercel Cron -> /api/cron/month-end-fees.
// Convex crons are used strictly for database maintenance and orphan cleanup.

const pruneRevokedTokensRef = makeFunctionReference<
  "mutation",
  { batchSize?: number },
  { deleted: number }
>("dataCore:pruneExpiredRevokedTokens");

const cleanupOrphanUploadsRef = makeFunctionReference<
  "action",
  Record<string, never>,
  { scanned: number; deleted: number; blobErrors: number }
>("orphanCleanup:cleanupOrphanAdmissionUploadsInternal");

crons.daily(
  "prune-expired-revoked-tokens",
  { hourUTC: 2, minuteUTC: 30 },
  pruneRevokedTokensRef,
  { batchSize: 200 }
);

crons.daily(
  "cleanup-orphan-admission-uploads",
  { hourUTC: 3, minuteUTC: 0 },
  cleanupOrphanUploadsRef,
  {}
);

export default crons;
