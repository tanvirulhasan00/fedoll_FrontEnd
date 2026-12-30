import type { ActionFunctionArgs } from "react-router";
import { FieldValue } from "firebase-admin/firestore";
import { testBkashCredentials } from "~/services/bkashService";
import {
  getServerPaymentConfig,
  syncPublicPaymentFlags,
} from "~/services/bkashConfig.server";
import {
  getAdminDb,
  isAdminSdkConfigured,
  verifyRequestAuth,
  enforceRateLimit,
} from "~/services/firebaseAdmin.server";
import type { BkashSettings, PaymentGatewaySettings } from "~/firebase/paymentSettings";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed. Use POST." }, { status: 405 });
  }

  try {
    enforceRateLimit(request, "bkash-admin", 15, 60_000);
    await verifyRequestAuth(request, { requireAdmin: true });

    const body = await request.json();
    const intent = String(body?.intent || "test");

    // Admin Save Settings (writes strictly via Admin SDK to private `store_settings/payment` + syncs safe public flags)
    if (intent === "save") {
      const incoming = body?.settings as PaymentGatewaySettings | undefined;
      if (!incoming) {
        return Response.json({ error: "Missing settings payload." }, { status: 400 });
      }
      if (!isAdminSdkConfigured()) {
        return Response.json(
          { error: "Firebase Admin SDK is required to save private payment configuration." },
          { status: 503 }
        );
      }

      const existing = await getServerPaymentConfig();
      const merged = {
        bkash: {
          ...existing.bkash,
          ...incoming.bkash,
          // Keep existing stored secrets if admin left masked/empty inputs untouched
          appKey: incoming.bkash?.appKey?.trim() || existing.bkash.appKey,
          appSecret: incoming.bkash?.appSecret?.trim() || existing.bkash.appSecret,
          username: incoming.bkash?.username?.trim() || existing.bkash.username,
          password: incoming.bkash?.password?.trim() || existing.bkash.password,
        },
        cod: {
          enabled: incoming.cod?.enabled !== false,
          additionalFee: Math.max(0, Number(incoming.cod?.additionalFee || 0)),
        },
      };

      await getAdminDb()
        .collection("store_settings")
        .doc("payment")
        .set(
          {
            ...merged,
            updatedAt: new Date().toISOString(),
            firestoreUpdatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );

      await syncPublicPaymentFlags(merged);
      return Response.json({ success: true, message: "Payment settings saved securely server-side." });
    }

    // Test Connection (merges provided fields with server env/private config)
    const serverCfg = await getServerPaymentConfig();
    const provided = (body?.config || {}) as Partial<BkashSettings>;
    const testConfig: BkashSettings = {
      enabled: provided.enabled ?? serverCfg.bkash.enabled,
      isSandbox: provided.isSandbox ?? serverCfg.bkash.isSandbox,
      appKey: provided.appKey?.trim() || serverCfg.bkash.appKey,
      appSecret: provided.appSecret?.trim() || serverCfg.bkash.appSecret,
      username: provided.username?.trim() || serverCfg.bkash.username,
      password: provided.password?.trim() || serverCfg.bkash.password,
      merchantNumber: provided.merchantNumber?.trim() || serverCfg.bkash.merchantNumber,
    };

    if (!testConfig.appKey || !testConfig.appSecret || !testConfig.username || !testConfig.password) {
      return Response.json(
        {
          success: false,
          message:
            "Missing bKash credentials. Configure BKASH_APP_KEY, BKASH_APP_SECRET, BKASH_USERNAME, and BKASH_PASSWORD in server environment variables or enter them to test.",
        },
        { status: 400 }
      );
    }

    const result = await testBkashCredentials(testConfig);
    return Response.json(result);
  } catch (error: any) {
    if (error instanceof Response) return error;
    console.error("bKash admin API error:", error);
    return Response.json(
      {
        success: false,
        message: error?.message || "Internal server error while processing bKash request.",
      },
      { status: 500 }
    );
  }
}
