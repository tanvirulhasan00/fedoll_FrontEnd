import crypto from "node:crypto";
import type { Order } from "~/firebase/orders";
import { normalizeBdPhone } from "./checkout.server";

function getReceiptSecret(): string {
  return (
    process.env.ORDER_RECEIPT_SECRET ||
    process.env.COURIER_WEBHOOK_SECRET ||
    process.env.BKASH_APP_SECRET ||
    process.env.FIREBASE_PRIVATE_KEY ||
    "silkendrift-local-dev-receipt-secret"
  );
}

/**
 * Generates an HMAC-SHA256 signed receipt token valid for `ttlMs` (default 24h)
 * so guest shoppers can view their order confirmation immediately after COD or bKash redirect
 * without opening Firestore `orders` collection to public reads.
 */
export function createOrderReceiptToken(
  orderId: string,
  ttlMs = 24 * 60 * 60 * 1000
): string {
  const exp = Date.now() + ttlMs;
  const payload = `${orderId}.${exp}`;
  const sig = crypto
    .createHmac("sha256", getReceiptSecret())
    .update(payload)
    .digest("base64url");
  return `${exp}.${sig}`;
}

export function verifyOrderReceiptToken(orderId: string, token: string): boolean {
  if (!orderId || !token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [expStr, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;

  const expected = crypto
    .createHmac("sha256", getReceiptSecret())
    .update(`${orderId}.${exp}`)
    .digest("base64url");

  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function phonesMatch(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  const na = normalizeBdPhone(a);
  const nb = normalizeBdPhone(b);
  return Boolean(na && nb && na === nb);
}

/**
 * Returns a clean Order payload safe for customer / verified-guest viewing.
 * Strips internal server-only fields while preserving full tracking, courier, and receipt info.
 */
export function sanitizeOrderForCustomerView(
  id: string,
  raw: Record<string, any>
): Order {
  const addr = raw.shippingAddress || {};
  const order: Order = {
    id,
    orderNumber: String(raw.orderNumber || id),
    userId: raw.isGuest ? "guest" : String(raw.userId || "guest"),
    customerName: String(raw.customerName || addr.fullName || "Customer"),
    customerEmail: String(raw.customerEmail || ""),
    customerPhone: String(raw.customerPhone || addr.phoneNumber || ""),
    shippingAddress: {
      fullName: String(addr.fullName || raw.customerName || "Customer"),
      phoneNumber: String(addr.phoneNumber || raw.customerPhone || ""),
      streetAddress: String(addr.streetAddress || addr.street || ""),
      city: String(addr.city || ""),
      subDistrict: addr.subDistrict ? String(addr.subDistrict) : undefined,
      district: String(addr.district || ""),
      postalCode: addr.postalCode || undefined,
      notes: addr.notes || raw.notes || undefined,
    },
    items: Array.isArray(raw.items) ? raw.items : [],
    totalQuantity: Number(raw.totalQuantity || 0),
    subtotal: Number(raw.subtotal || 0),
    discount: Number(raw.discount || 0),
    shippingFee: Number(raw.shippingFee || 0),
    totalAmount: Number(raw.totalAmount || 0),
    paymentMethod: raw.paymentMethod || "cod",
    paymentStatus: raw.paymentStatus || "pending",
    orderStatus: raw.orderStatus || "placed",
    courierName: String(raw.courierName || "Pending Assignment"),
    trackingNumber: String(raw.trackingNumber || ""),
    courierTrackingUrl: raw.courierTrackingUrl || raw.trackingUrl || undefined,
    estimatedDeliveryDate: String(
      raw.estimatedDeliveryDate || raw.estimatedDelivery || "2–4 Business Days"
    ),
    trackingTimeline: Array.isArray(raw.trackingTimeline) ? raw.trackingTimeline : [],
    notes: raw.notes || undefined,
    cancellationRequest: raw.cancellationRequest || undefined,
    paymentDetails: raw.paymentDetails
      ? {
          gateway: raw.paymentDetails.gateway || "bkash",
          paymentId: raw.paymentDetails.paymentId || "",
          trxID: raw.paymentDetails.trxID || "",
          transactionStatus: raw.paymentDetails.transactionStatus || "Completed",
          amount: Number(raw.paymentDetails.amount || raw.totalAmount || 0),
          currency: raw.paymentDetails.currency || "BDT",
          customerMsisdn: raw.paymentDetails.customerMsisdn || "",
          paymentExecuteTime: raw.paymentDetails.paymentExecuteTime || "",
          merchantInvoiceNumber: raw.paymentDetails.merchantInvoiceNumber || "",
          isSandbox: Boolean(raw.paymentDetails.isSandbox),
        }
      : undefined,
    createdAt:
      typeof raw.createdAt === "string"
        ? raw.createdAt
        : raw.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
  };

  return order;
}
