/**
 * Branded Responsive HTML + Plain-Text Transactional Email Templates for SilkenDrift
 *
 * Security: Every customer-supplied field (name, address, notes, item title) is strictly
 * HTML-escaped so checkout input can never inject HTML/phishing markup into emails.
 */

export interface OrderEmailItem {
  name: string;
  quantity: number;
  price: number;
  size?: string;
  color?: string;
  image?: string;
}

export interface FullOrderEmailData {
  orderId?: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  streetAddress?: string;
  city?: string;
  subDistrict?: string;
  district?: string;
  subtotal?: number;
  discount?: number;
  shippingFee?: number;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  trxID?: string;
  courierName?: string;
  trackingNumber?: string;
  courierTrackingUrl?: string;
  estimatedDeliveryDate?: string;
  notes?: string;
  items?: OrderEmailItem[];
  siteUrl?: string;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatBdt(amount?: number): string {
  const n = Number(amount || 0);
  return `৳${n.toLocaleString("en-US")}`;
}

function getSiteUrl(override?: string): string {
  return (
    override ||
    process.env.SITE_URL ||
    "https://silkendrift.com"
  ).replace(/\/+$/, "");
}

function wrapEmailLayout(params: {
  preheader: string;
  badgeText: string;
  badgeColor: string;
  heading: string;
  bodyHtml: string;
  siteUrl: string;
}): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(params.heading)} — SilkenDrift</title>
</head>
<body style="margin:0;padding:0;background-color:#f5f5f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1c1917;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(params.preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f5f5f4;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e7e5e4;">
          <!-- Header -->
          <tr>
            <td style="background-color:#1c1917;padding:24px 28px;text-align:left;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="font-size:20px;font-weight:900;letter-spacing:2px;color:#ffffff;text-transform:uppercase;">SILKENDRIFT</span>
                    <div style="font-size:11px;color:#a8a29e;margin-top:2px;">Contemporary Apparel Atelier • Bangladesh</div>
                  </td>
                  <td align="right">
                    <span style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:${params.badgeColor};color:#ffffff;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;">
                      ${escapeHtml(params.badgeText)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 12px;font-size:22px;font-weight:800;color:#1c1917;">${escapeHtml(params.heading)}</h1>
              ${params.bodyHtml}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#fafaf9;border-top:1px solid #e7e5e4;padding:20px 28px;text-align:center;font-size:11px;color:#78716c;line-height:1.6;">
              <div style="font-weight:700;color:#44403c;margin-bottom:4px;">SilkenDrift Bangladesh</div>
              <div>Inside Dhaka: 24–48 hrs • Nationwide (64 Districts): 2–4 business days</div>
              <div style="margin-top:8px;">
                <a href="${escapeHtml(params.siteUrl)}/track-order" style="color:#ea580c;text-decoration:none;font-weight:600;">Track Order</a>
                &nbsp;•&nbsp;
                <a href="${escapeHtml(params.siteUrl)}/returns-and-exchanges" style="color:#ea580c;text-decoration:none;font-weight:600;">7-Day Exchange</a>
                &nbsp;•&nbsp;
                <a href="${escapeHtml(params.siteUrl)}/contact-us" style="color:#ea580c;text-decoration:none;font-weight:600;">Support</a>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildItemsTableHtml(order: FullOrderEmailData): string {
  const items = Array.isArray(order.items) ? order.items : [];
  if (items.length === 0) return "";

  const rows = items
    .map((it) => {
      const variantMeta = [
        it.color ? `Color: ${escapeHtml(it.color)}` : "",
        it.size ? `Size: ${escapeHtml(it.size)}` : "",
      ]
        .filter(Boolean)
        .join(" • ");

      return `<tr>
        <td style="padding:10px 8px;border-bottom:1px solid #f5f5f4;font-size:13px;">
          <div style="font-weight:700;color:#1c1917;">${escapeHtml(it.name)}</div>
          ${variantMeta ? `<div style="font-size:11px;color:#78716c;margin-top:2px;">${variantMeta}</div>` : ""}
        </td>
        <td align="center" style="padding:10px 8px;border-bottom:1px solid #f5f5f4;font-size:13px;color:#44403c;font-family:monospace;">
          ×${Number(it.quantity || 1)}
        </td>
        <td align="right" style="padding:10px 8px;border-bottom:1px solid #f5f5f4;font-size:13px;font-weight:700;color:#1c1917;font-family:monospace;">
          ${formatBdt(Number(it.price || 0) * Number(it.quantity || 1))}
        </td>
      </tr>`;
    })
    .join("");

  const subtotal = order.subtotal ?? order.totalAmount;
  const discount = Number(order.discount || 0);
  const shipping = Number(order.shippingFee || 0);

  return `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0;border:1px solid #e7e5e4;border-radius:12px;overflow:hidden;border-collapse:separate;">
    <thead>
      <tr style="background-color:#fafaf9;">
        <th align="left" style="padding:10px 8px;font-size:11px;text-transform:uppercase;color:#78716c;border-bottom:1px solid #e7e5e4;">Garment</th>
        <th align="center" style="padding:10px 8px;font-size:11px;text-transform:uppercase;color:#78716c;border-bottom:1px solid #e7e5e4;">Qty</th>
        <th align="right" style="padding:10px 8px;font-size:11px;text-transform:uppercase;color:#78716c;border-bottom:1px solid #e7e5e4;">Amount</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="2" align="right" style="padding:8px 8px 4px;font-size:12px;color:#57534e;">Subtotal</td>
        <td align="right" style="padding:8px 8px 4px;font-size:12px;font-family:monospace;color:#1c1917;">${formatBdt(subtotal)}</td>
      </tr>
      ${
        discount > 0
          ? `<tr>
        <td colspan="2" align="right" style="padding:4px 8px;font-size:12px;color:#059669;">Discount</td>
        <td align="right" style="padding:4px 8px;font-size:12px;font-family:monospace;color:#059669;">-${formatBdt(discount)}</td>
      </tr>`
          : ""
      }
      <tr>
        <td colspan="2" align="right" style="padding:4px 8px;font-size:12px;color:#57534e;">Courier Delivery</td>
        <td align="right" style="padding:4px 8px;font-size:12px;font-family:monospace;color:#1c1917;">${shipping === 0 ? "FREE" : formatBdt(shipping)}</td>
      </tr>
      <tr style="background-color:#fff7ed;">
        <td colspan="2" align="right" style="padding:12px 8px;font-size:14px;font-weight:800;color:#1c1917;border-top:1px solid #fed7aa;">
          Grand Total (${escapeHtml(order.paymentMethod.toUpperCase())})
        </td>
        <td align="right" style="padding:12px 8px;font-size:16px;font-weight:900;color:#ea580c;font-family:monospace;border-top:1px solid #fed7aa;">
          ${formatBdt(order.totalAmount)}
        </td>
      </tr>
    </tfoot>
  </table>`;
}

export function buildOrderConfirmedEmail(order: FullOrderEmailData): {
  subject: string;
  html: string;
  text: string;
} {
  const siteUrl = getSiteUrl(order.siteUrl);
  const trackUrl = `${siteUrl}/track-order?order=${encodeURIComponent(
    order.orderNumber
  )}&phone=${encodeURIComponent(order.customerPhone || "")}`;
  const fullAddress = [order.streetAddress, order.city, order.subDistrict, order.district]
    .filter(Boolean)
    .filter((v, idx, arr) => arr.findIndex((x) => x!.toLowerCase() === v!.toLowerCase()) === idx)
    .join(", ");

  const isPaid = order.paymentStatus.toLowerCase() === "paid";
  const paymentSummary = isPaid
    ? `PAID via ${order.paymentMethod.toUpperCase()}${order.trxID ? ` (TrxID: ${order.trxID})` : ""}`
    : `${order.paymentMethod.toUpperCase()} — Pay ${formatBdt(order.totalAmount)} to courier rider upon delivery`;

  const bodyHtml = `
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#44403c;">
      Hi <strong>${escapeHtml(order.customerName)}</strong>, thank you for ordering from <strong>SilkenDrift Bangladesh</strong>! We have received your order and our Dhaka atelier is preparing your package.
    </p>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#fafaf9;border:1px solid #e7e5e4;border-radius:12px;padding:16px;font-size:13px;">
      <tr>
        <td style="padding:4px 0;color:#78716c;width:140px;">Order Number:</td>
        <td style="padding:4px 0;font-weight:800;font-family:monospace;color:#1c1917;">#${escapeHtml(order.orderNumber)}</td>
      </tr>
      <tr>
        <td style="padding:4px 0;color:#78716c;">Payment Status:</td>
        <td style="padding:4px 0;font-weight:700;color:${isPaid ? "#059669" : "#d97706"};">${escapeHtml(paymentSummary)}</td>
      </tr>
      ${
        fullAddress
          ? `<tr>
        <td style="padding:4px 0;color:#78716c;vertical-align:top;">Delivery Address:</td>
        <td style="padding:4px 0;color:#1c1917;">${escapeHtml(fullAddress)}<br/><span style="color:#78716c;">Phone: ${escapeHtml(order.customerPhone)}</span></td>
      </tr>`
          : ""
      }
      ${
        order.estimatedDeliveryDate
          ? `<tr>
        <td style="padding:4px 0;color:#78716c;">Estimated Arrival:</td>
        <td style="padding:4px 0;color:#1c1917;font-weight:600;">${escapeHtml(order.estimatedDeliveryDate)}</td>
      </tr>`
          : ""
      }
    </table>

    ${buildItemsTableHtml(order)}

    <div style="text-align:center;margin:24px 0 8px;">
      <a href="${escapeHtml(trackUrl)}" style="display:inline-block;padding:13px 28px;background-color:#ea580c;color:#ffffff;text-decoration:none;border-radius:12px;font-size:13px;font-weight:800;">
        Track Your Order Live &rarr;
      </a>
    </div>

    <p style="margin:14px 0 0;font-size:12px;color:#78716c;text-align:center;line-height:1.5;">
      You can track anytime on ${escapeHtml(siteUrl)}/track-order using Order <strong>#${escapeHtml(order.orderNumber)}</strong> and phone <strong>${escapeHtml(order.customerPhone)}</strong>.
    </p>
  `;

  const itemsText = (order.items || [])
    .map(
      (i) =>
        `- ${i.name} (${[i.color, i.size].filter(Boolean).join("/") || "Std"}) x${i.quantity} = BDT ${(i.price * i.quantity).toLocaleString()}`
    )
    .join("\n");

  const text = [
    `SilkenDrift Bangladesh — Order Confirmed (#${order.orderNumber})`,
    ``,
    `Hi ${order.customerName}, thank you for your order!`,
    `Order Number: #${order.orderNumber}`,
    `Payment: ${paymentSummary}`,
    fullAddress ? `Address: ${fullAddress} (Phone: ${order.customerPhone})` : "",
    itemsText ? `\nItems:\n${itemsText}` : "",
    `\nGrand Total: BDT ${order.totalAmount.toLocaleString()}`,
    `\nTrack live: ${trackUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    subject: `Order #${order.orderNumber} Confirmed — SilkenDrift Bangladesh`,
    html: wrapEmailLayout({
      preheader: `Order #${order.orderNumber} confirmed — Total ${formatBdt(order.totalAmount)}`,
      badgeText: isPaid ? "Paid & Confirmed" : "Order Confirmed",
      badgeColor: isPaid ? "#059669" : "#ea580c",
      heading: `Order #${order.orderNumber} Confirmed`,
      bodyHtml,
      siteUrl,
    }),
    text,
  };
}

export function buildAdminNewOrderEmail(order: FullOrderEmailData): {
  subject: string;
  html: string;
  text: string;
} {
  const siteUrl = getSiteUrl(order.siteUrl);
  const adminUrl = `${siteUrl}/admin?tab=orders`;
  const fullAddress = [order.streetAddress, order.city, order.subDistrict, order.district]
    .filter(Boolean)
    .filter((v, idx, arr) => arr.findIndex((x) => x!.toLowerCase() === v!.toLowerCase()) === idx)
    .join(", ");

  const bodyHtml = `
    <p style="margin:0 0 16px;font-size:14px;color:#44403c;">
      A new order has been placed on <strong>SilkenDrift</strong> and is ready for verification &amp; courier dispatch.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:16px;font-size:13px;">
      <tr>
        <td style="padding:4px 0;color:#9a3412;width:130px;font-weight:700;">Order #:</td>
        <td style="padding:4px 0;font-family:monospace;font-weight:900;color:#1c1917;">#${escapeHtml(order.orderNumber)}</td>
      </tr>
      <tr>
        <td style="padding:4px 0;color:#9a3412;font-weight:700;">Customer:</td>
        <td style="padding:4px 0;color:#1c1917;">${escapeHtml(order.customerName)} — <strong>${escapeHtml(order.customerPhone)}</strong>${order.customerEmail ? ` (${escapeHtml(order.customerEmail)})` : ""}</td>
      </tr>
      <tr>
        <td style="padding:4px 0;color:#9a3412;font-weight:700;">Destination:</td>
        <td style="padding:4px 0;color:#1c1917;">${escapeHtml(fullAddress || order.district || "Dhaka")}</td>
      </tr>
      <tr>
        <td style="padding:4px 0;color:#9a3412;font-weight:700;">Payment:</td>
        <td style="padding:4px 0;font-weight:800;color:#1c1917;">${escapeHtml(order.paymentMethod.toUpperCase())} • ${escapeHtml(order.paymentStatus.toUpperCase())} (${formatBdt(order.totalAmount)})${order.trxID ? ` • TrxID: ${escapeHtml(order.trxID)}` : ""}</td>
      </tr>
      ${
        order.notes
          ? `<tr>
        <td style="padding:4px 0;color:#9a3412;font-weight:700;">Customer Note:</td>
        <td style="padding:4px 0;color:#1c1917;font-style:italic;">${escapeHtml(order.notes)}</td>
      </tr>`
          : ""
      }
    </table>

    ${buildItemsTableHtml(order)}

    <div style="text-align:center;margin:20px 0 4px;">
      <a href="${escapeHtml(adminUrl)}" style="display:inline-block;padding:12px 24px;background-color:#1c1917;color:#ffffff;text-decoration:none;border-radius:12px;font-size:13px;font-weight:800;">
        Open Order in Admin Dashboard &rarr;
      </a>
    </div>
  `;

  const text = `New SilkenDrift Order #${order.orderNumber}\nCustomer: ${order.customerName} (${order.customerPhone})\nAddress: ${fullAddress}\nTotal: BDT ${order.totalAmount.toLocaleString()} (${order.paymentMethod.toUpperCase()} / ${order.paymentStatus.toUpperCase()})\nManage: ${adminUrl}`;

  return {
    subject: `[New Order #${order.orderNumber}] ${formatBdt(order.totalAmount)} (${order.paymentMethod.toUpperCase()}) — ${order.customerName}`,
    html: wrapEmailLayout({
      preheader: `New order #${order.orderNumber} from ${order.customerName} (${formatBdt(order.totalAmount)})`,
      badgeText: "Admin Alert",
      badgeColor: "#1c1917",
      heading: `New Order #${order.orderNumber}`,
      bodyHtml,
      siteUrl,
    }),
    text,
  };
}

export function buildOrderDispatchedEmail(order: FullOrderEmailData): {
  subject: string;
  html: string;
  text: string;
} {
  const siteUrl = getSiteUrl(order.siteUrl);
  const trackUrl =
    order.courierTrackingUrl ||
    `${siteUrl}/track-order?order=${encodeURIComponent(order.orderNumber)}&phone=${encodeURIComponent(order.customerPhone || "")}`;

  const bodyHtml = `
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#44403c;">
      Good news, <strong>${escapeHtml(order.customerName)}</strong>! Your SilkenDrift order <strong>#${escapeHtml(order.orderNumber)}</strong> has been handed over to our courier partner and is on its way.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:16px;font-size:13px;">
      <tr>
        <td style="padding:4px 0;color:#166534;width:145px;">Courier Partner:</td>
        <td style="padding:4px 0;font-weight:800;color:#14532d;">${escapeHtml(order.courierName || "Express Courier")}</td>
      </tr>
      <tr>
        <td style="padding:4px 0;color:#166534;">Consignment / Tracking:</td>
        <td style="padding:4px 0;font-family:monospace;font-weight:900;color:#14532d;">${escapeHtml(order.trackingNumber || "Updating")}</td>
      </tr>
      <tr>
        <td style="padding:4px 0;color:#166534;">Payable on Delivery:</td>
        <td style="padding:4px 0;font-weight:700;color:#14532d;">${
          order.paymentStatus.toLowerCase() === "paid"
            ? "৳0 (Already Paid via bKash)"
            : `${formatBdt(order.totalAmount)} (Cash on Delivery)`
        }</td>
      </tr>
    </table>
    <div style="text-align:center;margin:24px 0 8px;">
      <a href="${escapeHtml(trackUrl)}" style="display:inline-block;padding:13px 28px;background-color:#059669;color:#ffffff;text-decoration:none;border-radius:12px;font-size:13px;font-weight:800;">
        Track Parcel Live &rarr;
      </a>
    </div>
  `;

  return {
    subject: `Order #${order.orderNumber} Shipped via ${order.courierName || "Courier"} — SilkenDrift`,
    html: wrapEmailLayout({
      preheader: `Your order #${order.orderNumber} is on the way via ${order.courierName || "Courier"}`,
      badgeText: "Dispatched",
      badgeColor: "#0284c7",
      heading: `Your Order Is On The Way!`,
      bodyHtml,
      siteUrl,
    }),
    text: `Hi ${order.customerName},\nYour SilkenDrift order #${order.orderNumber} has been dispatched via ${order.courierName || "Courier"}.\nTracking ID: ${order.trackingNumber || "Updating"}\nTrack live: ${trackUrl}`,
  };
}

export function buildOrderDeliveredEmail(order: FullOrderEmailData): {
  subject: string;
  html: string;
  text: string;
} {
  const siteUrl = getSiteUrl(order.siteUrl);
  const bodyHtml = `
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#44403c;">
      Hi <strong>${escapeHtml(order.customerName)}</strong>, your SilkenDrift order <strong>#${escapeHtml(order.orderNumber)}</strong> has been marked as <strong>Delivered</strong>. We hope you love your new garments!
    </p>
    <p style="margin:0 0 20px;font-size:13px;line-height:1.6;color:#57534e;">
      Need a different size? Every order includes our <strong>7-Day Hassle-Free Size Exchange</strong>. Loved the fit? Share a quick review to help other shoppers across Bangladesh.
    </p>
    <div style="text-align:center;margin:20px 0 8px;">
      <a href="${escapeHtml(siteUrl)}/products" style="display:inline-block;padding:12px 24px;background-color:#ea580c;color:#ffffff;text-decoration:none;border-radius:12px;font-size:13px;font-weight:800;">
        Explore New Arrivals &rarr;
      </a>
    </div>
  `;

  return {
    subject: `Order #${order.orderNumber} Delivered — Thank You from SilkenDrift`,
    html: wrapEmailLayout({
      preheader: `Order #${order.orderNumber} has been delivered!`,
      badgeText: "Delivered",
      badgeColor: "#059669",
      heading: `Order #${order.orderNumber} Delivered`,
      bodyHtml,
      siteUrl,
    }),
    text: `Hi ${order.customerName},\nYour SilkenDrift order #${order.orderNumber} has been delivered! Thank you for shopping with us.\n7-day size exchange: ${siteUrl}/returns-and-exchanges`,
  };
}

export function buildOrderCancelledEmail(
  order: FullOrderEmailData,
  reason?: string
): {
  subject: string;
  html: string;
  text: string;
} {
  const siteUrl = getSiteUrl(order.siteUrl);
  const wasPaid = order.paymentStatus.toLowerCase() === "paid";

  const bodyHtml = `
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#44403c;">
      Hi <strong>${escapeHtml(order.customerName)}</strong>, your SilkenDrift order <strong>#${escapeHtml(order.orderNumber)}</strong> has been cancelled.
    </p>
    ${
      reason
        ? `<div style="background-color:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:14px;font-size:13px;color:#991b1b;margin-bottom:16px;">
      <strong>Reason:</strong> ${escapeHtml(reason)}
    </div>`
        : ""
    }
    <p style="margin:0;font-size:13px;line-height:1.6;color:#57534e;">
      ${
        wasPaid
          ? "Because this order was prepaid online, our finance team will process your refund within 3–5 business days."
          : "No payment was collected for this Cash on Delivery order."
      }
    </p>
  `;

  return {
    subject: `Order #${order.orderNumber} Cancelled — SilkenDrift`,
    html: wrapEmailLayout({
      preheader: `Order #${order.orderNumber} has been cancelled.`,
      badgeText: "Cancelled",
      badgeColor: "#dc2626",
      heading: `Order #${order.orderNumber} Cancelled`,
      bodyHtml,
      siteUrl,
    }),
    text: `Hi ${order.customerName},\nYour SilkenDrift order #${order.orderNumber} has been cancelled.${reason ? `\nReason: ${reason}` : ""}`,
  };
}

export function buildTestEmail(recipientEmail: string, providerLabel: string): {
  subject: string;
  html: string;
  text: string;
} {
  const siteUrl = getSiteUrl();
  const bodyHtml = `
    <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#44403c;">
      Your automated order email pipeline is connected and working properly!
    </p>
    <div style="background-color:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:14px;font-size:13px;color:#14532d;">
      <div><strong>Recipient:</strong> ${escapeHtml(recipientEmail)}</div>
      <div><strong>Active Transport:</strong> ${escapeHtml(providerLabel)}</div>
      <div><strong>Timestamp:</strong> ${escapeHtml(new Date().toISOString())}</div>
    </div>
    <p style="margin:14px 0 0;font-size:12px;color:#78716c;">
      Customers will now automatically receive branded invoices on COD placement, bKash verification, courier dispatch, and delivery.
    </p>
  `;

  return {
    subject: "SilkenDrift Auto-Email Test Successful",
    html: wrapEmailLayout({
      preheader: "SilkenDrift transactional email test succeeded.",
      badgeText: "Verified",
      badgeColor: "#059669",
      heading: "Email Delivery Verified",
      bodyHtml,
      siteUrl,
    }),
    text: `SilkenDrift Auto-Email Test Successful.\nRecipient: ${recipientEmail}\nTransport: ${providerLabel}\nTimestamp: ${new Date().toISOString()}`,
  };
}
