import { NextResponse } from "next/server";
import { PAYMENT_METHODS } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import {
  isPaymentError,
  settlePaymentTransaction,
  verifyCashfreeSignature,
} from "@/lib/payments";
import { prisma } from "@/lib/prisma";

interface CashfreeWebhookBody {
  type?: string;
  data?: {
    order?: {
      order_id?: unknown;
      order_amount?: unknown;
      order_tags?: {
        transactionId?: unknown;
      } | null;
    } | null;
    payment?: {
      cf_payment_id?: unknown;
      payment_status?: unknown;
    } | null;
  } | null;
}

export async function POST(req: Request) {
  const rawBody = await req.text();
  const secret = getEnv().CASHFREE_WEBHOOK_SECRET.trim();

  if (!secret) {
    return NextResponse.json(
      { error: "Cashfree webhook secret is not configured" },
      { status: 503 }
    );
  }

  const signature = req.headers.get("x-webhook-signature");
  const timestamp = req.headers.get("x-webhook-timestamp");

  if (!verifyCashfreeSignature(rawBody, timestamp, signature, secret)) {
    return NextResponse.json(
      { error: "Invalid Cashfree webhook signature" },
      { status: 401 }
    );
  }

  let parsed: CashfreeWebhookBody;
  try {
    parsed = JSON.parse(rawBody) as CashfreeWebhookBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const order = parsed?.data?.order;
  const payment = parsed?.data?.payment;
  if (!order || !payment) {
    return NextResponse.json(
      { error: "Missing data.order or data.payment" },
      { status: 400 }
    );
  }

  if (payment.payment_status !== "SUCCESS") {
    return NextResponse.json(
      { error: "Cashfree payment_status is not SUCCESS" },
      { status: 400 }
    );
  }

  const orderAmount = Number(order.order_amount);
  if (!Number.isFinite(orderAmount) || orderAmount <= 0) {
    return NextResponse.json(
      { error: "Invalid order_amount" },
      { status: 400 }
    );
  }

  const tagTxId =
    typeof order.order_tags?.transactionId === "string" &&
    order.order_tags.transactionId.trim()
      ? order.order_tags.transactionId.trim()
      : null;
  const orderId =
    typeof order.order_id === "string" && order.order_id.trim()
      ? order.order_id.trim()
      : null;

  let tx = null;
  if (tagTxId) {
    tx = await prisma.paymentTransaction.findUnique({
      where: { id: tagTxId },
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

  if (Math.round(orderAmount) !== tx.amountInr) {
    return NextResponse.json(
      { error: "Webhook amount does not match server transaction amount" },
      { status: 400 }
    );
  }

  const cfPaymentId =
    payment.cf_payment_id !== undefined && payment.cf_payment_id !== null
      ? String(payment.cf_payment_id)
      : null;

  try {
    const result = await settlePaymentTransaction({
      transactionId: tx.id,
      method: PAYMENT_METHODS.CASHFREE,
      gatewayPaymentId: cfPaymentId,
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
