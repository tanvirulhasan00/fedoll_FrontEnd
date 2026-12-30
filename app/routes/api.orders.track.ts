import type { ActionFunctionArgs } from "react-router";
import {
  enforceDistributedRateLimit,
  getAdminDb,
  isAdminSdkConfigured,
} from "~/services/firebaseAdmin.server";
import { normalizeBdPhone } from "~/services/checkout.server";
import {
  phonesMatch,
  sanitizeOrderForCustomerView,
} from "~/services/orderAccess.server";

/**
 * POST /api/orders/track
 * Public Guest + Customer Order Tracking Endpoint.
 * Requires BOTH:
 *   1) Order Number (e.g. SD-2026-0001) or Courier Tracking Code
 *   2) Matching 11-digit Bangladesh Phone Number used at checkout
 *
 * Strictly rate-limited to prevent enumeration; never exposes other shoppers' PII.
 */
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    await enforceDistributedRateLimit(request, "order-track", 15, 5 * 60_000);

    const body = await request.json();
    const rawCode = String(body?.orderCode || body?.orderNumber || "").trim();
    const rawPhone = String(body?.phone || "").trim();

    if (!rawCode) {
      return Response.json(
        { error: "Please enter your Order Number (e.g. SD-2026-0001) or Tracking ID." },
        { status: 400 }
      );
    }

    const normalizedPhone = normalizeBdPhone(rawPhone);
    if (!/^01[3-9]\d{8}$/.test(normalizedPhone)) {
      return Response.json(
        { error: "Please enter the 11-digit Bangladesh phone number used on the order (e.g. 017XXXXXXXX)." },
        { status: 400 }
      );
    }

    if (!isAdminSdkConfigured()) {
      return Response.json(
        {
          error:
            "Guest tracking server is not configured yet (Firebase Admin credentials missing). Please sign in or contact support.",
        },
        { status: 503 }
      );
    }

    const db = getAdminDb();
    const upperCode = rawCode.replace(/^#/, "").toUpperCase();

    // Try exact orderNumber, trackingNumber, courierTrackingId, or document ID
    let matchedDoc: { id: string; data: Record<string, any> } | null = null;

    const queries = [
      db.collection("orders").where("orderNumber", "==", upperCode).limit(1).get(),
      db.collection("orders").where("trackingNumber", "==", upperCode).limit(1).get(),
      db.collection("orders").where("courierTrackingId", "==", rawCode).limit(1).get(),
    ];

    const results = await Promise.all(queries);
    for (const snap of results) {
      if (!snap.empty) {
        matchedDoc = { id: snap.docs[0].id, data: snap.docs[0].data() || {} };
        break;
      }
    }

    if (!matchedDoc) {
      const directSnap = await db.collection("orders").doc(rawCode).get();
      if (directSnap.exists) {
        matchedDoc = { id: directSnap.id, data: directSnap.data() || {} };
      }
    }

    if (!matchedDoc || !phonesMatch(matchedDoc.data.customerPhone, normalizedPhone)) {
      return Response.json(
        {
          error:
            "No order found matching that Order Number and Phone Number combination. Please verify both and try again.",
        },
        { status: 404 }
      );
    }

    return Response.json({
      success: true,
      order: sanitizeOrderForCustomerView(matchedDoc.id, matchedDoc.data),
    });
  } catch (err: unknown) {
    if (err instanceof Response) return err;
    console.error("[api.orders.track] Error:", err);
    return Response.json(
      { error: "Unable to look up order status right now. Please try again." },
      { status: 500 }
    );
  }
}
