import type { ActionFunctionArgs } from "react-router";
import {
  getAdminDb,
  isAdminSdkConfigured,
  enforceRateLimit,
} from "~/services/firebaseAdmin.server";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405 });
  }

  try {
    enforceRateLimit(request, "coupon-validate", 20, 60_000);
    const body = await request.json();
    const code = String(body?.code || "").trim().toUpperCase();
    const subtotal = Number(body?.subtotal || 0);

    if (!code) {
      return Response.json({ error: "Please enter a promo code." }, { status: 400 });
    }

    if (!isAdminSdkConfigured()) {
      return Response.json(
        { error: "Server coupon verification requires Firebase Admin credentials." },
        { status: 503 }
      );
    }

    const snap = await getAdminDb()
      .collection("coupons")
      .where("code", "==", code)
      .limit(1)
      .get();

    if (snap.empty) {
      return Response.json({ error: `Promo code "${code}" is invalid.` }, { status: 404 });
    }

    const docSnap = snap.docs[0];
    const c = docSnap.data();

    if (!c.active) {
      return Response.json({ error: `Promo code "${code}" is no longer active.` }, { status: 400 });
    }
    if (c.expiresAt && new Date(c.expiresAt).getTime() < Date.now() - 86_400_000) {
      return Response.json({ error: `Promo code "${code}" has expired.` }, { status: 400 });
    }
    if (typeof c.maxUses === "number" && c.maxUses > 0 && (c.usedCount || 0) >= c.maxUses) {
      return Response.json(
        { error: `Promo code "${code}" has reached its redemption limit.` },
        { status: 400 }
      );
    }
    if (c.minSpend && subtotal < Number(c.minSpend)) {
      return Response.json(
        {
          error: `Promo code "${code}" requires a minimum spend of ৳${Number(c.minSpend).toLocaleString()}.`,
        },
        { status: 400 }
      );
    }

    return Response.json({
      success: true,
      coupon: {
        id: docSnap.id,
        code: c.code,
        discountType: c.discountType || "percentage",
        discountPercent: Number(c.discountPercent || 0),
        discountAmount: Number(c.discountAmount || 0),
        minSpend: Number(c.minSpend || 0),
        description: String(c.description || ""),
        active: true,
        usedCount: Number(c.usedCount || 0),
        expiresAt: String(c.expiresAt || ""),
      },
    });
  } catch (err: unknown) {
    if (err instanceof Response) return err;
    console.error("[api.coupons.validate] Error:", err);
    return Response.json({ error: "Could not validate promo code." }, { status: 500 });
  }
}
