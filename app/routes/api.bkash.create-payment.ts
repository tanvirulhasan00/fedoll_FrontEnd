import type { ActionFunctionArgs } from "react-router";
import { FieldValue } from "firebase-admin/firestore";
import { getServerPaymentConfig } from "~/services/bkashConfig.server";
import { createBkashPayment } from "~/services/bkashService";
import {
  getAdminDb,
  isAdminSdkConfigured,
  enforceRateLimit,
} from "~/services/firebaseAdmin.server";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed. Use POST." }, { status: 405 });
  }

  try {
    enforceRateLimit(request, "bkash-create", 12, 300_000);

    const body = await request.json();
    const orderId = String(body?.orderId || "").trim();

    if (!orderId) {
      return Response.json({ error: "Missing required orderId." }, { status: 400 });
    }

    if (!isAdminSdkConfigured()) {
      return Response.json(
        { error: "Server payment initialization requires Firebase Admin credentials." },
        { status: 503 }
      );
    }

    // 1. Always fetch authoritative order & server-calculated amount from Firestore (NEVER trust client `amount`)
    const db = getAdminDb();
    const orderSnap = await db.collection("orders").doc(orderId).get();
    if (!orderSnap.exists) {
      return Response.json({ error: "Order not found." }, { status: 404 });
    }

    const order = orderSnap.data() || {};
    if (order.paymentStatus === "paid") {
      return Response.json(
        { error: "This order has already been paid." },
        { status: 409 }
      );
    }

    const authoritativeAmount = Number(order.totalAmount);
    if (!Number.isFinite(authoritativeAmount) || authoritativeAmount <= 0) {
      return Response.json(
        { error: "Order has an invalid payable amount." },
        { status: 400 }
      );
    }

    // 2. Load server-only bKash config (env / server-private Firestore)
    const { bkash: bkashConfig } = await getServerPaymentConfig();
    if (!bkashConfig.enabled) {
      return Response.json(
        { error: "bKash payment gateway is currently disabled." },
        { status: 400 }
      );
    }
    if (!bkashConfig.appKey || !bkashConfig.appSecret || !bkashConfig.username || !bkashConfig.password) {
      return Response.json(
        { error: "bKash server credentials are not configured in server environment variables." },
        { status: 500 }
      );
    }

    // 3. Create tokenized checkout session using authoritative server amount
    const origin = new URL(request.url).origin;
    const callbackUrl = `${origin}/api/bkash/callback?orderId=${encodeURIComponent(orderId)}`;

    const bkashRes = await createBkashPayment({
      config: bkashConfig,
      orderNumber: String(order.orderNumber || orderId),
      amount: authoritativeAmount,
      callbackUrl,
      payerReference: String(order.customerPhone || order.orderNumber || orderId),
    });

    // 4. Link paymentID to order & payment ledger via Admin SDK
    if (bkashRes.paymentID) {
      await Promise.all([
        db.collection("orders").doc(orderId).update({
          bkashPaymentId: bkashRes.paymentID,
          updatedAt: FieldValue.serverTimestamp(),
        }),
        db.collection("payments").doc(`pay_${orderId}`).set(
          {
            id: `pay_${orderId}`,
            orderId,
            orderNumber: order.orderNumber || orderId,
            userId: order.userId || "",
            customerName: order.customerName || "",
            customerPhone: order.customerPhone || "",
            gateway: "bkash",
            paymentId: bkashRes.paymentID,
            amount: authoritativeAmount,
            currency: "BDT",
            status: "initiated",
            isSandbox: bkashConfig.isSandbox,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        ),
      ]);
    }

    return Response.json({
      success: true,
      paymentID: bkashRes.paymentID,
      bkashURL: bkashRes.bkashURL,
      isSandbox: bkashConfig.isSandbox,
    });
  } catch (error: any) {
    if (error instanceof Response) return error;
    console.error("bKash create-payment API error:", error);
    return Response.json(
      {
        error:
          error?.message ||
          "Failed to initiate bKash payment session. Please try again or choose Cash on Delivery.",
      },
      { status: 500 }
    );
  }
}
