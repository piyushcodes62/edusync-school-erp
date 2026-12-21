import type { NextConfig } from "next";
import {
  BASE_SECURITY_HEADERS,
  buildStaticAssetCsp,
} from "./src/lib/security-headers";

const isDev = process.env.NODE_ENV !== "production";
const staticAssetCsp = buildStaticAssetCsp(isDev);

const staticAssetHeaders = [
  ...BASE_SECURITY_HEADERS.map((h) => ({ ...h })),
  { key: "Content-Security-Policy", value: staticAssetCsp },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        // Global non-CSP headers across all routes; dynamic routes receive nonce CSP in middleware.ts
        source: "/(.*)",
        headers: BASE_SECURITY_HEADERS.map((h) => ({ ...h })),
      },
      {
        source: "/_next/static/:path*",
        headers: staticAssetHeaders,
      },
      {
        source: "/_next/image/:path*",
        headers: staticAssetHeaders,
      },
      {
        source: "/favicon.ico",
        headers: staticAssetHeaders,
      },
      {
        source: "/icon.svg",
        headers: staticAssetHeaders,
      },
    ];
  },
};

export default nextConfig;
