import fs from "node:fs";
import path from "node:path";

function loadLocalEnv(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (process.env[k] === undefined) {
      process.env[k] = v;
    }
  }
}

loadLocalEnv();

if (
  process.env.NODE_ENV === "production" ||
  process.env.VERCEL_ENV === "production" ||
  process.env.VERCEL_ENV === "preview"
) {
  console.error("REFUSED: db:seed:dev cannot execute in production/preview environments.");
  process.exit(1);
}

process.env.EDUSYNC_DEV_SEED = "true";

import("./seed")
  .then(({ runDevSeed }) => runDevSeed())
  .catch((err) => {
    console.error("Dev seed error:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
