import type { LoaderFunctionArgs } from "react-router";
import {
  enforceDistributedRateLimit,
  getAdminDb,
  isAdminSdkConfigured,
} from "~/services/firebaseAdmin.server";
import {
  sanitizeOrderForCustomerView,
  verifyOrderReceiptToken,
} from "~/services/orderAccess.server";

/**
 * GET /api/orders/receipt?orderId=...&rt=...
 * Allows guest shoppers redirected back from bKash (or directly after COD)
 * to fetch their sanitized order confirmation receipt using a short-lived HMAC token.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  try {
    await enforceDistributedRateLimit(request, "order-receipt", 30, 5 * 60_000);

    const url = new URL(request.url);
    const orderId = (url.searchParams.get("orderId") || "").trim();
    const token = (url.searchParams.get("rt") || "").trim();

    if (!orderId || !token || !verifyOrderReceiptToken(orderId, token)) {
      return Response.json(
        { error: "Invalid or expired receipt link. Use Track Order with your Order # and phone number." },
        { status: 403 }
      );
    }

    if (!isAdminSdkConfigured()) {
      return Response.json(
        { error: "Server order lookup unavailable." },
        { status: 503 }
      );
    }

    const snap = await getAdminDb().collection("orders").doc(orderId).get();
    if (!snap.exists) {
      return Response.json({ error: "Order not found." }, { status: 404 });
    }

    return Response.json(
      {
        success: true,
        order: sanitizeOrderForCustomerView(snap.id, snap.data() || {}),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    if (err instanceof Response) return err;
    console.error("[api.orders.receipt] Error:", err);
    return Response.json({ error: "Failed to load receipt." }, { status: 500 });
  }
}
