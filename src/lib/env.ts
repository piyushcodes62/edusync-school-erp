import { z } from "zod";

const envSchema = z.object({
  NEXT_PUBLIC_CONVEX_URL: z.string().optional().default(""),
  CONVEX_JWT_ISSUER: z.string().optional().default(""),
  CONVEX_JWKS_URL: z.string().optional().default(""),
  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET must be at least 32 characters"),
  CRON_SECRET: z
    .string()
    .min(32, "CRON_SECRET must be at least 32 characters"),
  SCHOOL_NAME: z.string().min(1).default("Skolora Academy"),
  SCHOOL_UPI_ID: z.string().min(1).default("skolora@upi"),
  SCHOOL_PAYEE_NAME: z.string().min(1).default("Skolora Academy"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  ENABLE_DEMO_PAYMENTS: z.string().optional().default("false"),
  UPLOAD_STORAGE_DIR: z.string().min(1).default("./storage/uploads"),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(""),
  CASHFREE_WEBHOOK_SECRET: z.string().optional().default(""),
  UPSTASH_REDIS_REST_URL: z.string().optional().default(""),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional().default(""),
  KV_REST_API_URL: z.string().optional().default(""),
  KV_REST_API_TOKEN: z.string().optional().default(""),
  BLOB_READ_WRITE_TOKEN: z.string().optional().default(""),
  BLOB_STORE_ID: z.string().optional().default(""),
  WHATSAPP_TOKEN: z.string().optional().default(""),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional().default(""),
  WHATSAPP_TEMPLATE_LANG: z.string().optional().default("en"),
  TURNSTILE_SECRET_KEY: z.string().optional().default(""),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional().default(""),
});

export type Env = z.infer<typeof envSchema>;

const BUILD_PLACEHOLDERS: Record<string, string> = {
  SESSION_SECRET: "build-time-placeholder-session-secret-32-chars-minimum",
  CRON_SECRET: "build-time-placeholder-cron-secret-32-chars-minimum",
};

export function getEnv(): Env {
  const isBuildPhase = process.env.NEXT_PHASE === "phase-production-build";

  const raw: Record<string, string | undefined> = {
    NEXT_PUBLIC_CONVEX_URL: process.env.NEXT_PUBLIC_CONVEX_URL ?? "",
    CONVEX_JWT_ISSUER: process.env.CONVEX_JWT_ISSUER ?? "",
    CONVEX_JWKS_URL: process.env.CONVEX_JWKS_URL ?? "",
    SESSION_SECRET:
      process.env.SESSION_SECRET ||
      (isBuildPhase ? BUILD_PLACEHOLDERS.SESSION_SECRET : undefined),
    CRON_SECRET:
      process.env.CRON_SECRET ||
      (isBuildPhase ? BUILD_PLACEHOLDERS.CRON_SECRET : undefined),
    SCHOOL_NAME: process.env.SCHOOL_NAME || "Skolora Academy",
    SCHOOL_UPI_ID: process.env.SCHOOL_UPI_ID || "skolora@upi",
    SCHOOL_PAYEE_NAME: process.env.SCHOOL_PAYEE_NAME || "Skolora Academy",
    APP_URL: process.env.APP_URL || "http://localhost:3000",
    ENABLE_DEMO_PAYMENTS: process.env.ENABLE_DEMO_PAYMENTS ?? "false",
    UPLOAD_STORAGE_DIR: process.env.UPLOAD_STORAGE_DIR || "./storage/uploads",
    RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET ?? "",
    CASHFREE_WEBHOOK_SECRET: process.env.CASHFREE_WEBHOOK_SECRET ?? "",
    UPSTASH_REDIS_REST_URL:
      process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "",
    UPSTASH_REDIS_REST_TOKEN:
      process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "",
    KV_REST_API_URL: process.env.KV_REST_API_URL ?? "",
    KV_REST_API_TOKEN: process.env.KV_REST_API_TOKEN ?? "",
    BLOB_READ_WRITE_TOKEN: process.env.BLOB_READ_WRITE_TOKEN ?? "",
    BLOB_STORE_ID: process.env.BLOB_STORE_ID ?? "",
    WHATSAPP_TOKEN: process.env.WHATSAPP_TOKEN ?? "",
    WHATSAPP_PHONE_NUMBER_ID: process.env.WHATSAPP_PHONE_NUMBER_ID ?? "",
    WHATSAPP_TEMPLATE_LANG: process.env.WHATSAPP_TEMPLATE_LANG || "en",
    TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY ?? "",
    NEXT_PUBLIC_TURNSTILE_SITE_KEY:
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "",
  };

  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}

export const env: Env = new Proxy({} as Env, {
  get(_target, prop: string) {
    return getEnv()[prop as keyof Env];
  },
});

export function isProductionDeployment(): boolean {
  if (process.env.VERCEL_ENV === "production") {
    return true;
  }
  return (
    process.env.NODE_ENV === "production" &&
    process.env.ENABLE_DEMO_PAYMENTS !== "true"
  );
}

export function isDemoPaymentsEnabled(): boolean {
  if (process.env.VERCEL_ENV === "production") {
    return false;
  }
  if (isProductionDeployment()) {
    return false;
  }
  return (
    process.env.NODE_ENV !== "production" ||
    process.env.ENABLE_DEMO_PAYMENTS === "true"
  );
}
