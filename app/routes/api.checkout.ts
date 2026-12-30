import type { ActionFunctionArgs } from "react-router";
import { executeServerCheckout } from "~/services/checkout.server";
import {
  verifyRequestAuth,
  enforceDistributedRateLimit,
  isAdminSdkConfigured,
} from "~/services/firebaseAdmin.server";
import { createOrderReceiptToken } from "~/services/orderAccess.server";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed. Use POST." }, { status: 405 });
  }

  try {
    await enforceDistributedRateLimit(request, "checkout", 12, 300_000);

    // Optional auth: if customer is logged in, verify their token; otherwise allow Guest Checkout
    let verifiedUid: string | undefined;
    let verifiedEmail: string | undefined;
    if (isAdminSdkConfigured()) {
      try {
        const caller = await verifyRequestAuth(request, { required: false });
        if (caller) {
          verifiedUid = caller.uid;
          verifiedEmail = caller.email;
        }
      } catch {
        // Invalid token shouldn't silently impersonate; reject expired tokens cleanly
        return Response.json(
          { error: "Your sign-in session expired. Please sign in again or continue as guest." },
          { status: 401 }
        );
      }
    }

    const body = await request.json();
    const origin = new URL(request.url).origin;

    const result = await executeServerCheckout({
      userId: verifiedUid,
      isGuest: !verifiedUid,
      customerName: body?.customerName,
      customerPhone: body?.customerPhone,
      customerEmail: verifiedEmail || body?.customerEmail || "",
      streetAddress: body?.streetAddress,
      city: body?.city,
      subDistrict: body?.subDistrict,
      district: body?.district,
      postalCode: body?.postalCode,
      notes: body?.notes,
      paymentMethod: body?.paymentMethod === "bkash" ? "bkash" : "cod",
      couponCode: body?.couponCode,
      items: Array.isArray(body?.items) ? body.items : [],
      origin,
    });

    return Response.json({
      success: true,
      order: result.order,
      receiptToken: createOrderReceiptToken(result.order.id),
      bkashURL: result.bkashURL,
      bkashPaymentID: result.bkashPaymentID,
    });
  } catch (err: unknown) {
    if (err instanceof Response) return err;
    const error = err as Error;
    console.error("[api.checkout] Error:", error);
    return Response.json(
      { error: error?.message || "Checkout failed. Please try again." },
      { status: 400 }
    );
  }
}
