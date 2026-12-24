import { getEnv, isProductionDeployment } from "@/lib/env";

/**
 * Verifies an optional Cloudflare Turnstile token for unauthenticated public endpoints
 * (e.g. admission uploads and admission form submission).
 * Gracefully skips when TURNSTILE_SECRET_KEY is not configured.
 */
export async function verifyTurnstileIfConfigured(
  token: string | null | undefined,
  remoteIp?: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const secret = getEnv().TURNSTILE_SECRET_KEY.trim();
  if (!secret) {
    return { ok: true };
  }
  if (!isProductionDeployment() && !token) {
    return { ok: true };
  }
  const cleanToken = (token ?? "").trim();
  if (!cleanToken) {
    return {
      ok: false,
      error: "Bot verification token is required. Please complete the challenge.",
    };
  }

  try {
    const body = new URLSearchParams({
      secret,
      response: cleanToken,
    });
    if (remoteIp) {
      body.set("remoteip", remoteIp);
    }

    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        signal: AbortSignal.timeout(5000),
      }
    );

    if (!res.ok) {
      return { ok: false, error: "Bot verification service unavailable" };
    }
    const json = (await res.json()) as { success?: boolean };
    if (!json.success) {
      return { ok: false, error: "Bot verification failed. Please retry." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Bot verification timed out. Please retry." };
  }
}
