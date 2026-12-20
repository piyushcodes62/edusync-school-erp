import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import {
  AUDIT_ACTIONS,
  NOTICE_AUDIENCES,
  NOTICE_PRIORITIES,
  ROLES,
  STUDENT_STATUSES,
} from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";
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

  const notices = await prisma.notice.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      publishedBy: {
        select: { id: true, name: true, role: true },
      },
    },
  });

  return NextResponse.json({ notices });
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

  const notice = await prisma.notice.create({
    data: {
      title: cleanTitle,
      content: cleanContent,
      audience,
      priority,
      publishedByUserId: auth.user.id,
      whatsappBroadcast,
    },
    include: {
      publishedBy: {
        select: { id: true, name: true, role: true },
      },
    },
  });

  let broadcastCount = 0;

  if (whatsappBroadcast) {
    const env = getEnv();
    const settings = await prisma.schoolSettings.findUnique({
      where: { id: "default" },
    });
    const schoolName = settings?.schoolName ?? env.SCHOOL_NAME;

    const recipients = new Map<string, string>();

    if (
      audience === NOTICE_AUDIENCES.ALL ||
      audience === NOTICE_AUDIENCES.PARENTS
    ) {
      const activeStudents = await prisma.student.findMany({
        where: { status: STUDENT_STATUSES.ACTIVE },
        select: { parentWhatsapp: true, parentName: true },
      });
      for (const s of activeStudents) {
        if (s.parentWhatsapp && !recipients.has(s.parentWhatsapp)) {
          recipients.set(s.parentWhatsapp, s.parentName);
        }
      }
    }

    if (
      audience === NOTICE_AUDIENCES.ALL ||
      audience === NOTICE_AUDIENCES.TEACHERS
    ) {
      const activeTeachers = await prisma.user.findMany({
        where: { role: ROLES.TEACHER, isActive: true },
        select: { phone: true, name: true },
      });
      for (const t of activeTeachers) {
        if (t.phone && !recipients.has(t.phone)) {
          recipients.set(t.phone, t.name);
        }
      }
    }

    for (const [phone, recipientName] of recipients.entries()) {
      await sendSchoolAnnouncement({
        recipientPhone: phone,
        recipientName,
        title: cleanTitle,
        content: cleanContent,
        schoolName,
        noticeId: notice.id,
      });
      broadcastCount += 1;
    }

    await recordAuditLog({
      actorUserId: auth.user.id,
      actorRole: auth.user.role,
      action: AUDIT_ACTIONS.WHATSAPP_BROADCAST,
      targetEntity: "Notice",
      targetId: notice.id,
      details: {
        audience,
        priority,
        broadcastCount,
      },
      req,
    });
  }

  return NextResponse.json({ notice, broadcastCount }, { status: 201 });
}
