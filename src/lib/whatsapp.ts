import {
  ATTENDANCE_STATUSES,
  WHATSAPP_PROVIDER_MODES,
  WHATSAPP_STATUSES,
  WHATSAPP_TEMPLATES,
  WhatsAppTemplateName,
} from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
} from "@/lib/convex-server";
import { getEnv } from "@/lib/env";

export interface WhatsAppLog {
  id: string;
  recipientPhone: string;
  recipientName: string;
  templateName: string;
  renderedMessage: string;
  qrImageDataUrl?: string | null;
  upiDeepLink?: string | null;
  providerMode: string;
  status: string;
  providerMessageId?: string | null;
  errorMessage?: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  createdAt: string;
}

export interface WhatsAppDeliveryOptions {
  recipientPhone: string;
  recipientName: string;
  templateName: WhatsAppTemplateName;
  templateParams: string[];
  renderedMessage: string;
  redactedRenderedMessage?: string;
  storeParams?: boolean;
  isRetryable?: boolean;
  qrImageDataUrl?: string | null;
  upiDeepLink?: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
}

function getWhatsAppConfig(): {
  isLive: boolean;
  token: string;
  phoneNumberId: string;
  templateLang: string;
} {
  const env = getEnv();
  const token = env.WHATSAPP_TOKEN.trim();
  const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID.trim();
  const templateLang = env.WHATSAPP_TEMPLATE_LANG.trim() || "en";
  return {
    isLive: Boolean(token && phoneNumberId),
    token,
    phoneNumberId,
    templateLang,
  };
}

function formatMetaPhone(phone: string): string {
  return phone.trim().replace(/^\+/, "");
}

async function postToMetaCloudApi(params: {
  token: string;
  phoneNumberId: string;
  templateLang: string;
  recipientPhone: string;
  templateName: string;
  templateParams: string[];
}): Promise<
  | { ok: true; providerMessageId: string | null }
  | { ok: false; errorMessage: string }
> {
  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(
    params.phoneNumberId
  )}/messages`;

  const body = {
    messaging_product: "whatsapp",
    to: formatMetaPhone(params.recipientPhone),
    type: "template",
    template: {
      name: params.templateName,
      language: { code: params.templateLang },
      components:
        params.templateParams.length > 0
          ? [
              {
                type: "body",
                parameters: params.templateParams.map((text) => ({
                  type: "text",
                  text,
                })),
              },
            ]
          : [],
    },
  };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });

    const json = (await res.json().catch(() => null)) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    } | null;

    if (!res.ok) {
      const errMsg =
        json?.error?.message ?? `Meta Cloud API HTTP ${res.status}`;
      return { ok: false, errorMessage: errMsg.slice(0, 500) };
    }

    return {
      ok: true,
      providerMessageId: json?.messages?.[0]?.id ?? null,
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Network error calling WhatsApp API";
    return { ok: false, errorMessage: msg.slice(0, 500) };
  }
}

export async function dispatchWhatsAppMessage(
  options: WhatsAppDeliveryOptions
): Promise<WhatsAppLog> {
  const cfg = getWhatsAppConfig();

  const storedMessage = options.redactedRenderedMessage ?? options.renderedMessage;
  const shouldStoreParams = options.storeParams !== false;
  const isRetryable = options.isRetryable ?? shouldStoreParams;

  if (!cfg.isLive) {
    return convexMutation(convexInternal.dataCore.createWhatsAppLogRecord, {
      recipientPhone: options.recipientPhone,
      recipientName: options.recipientName,
      templateName: options.templateName,
      templateParams: shouldStoreParams ? options.templateParams : undefined,
      isRetryable,
      renderedMessage: storedMessage,
      qrImageDataUrl: options.qrImageDataUrl ?? undefined,
      upiDeepLink: options.upiDeepLink ?? undefined,
      providerMode: WHATSAPP_PROVIDER_MODES.SANDBOX,
      status: WHATSAPP_STATUSES.SIMULATED,
      relatedEntityType: options.relatedEntityType ?? undefined,
      relatedEntityId: options.relatedEntityId ?? undefined,
    });
  }

  const result = await postToMetaCloudApi({
    token: cfg.token,
    phoneNumberId: cfg.phoneNumberId,
    templateLang: cfg.templateLang,
    recipientPhone: options.recipientPhone,
    templateName: options.templateName,
    templateParams: options.templateParams,
  });

  return convexMutation(convexInternal.dataCore.createWhatsAppLogRecord, {
    recipientPhone: options.recipientPhone,
    recipientName: options.recipientName,
    templateName: options.templateName,
    templateParams: shouldStoreParams ? options.templateParams : undefined,
    isRetryable,
    renderedMessage: storedMessage,
    qrImageDataUrl: options.qrImageDataUrl ?? undefined,
    upiDeepLink: options.upiDeepLink ?? undefined,
    providerMode: WHATSAPP_PROVIDER_MODES.META_CLOUD,
    status: result.ok ? WHATSAPP_STATUSES.SENT : WHATSAPP_STATUSES.FAILED,
    providerMessageId: result.ok ? result.providerMessageId ?? undefined : undefined,
    errorMessage: result.ok ? undefined : result.errorMessage,
    relatedEntityType: options.relatedEntityType ?? undefined,
    relatedEntityId: options.relatedEntityId ?? undefined,
  });
}

export interface SendAttendanceUpdateInput {
  parentWhatsapp: string;
  parentName: string;
  studentName: string;
  schoolId: string;
  date: string;
  status: string;
  schoolName: string;
  studentId: string;
}

export async function sendAttendanceUpdate(
  input: SendAttendanceUpdateInput
): Promise<WhatsAppLog | null> {
  // Never notify parents for approved ON_LEAVE records
  if (input.status === ATTENDANCE_STATUSES.ON_LEAVE) {
    return null;
  }

  const renderedMessage = `Hello ${input.parentName}, attendance update for ${input.studentName} (ID: ${input.schoolId}) on ${input.date}: Status is ${input.status}. - ${input.schoolName}`;

  return dispatchWhatsAppMessage({
    recipientPhone: input.parentWhatsapp,
    recipientName: input.parentName,
    templateName: WHATSAPP_TEMPLATES.ATTENDANCE_UPDATE,
    templateParams: [
      input.parentName,
      input.studentName,
      input.schoolId,
      input.date,
      input.status,
      input.schoolName,
    ],
    renderedMessage,
    relatedEntityType: "Student",
    relatedEntityId: input.studentId,
  });
}

export interface FeeBreakdownItem {
  label: string;
  amountInr: number;
}

export interface SendMonthlyFeeNoticeInput {
  parentWhatsapp: string;
  parentName: string;
  studentName: string;
  schoolId: string;
  billingMonth: string;
  breakdown: FeeBreakdownItem[] | string;
  totalAmountInr: number;
  dueDate: Date | string;
  qrImageDataUrl?: string | null;
  upiDeepLink?: string | null;
  schoolName: string;
  feeInvoiceId: string;
}

function formatBreakdownSummary(
  breakdown: FeeBreakdownItem[] | string
): string {
  let items: FeeBreakdownItem[] = [];
  if (typeof breakdown === "string") {
    try {
      const parsed = JSON.parse(breakdown) as unknown;
      if (Array.isArray(parsed)) {
        items = parsed.filter(
          (item): item is FeeBreakdownItem =>
            Boolean(item) &&
            typeof item === "object" &&
            typeof (item as { label?: unknown }).label === "string" &&
            typeof (item as { amountInr?: unknown }).amountInr === "number"
        );
      }
    } catch {
      items = [];
    }
  } else {
    items = breakdown;
  }

  if (items.length === 0) return "";
  return items.map((i) => `${i.label}: Rs.${i.amountInr}`).join(", ");
}

function formatDueDate(dueDate: Date | string): string {
  if (typeof dueDate === "string") return dueDate.slice(0, 10);
  return dueDate.toISOString().slice(0, 10);
}

export async function sendMonthlyFeeNotice(
  input: SendMonthlyFeeNoticeInput
): Promise<WhatsAppLog> {
  const breakdownText = formatBreakdownSummary(input.breakdown);
  const dueStr = formatDueDate(input.dueDate);
  const upiPart = input.upiDeepLink ? ` Pay via UPI: ${input.upiDeepLink}` : "";
  const breakdownPart = breakdownText ? ` (${breakdownText})` : "";

  const renderedMessage = `Hello ${input.parentName}, monthly fee notice for ${input.studentName} (ID: ${input.schoolId}) for ${input.billingMonth}: Total Due ₹${input.totalAmountInr}${breakdownPart}, due by ${dueStr}.${upiPart} - ${input.schoolName}`;

  return dispatchWhatsAppMessage({
    recipientPhone: input.parentWhatsapp,
    recipientName: input.parentName,
    templateName: WHATSAPP_TEMPLATES.MONTHLY_FEE_UPI_NOTICE,
    templateParams: [
      input.parentName,
      input.studentName,
      input.schoolId,
      input.billingMonth,
      String(input.totalAmountInr),
      dueStr,
      input.upiDeepLink ?? "",
      input.schoolName,
    ],
    renderedMessage,
    qrImageDataUrl: input.qrImageDataUrl ?? null,
    upiDeepLink: input.upiDeepLink ?? null,
    relatedEntityType: "FeeInvoice",
    relatedEntityId: input.feeInvoiceId,
  });
}

export interface SendAdmissionConfirmedInput {
  parentWhatsapp: string;
  parentName: string;
  studentName: string;
  schoolId: string;
  classDisplayName: string;
  portalUrl: string;
  tempPassword?: string | null;
  schoolName: string;
  admissionId: string;
}

export async function sendAdmissionConfirmed(
  input: SendAdmissionConfirmedInput
): Promise<WhatsAppLog> {
  const hasTempPassword = Boolean(input.tempPassword);
  const passwordSegment = hasTempPassword
    ? ` Temporary Password: ${input.tempPassword} (change on first login).`
    : " Use your existing parent portal password to sign in.";
  const redactedPasswordSegment = hasTempPassword
    ? " Temporary Password: [REDACTED] (change on first login)."
    : " Use your existing parent portal password to sign in.";

  const renderedMessage = `Congratulations ${input.parentName}! Admission confirmed for ${input.studentName} in ${input.classDisplayName}. School ID: ${input.schoolId}. Portal: ${input.portalUrl}.${passwordSegment} - ${input.schoolName}`;
  const redactedRenderedMessage = `Congratulations ${input.parentName}! Admission confirmed for ${input.studentName} in ${input.classDisplayName}. School ID: ${input.schoolId}. Portal: ${input.portalUrl}.${redactedPasswordSegment} - ${input.schoolName}`;

  return dispatchWhatsAppMessage({
    recipientPhone: input.parentWhatsapp,
    recipientName: input.parentName,
    templateName: WHATSAPP_TEMPLATES.ADMISSION_CONFIRMED,
    templateParams: [
      input.parentName,
      input.studentName,
      input.classDisplayName,
      input.schoolId,
      input.portalUrl,
      input.tempPassword ?? "Existing Account",
      input.schoolName,
    ],
    renderedMessage,
    redactedRenderedMessage,
    storeParams: !hasTempPassword,
    isRetryable: !hasTempPassword,
    relatedEntityType: "AdmissionApplication",
    relatedEntityId: input.admissionId,
  });
}

export interface SendFeeReceiptConfirmedInput {
  parentWhatsapp: string;
  parentName: string;
  studentName: string;
  schoolId: string;
  invoiceRef: string;
  amountInr: number;
  billingMonth: string;
  schoolName: string;
  feeInvoiceId: string;
}

export async function sendFeeReceiptConfirmed(
  input: SendFeeReceiptConfirmedInput
): Promise<WhatsAppLog> {
  const renderedMessage = `Hello ${input.parentName}, payment of ₹${input.amountInr} received for ${input.studentName} (ID: ${input.schoolId}) for ${input.billingMonth}. Receipt Ref: ${input.invoiceRef}. - ${input.schoolName}`;

  return dispatchWhatsAppMessage({
    recipientPhone: input.parentWhatsapp,
    recipientName: input.parentName,
    templateName: WHATSAPP_TEMPLATES.FEE_RECEIPT_CONFIRMED,
    templateParams: [
      input.parentName,
      input.studentName,
      input.schoolId,
      String(input.amountInr),
      input.billingMonth,
      input.invoiceRef,
      input.schoolName,
    ],
    renderedMessage,
    relatedEntityType: "FeeInvoice",
    relatedEntityId: input.feeInvoiceId,
  });
}

export interface SendSchoolAnnouncementInput {
  recipientPhone: string;
  recipientName: string;
  title: string;
  content: string;
  schoolName: string;
  noticeId: string;
}

export async function sendSchoolAnnouncement(
  input: SendSchoolAnnouncementInput
): Promise<WhatsAppLog> {
  const renderedMessage = `[${input.schoolName}] ${input.title}: ${input.content}`;

  return dispatchWhatsAppMessage({
    recipientPhone: input.recipientPhone,
    recipientName: input.recipientName,
    templateName: WHATSAPP_TEMPLATES.SCHOOL_ANNOUNCEMENT,
    templateParams: [input.schoolName, input.title, input.content],
    renderedMessage,
    relatedEntityType: "Notice",
    relatedEntityId: input.noticeId,
  });
}

export class WhatsAppLogNotFoundError extends Error {
  status = 404;
  constructor(message = "WhatsApp log not found") {
    super(message);
    this.name = "WhatsAppLogNotFoundError";
  }
}

export class WhatsAppRetryNotAllowedError extends Error {
  status = 400;
  constructor(
    message = "This message cannot be replayed because it contains sensitive credentials or lacks template parameters. Use Admin Password Reset if a parent needs a new temporary password."
  ) {
    super(message);
    this.name = "WhatsAppRetryNotAllowedError";
  }
}

export async function retryWhatsAppLog(logId: string): Promise<WhatsAppLog> {
  const existing = await convexQuery(convexInternal.dataCore.getWhatsAppLogById, {
    id: logId,
  });
  if (!existing) {
    throw new WhatsAppLogNotFoundError();
  }

  if (existing.isRetryable === false) {
    throw new WhatsAppRetryNotAllowedError();
  }

  const storedParams = Array.isArray(existing.templateParams)
    ? existing.templateParams
    : null;
  if (!storedParams || storedParams.length === 0) {
    throw new WhatsAppRetryNotAllowedError(
      "This message has no stored template parameters and cannot be safely retried."
    );
  }

  const cfg = getWhatsAppConfig();
  if (!cfg.isLive) {
    const updated = await convexMutation(
      convexInternal.dataCore.updateWhatsAppLogStatus,
      {
        id: logId,
        providerMode: WHATSAPP_PROVIDER_MODES.SANDBOX,
        status: WHATSAPP_STATUSES.SIMULATED,
      }
    );
    if (!updated) throw new WhatsAppLogNotFoundError();
    return updated;
  }

  const result = await postToMetaCloudApi({
    token: cfg.token,
    phoneNumberId: cfg.phoneNumberId,
    templateLang: cfg.templateLang,
    recipientPhone: existing.recipientPhone,
    templateName: existing.templateName,
    templateParams: storedParams,
  });

  const updated = await convexMutation(
    convexInternal.dataCore.updateWhatsAppLogStatus,
    {
      id: logId,
      providerMode: WHATSAPP_PROVIDER_MODES.META_CLOUD,
      status: result.ok ? WHATSAPP_STATUSES.SENT : WHATSAPP_STATUSES.FAILED,
      providerMessageId: result.ok
        ? result.providerMessageId ?? undefined
        : existing.providerMessageId ?? undefined,
      errorMessage: result.ok ? undefined : result.errorMessage,
    }
  );
  if (!updated) throw new WhatsAppLogNotFoundError();
  return updated;
}
