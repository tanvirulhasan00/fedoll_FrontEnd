import { getAdminDb, isAdminSdkConfigured } from "./firebaseAdmin.server";
import { normalizeBdPhone } from "./checkout.server";

export type SupportedCourier = "steadfast" | "pathao";

export interface CourierBookingResult {
  courier: SupportedCourier;
  courierName: string;
  consignmentId: string;
  trackingCode: string;
  trackingUrl: string;
  rawStatus: string;
}

export interface CourierRiskReport {
  phone: string;
  riskLevel: "low" | "medium" | "high" | "new";
  internalTotalOrders: number;
  internalDelivered: number;
  internalCancelled: number;
  successRatePercent: number | null;
  recommendation: string;
  externalCourierRatio?: {
    totalParcels: number;
    deliveredParcels: number;
    cancelledParcels: number;
    successRatio: number;
  };
}

// In-memory cache for Pathao OAuth access token
let pathaoTokenCache: { token: string; expiresAt: number } | null = null;

/**
 * Books a real parcel consignment via Steadfast Courier Packzy API v1.
 * Env required: STEADFAST_API_KEY, STEADFAST_SECRET_KEY
 */
export async function bookSteadfastParcel(order: {
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  recipientAddress: string;
  codAmount: number;
  note?: string;
}): Promise<CourierBookingResult> {
  const apiKey = (process.env.STEADFAST_API_KEY || "").trim();
  const secretKey = (process.env.STEADFAST_SECRET_KEY || "").trim();

  if (!apiKey || !secretKey) {
    throw new Error(
      "Steadfast Courier API keys are not configured. Set STEADFAST_API_KEY and STEADFAST_SECRET_KEY in server .env."
    );
  }

  const baseUrl = (
    process.env.STEADFAST_API_BASE_URL || "https://portal.packzy.com/api/v1"
  ).replace(/\/+$/, "");

  const res = await fetch(`${baseUrl}/create_order`, {
    method: "POST",
    headers: {
      "Api-Key": apiKey,
      "Secret-Key": secretKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      invoice: order.orderNumber,
      recipient_name: order.customerName,
      recipient_phone: normalizeBdPhone(order.customerPhone),
      recipient_address: order.recipientAddress,
      cod_amount: Math.max(0, Math.round(order.codAmount)),
      note: order.note || "SilkenDrift Apparel Parcel — Allow open-box inspection",
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data.status && data.status !== 200)) {
    throw new Error(
      data?.message || `Steadfast booking failed (HTTP ${res.status}). Check Steadfast API credentials.`
    );
  }

  const consignment = data.consignment || data;
  const trackingCode = String(consignment.tracking_code || consignment.consignment_id || "");
  const consignmentId = String(consignment.consignment_id || trackingCode);

  if (!trackingCode) {
    throw new Error("Steadfast API returned an unexpected response without a tracking code.");
  }

  return {
    courier: "steadfast",
    courierName: "Steadfast Courier",
    consignmentId,
    trackingCode,
    trackingUrl: `https://steadfast.com.bd/t/${encodeURIComponent(trackingCode)}`,
    rawStatus: String(consignment.status || "in_review"),
  };
}

/**
 * Fetches & caches Pathao Merchant Hermes API OAuth2 access token.
 */
async function getPathaoAccessToken(): Promise<{ token: string; baseUrl: string }> {
  const isSandbox = (process.env.PATHAO_SANDBOX || "false").toLowerCase() === "true";
  const baseUrl = (
    process.env.PATHAO_API_BASE_URL ||
    (isSandbox ? "https://courier-api-sandbox.pathao.com" : "https://api-hermes.pathao.com")
  ).replace(/\/+$/, "");

  if (pathaoTokenCache && pathaoTokenCache.expiresAt > Date.now() + 120_000) {
    return { token: pathaoTokenCache.token, baseUrl };
  }

  const clientId = (process.env.PATHAO_CLIENT_ID || "").trim();
  const clientSecret = (process.env.PATHAO_CLIENT_SECRET || "").trim();
  const username = (process.env.PATHAO_USERNAME || "").trim();
  const password = (process.env.PATHAO_PASSWORD || "").trim();

  if (!clientId || !clientSecret || !username || !password) {
    throw new Error(
      "Pathao Merchant API credentials are missing. Configure PATHAO_CLIENT_ID, PATHAO_CLIENT_SECRET, PATHAO_USERNAME, PATHAO_PASSWORD, and PATHAO_STORE_ID in server .env."
    );
  }

  const res = await fetch(`${baseUrl}/aladdin/api/v1/issue-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      username,
      password,
      grant_type: "password",
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.access_token) {
    throw new Error(
      data?.message || `Pathao authentication failed (HTTP ${res.status}).`
    );
  }

  const expiresMs = (Number(data.expires_in) || 3600) * 1000;
  pathaoTokenCache = {
    token: String(data.access_token),
    expiresAt: Date.now() + expiresMs,
  };

  return { token: pathaoTokenCache.token, baseUrl };
}

/**
 * Books a real parcel consignment via Pathao Merchant Hermes API v1.
 */
export async function bookPathaoParcel(order: {
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  recipientAddress: string;
  cityId?: number;
  zoneId?: number;
  itemQuantity: number;
  codAmount: number;
  note?: string;
}): Promise<CourierBookingResult> {
  const storeId = Number(process.env.PATHAO_STORE_ID || 0);
  if (!storeId) {
    throw new Error("PATHAO_STORE_ID is not configured in server .env.");
  }

  const { token, baseUrl } = await getPathaoAccessToken();

  const res = await fetch(`${baseUrl}/aladdin/api/v1/orders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      store_id: storeId,
      merchant_order_id: order.orderNumber,
      recipient_name: order.customerName,
      recipient_phone: normalizeBdPhone(order.customerPhone),
      recipient_address: order.recipientAddress,
      recipient_city: order.cityId || 1, // 1 = Dhaka default when cityId not explicitly mapped
      recipient_zone: order.zoneId || 1,
      delivery_type: 48, // Standard 48h delivery
      item_type: 2, // Parcel
      special_instruction: order.note || "SilkenDrift Apparel Parcel",
      item_quantity: Math.max(1, order.itemQuantity || 1),
      item_weight: 0.5,
      amount_to_collect: Math.max(0, Math.round(order.codAmount)),
      item_description: `SilkenDrift Order #${order.orderNumber}`,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.data?.consignment_id) {
    throw new Error(
      data?.message || `Pathao booking failed (HTTP ${res.status}). Verify city/zone IDs and Pathao credentials.`
    );
  }

  const consignmentId = String(data.data.consignment_id);
  return {
    courier: "pathao",
    courierName: "Pathao Express",
    consignmentId,
    trackingCode: consignmentId,
    trackingUrl: `https://merchant.pathao.com/tracking?consignment_id=${encodeURIComponent(consignmentId)}`,
    rawStatus: String(data.data.order_status || "Pending"),
  };
}

/**
 * Evaluates Bangladesh COD delivery risk for a customer phone number using:
 * 1. SilkenDrift internal order history in Firestore (delivered vs cancelled/returned).
 * 2. Optional external BD courier fraud-check API (`BD_COURIER_FRAUD_API_URL` + `BD_COURIER_FRAUD_API_KEY`).
 */
export async function evaluateCustomerCourierRisk(rawPhone: string): Promise<CourierRiskReport> {
  const phone = normalizeBdPhone(rawPhone);
  let internalTotalOrders = 0;
  let internalDelivered = 0;
  let internalCancelled = 0;

  if (isAdminSdkConfigured() && phone) {
    const snap = await getAdminDb()
      .collection("orders")
      .where("customerPhone", "==", phone)
      .get();

    internalTotalOrders = snap.size;
    snap.forEach((docSnap) => {
      const st = String(docSnap.data()?.orderStatus || "");
      if (st === "delivered") internalDelivered++;
      if (st === "cancelled") internalCancelled++;
    });
  }

  // Optional external BD courier parcel ratio check (e.g. Steadfast/BDCourier aggregator)
  let externalCourierRatio: CourierRiskReport["externalCourierRatio"] | undefined;
  const fraudUrl = process.env.BD_COURIER_FRAUD_API_URL?.trim();
  const fraudKey = process.env.BD_COURIER_FRAUD_API_KEY?.trim();

  if (fraudUrl && fraudKey && phone) {
    try {
      const res = await fetch(fraudUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${fraudKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ phone }),
      });
      if (res.ok) {
        const json = await res.json();
        const summary = json?.courierData?.summary || json?.summary || json;
        if (typeof summary?.total_parcel === "number") {
          externalCourierRatio = {
            totalParcels: summary.total_parcel,
            deliveredParcels: Number(summary.success_parcel || 0),
            cancelledParcels: Number(summary.cancelled_parcel || 0),
            successRatio: Number(summary.success_ratio || 0),
          };
        }
      }
    } catch (err) {
      console.warn("[CourierRisk] External check failed:", err);
    }
  }

  const completedCount = internalDelivered + internalCancelled;
  const internalRate =
    completedCount > 0 ? Math.round((internalDelivered / completedCount) * 100) : null;
  const effectiveRate =
    externalCourierRatio && externalCourierRatio.totalParcels > 0
      ? externalCourierRatio.successRatio
      : internalRate;

  let riskLevel: CourierRiskReport["riskLevel"] = "new";
  let recommendation = "New customer — confirm address by quick phone call before COD dispatch.";

  if (effectiveRate !== null) {
    if (effectiveRate >= 80) {
      riskLevel = "low";
      recommendation = "Reliable delivery history — safe for standard COD dispatch.";
    } else if (effectiveRate >= 55) {
      riskLevel = "medium";
      recommendation = "Moderate return/cancel rate — verify order by call before packing.";
    } else {
      riskLevel = "high";
      recommendation = "High COD return risk — request delivery charge advance via bKash first.";
    }
  }

  return {
    phone,
    riskLevel,
    internalTotalOrders,
    internalDelivered,
    internalCancelled,
    successRatePercent: effectiveRate,
    recommendation,
    externalCourierRatio,
  };
}
