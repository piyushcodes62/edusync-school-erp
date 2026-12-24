import { execFileSync } from "node:child_process";
import path from "node:path";
import readline from "node:readline";
import bcrypt from "bcryptjs";
import { ConvexHttpClient } from "convex/browser";
import { FORBIDDEN_DEMO_PASSWORDS, isDemoSeedEmail } from "../src/lib/seed-safety";
import { emailSchema, passwordSchema } from "../src/lib/validators";

function hasPasswordCliFlag(argv: string[]): boolean {
  return argv.some((arg) => {
    const lower = arg.toLowerCase();
    return (
      lower === "--password" ||
      lower.startsWith("--password=") ||
      lower === "-p" ||
      lower.startsWith("-p=")
    );
  });
}

function promptHiddenPassword(promptText: string): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error(
      "Interactive password prompt requires a TTY. Run in an interactive terminal or supply INITIAL_ADMIN_PASSWORD securely via your environment."
    );
  }

  return new Promise((resolve, reject) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    const mutable = rl as unknown as {
      _writeToOutput?: (str: string) => void;
    };
    let muted = false;
    mutable._writeToOutput = (str: string) => {
      if (muted) return;
      process.stdout.write(str);
    };

    process.stdout.write(promptText);
    muted = true;

    rl.question("", (answer) => {
      muted = false;
      process.stdout.write("\n");
      rl.close();
      resolve(answer);
    });

    rl.on("SIGINT", () => {
      muted = false;
      process.stdout.write("\n");
      rl.close();
      reject(new Error("Password prompt cancelled by operator."));
    });
  });
}

async function promptText(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error("Interactive input requires a TTY or INITIAL_ADMIN_EMAIL env var.");
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (ans) => {
      rl.close();
      resolve(ans.trim());
    });
  });
}

async function queryHasAnyAdmin(
  convexUrl: string,
  deployKey: string,
  isProd: boolean
): Promise<{ exists: boolean; activeCount: number; inactiveCount: number } | null> {
  if (deployKey && convexUrl) {
    const client = new ConvexHttpClient(convexUrl);
    (client as unknown as { setAdminAuth: (token: string) => void }).setAdminAuth(deployKey);
    return (await (client as unknown as {
      query: (fn: never, args: Record<string, unknown>) => Promise<{
        exists: boolean;
        activeCount: number;
        inactiveCount: number;
      }>;
    }).query("bootstrap:hasAnyAdmin" as never, {})) ?? null;
  }

  const cliEntry = path.resolve(process.cwd(), "node_modules", "convex", "bin", "main.js");
  const cliArgs = [cliEntry, "run", "--no-push"];
  if (isProd) cliArgs.push("--prod");
  cliArgs.push("bootstrap:hasAnyAdmin", "{}");
  const out = execFileSync(process.execPath, cliArgs, {
    encoding: "utf8",
    shell: false,
    env: { ...process.env, HTTP_PROXY: "", HTTPS_PROXY: "", NO_PROXY: "localhost,127.0.0.1" },
  });
  const start = out.indexOf("{");
  return start >= 0
    ? (JSON.parse(out.slice(start)) as { exists: boolean; activeCount: number; inactiveCount: number })
    : null;
}

async function main() {
  if (hasPasswordCliFlag(process.argv)) {
    throw new Error(
      "REFUSED: Never pass passwords via command-line arguments. Omit --password and enter it at the hidden prompt."
    );
  }

  const convexUrl = (process.env.NEXT_PUBLIC_CONVEX_URL ?? "").trim();
  const deployKey = (process.env.CONVEX_DEPLOY_KEY ?? "").trim();
  const isProd = process.argv.includes("--prod");
  const allowRecovery = process.argv.includes("--allow-recovery");
  const recoveryJustification = (process.env.ADMIN_RECOVERY_JUSTIFICATION ?? "").trim();

  // Fail fast before prompting for password if an active/inactive admin already exists.
  const adminStatus = await queryHasAnyAdmin(convexUrl, deployKey, isProd);
  if (adminStatus?.exists && adminStatus.activeCount > 0) {
    console.log(
      "Admin provisioning skipped: an active administrator already exists (no accounts modified)."
    );
    return;
  }
  if (adminStatus?.exists && adminStatus.inactiveCount > 0 && !allowRecovery) {
    throw new Error(
      "REFUSED: An inactive administrator account already exists. Pass --allow-recovery with ADMIN_RECOVERY_JUSTIFICATION (10+ chars) only for explicitly authorized recovery."
    );
  }

  const adminEmail =
    (process.env.INITIAL_ADMIN_EMAIL ?? "").trim() ||
    (await promptText("Initial Admin Email: "));
  const adminName =
    (process.env.INITIAL_ADMIN_NAME ?? "").trim() || "School Administrator";

  const parsedEmail = emailSchema.safeParse(adminEmail);
  if (!parsedEmail.success) {
    throw new Error(parsedEmail.error.issues[0]?.message ?? "Invalid INITIAL_ADMIN_EMAIL");
  }
  if (isDemoSeedEmail(parsedEmail.data)) {
    throw new Error("REFUSED: Reserved demo email cannot be used for production admin.");
  }

  let adminPassword = process.env.INITIAL_ADMIN_PASSWORD ?? "";
  if (!adminPassword) {
    adminPassword = await promptHiddenPassword("Initial Admin Password (hidden): ");
    const confirmPassword = await promptHiddenPassword("Confirm Admin Password (hidden): ");
    if (adminPassword !== confirmPassword) {
      throw new Error("Passwords do not match.");
    }
  }

  const parsedPw = passwordSchema.safeParse(adminPassword);
  if (!parsedPw.success) {
    throw new Error(parsedPw.error.issues[0]?.message ?? "Weak admin password");
  }
  if (FORBIDDEN_DEMO_PASSWORDS.includes(parsedPw.data)) {
    throw new Error("REFUSED: Admin password cannot match a public demo password.");
  }

  const passwordHash = await bcrypt.hash(parsedPw.data, 12);
  adminPassword = "";

  const payload = {
    email: parsedEmail.data,
    name: adminName,
    passwordHash,
    schoolName: process.env.SCHOOL_NAME,
    upiId: process.env.SCHOOL_UPI_ID,
    payeeName: process.env.SCHOOL_PAYEE_NAME,
    ...(allowRecovery
      ? { allowRecovery: true, recoveryJustification }
      : {}),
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
