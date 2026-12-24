import { NextResponse } from "next/server";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import { AUDIT_ACTIONS, ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { rateLimitResponse, whatsappBlastLimiter } from "@/lib/rate-limit";
import { idParamSchema } from "@/lib/validators";
import {
  WhatsAppLogNotFoundError,
  WhatsAppRetryNotAllowedError,
  retryWhatsAppLog,
} from "@/lib/whatsapp";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const rl = await whatsappBlastLimiter.check(`admin-wa-retry:${auth.user.id}`);
  if (!rl.allowed) {
    return rateLimitResponse(rl);
  }

  const rawParams = await context.params;
  const parsedId = idParamSchema.safeParse(rawParams.id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Invalid WhatsApp log ID" },
      { status: 400 }
    );
  }
  const logId = parsedId.data;

  try {
    const log = await retryWhatsAppLog(logId);

    await recordAuditLog({
      actorUserId: auth.user.id,
      actorRole: auth.user.role,
      action: AUDIT_ACTIONS.WHATSAPP_RETRY,
      targetEntity: "WhatsAppLog",
      targetId: log.id,
      details: {
        status: log.status,
        providerMode: log.providerMode,
        recipientPhone: log.recipientPhone,
      },
      req,
    });

    return NextResponse.json({ log });
  } catch (err) {
    if (err instanceof WhatsAppLogNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    if (err instanceof WhatsAppRetryNotAllowedError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("POST /api/admin/whatsapp/[id]/retry error:", err);
    return NextResponse.json(
      { error: "Failed to retry WhatsApp delivery" },
      { status: 500 }
    );
  }
}
