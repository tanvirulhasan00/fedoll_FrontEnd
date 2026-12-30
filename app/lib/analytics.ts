/**
 * Lightweight Analytics & Conversion Tracking Helpers (GA4 + Meta Pixel)
 *
 * Safely no-ops on SSR or when `VITE_GA4_MEASUREMENT_ID` / `VITE_META_PIXEL_ID`
 * are not configured.
 */

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    fbq?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

export interface AnalyticsProductItem {
  id: string;
  name: string;
  price: number;
  quantity?: number;
  category?: string;
  variant?: string;
}

const CURRENCY = "BDT";

export const trackViewItem = (item: AnalyticsProductItem) => {
  if (typeof window === "undefined") return;
  try {
    window.gtag?.("event", "view_item", {
      currency: CURRENCY,
      value: item.price,
      items: [
        {
          item_id: item.id,
          item_name: item.name,
          item_category: item.category,
          price: item.price,
          quantity: 1,
        },
      ],
    });
    window.fbq?.("track", "ViewContent", {
      content_ids: [item.id],
      content_name: item.name,
      content_type: "product",
      value: item.price,
      currency: CURRENCY,
    });
  } catch {
    // non-fatal
  }
};

export const trackAddToCart = (item: AnalyticsProductItem) => {
  if (typeof window === "undefined") return;
  const qty = item.quantity || 1;
  const value = item.price * qty;
  try {
    window.gtag?.("event", "add_to_cart", {
      currency: CURRENCY,
      value,
      items: [
        {
          item_id: item.id,
          item_name: item.name,
          item_category: item.category,
          item_variant: item.variant,
          price: item.price,
          quantity: qty,
        },
      ],
    });
    window.fbq?.("track", "AddToCart", {
      content_ids: [item.id],
      content_name: item.name,
      content_type: "product",
      value,
      currency: CURRENCY,
    });
  } catch {
    // non-fatal
  }
};

export const trackBeginCheckout = (
  items: AnalyticsProductItem[],
  value: number,
  coupon?: string
) => {
  if (typeof window === "undefined") return;
  try {
    window.gtag?.("event", "begin_checkout", {
      currency: CURRENCY,
      value,
      coupon: coupon || undefined,
      items: items.map((i) => ({
        item_id: i.id,
        item_name: i.name,
        item_variant: i.variant,
        price: i.price,
        quantity: i.quantity || 1,
      })),
    });
    window.fbq?.("track", "InitiateCheckout", {
      content_ids: items.map((i) => i.id),
      num_items: items.reduce((sum, i) => sum + (i.quantity || 1), 0),
      value,
      currency: CURRENCY,
    });
  } catch {
    // non-fatal
  }
};

export const trackPurchase = (params: {
  orderId: string;
  value: number;
  shipping?: number;
  coupon?: string;
  items: AnalyticsProductItem[];
}) => {
  if (typeof window === "undefined") return;
  try {
    window.gtag?.("event", "purchase", {
      transaction_id: params.orderId,
      currency: CURRENCY,
      value: params.value,
      shipping: params.shipping || 0,
      coupon: params.coupon || undefined,
      items: params.items.map((i) => ({
        item_id: i.id,
        item_name: i.name,
        item_variant: i.variant,
        price: i.price,
        quantity: i.quantity || 1,
      })),
    });
    window.fbq?.(
      "track",
      "Purchase",
      {
        content_ids: params.items.map((i) => i.id),
        content_type: "product",
        num_items: params.items.reduce((sum, i) => sum + (i.quantity || 1), 0),
        value: params.value,
        currency: CURRENCY,
      },
      { eventID: params.orderId }
    );
  } catch {
    // non-fatal
  }
};
