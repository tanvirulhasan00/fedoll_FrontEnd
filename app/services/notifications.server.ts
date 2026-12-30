/**
 * Server-only Transactional Notifications Engine for SilkenDrift Bangladesh.
 *
 * Email Transports (auto-selected in priority order):
 * 1. Resend HTTP API (`RESEND_API_KEY`, `EMAIL_FROM`) — recommended for production custom domains.
 * 2. SMTP via Nodemailer (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`) — works immediately with
 *    Gmail App Passwords (`smtp.gmail.com:465`), Zoho Mail, Brevo SMTP, or cPanel webmail.
 *
 * Additional Channels:
 * 3. Bangladesh SMS (`BD_SMS_API_URL`, `BD_SMS_API_KEY`, `BD_SMS_SENDER_ID`)
 * 4. Instant Admin Order Alert via Telegram Bot (`ADMIN_TELEGRAM_BOT_TOKEN`, `ADMIN_TELEGRAM_CHAT_ID`)
 *    + Admin New-Order Email (`ADMIN_ORDER_EMAIL`)
 *
 * Reliability:
 * - Every email send is audited in Firestore `email_logs` (when Firebase Admin SDK is active).
 * - Order document tracks `emailNotificationsSent.{confirmedAt|dispatchedAt|deliveredAt|cancelledAt}`
 *   to prevent duplicate emails on webhook retries or page refreshes (bypassed only when `force: true`).
 */

import nodemailer from "nodemailer";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb, isAdminSdkConfigured } from "./firebaseAdmin.server";
import {
  buildAdminNewOrderEmail,
  buildOrderCancelledEmail,
  buildOrderConfirmedEmail,
  buildOrderDeliveredEmail,
  buildOrderDispatchedEmail,
  buildTestEmail,
  type FullOrderEmailData,
} from "./emailTemplates.server";

export type OrderNotificationPayload = FullOrderEmailData;

export type EmailProviderName = "resend" | "smtp" | "none";

export interface EmailSendResult {
  ok: boolean;
  provider: EmailProviderName;
  messageId?: string;
  error?: string;
}

export function getActiveEmailProvider(): EmailProviderName {
  if (process.env.RESEND_API_KEY?.trim()) return "resend";
  if (
    process.env.SMTP_HOST?.trim() &&
    process.env.SMTP_USER?.trim() &&
    process.env.SMTP_PASS?.trim()
  ) {
    return "smtp";
  }
  return "none";
}

function getFromAddress(provider: EmailProviderName): string {
  const configured = process.env.EMAIL_FROM?.trim();
  if (configured) return configured;
  if (provider === "smtp" && process.env.SMTP_USER?.trim()) {
    return `SilkenDrift <${process.env.SMTP_USER.trim()}>`;
  }
  return "SilkenDrift <orders@silkendrift.com>";
}

function normalizeBdMsisdn(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("8801") && digits.length === 13) return digits;
  if (digits.startsWith("01") && digits.length === 11) return `88${digits}`;
  return digits;
}

async function logEmailAudit(entry: {
  orderId?: string;
  orderNumber?: string;
  type: string;
  to: string;
  subject: string;
  result: EmailSendResult;
}): Promise<void> {
  if (!isAdminSdkConfigured()) return;
  try {
    await getAdminDb()
      .collection("email_logs")
      .add({
        orderId: entry.orderId || null,
        orderNumber: entry.orderNumber || null,
        type: entry.type,
        to: entry.to,
        subject: entry.subject,
        provider: entry.result.provider,
        status: entry.result.ok ? "sent" : "failed",
        providerMessageId: entry.result.messageId || null,
        error: entry.result.error || null,
        createdAt: FieldValue.serverTimestamp(),
      });
  } catch (err) {
    console.warn("[Notifications] Failed to write email_logs audit:", err);
  }
}

async function shouldSkipDuplicateOrderEmail(
  orderId: string | undefined,
  flagKey: "confirmedAt" | "adminAlertAt" | "dispatchedAt" | "deliveredAt" | "cancelledAt",
  force?: boolean
): Promise<boolean> {
  if (force || !orderId || !isAdminSdkConfigured()) return false;
  try {
    const snap = await getAdminDb().collection("orders").doc(orderId).get();
    const sent = snap.data()?.emailNotificationsSent;
    return Boolean(sent && sent[flagKey]);
  } catch {
    return false;
  }
}

async function markOrderEmailSent(
  orderId: string | undefined,
  flagKey: "confirmedAt" | "adminAlertAt" | "dispatchedAt" | "deliveredAt" | "cancelledAt"
): Promise<void> {
  if (!orderId || !isAdminSdkConfigured()) return;
  try {
    await getAdminDb()
      .collection("orders")
      .doc(orderId)
      .set(
        {
          emailNotificationsSent: {
            [flagKey]: new Date().toISOString(),
          },
        },
        { merge: true }
      );
  } catch (err) {
    console.warn("[Notifications] Failed to mark email sent flag:", err);
  }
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
  text?: string;
  orderId?: string;
  orderNumber?: string;
  auditType?: string;
}): Promise<EmailSendResult> {
  const to = (params.to || "").trim();
  if (!to || !to.includes("@")) {
    return { ok: false, provider: "none", error: "Missing or invalid recipient email address." };
  }

  const provider = getActiveEmailProvider();
  if (provider === "none") {
    return {
      ok: false,
      provider: "none",
      error:
        "No email provider configured. Set RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS in server .env.",
    };
  }

  const from = getFromAddress(provider);
  const replyTo = process.env.EMAIL_REPLY_TO?.trim() || undefined;
  let result: EmailSendResult;

  if (provider === "resend") {
    const resendKey = process.env.RESEND_API_KEY!.trim();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        signal: controller.signal,
        body: JSON.stringify({
          from,
          to: [to],
          ...(replyTo ? { reply_to: replyTo } : {}),
          subject: params.subject,
          html: params.html,
          ...(params.text ? { text: params.text } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        result = { ok: true, provider: "resend", messageId: json?.id };
      } else {
        result = {
          ok: false,
          provider: "resend",
          error: json?.message || `Resend HTTP ${res.status}`,
        };
      }
    } catch (err: unknown) {
      result = {
        ok: false,
        provider: "resend",
        error: (err as Error)?.message || "Resend request failed",
      };
    } finally {
      clearTimeout(timer);
    }
  } else {
    // SMTP transport via Nodemailer (Gmail App Password, Zoho, Brevo, cPanel)
    const host = process.env.SMTP_HOST!.trim();
    const port = Number(process.env.SMTP_PORT || 465);
    const secure =
      process.env.SMTP_SECURE !== undefined
        ? process.env.SMTP_SECURE.toLowerCase() === "true"
        : port === 465;

    try {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: {
          user: process.env.SMTP_USER!.trim(),
          pass: process.env.SMTP_PASS!.trim(),
        },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 10000,
      });

      const info = await transporter.sendMail({
        from,
        to,
        ...(replyTo ? { replyTo } : {}),
        subject: params.subject,
        html: params.html,
        text: params.text,
      });

      result = {
        ok: true,
        provider: "smtp",
        messageId: info.messageId,
      };
    } catch (err: unknown) {
      result = {
        ok: false,
        provider: "smtp",
        error: (err as Error)?.message || "SMTP delivery failed",
      };
    }
  }

  if (params.auditType) {
    await logEmailAudit({
      orderId: params.orderId,
      orderNumber: params.orderNumber,
      type: params.auditType,
      to,
      subject: params.subject,
      result,
    });
  }

  if (!result.ok) {
    console.warn(`[Notifications] Email (${result.provider}) failed for ${to}:`, result.error);
  }
  return result;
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

export async function notifyOrderConfirmed(
  order: OrderNotificationPayload,
  options?: { force?: boolean }
): Promise<{ customerEmail?: EmailSendResult; adminEmail?: EmailSendResult }> {
  const smsText = `SilkenDrift: Order #${order.orderNumber} confirmed! Total: BDT ${order.totalAmount.toLocaleString()} (${order.paymentMethod.toUpperCase()} - ${order.paymentStatus.toUpperCase()}). Track at /track-order.`;
  const adminMsg = `🛍️ <b>New SilkenDrift Order #${order.orderNumber}</b>\nCustomer: ${order.customerName} (${order.customerPhone})\nDistrict: ${order.district || "Dhaka"}\nAmount: ৳${order.totalAmount.toLocaleString()} (${order.paymentMethod.toUpperCase()} / ${order.paymentStatus.toUpperCase()})`;

  let customerEmailResult: EmailSendResult | undefined;
  let adminEmailResult: EmailSendResult | undefined;

  const tasks: Promise<unknown>[] = [];

  if (!options?.force) {
    tasks.push(sendBangladeshSms(order.customerPhone, smsText));
    tasks.push(sendAdminTelegramAlert(adminMsg));
  }

  // 1. Customer Branded Invoice Email
  if (order.customerEmail && order.customerEmail.includes("@")) {
    tasks.push(
      (async () => {
        if (await shouldSkipDuplicateOrderEmail(order.orderId, "confirmedAt", options?.force)) {
          return;
        }
        const tpl = buildOrderConfirmedEmail(order);
        customerEmailResult = await sendTransactionalEmail({
          to: order.customerEmail!,
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          auditType: options?.force ? "order_confirmed_resend" : "order_confirmed",
        });
        if (customerEmailResult.ok) {
          await markOrderEmailSent(order.orderId, "confirmedAt");
        }
      })()
    );
  }

  // 2. Store Owner / Operations Admin New-Order Alert Email
  const adminEmailTo = process.env.ADMIN_ORDER_EMAIL?.trim();
  if (adminEmailTo && adminEmailTo.includes("@") && !options?.force) {
    tasks.push(
      (async () => {
        if (await shouldSkipDuplicateOrderEmail(order.orderId, "adminAlertAt", false)) {
          return;
        }
        const tpl = buildAdminNewOrderEmail(order);
        adminEmailResult = await sendTransactionalEmail({
          to: adminEmailTo,
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          auditType: "admin_new_order",
        });
        if (adminEmailResult.ok) {
          await markOrderEmailSent(order.orderId, "adminAlertAt");
        }
      })()
    );
  }

  await Promise.allSettled(tasks);
  return { customerEmail: customerEmailResult, adminEmail: adminEmailResult };
}

export async function notifyCourierDispatched(
  order: OrderNotificationPayload,
  options?: { force?: boolean }
): Promise<EmailSendResult | undefined> {
  const smsText = `SilkenDrift: Order #${order.orderNumber} dispatched via ${order.courierName || "Courier"}. Tracking ID: ${order.trackingNumber || "Pending"}.`;
  let emailResult: EmailSendResult | undefined;

  const tasks: Promise<unknown>[] = [];
  if (!options?.force) {
    tasks.push(sendBangladeshSms(order.customerPhone, smsText));
  }

  if (order.customerEmail && order.customerEmail.includes("@")) {
    tasks.push(
      (async () => {
        if (await shouldSkipDuplicateOrderEmail(order.orderId, "dispatchedAt", options?.force)) {
          return;
        }
        const tpl = buildOrderDispatchedEmail(order);
        emailResult = await sendTransactionalEmail({
          to: order.customerEmail!,
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          auditType: options?.force ? "order_dispatched_resend" : "order_dispatched",
        });
        if (emailResult.ok) {
          await markOrderEmailSent(order.orderId, "dispatchedAt");
        }
      })()
    );
  }

  await Promise.allSettled(tasks);
  return emailResult;
}

export async function notifyOrderDelivered(
  order: OrderNotificationPayload,
  options?: { force?: boolean }
): Promise<EmailSendResult | undefined> {
  if (!order.customerEmail || !order.customerEmail.includes("@")) return undefined;
  if (await shouldSkipDuplicateOrderEmail(order.orderId, "deliveredAt", options?.force)) {
    return undefined;
  }
  const tpl = buildOrderDeliveredEmail(order);
  const res = await sendTransactionalEmail({
    to: order.customerEmail,
    subject: tpl.subject,
    html: tpl.html,
    text: tpl.text,
    orderId: order.orderId,
    orderNumber: order.orderNumber,
    auditType: "order_delivered",
  });
  if (res.ok) {
    await markOrderEmailSent(order.orderId, "deliveredAt");
  }
  return res;
}

export async function notifyOrderCancelled(
  order: OrderNotificationPayload,
  reason?: string,
  options?: { force?: boolean }
): Promise<EmailSendResult | undefined> {
  if (!order.customerEmail || !order.customerEmail.includes("@")) return undefined;
  if (await shouldSkipDuplicateOrderEmail(order.orderId, "cancelledAt", options?.force)) {
    return undefined;
  }
  const tpl = buildOrderCancelledEmail(order, reason);
  const res = await sendTransactionalEmail({
    to: order.customerEmail,
    subject: tpl.subject,
    html: tpl.html,
    text: tpl.text,
    orderId: order.orderId,
    orderNumber: order.orderNumber,
    auditType: "order_cancelled",
  });
  if (res.ok) {
    await markOrderEmailSent(order.orderId, "cancelledAt");
  }
  return res;
}

export async function sendTestTransactionalEmail(toEmail: string): Promise<EmailSendResult> {
  const provider = getActiveEmailProvider();
  const label =
    provider === "resend"
      ? "Resend Transactional API"
      : provider === "smtp"
      ? `SMTP (${process.env.SMTP_HOST})`
      : "Unconfigured";
  const tpl = buildTestEmail(toEmail, label);
  return sendTransactionalEmail({
    to: toEmail,
    subject: tpl.subject,
    html: tpl.html,
    text: tpl.text,
    auditType: "admin_test_email",
  });
}
