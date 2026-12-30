import { isAdminSdkConfigured } from "~/services/firebaseAdmin.server";
import { getActiveEmailProvider } from "~/services/notifications.server";

export async function loader() {
  const bkashConfigured = Boolean(
    process.env.BKASH_APP_KEY &&
      process.env.BKASH_APP_SECRET &&
      process.env.BKASH_USERNAME &&
      process.env.BKASH_PASSWORD
  );
  const steadfastConfigured = Boolean(
    process.env.STEADFAST_API_KEY && process.env.STEADFAST_SECRET_KEY
  );
  const pathaoConfigured = Boolean(
    process.env.PATHAO_CLIENT_ID &&
      process.env.PATHAO_CLIENT_SECRET &&
      process.env.PATHAO_USERNAME &&
      process.env.PATHAO_PASSWORD &&
      process.env.PATHAO_STORE_ID
  );

  return Response.json(
    {
      status: "ok",
      service: "silkendrift-storefront",
      timestamp: new Date().toISOString(),
      integrations: {
        firebaseAdmin: isAdminSdkConfigured(),
        bkashEnvConfigured: bkashConfigured,
        steadfastConfigured,
        pathaoConfigured,
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        emailConfigured: getActiveEmailProvider() !== "none",
        emailProvider: getActiveEmailProvider(),
        smsConfigured: Boolean(process.env.BD_SMS_API_URL && process.env.BD_SMS_API_KEY),
        telegramConfigured: Boolean(
          process.env.ADMIN_TELEGRAM_BOT_TOKEN && process.env.ADMIN_TELEGRAM_CHAT_ID
        ),
      },
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
