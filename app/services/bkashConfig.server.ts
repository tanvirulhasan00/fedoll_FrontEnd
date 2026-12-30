import type { BkashSettings } from "~/firebase/paymentSettings";
import { getAdminDb, isAdminSdkConfigured } from "./firebaseAdmin.server";

export interface ServerPaymentConfig {
  bkash: BkashSettings;
  cod: {
    enabled: boolean;
    additionalFee: number;
  };
}

/**
 * Resolves live bKash & COD configuration strictly on the server.
 * Priority:
 * 1. Server environment variables (BKASH_APP_KEY, BKASH_APP_SECRET, BKASH_USERNAME, BKASH_PASSWORD)
 * 2. Private server-only Firestore doc `store_settings/payment` via Admin SDK (blocked from clients by firestore.rules)
 *
 * SECURITY: Never expose appSecret or password to client browsers.
 */
export async function getServerPaymentConfig(): Promise<ServerPaymentConfig> {
  const envEnabled = process.env.BKASH_ENABLED;
  const envSandbox = process.env.BKASH_SANDBOX;

  let bkash: BkashSettings = {
    enabled: envEnabled ? envEnabled.toLowerCase() === "true" : true,
    isSandbox: envSandbox ? envSandbox.toLowerCase() !== "false" : true,
    appKey: (process.env.BKASH_APP_KEY || "").trim(),
    appSecret: (process.env.BKASH_APP_SECRET || "").trim(),
    username: (process.env.BKASH_USERNAME || "").trim(),
    password: (process.env.BKASH_PASSWORD || "").trim(),
    merchantNumber: (process.env.BKASH_MERCHANT_NUMBER || "").trim(),
  };

  let cod = {
    enabled: process.env.COD_ENABLED ? process.env.COD_ENABLED.toLowerCase() !== "false" : true,
    additionalFee: Number(process.env.COD_ADDITIONAL_FEE || 0) || 0,
  };

  // Merge non-empty overrides from private Firestore doc when Admin SDK is available
  if (isAdminSdkConfigured()) {
    try {
      const snap = await getAdminDb().collection("store_settings").doc("payment").get();
      if (snap.exists) {
        const data = snap.data() || {};
        const dbBkash = data.bkash || {};
        const dbCod = data.cod || {};
        bkash = {
          enabled: typeof dbBkash.enabled === "boolean" ? dbBkash.enabled : bkash.enabled,
          isSandbox: typeof dbBkash.isSandbox === "boolean" ? dbBkash.isSandbox : bkash.isSandbox,
          appKey: bkash.appKey || String(dbBkash.appKey || "").trim(),
          appSecret: bkash.appSecret || String(dbBkash.appSecret || "").trim(),
          username: bkash.username || String(dbBkash.username || "").trim(),
          password: bkash.password || String(dbBkash.password || "").trim(),
          merchantNumber: bkash.merchantNumber || String(dbBkash.merchantNumber || "").trim(),
        };
        cod = {
          enabled: typeof dbCod.enabled === "boolean" ? dbCod.enabled : cod.enabled,
          additionalFee:
            typeof dbCod.additionalFee === "number" ? dbCod.additionalFee : cod.additionalFee,
        };
      }
    } catch (err) {
      console.warn("[bkashConfig.server] Could not read store_settings/payment:", err);
    }
  }

  return { bkash, cod };
}

/**
 * Syncs ONLY safe non-secret public flags to `store_settings/payment_public`
 * so the checkout UI knows whether to show bKash / COD without ever seeing secrets.
 */
export async function syncPublicPaymentFlags(config: ServerPaymentConfig): Promise<void> {
  if (!isAdminSdkConfigured()) return;
  await getAdminDb()
    .collection("store_settings")
    .doc("payment_public")
    .set(
      {
        bkashEnabled: Boolean(config.bkash.enabled && config.bkash.appKey && config.bkash.appSecret),
        bkashIsSandbox: Boolean(config.bkash.isSandbox),
        bkashMerchantNumber: config.bkash.merchantNumber || "",
        codEnabled: Boolean(config.cod.enabled),
        codAdditionalFee: Number(config.cod.additionalFee || 0),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
}
