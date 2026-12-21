import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { ROLES } from "./constants";
import { emailSchema, passwordSchema } from "./validators";

export const DEMO_SEED_EMAILS: readonly string[] = [
  "admin@edusync.school",
  "anita.sharma@edusync.school",
  "rahul.verma@edusync.school",
  "parent.aarav@edusync.school",
  "parent.diya@edusync.school",
  "parent.kabir@edusync.school",
];

export const FORBIDDEN_DEMO_PASSWORDS: readonly string[] = [
  "Admin@123456",
  "Teacher@1234",
  "Parent@1234",
];

export function isDemoSeedEmail(email: string): boolean {
  return DEMO_SEED_EMAILS.includes(email.trim().toLowerCase());
}

/**
 * Blocks destructive development seeding in production/preview/unflagged environments.
 * Never relies on DATABASE_URL alone to decide whether seeding is allowed.
 */
export function assertSafeDevSeedEnvironment(
  env: NodeJS.ProcessEnv = process.env
): void {
  const nodeEnv = (env.NODE_ENV ?? "").trim().toLowerCase();
  const vercelEnv = (env.VERCEL_ENV ?? "").trim().toLowerCase();

  if (nodeEnv === "production") {
    throw new Error(
      "REFUSED: Destructive development seed cannot run when NODE_ENV=production."
    );
  }

  if (vercelEnv === "production" || vercelEnv === "preview") {
    throw new Error(
      `REFUSED: Destructive development seed cannot run when VERCEL_ENV=${vercelEnv}.`
    );
  }

  if (env.EDUSYNC_DEV_SEED !== "true") {
    throw new Error(
      "REFUSED: Set EDUSYNC_DEV_SEED=true in local development to run destructive demo seeding. For production setup, run 'npm run db:bootstrap:prod'."
    );
  }

  const dbUrl = (env.DATABASE_URL ?? "").trim().toLowerCase();
  const isPostgres =
    dbUrl.startsWith("postgres://") || dbUrl.startsWith("postgresql://");
  if (isPostgres) {
    const isLocalHost =
      dbUrl.includes("@localhost") ||
      dbUrl.includes("@127.0.0.1") ||
      dbUrl.includes("@[::1]");
    if (!isLocalHost || env.ALLOW_POSTGRES_DEV_SEED !== "true") {
      throw new Error(
        "REFUSED: Destructive seed against PostgreSQL requires local host + ALLOW_POSTGRES_DEV_SEED=true."
      );
    }
  }
}

export interface BootstrapProdResult {
  settingsInitialized: boolean;
  adminCreated: boolean;
  adminEmail: string | null;
}

/**
 * Safe, non-destructive, idempotent production bootstrap.
 * Never deletes rows or creates demo accounts/passwords.
 */
export async function bootstrapProductionDatabase(
  prisma: PrismaClient,
  env: NodeJS.ProcessEnv = process.env
): Promise<BootstrapProdResult> {
  const schoolName = (env.SCHOOL_NAME ?? "").trim() || "EduSync Academy";
  const upiId = (env.SCHOOL_UPI_ID ?? "").trim() || "edusync@upi";
  const payeeName = (env.SCHOOL_PAYEE_NAME ?? "").trim() || schoolName;

  await prisma.schoolSettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      schoolName,
      schoolCode: "SCH",
      upiId,
      payeeName,
      requireDobForResults: true,
      lateFeePerDay: 20,
      monthlyDueDay: 10,
    },
  });

  const existingAdminCount = await prisma.user.count({
    where: { role: ROLES.ADMIN },
  });

  if (existingAdminCount > 0) {
    return {
      settingsInitialized: true,
      adminCreated: false,
      adminEmail: null,
    };
  }

  const rawEmail = (env.INITIAL_ADMIN_EMAIL ?? "").trim();
  const rawPassword = env.INITIAL_ADMIN_PASSWORD ?? "";

  if (!rawEmail || !rawPassword) {
    throw new Error(
      "INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD are required when bootstrapping a database with zero admin accounts."
    );
  }

  const parsedEmail = emailSchema.safeParse(rawEmail);
  if (!parsedEmail.success) {
    throw new Error(
      `Invalid INITIAL_ADMIN_EMAIL: ${parsedEmail.error.issues[0]?.message ?? "invalid email"}`
    );
  }

  if (isDemoSeedEmail(parsedEmail.data)) {
    throw new Error(
      "REFUSED: INITIAL_ADMIN_EMAIL cannot use a reserved demo email address."
    );
  }

  const parsedPw = passwordSchema.safeParse(rawPassword);
  if (!parsedPw.success) {
    throw new Error(
      `Invalid INITIAL_ADMIN_PASSWORD: ${parsedPw.error.issues[0]?.message ?? "weak password"}`
    );
  }

  if (FORBIDDEN_DEMO_PASSWORDS.includes(parsedPw.data)) {
    throw new Error(
      "REFUSED: INITIAL_ADMIN_PASSWORD cannot match a public demo password."
    );
  }

  const adminName = (env.INITIAL_ADMIN_NAME ?? "").trim() || "School Administrator";
  const passwordHash = await bcrypt.hash(parsedPw.data, 12);

  await prisma.user.create({
    data: {
      email: parsedEmail.data,
      name: adminName,
      role: ROLES.ADMIN,
      passwordHash,
      isActive: true,
      mustChangePassword: false,
    },
  });

  return {
    settingsInitialized: true,
    adminCreated: true,
    adminEmail: parsedEmail.data,
  };
}
