import {
  convexInternal,
  convexMutation,
} from "@/lib/convex-server";
import { getClientIp } from "@/lib/rate-limit";

const REDACTED_KEYS = new Set([
  "password",
  "temppassword",
  "passwordhash",
  "currentpassword",
  "newpassword",
  "secret",
  "token",
  "whatsapptoken",
]);

function sanitizeDetails(details: unknown): string | undefined {
  if (details === undefined || details === null) return undefined;
  if (typeof details === "string") return details.slice(0, 4000);
  try {
    const json = JSON.stringify(details, (key, value: unknown) => {
      if (key && REDACTED_KEYS.has(key.toLowerCase())) {
        return "[REDACTED]";
      }
      return value;
    });
    return json ? json.slice(0, 4000) : undefined;
  } catch {
    return undefined;
  }
}

export interface AuditLogInput {
  actorUserId?: string | null;
  actorRole?: string | null;
  action: string;
  targetEntity: string;
  targetId?: string | null;
  details?: unknown;
  req?: Request | null;
}

export async function recordAuditLog(input: AuditLogInput): Promise<void> {
  const ipAddress = input.req ? getClientIp(input.req) : undefined;
  const rawUa = input.req?.headers.get("user-agent");
  const userAgent = rawUa ? rawUa.slice(0, 512) : undefined;

  await convexMutation(convexInternal.dataCore.createAuditLog, {
    actorUserId: input.actorUserId ?? undefined,
    actorRole: input.actorRole ?? undefined,
    action: input.action,
    targetEntity: input.targetEntity,
    targetId: input.targetId ?? undefined,
    detailsJson: sanitizeDetails(input.details),
    ipAddress,
    userAgent,
  });
}
