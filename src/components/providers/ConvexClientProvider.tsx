"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";

const CONVEX_URL = process.env.NEXT_PUBLIC_CONVEX_URL?.trim() ?? "";
const AUTHENTICATED_PREFIXES = ["/admin", "/teacher", "/portal"];

interface CachedToken {
  token: string;
  expiresAtMs: number;
}

function useSkoloraConvexAuth() {
  const pathname = usePathname() ?? "/";
  const shouldAttemptAuth = AUTHENTICATED_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix)
  );
  const [isLoading, setIsLoading] = useState(shouldAttemptAuth);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const cachedRef = useRef<CachedToken | null>(null);

  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      if (!shouldAttemptAuth) {
        cachedRef.current = null;
        setIsAuthenticated(false);
        setIsLoading(false);
        return null;
      }

      const now = Date.now();
      if (
        !forceRefreshToken &&
        cachedRef.current &&
        cachedRef.current.expiresAtMs - now > 30_000
      ) {
        return cachedRef.current.token;
      }

      try {
        const res = await fetch("/api/auth/convex-token", {
          method: "GET",
          credentials: "include",
          cache: "no-store",
        });

        if (!res.ok) {
          cachedRef.current = null;
          setIsAuthenticated(false);
          return null;
        }

        const data = (await res.json()) as {
          token?: string | null;
          expiresInSeconds?: number;
        };

        if (!data.token || typeof data.token !== "string") {
          cachedRef.current = null;
          setIsAuthenticated(false);
          return null;
        }

        const ttlMs = Math.max(60, Number(data.expiresInSeconds ?? 900)) * 1000;
        cachedRef.current = {
          token: data.token,
          expiresAtMs: Date.now() + ttlMs,
        };
        setIsAuthenticated(true);
        return data.token;
      } catch {
        cachedRef.current = null;
        setIsAuthenticated(false);
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [shouldAttemptAuth]
  );

  useEffect(() => {
    void fetchAccessToken({ forceRefreshToken: false });
  }, [fetchAccessToken]);

  return useMemo(
    () => ({
      isLoading,
      isAuthenticated,
      fetchAccessToken,
    }),
    [isLoading, isAuthenticated, fetchAccessToken]
  );
}

export function ConvexClientProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const client = useMemo(() => {
    if (!CONVEX_URL) return null;
    return new ConvexReactClient(CONVEX_URL);
  }, []);

  if (!client) {
    return <>{children}</>;
  }

  return (
    <ConvexProviderWithAuth client={client} useAuth={useSkoloraConvexAuth}>
      {children}
    </ConvexProviderWithAuth>
  );
}
