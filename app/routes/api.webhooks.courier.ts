import type { ActionFunctionArgs } from "react-router";
import { FieldValue } from "firebase-admin/firestore";
import {
  getAdminDb,
  isAdminSdkConfigured,
  enforceRateLimit,
} from "~/services/firebaseAdmin.server";
import { restoreOrderStockServer } from "~/services/checkout.server";
import {
  notifyOrderCancelled,
  notifyOrderDelivered,
} from "~/services/notifications.server";
import type { OrderStatus } from "~/firebase/orders";

function mapCourierStatusToOrderStatus(rawStatus: string): OrderStatus | null {
  const s = rawStatus.toLowerCase().trim();
  if (s === "delivered" || s === "partial_delivered" || s === "delivered_approval_pending") {
    return "delivered";
  }
  if (
    s === "in_transit" ||
    s === "picked" ||
    s === "at_sorting_hub" ||
    s === "assigned_for_delivery" ||
    s === "out_for_delivery" ||
    s === "pending"
  ) {
    return "shipped";
  }
  if (s === "cancelled" || s === "returned" || s === "return_to_merchant") {
    return "cancelled";
  }
  return null;
}

/**
 * Webhook receiver for Steadfast Courier and Pathao Express live parcel status callbacks.
 * Configure `COURIER_WEBHOOK_SECRET` in server environment and pass it via
 * `Authorization: Bearer <secret>` or `X-Webhook-Secret: <secret>` header.
 */
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405 });
  }

  try {
    enforceRateLimit(request, "courier-webhook", 120, 60_000);

    const expectedSecret = (process.env.COURIER_WEBHOOK_SECRET || "").trim();
    if (expectedSecret) {
      const headerSecret =
        request.headers.get("x-webhook-secret") ||
        request.headers.get("x-pathao-signature") ||
        (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
      if (headerSecret !== expectedSecret) {
        return Response.json({ error: "Invalid webhook signature." }, { status: 401 });
      }
    }

    if (!isAdminSdkConfigured()) {
      return Response.json({ error: "Admin SDK not configured." }, { status: 503 });
    }

    const payload = await request.json();
    const db = getAdminDb();

    // Log raw event for auditability
    await db.collection("courier_webhooks").add({
      payload,
      receivedAt: FieldValue.serverTimestamp(),
    });

    const consignmentId = String(
      payload?.consignment_id || payload?.tracking_code || ""
    ).trim();
    const invoiceNumber = String(
      payload?.invoice || payload?.merchant_order_id || ""
    ).trim();
    const rawStatus = String(
      payload?.status || payload?.order_status || payload?.event || ""
    ).trim();

    if (!consignmentId && !invoiceNumber) {
      return Response.json({ received: true, matched: false });
    }

    // Locate matching order by consignment ID or orderNumber
    let orderDoc = null as FirebaseFirestore.QueryDocumentSnapshot | null;
    if (consignmentId) {
      const q1 = await db
        .collection("orders")
        .where("trackingNumber", "==", consignmentId)
        .limit(1)
        .get();
      if (!q1.empty) orderDoc = q1.docs[0];
    }
    if (!orderDoc && invoiceNumber) {
      const q2 = await db
        .collection("orders")
        .where("orderNumber", "==", invoiceNumber)
        .limit(1)
        .get();
      if (!q2.empty) orderDoc = q2.docs[0];
    }

    if (!orderDoc) {
      return Response.json({ received: true, matched: false });
    }

    const order = orderDoc.data() || {};
    const mappedStatus = mapCourierStatusToOrderStatus(rawStatus);
    const updates: Record<string, unknown> = {
      courierRawStatus: rawStatus,
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (mappedStatus) {
      updates.orderStatus = mappedStatus;

      // Auto-mark COD paid when courier confirms delivery
      if (mappedStatus === "delivered" && order.paymentMethod === "cod") {
        updates.paymentStatus = "paid";
        await db
          .collection("payments")
          .doc(`pay_${orderDoc.id}`)
          .set(
            {
              status: "completed",
              paidAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          );
      }

      // Auto-restore stock on courier cancellation/return
      if (mappedStatus === "cancelled") {
        await restoreOrderStockServer(orderDoc.id, `Courier webhook status: ${rawStatus}`);
      }
    }

    await orderDoc.ref.update(updates);

    // Fire lifecycle customer emails non-blockingly on delivery / cancellation
    const emailPayload = {
      orderId: orderDoc.id,
      orderNumber: String(order.orderNumber || orderDoc.id),
      customerName: String(order.customerName || "Customer"),
      customerPhone: String(order.customerPhone || ""),
      customerEmail: String(order.customerEmail || ""),
      totalAmount: Number(order.totalAmount || 0),
      paymentMethod: String(order.paymentMethod || "cod"),
      paymentStatus: String(updates.paymentStatus || order.paymentStatus || "pending"),
      courierName: order.courierName,
      trackingNumber: order.trackingNumber,
    };

    if (mappedStatus === "delivered") {
      notifyOrderDelivered(emailPayload).catch(() => {});
    } else if (mappedStatus === "cancelled") {
      notifyOrderCancelled(emailPayload, `Courier update: ${rawStatus}`).catch(() => {});
    }

    return Response.json({ received: true, matched: true, orderId: orderDoc.id, mappedStatus });
  } catch (err: unknown) {
    if (err instanceof Response) return err;
    console.error("[api.webhooks.courier] Error:", err);
    return Response.json({ error: "Webhook processing error." }, { status: 500 });
  }
}
