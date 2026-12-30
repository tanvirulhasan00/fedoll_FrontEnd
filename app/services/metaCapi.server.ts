import crypto from "node:crypto";
import { normalizeBdPhone } from "./checkout.server";

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

export interface MetaCapiPurchaseInput {
  orderNumber: string;
  totalAmount: number;
  currency?: string;
  customerEmail?: string;
  customerPhone?: string;
  city?: string;
  clientIp?: string;
  userAgent?: string;
  sourceUrl?: string;
  items: { id: string; quantity: number; price: number }[];
}

/**
 * Sends a server-verified Purchase conversion event to Meta Conversions API (Graph API v21).
 * Shares `event_id = orderNumber` with browser `fbq("track", "Purchase", ..., { eventID })`
 * so Meta automatically deduplicates client + server events.
 * Safely no-ops when `META_CAPI_ACCESS_TOKEN` or Pixel ID is unset.
 */
export async function sendMetaCapiPurchase(
  input: MetaCapiPurchaseInput
): Promise<boolean> {
  const pixelId = (
    process.env.META_PIXEL_ID ||
    process.env.VITE_META_PIXEL_ID ||
    ""
  ).trim();
  const accessToken = (process.env.META_CAPI_ACCESS_TOKEN || "").trim();

  if (!pixelId || !accessToken) {
    return false;
  }

  const userData: Record<string, unknown> = {
    country: [sha256Hex("bd")],
  };

  if (input.customerEmail) {
    userData.em = [sha256Hex(input.customerEmail)];
  }
  if (input.customerPhone) {
    const bdPhone = normalizeBdPhone(input.customerPhone);
    const intlPhone = bdPhone.startsWith("01") ? `88${bdPhone}` : bdPhone;
    userData.ph = [sha256Hex(intlPhone)];
  }
  if (input.city) {
    userData.ct = [sha256Hex(input.city)];
  }
  if (input.clientIp) {
    userData.client_ip_address = input.clientIp;
  }
  if (input.userAgent) {
    userData.client_user_agent = input.userAgent;
  }

  const payload: Record<string, unknown> = {
    data: [
      {
        event_name: "Purchase",
        event_time: Math.floor(Date.now() / 1000),
        event_id: input.orderNumber,
        action_source: "website",
        event_source_url: input.sourceUrl || process.env.SITE_URL || "https://silkendrift.com/checkout",
        user_data: userData,
        custom_data: {
          currency: input.currency || "BDT",
          value: Number(input.totalAmount) || 0,
          content_type: "product",
          content_ids: input.items.map((i) => i.id),
          num_items: input.items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0),
          contents: input.items.map((i) => ({
            id: i.id,
            quantity: Number(i.quantity) || 1,
            item_price: Number(i.price) || 0,
          })),
        },
      },
    ],
  };

  const testCode = (process.env.META_CAPI_TEST_EVENT_CODE || "").trim();
  if (testCode) {
    payload.test_event_code = testCode;
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(accessToken)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.warn("[MetaCAPI] Event failed:", res.status, text.slice(0, 200));
      return false;
    }
    return true;
  } catch (err) {
    console.warn("[MetaCAPI] Network error:", err);
    return false;
  }
}
