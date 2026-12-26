import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import {
  AUDIT_ACTIONS,
  NOTICE_AUDIENCES,
  NOTICE_PRIORITIES,
  ROLES,
} from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { getEnv } from "@/lib/env";
import { rateLimitResponse, whatsappBlastLimiter } from "@/lib/rate-limit";
import { sanitizeText } from "@/lib/sanitize";
import { sendSchoolAnnouncement } from "@/lib/whatsapp";

const createNoticeSchema = z
  .object({
    title: z.string().trim().min(1, "Notice title is required").max(200),
    content: z.string().trim().min(1, "Notice content is required").max(4000),
    audience: z
      .enum([
        NOTICE_AUDIENCES.ALL,
        NOTICE_AUDIENCES.TEACHERS,
        NOTICE_AUDIENCES.PARENTS,
      ])
      .default(NOTICE_AUDIENCES.ALL),
    priority: z
      .enum([NOTICE_PRIORITIES.NORMAL, NOTICE_PRIORITIES.HIGH])
      .default(NOTICE_PRIORITIES.NORMAL),
    whatsappBroadcast: z.boolean().optional().default(false),
  })
  .strict();

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const data = await convexQuery(convexInternal.dataAdmin.listAdminNotices, {});
  return NextResponse.json({ notices: data.notices });
}

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createNoticeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid notice payload" },
      { status: 400 }
    );
  }

  const cleanTitle = sanitizeText(parsed.data.title);
  const cleanContent = sanitizeText(parsed.data.content);

  if (!cleanTitle || !cleanContent) {
    return NextResponse.json(
      { error: "Notice title and content cannot be empty after sanitization" },
      { status: 400 }
    );
  }

  const { audience, priority, whatsappBroadcast } = parsed.data;

  if (whatsappBroadcast) {
    const rl = await whatsappBlastLimiter.check(
      `admin-notice-blast:${auth.user.id}`
    );
    if (!rl.allowed) {
      return rateLimitResponse(rl);
    }
  }

  try {
    const res = await convexMutation(
      convexInternal.dataAdmin.createNoticeWithRecipients,
      {
        actorUserId: auth.user.id,
        title: cleanTitle,
        content: cleanContent,
        audience,
        priority,
        whatsappBroadcast,
      }
    );

    const schoolName = res.schoolName || getEnv().SCHOOL_NAME;
    let broadcastCount = 0;

    if (whatsappBroadcast && res.recipients.length > 0) {
      if (res.recipients.length > 15) {
        const items = res.recipients.map((recipient) => ({
          recipientPhone: recipient.phone,
          recipientName: recipient.name,
          templateName: "school_announcement",
          templateParams: [schoolName, cleanTitle, cleanContent],
          renderedMessage: `[${schoolName}] ${cleanTitle}: ${cleanContent}`,
          relatedEntityType: "Notice",
          relatedEntityId: res.notice.id,
        }));
        const chunkSize = 50;
        for (let i = 0; i < items.length; i += chunkSize) {
          const enq = await convexMutation(
            convexInternal.whatsappQueue.enqueueWhatsAppBatch,
            { items: items.slice(i, i + chunkSize) }
          );
          broadcastCount += enq.queued;
        }
      } else {
        for (const recipient of res.recipients) {
          await sendSchoolAnnouncement({
            recipientPhone: recipient.phone,
            recipientName: recipient.name,
            title: cleanTitle,
            content: cleanContent,
            schoolName,
            noticeId: res.notice.id,
          });
          broadcastCount += 1;
        }
      }

      await recordAuditLog({
        actorUserId: auth.user.id,
        actorRole: auth.user.role,
        action: AUDIT_ACTIONS.WHATSAPP_BROADCAST,
        targetEntity: "Notice",
        targetId: res.notice.id,
        details: {
          audience,
          priority,
          broadcastCount,
        },
        req,
      });
    }

    return NextResponse.json(
      {
        notice: {
          ...res.notice,
          publishedBy: { id: auth.user.id, name: auth.user.name, role: auth.user.role },
        },
        broadcastCount,
      },
      { status: 201 }
    );
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
