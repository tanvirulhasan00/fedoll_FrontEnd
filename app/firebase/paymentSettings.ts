import { doc, getDoc, type DocumentData } from "firebase/firestore";
import { db } from "./firebase.config";
import { getAuthHeaders } from "~/lib/authHeaders";

export interface BkashSettings {
  enabled: boolean;
  isSandbox: boolean;
  appKey: string;
  appSecret: string;
  username: string;
  password: string;
  merchantNumber: string;
  lastTestedAt?: string;
  lastTestStatus?: "success" | "error";
  lastTestMessage?: string;
}

export interface CodSettings {
  enabled: boolean;
  additionalFee: number;
}

export interface PaymentGatewaySettings {
  bkash: BkashSettings;
  cod: CodSettings;
  updatedAt?: string;
}

export interface PublicPaymentOptions {
  bkashEnabled: boolean;
  bkashIsSandbox: boolean;
  bkashMerchantNumber: string;
  codEnabled: boolean;
  codAdditionalFee: number;
}

/**
 * SECURITY: No real or sandbox secrets are ever hardcoded in client-bundled files.
 * Live/Sandbox bKash credentials live strictly in server environment variables
 * (BKASH_APP_KEY, BKASH_APP_SECRET, BKASH_USERNAME, BKASH_PASSWORD) or the
 * server-only Firestore doc `store_settings/payment`.
 */
export const defaultBkashSandboxCredentials: BkashSettings = {
  enabled: true,
  isSandbox: true,
  appKey: "",
  appSecret: "",
  username: "",
  password: "",
  merchantNumber: "",
  lastTestedAt: undefined,
  lastTestStatus: undefined,
  lastTestMessage: undefined,
};

export const defaultPaymentSettings: PaymentGatewaySettings = {
  bkash: defaultBkashSandboxCredentials,
  cod: {
    enabled: true,
    additionalFee: 0,
  },
};

let memoryCachedPublic: PublicPaymentOptions | null = null;

/**
 * Fetches ONLY non-secret public payment flags (`store_settings/payment_public`)
 * safe for storefront checkout browsers.
 */
export const fetchPublicPaymentOptions = async (): Promise<PublicPaymentOptions> => {
  if (memoryCachedPublic) return memoryCachedPublic;

  try {
    const snap = await getDoc(doc(db, "store_settings", "payment_public"));
    if (snap.exists()) {
      const d = snap.data() as DocumentData;
      memoryCachedPublic = {
        bkashEnabled: d.bkashEnabled !== false,
        bkashIsSandbox: d.bkashIsSandbox !== false,
        bkashMerchantNumber: String(d.bkashMerchantNumber || ""),
        codEnabled: d.codEnabled !== false,
        codAdditionalFee: Number(d.codAdditionalFee || 0),
      };
      return memoryCachedPublic;
    }
  } catch (err) {
    console.warn("Could not read public payment flags, using defaults:", err);
  }

  return {
    bkashEnabled: true,
    bkashIsSandbox: true,
    bkashMerchantNumber: "",
    codEnabled: true,
    codAdditionalFee: 0,
  };
};

/**
 * Backward-compatible wrapper returning safe non-secret settings for client UI.
 * Never exposes `appSecret` or `password` to browser memory or localStorage.
 */
export const fetchPaymentSettings = async (): Promise<PaymentGatewaySettings> => {
  const pub = await fetchPublicPaymentOptions();
  return {
    bkash: {
      ...defaultBkashSandboxCredentials,
      enabled: pub.bkashEnabled,
      isSandbox: pub.bkashIsSandbox,
      merchantNumber: pub.bkashMerchantNumber,
    },
    cod: {
      enabled: pub.codEnabled,
      additionalFee: pub.codAdditionalFee,
    },
  };
};

/**
 * Admin: Persists payment settings strictly through the authenticated server API
 * (`/api/bkash/test-connection` with `intent: "save"`), which stores private credentials
 * server-side via Firebase Admin and updates public flags safely.
 */
export const savePaymentSettings = async (
  settings: PaymentGatewaySettings
): Promise<void> => {
  const headers = await getAuthHeaders();
  const res = await fetch("/api/bkash/test-connection", {
    method: "POST",
    headers,
    body: JSON.stringify({
      intent: "save",
      settings,
    }),
  });
  const data = await res.json();
  if (!res.ok || data?.error || data?.success === false) {
    throw new Error(data?.error || data?.message || "Could not save payment settings.");
  }
  memoryCachedPublic = {
    bkashEnabled: settings.bkash.enabled,
    bkashIsSandbox: settings.bkash.isSandbox,
    bkashMerchantNumber: settings.bkash.merchantNumber || "",
    codEnabled: settings.cod.enabled,
    codAdditionalFee: Number(settings.cod.additionalFee || 0),
  };
};
