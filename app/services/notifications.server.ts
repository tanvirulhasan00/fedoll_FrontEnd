/**
 * Server-only Transactional Notifications Service for SilkenDrift Bangladesh.
 * Supports:
 * 1. Transactional Email via Resend API (`RESEND_API_KEY`, `EMAIL_FROM`)
 * 2. Bangladesh SMS via BulkSMSBD / SSL Wireless HTTP API (`BD_SMS_API_URL`, `BD_SMS_API_KEY`, `BD_SMS_SENDER_ID`)
 * 3. Instant Admin Order Alert via Telegram Bot (`ADMIN_TELEGRAM_BOT_TOKEN`, `ADMIN_TELEGRAM_CHAT_ID`)
 *
 * All channels degrade gracefully (log-only) if credentials are not configured yet so checkout never blocks.
 */

export interface OrderNotificationPayload {
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  courierName?: string;
  trackingNumber?: string;
  district?: string;
}

function normalizeBdMsisdn(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("8801") && digits.length === 13) return digits;
  if (digits.startsWith("01") && digits.length === 11) return `88${digits}`;
  return digits;
}

export async function sendBangladeshSms(phone: string, message: string): Promise<boolean> {
  const apiUrl = process.env.BD_SMS_API_URL?.trim();
  const apiKey = process.env.BD_SMS_API_KEY?.trim();
  const senderId = process.env.BD_SMS_SENDER_ID?.trim() || "SilkenDrift";

  if (!apiUrl || !apiKey || !phone) {
    return false;
  }

  try {
    const number = normalizeBdMsisdn(phone);
    const url = new URL(apiUrl);
    url.searchParams.set("api_key", apiKey);
    url.searchParams.set("type", "text");
    url.searchParams.set("number", number);
    url.searchParams.set("senderid", senderId);
    url.searchParams.set("message", message);

    const res = await fetch(url.toString(), { method: "GET" });
    return res.ok;
  } catch (err) {
    console.warn("[Notifications] SMS dispatch error:", err);
    return false;
  }
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<boolean> {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim() || "SilkenDrift <orders@silkendrift.com>";

  if (!resendKey || !params.to || !params.to.includes("@")) {
    return false;
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        html: params.html,
      }),
    });
    return res.ok;
  } catch (err) {
    console.warn("[Notifications] Resend email dispatch error:", err);
    return false;
  }
}

export async function sendAdminTelegramAlert(text: string): Promise<boolean> {
  const botToken = process.env.ADMIN_TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.ADMIN_TELEGRAM_CHAT_ID?.trim();
  if (!botToken || !chatId) return false;

  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
      }),
    });
    return res.ok;
  } catch (err) {
    console.warn("[Notifications] Telegram admin alert error:", err);
    return false;
  }
}

export async function notifyOrderConfirmed(order: OrderNotificationPayload): Promise<void> {
  const smsText = `SilkenDrift: Order #${order.orderNumber} confirmed! Total: BDT ${order.totalAmount.toLocaleString()} (${order.paymentMethod.toUpperCase()} - ${order.paymentStatus.toUpperCase()}). Thank you for shopping with us.`;

  const emailHtml = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1c1917;">
      <h2 style="margin:0 0 8px;color:#ea580c;">SilkenDrift Order Confirmed</h2>
      <p style="margin:0 0 16px;font-size:14px;">Hi ${order.customerName}, thank you for shopping with SilkenDrift Bangladesh.</p>
      <div style="background:#fafaf9;border:1px solid #e7e5e4;border-radius:12px;padding:16px;font-size:13px;">
        <p style="margin:4px 0;"><strong>Order Number:</strong> ${order.orderNumber}</p>
        <p style="margin:4px 0;"><strong>Total Amount:</strong> ৳${order.totalAmount.toLocaleString()}</p>
        <p style="margin:4px 0;"><strong>Payment:</strong> ${order.paymentMethod.toUpperCase()} (${order.paymentStatus.toUpperCase()})</p>
        ${order.trackingNumber ? `<p style="margin:4px 0;"><strong>Tracking Code:</strong> ${order.trackingNumber}</p>` : ""}
      </div>
      <p style="margin:16px 0 0;font-size:12px;color:#78716c;">We will notify you by SMS as soon as your parcel is handed over to our courier partner.</p>
    </div>
  `;

  const adminMsg = `🛍️ <b>New SilkenDrift Order #${order.orderNumber}</b>\nCustomer: ${order.customerName} (${order.customerPhone})\nDistrict: ${order.district || "Dhaka"}\nAmount: ৳${order.totalAmount.toLocaleString()} (${order.paymentMethod.toUpperCase()} / ${order.paymentStatus.toUpperCase()})`;

  await Promise.allSettled([
    sendBangladeshSms(order.customerPhone, smsText),
    order.customerEmail
      ? sendTransactionalEmail({
          to: order.customerEmail,
          subject: `Order #${order.orderNumber} Confirmed — SilkenDrift`,
          html: emailHtml,
        })
      : Promise.resolve(false),
    sendAdminTelegramAlert(adminMsg),
  ]);
}

export async function notifyCourierDispatched(order: OrderNotificationPayload): Promise<void> {
  const smsText = `SilkenDrift: Order #${order.orderNumber} has been dispatched via ${order.courierName || "Courier"}. Tracking ID: ${order.trackingNumber || "Pending"}.`;
  await Promise.allSettled([
    sendBangladeshSms(order.customerPhone, smsText),
    order.customerEmail
      ? sendTransactionalEmail({
          to: order.customerEmail,
          subject: `Order #${order.orderNumber} Dispatched via ${order.courierName || "Courier"} — SilkenDrift`,
          html: `<p>Hi ${order.customerName},</p><p>Your SilkenDrift order <strong>#${order.orderNumber}</strong> has been handed over to <strong>${order.courierName || "our courier partner"}</strong>.</p><p>Tracking Code: <strong>${order.trackingNumber || "Updating"}</strong></p>`,
        })
      : Promise.resolve(false),
  ]);
}
