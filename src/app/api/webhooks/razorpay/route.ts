import { NextResponse } from "next/server";
import { PAYMENT_METHODS } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import {
  isPaymentError,
  settlePaymentTransaction,
  verifyRazorpaySignature,
} from "@/lib/payments";
import { prisma } from "@/lib/prisma";

interface RazorpayWebhookBody {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: unknown;
        order_id?: unknown;
        amount?: unknown;
        status?: unknown;
        notes?: {
          transactionId?: unknown;
        } | null;
      } | null;
    } | null;
  } | null;
}

export async function POST(req: Request) {
  const rawBody = await req.text();
  const secret = getEnv().RAZORPAY_WEBHOOK_SECRET.trim();

  if (!secret) {
    return NextResponse.json(
      { error: "Razorpay webhook secret is not configured" },
      { status: 503 }
    );
  }

  const signature = req.headers.get("x-razorpay-signature");
  if (!verifyRazorpaySignature(rawBody, signature, secret)) {
    return NextResponse.json(
      { error: "Invalid Razorpay webhook signature" },
      { status: 401 }
    );
  }

  let parsed: RazorpayWebhookBody;
  try {
    parsed = JSON.parse(rawBody) as RazorpayWebhookBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const entity = parsed?.payload?.payment?.entity;
  if (!entity || typeof entity !== "object") {
    return NextResponse.json(
      { error: "Missing payload.payment.entity" },
      { status: 400 }
    );
  }

  const gatewayPaymentId =
    typeof entity.id === "string" && entity.id.trim() ? entity.id.trim() : null;
  const orderId =
    typeof entity.order_id === "string" && entity.order_id.trim()
      ? entity.order_id.trim()
      : null;
  const notesTxId =
    typeof entity.notes?.transactionId === "string" &&
    entity.notes.transactionId.trim()
      ? entity.notes.transactionId.trim()
      : null;

  if (typeof entity.amount !== "number" || !Number.isInteger(entity.amount)) {
    return NextResponse.json(
      { error: "Invalid payment amount in paise" },
      { status: 400 }
    );
  }

  if (entity.status !== undefined) {
    const statusStr = String(entity.status).toLowerCase();
    if (statusStr !== "captured" && statusStr !== "authorized") {
      return NextResponse.json(
        { error: "Payment status is not captured or authorized" },
        { status: 400 }
      );
    }
  }

  let tx = null;
  if (notesTxId) {
    tx = await prisma.paymentTransaction.findUnique({
      where: { id: notesTxId },
    });
  } else if (orderId) {
    tx = await prisma.paymentTransaction.findFirst({
      where: { gatewayOrderId: orderId },
    });
  } else {
    return NextResponse.json(
      { error: "Missing transactionId or order_id" },
      { status: 400 }
    );
  }

  if (!tx) {
    return NextResponse.json(
      { error: "Payment transaction not found" },
      { status: 404 }
    );
  }

  if (entity.amount !== tx.amountInr * 100) {
    return NextResponse.json(
      { error: "Webhook amount does not match server transaction amount" },
      { status: 400 }
    );
  }

  try {
    const result = await settlePaymentTransaction({
      transactionId: tx.id,
      method: PAYMENT_METHODS.RAZORPAY,
      gatewayPaymentId,
      rawWebhookJson: rawBody,
      req,
    });

    return NextResponse.json({
      ok: true,
      alreadySettled: result.alreadySettled,
      schoolId: result.schoolId ?? null,
    });
  } catch (err) {
    if (isPaymentError(err)) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
