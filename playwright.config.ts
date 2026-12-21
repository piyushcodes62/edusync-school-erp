import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Bypass any shell HTTP/HTTPS proxy (e.g. 127.0.0.1:59102) for localhost E2E traffic
const PROXY_ENV_KEYS = [
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "http_proxy",
  "https_proxy",
  "ALL_PROXY",
  "all_proxy",
] as const;

for (const key of PROXY_ENV_KEYS) {
  delete process.env[key];
}
process.env.NO_PROXY = "localhost,127.0.0.1";
process.env.no_proxy = "localhost,127.0.0.1";

const webServerEnv: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (
    value !== undefined &&
    !PROXY_ENV_KEYS.includes(key as (typeof PROXY_ENV_KEYS)[number])
  ) {
    webServerEnv[key] = value;
  }
}
webServerEnv.NO_PROXY = "localhost,127.0.0.1";
webServerEnv.no_proxy = "localhost,127.0.0.1";

export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: path.join(os.tmpdir(), "edusync-playwright-results"),
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [
    ["list"],
    [
      "html",
      {
        open: "never",
        outputFolder: path.join(os.tmpdir(), "edusync-playwright-report"),
      },
    ],
  ],
  use: {
    baseURL: "http://localhost:3000",
    channel: "chrome",
    headless: true,
    launchOptions: {
      args: ["--no-proxy-server"],
    },
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium-chrome",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        headless: true,
        launchOptions: {
          args: ["--no-proxy-server"],
        },
      },
    },
  ],
  webServer: {
    command: "node node_modules/next/dist/bin/next start -p 3000",
    cwd: __dirname,
    url: "http://localhost:3000/api/public/classes",
    reuseExistingServer: true,
    timeout: 120_000,
    env: webServerEnv,
  },
});
