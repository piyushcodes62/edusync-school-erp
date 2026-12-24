import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import {
  convexInternal,
  convexMutation,
  ensureConvexEnvLoaded,
} from "../src/lib/convex-server";
import { assertSafeDevSeedEnvironment } from "../src/lib/seed-safety";

function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(base: Date, deltaDays: number): Date {
  const copy = new Date(base);
  copy.setDate(copy.getDate() + deltaDays);
  return copy;
}

function getBillingMonth(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

async function main() {
  ensureConvexEnvLoaded();

  if (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production" ||
    process.env.VERCEL_ENV === "preview"
  ) {
    console.error("REFUSED: db:seed:dev cannot execute in production/preview environments.");
    process.exit(1);
  }

  process.env.SKOLORA_DEV_SEED = "true";
  assertSafeDevSeedEnvironment(process.env);

  const [adminHash, teacherHash, parentHash] = await Promise.all([
    bcrypt.hash("Admin@123456", 12),
    bcrypt.hash("Teacher@1234", 12),
    bcrypt.hash("Parent@1234", 12),
  ]);

  const now = new Date();
  const currentMonth = getBillingMonth(now);
  const sampleUpiDeepLink = `upi://pay?pa=skolora@upi&pn=Skolora%20Academy&am=1600.00&cu=INR&tn=${encodeURIComponent(
    `FEE-${currentMonth.replace("-", "")}-0002`
  )}`;
  const sampleQrDataUrl = await QRCode.toDataURL(sampleUpiDeepLink, {
    width: 240,
    margin: 2,
  });

  await convexMutation(convexInternal.seedDev.wipeAndSeedFullDevDataset, {
    allowDevSeed: true,
    adminHash,
    teacherHash,
    parentHash,
    sampleUpiDeepLink,
    sampleQrDataUrl,
    currentMonth,
    dayMinus3: formatIsoDate(addDays(now, -3)),
    dayMinus2: formatIsoDate(addDays(now, -2)),
    dayMinus1: formatIsoDate(addDays(now, -1)),
    dayPlus2: formatIsoDate(addDays(now, 2)),
    dayPlus3: formatIsoDate(addDays(now, 3)),
    dueDatePendingMs: addDays(now, 7).getTime(),
    dueDateOverdueMs: addDays(now, -5).getTime(),
    paidAtMs: addDays(now, -1).getTime(),
  });

  console.log("Seeded Convex Development database cleanly.");
}

main().catch((err) => {
  console.error("Convex dev seed failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
