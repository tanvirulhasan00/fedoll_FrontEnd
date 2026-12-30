import type { ActionFunctionArgs } from "react-router";
import {
  enforceDistributedRateLimit,
  getAdminDb,
  isAdminSdkConfigured,
  verifyRequestAuth,
} from "~/services/firebaseAdmin.server";
import {
  getActiveEmailProvider,
  notifyCourierDispatched,
  notifyOrderCancelled,
  notifyOrderConfirmed,
  notifyOrderDelivered,
  sendTestTransactionalEmail,
  type OrderNotificationPayload,
} from "~/services/notifications.server";

function orderDocToNotificationPayload(
  orderId: string,
  order: Record<string, any>,
  overrideEmail?: string
): OrderNotificationPayload {
  const addr = order.shippingAddress || {};
  return {
    orderId,
    orderNumber: String(order.orderNumber || orderId),
    customerName: String(order.customerName || addr.fullName || "Customer"),
    customerPhone: String(order.customerPhone || addr.phoneNumber || ""),
    customerEmail: (overrideEmail || order.customerEmail || "").trim(),
    streetAddress: String(addr.streetAddress || addr.street || ""),
    city: String(addr.city || ""),
    subDistrict: addr.subDistrict ? String(addr.subDistrict) : undefined,
    district: String(addr.district || "Dhaka"),
    subtotal: Number(order.subtotal || 0),
    discount: Number(order.discount || 0),
    shippingFee: Number(order.shippingFee || 0),
    totalAmount: Number(order.totalAmount || 0),
    paymentMethod: String(order.paymentMethod || "cod"),
    paymentStatus: String(order.paymentStatus || "pending"),
    trxID: order.paymentDetails?.trxID || undefined,
    courierName: order.courierName || undefined,
    trackingNumber: order.trackingNumber || undefined,
    courierTrackingUrl: order.courierTrackingUrl || undefined,
    estimatedDeliveryDate: order.estimatedDeliveryDate || undefined,
    notes: order.notes || addr.notes || undefined,
    items: Array.isArray(order.items)
      ? order.items.map((it: any) => ({
          name: String(it.name || "Garment"),
          quantity: Number(it.quantity || 1),
          price: Number(it.price || 0),
          size: it.size,
          color: it.color,
          image: it.image,
        }))
      : [],
  };
}

/**
 * POST /api/admin/email
 * - intent: "test"   (Admin only) — Sends a live test email to verify Resend or SMTP setup.
 * - intent: "resend" (Staff only) — Resends an order lifecycle email (confirmed/dispatched/delivered/cancelled).
 */
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405 });
  }

  try {
    await enforceDistributedRateLimit(request, "admin-email", 20, 5 * 60_000);
    const body = await request.json();
    const intent = String(body?.intent || "").trim().toLowerCase();

    if (intent === "test") {
      const caller = await verifyRequestAuth(request, { requireAdmin: true });
      const targetEmail = String(body?.to || caller?.email || "").trim();
      if (!targetEmail || !targetEmail.includes("@")) {
        return Response.json(
          { error: "Please provide a valid recipient email address." },
          { status: 400 }
        );
      }

      const result = await sendTestTransactionalEmail(targetEmail);
      if (!result.ok) {
        return Response.json(
          {
            success: false,
            provider: result.provider,
            error: result.error || "Test email delivery failed.",
          },
          { status: 400 }
        );
      }

      return Response.json({
        success: true,
        provider: result.provider,
        messageId: result.messageId,
        sentTo: targetEmail,
      });
    }

    if (intent === "resend") {
      await verifyRequestAuth(request, { requireStaff: true });
      if (!isAdminSdkConfigured()) {
        return Response.json(
          { error: "Firebase Admin SDK is not configured on the server." },
          { status: 503 }
        );
      }

      const orderId = String(body?.orderId || "").trim();
      const emailType = String(body?.emailType || "confirmed").toLowerCase();
      const overrideEmail = String(body?.to || "").trim();

      if (!orderId) {
        return Response.json({ error: "orderId is required." }, { status: 400 });
      }

      const snap = await getAdminDb().collection("orders").doc(orderId).get();
      if (!snap.exists) {
        return Response.json({ error: "Order not found." }, { status: 404 });
      }

      const payload = orderDocToNotificationPayload(
        snap.id,
        snap.data() || {},
        overrideEmail || undefined
      );

      if (!payload.customerEmail || !payload.customerEmail.includes("@")) {
        return Response.json(
          { error: "This order has no customer email address on file." },
          { status: 400 }
        );
      }

      let result;
      if (emailType === "dispatched") {
        result = await notifyCourierDispatched(payload, { force: true });
      } else if (emailType === "delivered") {
        result = await notifyOrderDelivered(payload, { force: true });
      } else if (emailType === "cancelled") {
        result = await notifyOrderCancelled(payload, body?.reason, { force: true });
      } else {
        const res = await notifyOrderConfirmed(payload, { force: true });
        result = res.customerEmail;
      }

      if (!result?.ok) {
        return Response.json(
          {
            success: false,
            provider: result?.provider || getActiveEmailProvider(),
            error:
              result?.error ||
              "Could not send email. Verify RESEND_API_KEY or SMTP credentials in server .env.",
          },
          { status: 400 }
        );
      }

      return Response.json({
        success: true,
        provider: result.provider,
        messageId: result.messageId,
        sentTo: payload.customerEmail,
      });
    }

    return Response.json({ error: "Unsupported intent. Use 'test' or 'resend'." }, { status: 400 });
  } catch (err: unknown) {
    if (err instanceof Response) return err;
    console.error("[api.admin.email] Error:", err);
    return Response.json(
      { error: (err as Error)?.message || "Email operation failed." },
      { status: 500 }
    );
  }
}
