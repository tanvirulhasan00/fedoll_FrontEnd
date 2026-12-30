import type { ActionFunctionArgs } from "react-router";
import { FieldValue } from "firebase-admin/firestore";
import {
  getAdminDb,
  isAdminSdkConfigured,
  verifyRequestAuth,
  enforceRateLimit,
} from "~/services/firebaseAdmin.server";
import {
  bookSteadfastParcel,
  bookPathaoParcel,
  type SupportedCourier,
} from "~/services/courier.server";
import { notifyCourierDispatched } from "~/services/notifications.server";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405 });
  }

  try {
    enforceRateLimit(request, "courier-book", 30, 60_000);
    await verifyRequestAuth(request, { requireStaff: true });

    if (!isAdminSdkConfigured()) {
      return Response.json(
        { error: "Firebase Admin SDK is required for courier booking." },
        { status: 503 }
      );
    }

    const body = await request.json();
    const orderId = String(body?.orderId || "").trim();
    const courier: SupportedCourier =
      body?.courier === "pathao" ? "pathao" : "steadfast";

    if (!orderId) {
      return Response.json({ error: "orderId is required." }, { status: 400 });
    }

    const db = getAdminDb();
    const orderRef = db.collection("orders").doc(orderId);
    const snap = await orderRef.get();
    if (!snap.exists) {
      return Response.json({ error: "Order not found." }, { status: 404 });
    }

    const order = snap.data() || {};
    const addr = order.shippingAddress || {};
    const fullAddress = [addr.streetAddress, addr.city, addr.subDistrict, addr.district]
      .filter(Boolean)
      .filter((v, idx, arr) => arr.findIndex((x) => String(x).toLowerCase() === String(v).toLowerCase()) === idx)
      .join(", ");

    // Only collect COD amount if order is NOT already paid online via bKash
    const codAmount =
      order.paymentStatus === "paid" ? 0 : Math.max(0, Number(order.totalAmount || 0));

    const booking =
      courier === "pathao"
        ? await bookPathaoParcel({
            orderNumber: String(order.orderNumber || orderId),
            customerName: String(addr.fullName || order.customerName || "Customer"),
            customerPhone: String(addr.phoneNumber || order.customerPhone || ""),
            recipientAddress: fullAddress,
            cityId: body?.cityId ? Number(body.cityId) : undefined,
            zoneId: body?.zoneId ? Number(body.zoneId) : undefined,
            itemQuantity: Number(order.totalQuantity || 1),
            codAmount,
            note: order.notes || addr.notes,
          })
        : await bookSteadfastParcel({
            orderNumber: String(order.orderNumber || orderId),
            customerName: String(addr.fullName || order.customerName || "Customer"),
            customerPhone: String(addr.phoneNumber || order.customerPhone || ""),
            recipientAddress: fullAddress,
            codAmount,
            note: order.notes || addr.notes,
          });

    const nowFormatted = new Date().toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });

    const existingTimeline = Array.isArray(order.trackingTimeline)
      ? order.trackingTimeline
      : [];
    const updatedTimeline = existingTimeline.map((step: any) => {
      if (["placed", "confirmed", "processing"].includes(step.status)) {
        return { ...step, completed: true, isCurrent: false };
      }
      if (step.status === "shipped") {
        return {
          ...step,
          title: `Dispatched with ${booking.courierName}`,
          description: `Consignment #${booking.trackingCode} booked with ${booking.courierName}.`,
          timestamp: nowFormatted,
          completed: true,
          isCurrent: true,
        };
      }
      return { ...step, isCurrent: false };
    });

    await orderRef.update({
      courierName: booking.courierName,
      courierSlug: booking.courier,
      courierConsignmentId: booking.consignmentId,
      trackingNumber: booking.trackingCode,
      courierTrackingUrl: booking.trackingUrl,
      orderStatus: "shipped",
      trackingTimeline: updatedTimeline,
      updatedAt: FieldValue.serverTimestamp(),
    });

    // Notify shopper via SMS/Email non-blockingly
    notifyCourierDispatched({
      orderId,
      orderNumber: String(order.orderNumber || orderId),
      customerName: String(order.customerName || "Customer"),
      customerPhone: String(order.customerPhone || ""),
      customerEmail: String(order.customerEmail || ""),
      totalAmount: Number(order.totalAmount || 0),
      paymentMethod: String(order.paymentMethod || "cod"),
      paymentStatus: String(order.paymentStatus || "pending"),
      courierName: booking.courierName,
      trackingNumber: booking.trackingCode,
      courierTrackingUrl: booking.trackingUrl,
      siteUrl: new URL(request.url).origin,
    }).catch(() => {});

    return Response.json({
      success: true,
      booking,
    });
  } catch (err: unknown) {
    if (err instanceof Response) return err;
    const error = err as Error;
    console.error("[api.courier.book] Error:", error);
    return Response.json(
      { error: error?.message || "Could not book parcel with courier." },
      { status: 500 }
    );
  }
}
