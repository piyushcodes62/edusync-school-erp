import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  sqliteConfigured: boolean | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

let sqliteInitPromise: Promise<void> | null = null;

export function ensureSqlitePragmas(): Promise<void> {
  if (globalForPrisma.sqliteConfigured) {
    return Promise.resolve();
  }
  const dbUrl = process.env.DATABASE_URL ?? "";
  if (
    !dbUrl.startsWith("file:") ||
    process.env.NEXT_PHASE === "phase-production-build"
  ) {
    return Promise.resolve();
  }
  if (!sqliteInitPromise) {
    sqliteInitPromise = (async () => {
      try {
        await prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
        await prisma.$queryRawUnsafe("PRAGMA busy_timeout = 5000;");
        globalForPrisma.sqliteConfigured = true;
      } catch {
        // Ignore during schema push/bootstrap if DB file is not yet initialized
      }
    })();
  }
  return sqliteInitPromise;
}

function isRetryableSqliteError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const maybeCode = (err as { code?: unknown }).code;
  if (maybeCode === "P2034") return true;
  const message =
    err instanceof Error ? err.message : String((err as { message?: unknown }).message ?? "");
  return (
    message.includes("SQLITE_BUSY") ||
    message.includes("database is locked") ||
    message.includes("P2034")
  );
}

export async function withSqliteRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 3
): Promise<T> {
  await ensureSqlitePragmas();
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isRetryableSqliteError(err) || attempt === maxRetries) {
        throw err;
      }
      const jitterMs = 25 * (attempt + 1) + Math.floor(Math.random() * 50);
      await new Promise((resolve) => setTimeout(resolve, jitterMs));
    }
  }
  throw lastError;
}
