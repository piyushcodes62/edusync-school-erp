import { execFileSync } from "node:child_process";
import path from "node:path";
import bcrypt from "bcryptjs";
import { ConvexHttpClient } from "convex/browser";
import { FORBIDDEN_DEMO_PASSWORDS, isDemoSeedEmail } from "../src/lib/seed-safety";
import { emailSchema, passwordSchema } from "../src/lib/validators";

async function main() {
  const convexUrl = (process.env.NEXT_PUBLIC_CONVEX_URL ?? "").trim();
  const deployKey = (process.env.CONVEX_DEPLOY_KEY ?? "").trim();
  const isProd = process.argv.includes("--prod");
  const adminEmail = (process.env.INITIAL_ADMIN_EMAIL ?? "").trim();
  const adminPassword = process.env.INITIAL_ADMIN_PASSWORD ?? "";
  const adminName = (process.env.INITIAL_ADMIN_NAME ?? "").trim() || "School Administrator";

  const parsedEmail = emailSchema.safeParse(adminEmail);
  if (!parsedEmail.success) {
    throw new Error(parsedEmail.error.issues[0]?.message ?? "Invalid INITIAL_ADMIN_EMAIL");
  }
  if (isDemoSeedEmail(parsedEmail.data)) {
    throw new Error("REFUSED: Reserved demo email cannot be used for production admin.");
  }

  const parsedPw = passwordSchema.safeParse(adminPassword);
  if (!parsedPw.success) {
    throw new Error(parsedPw.error.issues[0]?.message ?? "Weak INITIAL_ADMIN_PASSWORD");
  }
  if (FORBIDDEN_DEMO_PASSWORDS.includes(parsedPw.data)) {
    throw new Error("REFUSED: INITIAL_ADMIN_PASSWORD cannot match a public demo password.");
  }

  const passwordHash = await bcrypt.hash(parsedPw.data, 12);
  const payload = {
    email: parsedEmail.data,
    name: adminName,
    passwordHash,
    schoolName: process.env.SCHOOL_NAME,
    upiId: process.env.SCHOOL_UPI_ID,
    payeeName: process.env.SCHOOL_PAYEE_NAME,
  };

  if (deployKey && convexUrl) {
    const client = new ConvexHttpClient(convexUrl);
    (client as unknown as { setAdminAuth: (token: string) => void }).setAdminAuth(deployKey);
    const result = await (client as unknown as {
      mutation: (fn: never, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
    }).mutation("bootstrap:provisionInitialAdmin" as never, payload);
    console.log("Convex admin bootstrap result:", JSON.stringify(result));
    return;
  }

  const cliEntry = path.resolve(process.cwd(), "node_modules", "convex", "bin", "main.js");
  const cliArgs = [cliEntry, "run", "--no-push"];
  if (isProd) cliArgs.push("--prod");
  cliArgs.push("bootstrap:provisionInitialAdmin", JSON.stringify(payload));
  const out = execFileSync(process.execPath, cliArgs, {
    encoding: "utf8",
    shell: false,
    env: { ...process.env, HTTP_PROXY: "", HTTPS_PROXY: "", NO_PROXY: "localhost,127.0.0.1" },
  });
  console.log("Convex admin bootstrap result:", out.trim());
}

main().catch((err) => {
  console.error("Convex bootstrap error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
