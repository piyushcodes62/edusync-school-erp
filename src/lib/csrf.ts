import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function getAllowedHosts(req: Request): Set<string> {
  const hosts = new Set<string>();
  const forwardedHost = req.headers.get("x-forwarded-host");
  const hostHeader = req.headers.get("host");
  if (forwardedHost) {
    const first = forwardedHost.split(",")[0]?.trim().toLowerCase();
    if (first) hosts.add(first);
  }
  if (hostHeader) {
    hosts.add(hostHeader.trim().toLowerCase());
  }
  try {
    const appHost = new URL(getEnv().APP_URL).host.toLowerCase();
    if (appHost) hosts.add(appHost);
  } catch {
    // ignore malformed APP_URL
  }
  return hosts;
}

export function verifySameOrigin(req: Request): boolean {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
    return true;
  }

  const secFetchSite = req.headers.get("sec-fetch-site")?.toLowerCase();
  if (secFetchSite === "cross-site") {
    return false;
  }

  const allowedHosts = getAllowedHosts(req);
  const origin = req.headers.get("origin");
  if (origin !== null) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return allowedHosts.has(originHost);
    } catch {
      return false;
    }
  }

  const referer = req.headers.get("referer");
  if (referer !== null) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      return allowedHosts.has(refererHost);
    } catch {
      return false;
    }
  }

  if (
    secFetchSite === "same-origin" ||
    secFetchSite === "same-site" ||
    secFetchSite === "none"
  ) {
    return true;
  }

  // Cookie-authenticated mutations or production browser requests must send Origin/Referer/Sec-Fetch-Site
  if (req.headers.get("cookie") || process.env.NODE_ENV === "production") {
    return false;
  }

  return true;
}

export function assertSameOrigin(req: Request): NextResponse | null {
  if (!verifySameOrigin(req)) {
    return NextResponse.json(
      { error: "Forbidden: cross-origin request rejected" },
      { status: 403 }
    );
  }
  return null;
}
