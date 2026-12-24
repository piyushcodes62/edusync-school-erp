import fs from "node:fs";
import path from "node:path";

function loadEnvFile(filePath: string): void {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined || process.env[key] === "") {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.resolve(process.cwd(), ".env.local"));
loadEnvFile(path.resolve(process.cwd(), ".env"));
process.env.SESSION_SECRET ??=
  "skolora-local-dev-session-secret-key-2026-change-in-production-9f8e7d6c";
process.env.CRON_SECRET ??=
  "skolora-local-dev-cron-secret-key-2026-change-in-production-1a2b3c4d";
process.env.APP_URL ??= "http://localhost:3000";
process.env.ENABLE_DEMO_PAYMENTS ??= "true";
process.env.UPLOAD_STORAGE_DIR ??= "./storage/uploads";
