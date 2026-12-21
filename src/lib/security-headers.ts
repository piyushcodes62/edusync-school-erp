export interface SecurityHeaderEntry {
  key: string;
  value: string;
}

export const BASE_SECURITY_HEADERS: readonly SecurityHeaderEntry[] = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

function buildSharedCspTail(): string[] {
  return [
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com",
    "connect-src 'self' https://*.convex.cloud wss://*.convex.cloud",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];
}

export function buildNonceCsp(nonce: string, isDev: boolean): string {
  const scriptSrc = isDev
    ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval'`
    : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`;

  return ["default-src 'self'", scriptSrc, ...buildSharedCspTail()].join("; ");
}

/**
 * Strict static-asset fallback CSP (zero 'unsafe-inline' in script-src)
 * applied only on static asset paths skipped by middleware.ts.
 */
export function buildStaticAssetCsp(isDev: boolean): string {
  const scriptSrc = isDev
    ? "script-src 'self' 'unsafe-eval'"
    : "script-src 'self'";

  return ["default-src 'self'", scriptSrc, ...buildSharedCspTail()].join("; ");
}
