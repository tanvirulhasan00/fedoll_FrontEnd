import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb, isAdminSdkConfigured } from "./firebaseAdmin.server";
import { getServerPaymentConfig } from "./bkashConfig.server";
import { createBkashPayment } from "./bkashService";
import { notifyOrderConfirmed } from "./notifications.server";
import { sendMetaCapiPurchase } from "./metaCapi.server";
import { buildInitialTrackingTimeline, type Order } from "~/firebase/orders";
import { defaultShippingSettings } from "~/firebase/shipping";

export interface CheckoutItemRequest {
  productId: string;
  cartItemId?: string;
  quantity: number;
  size?: string;
  color?: string;
}

export interface ServerCheckoutRequest {
  userId?: string; // Authenticated UID or omitted for Guest Checkout
  isGuest?: boolean;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  streetAddress: string;
  city: string;
  subDistrict?: string;
  district: string;
  postalCode?: string;
  notes?: string;
  paymentMethod: "cod" | "bkash";
  couponCode?: string;
  items: CheckoutItemRequest[];
  origin: string;
}

const BD_PHONE_REGEX = /^(?:\+?88)?01[3-9]\d{8}$/;

export function normalizeBdPhone(raw: string): string {
  const cleaned = raw.replace(/[\s\-()]/g, "");
  if (cleaned.startsWith("+8801")) return cleaned.slice(3);
  if (cleaned.startsWith("8801")) return cleaned.slice(2);
  return cleaned;
}

function extractProductIdFromCartId(rawId: string): string {
  if (!rawId) return "";
  // Cart IDs often follow `${productId}-${color}-${size}`
  return rawId.trim();
}

/**
 * Server-authoritative transactional checkout engine.
 * - Never trusts client prices, discounts, shipping fees, or totals.
 * - Validates BD phone number and payment method ("cod" | "bkash").
 * - Atomically verifies & deducts stock inside a Firestore transaction and allocates a sequential order number (`SD-YYYY-0001`).
 * - Supports both Registered Customers and frictionless Guest Checkout.
 */
export async function executeServerCheckout(input: ServerCheckoutRequest): Promise<{
  order: Order;
  bkashURL?: string;
  bkashPaymentID?: string;
}> {
  if (!isAdminSdkConfigured()) {
    throw new Error(
      "Server checkout requires Firebase Admin credentials (FIREBASE_SERVICE_ACCOUNT_JSON or GOOGLE_APPLICATION_CREDENTIALS)."
    );
  }

  // 1. Validate customer & delivery fields
  const customerName = (input.customerName || "").trim();
  const normalizedPhone = normalizeBdPhone(input.customerPhone || "");
  const streetAddress = (input.streetAddress || "").trim();
  const district = (input.district || "Dhaka").trim();
  const subDistrict = (input.subDistrict || "").trim();
  const city = (input.city || subDistrict || district).trim();
  const customerEmail = (input.customerEmail || "").trim().toLowerCase();

  if (customerName.length < 2) {
    throw new Error("Please enter the recipient's full name.");
  }
  if (!BD_PHONE_REGEX.test(normalizedPhone)) {
    throw new Error("Please enter a valid 11-digit Bangladesh mobile number (e.g. 017XXXXXXXX).");
  }
  if (input.isGuest && (!customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail))) {
    throw new Error("Please enter a valid email address to receive your order invoice and tracking updates.");
  }
  if (streetAddress.length < 5) {
    throw new Error("Please provide a complete delivery street address.");
  }
  if (input.paymentMethod !== "cod" && input.paymentMethod !== "bkash") {
    throw new Error("Only Cash on Delivery (COD) and bKash Tokenized Checkout are supported.");
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error("Your shopping bag is empty.");
  }

  const db = getAdminDb();

  // 2. Load live shipping & payment configuration server-side
  const [paymentConfig, shippingSnap] = await Promise.all([
    getServerPaymentConfig(),
    db.collection("store_settings").doc("shipping").get(),
  ]);

  if (input.paymentMethod === "cod" && !paymentConfig.cod.enabled) {
    throw new Error("Cash on Delivery is currently disabled.");
  }
  if (input.paymentMethod === "bkash" && !paymentConfig.bkash.enabled) {
    throw new Error("bKash payment gateway is currently disabled.");
  }

  const shipCfg = shippingSnap.exists
    ? { ...defaultShippingSettings, ...(shippingSnap.data() || {}) }
    : defaultShippingSettings;

  // 3. Validate coupon server-side if provided
  let couponDocRef: FirebaseFirestore.DocumentReference | null = null;
  let couponData: Record<string, any> | null = null;
  const cleanCode = (input.couponCode || "").trim().toUpperCase();

  if (cleanCode) {
    const couponSnap = await db
      .collection("coupons")
      .where("code", "==", cleanCode)
      .limit(1)
      .get();
    if (couponSnap.empty) {
      throw new Error(`Promo code "${cleanCode}" is invalid.`);
    }
    const docSnap = couponSnap.docs[0];
    const c = docSnap.data();
    if (!c.active) {
      throw new Error(`Promo code "${cleanCode}" is no longer active.`);
    }
    if (c.expiresAt && new Date(c.expiresAt).getTime() < Date.now() - 86_400_000) {
      throw new Error(`Promo code "${cleanCode}" has expired.`);
    }
    if (typeof c.maxUses === "number" && c.maxUses > 0 && (c.usedCount || 0) >= c.maxUses) {
      throw new Error(`Promo code "${cleanCode}" has reached its usage limit.`);
    }
    couponDocRef = docSnap.ref;
    couponData = c;
  }

  // 4. Transactional stock check, live price calculation, sequential order number & atomic deduction
  const year = new Date().getFullYear();
  const counterRef = db.collection("counters").doc(`orders_${year}`);

  const createdOrder = await db.runTransaction(async (tx) => {
    // Resolve all unique product docs inside transaction
    const resolvedItems: {
      cartItem: {
        id: string;
        productId: string;
        name: string;
        price: number;
        image: string;
        quantity: number;
        size: string;
        color: string;
        category: string;
      };
      productRef: FirebaseFirestore.DocumentReference;
      productData: Record<string, any>;
    }[] = [];

    // Aggregate quantities per productId first so same-product multiple variants update cleanly
    const productCache = new Map<
      string,
      { ref: FirebaseFirestore.DocumentReference; data: Record<string, any> }
    >();

    for (const reqItem of input.items) {
      const qty = Math.max(1, Math.min(50, Math.floor(Number(reqItem.quantity) || 1)));
      const productId = extractProductIdFromCartId(reqItem.productId);
      if (!productId) {
        throw new Error("Invalid product ID in cart.");
      }

      let cached = productCache.get(productId);
      if (!cached) {
        const ref = db.collection("products").doc(productId);
        const snap = await tx.get(ref);
        if (!snap.exists) {
          throw new Error(`Product "${productId}" is no longer available.`);
        }
        const data = snap.data() || {};
        cached = { ref, data: JSON.parse(JSON.stringify(data)) };
        productCache.set(productId, cached);
      }

      const p = cached.data;
      const unitPrice = Number(p.price);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new Error(`Invalid pricing on "${p.name || productId}".`);
      }

      const color = (reqItem.color || p.colors?.[0]?.name || "Default").trim();
      const size = (reqItem.size || p.sizes?.[0] || "Standard").trim();

      // Deduct from matching variant if present, otherwise top-level stockCount
      if (Array.isArray(p.variants) && p.variants.length > 0) {
        const vIdx = p.variants.findIndex(
          (v: any) =>
            String(v.color || "").toLowerCase() === color.toLowerCase() &&
            String(v.size || "").toLowerCase() === size.toLowerCase()
        );
        if (vIdx >= 0) {
          const currentVarStock = Number(p.variants[vIdx].stockCount ?? 0);
          if (currentVarStock < qty) {
            throw new Error(
              `Insufficient stock for "${p.name}" (${color} / ${size}). Only ${currentVarStock} left.`
            );
          }
          p.variants[vIdx].stockCount = currentVarStock - qty;
          p.variants[vIdx].inStock = p.variants[vIdx].stockCount > 0;
          const totalRemaining = p.variants.reduce(
            (sum: number, v: any) => sum + Math.max(0, Number(v.stockCount) || 0),
            0
          );
          p.stockCount = totalRemaining;
          p.inStock = totalRemaining > 0;
        } else {
          const curStock = Number(p.stockCount ?? 0);
          if (curStock < qty) {
            throw new Error(`Insufficient stock for "${p.name}". Only ${curStock} left.`);
          }
          p.stockCount = curStock - qty;
          p.inStock = p.stockCount > 0;
        }
      } else {
        const curStock = Number(p.stockCount ?? 0);
        if (curStock < qty) {
          throw new Error(`Insufficient stock for "${p.name}". Only ${curStock} left.`);
        }
        p.stockCount = curStock - qty;
        p.inStock = p.stockCount > 0;
      }

      const image =
        (Array.isArray(p.images) && p.images[0]) || "";

      resolvedItems.push({
        cartItem: {
          id: reqItem.cartItemId || `${productId}-${color}-${size}`,
          productId,
          name: String(p.name || "Product"),
          price: unitPrice,
          image,
          quantity: qty,
          size,
          color,
          category: String(p.category || "Apparel"),
        },
        productRef: cached.ref,
        productData: p,
      });
    }

    // Read & increment sequential order counter
    const counterSnap = await tx.get(counterRef);
    const nextSeq = Number(counterSnap.data()?.seq || 0) + 1;

    // Server-side financial math
    const subtotal = resolvedItems.reduce(
      (sum, r) => sum + r.cartItem.price * r.cartItem.quantity,
      0
    );
    const totalQuantity = resolvedItems.reduce((sum, r) => sum + r.cartItem.quantity, 0);

    const isInsideDhaka =
      district.toLowerCase().includes("dhaka") || city.toLowerCase().includes("dhaka");
    let baseDeliveryFee = isInsideDhaka
      ? Number(shipCfg.standardInsideDhaka || 70)
      : Number(shipCfg.standardOutsideDhaka || 130);

    // Apply free shipping threshold if configured
    if (
      typeof shipCfg.freeShippingThreshold === "number" &&
      shipCfg.freeShippingThreshold > 0 &&
      subtotal >= shipCfg.freeShippingThreshold
    ) {
      baseDeliveryFee = 0;
    }

    const codFee =
      input.paymentMethod === "cod" ? Math.max(0, Number(paymentConfig.cod.additionalFee || 0)) : 0;

    let orderDiscount = 0;
    let shippingDiscount = 0;

    if (couponData) {
      const minSpend = Number(couponData.minSpend || 0);
      if (subtotal < minSpend) {
        throw new Error(
          `Promo code "${cleanCode}" requires a minimum order of ৳${minSpend.toLocaleString()}.`
        );
      }
      if (couponData.discountType === "free_shipping") {
        shippingDiscount = baseDeliveryFee;
      } else if (couponData.discountType === "shipping_discount") {
        shippingDiscount = Math.min(baseDeliveryFee, Number(couponData.discountAmount || 0));
      } else if (couponData.discountType === "fixed_amount") {
        orderDiscount = Math.min(subtotal, Number(couponData.discountAmount || 0));
      } else {
        orderDiscount = Math.round((subtotal * Number(couponData.discountPercent || 0)) / 100);
      }
    }

    const shippingFee = Math.max(0, baseDeliveryFee - shippingDiscount) + codFee;
    const totalAmount = Math.max(0, subtotal - orderDiscount + shippingFee);

    const seqPadded = String(nextSeq).padStart(4, "0");
    const orderNumber = `SD-${year}-${seqPadded}`;
    const orderId = `ord_${Date.now()}_${seqPadded}`;
    const nowIso = new Date().toISOString();
    const estimatedDeliveryDate = new Date(Date.now() + 2 * 86_400_000).toLocaleDateString(
      "en-US",
      { weekday: "short", month: "short", day: "numeric", year: "numeric" }
    );

    const newOrder: Order = {
      id: orderId,
      orderNumber,
      trackingNumber: "", // Assigned only when booked with real Steadfast / Pathao courier API
      userId: input.userId || `guest_${normalizedPhone}`,
      customerName,
      customerEmail,
      customerPhone: normalizedPhone,
      shippingAddress: {
        fullName: customerName,
        phoneNumber: normalizedPhone,
        streetAddress,
        city,
        subDistrict,
        district,
        postalCode: input.postalCode || "",
        notes: input.notes || "",
      },
      items: resolvedItems.map((r) => r.cartItem),
      totalQuantity,
      subtotal,
      discount: orderDiscount,
      shippingFee,
      totalAmount,
      paymentMethod: input.paymentMethod,
      paymentStatus: "pending",
      orderStatus: input.paymentMethod === "bkash" ? "placed" : "confirmed",
      courierName: "Pending Assignment",
      courierTrackingUrl: "",
      estimatedDeliveryDate,
      createdAt: nowIso,
      trackingTimeline: buildInitialTrackingTimeline(nowIso, "Pending Assignment"),
      notes: input.notes || "",
    };

    // Commit writes inside transaction
    tx.set(counterRef, { seq: nextSeq, updatedAt: FieldValue.serverTimestamp() }, { merge: true });

    for (const { ref, data } of productCache.values()) {
      tx.update(ref, {
        stockCount: data.stockCount,
        inStock: data.inStock,
        ...(Array.isArray(data.variants) ? { variants: data.variants } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    if (couponDocRef) {
      tx.update(couponDocRef, {
        usedCount: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    tx.set(db.collection("orders").doc(orderId), {
      ...newOrder,
      isGuestOrder: !input.userId,
      couponCode: cleanCode || null,
      stockDeducted: true,
      firestoreCreatedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    // Write immutable stock movement records
    for (const r of resolvedItems) {
      const movId = `mov_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
      tx.set(db.collection("stock_movements").doc(movId), {
        id: movId,
        productId: r.cartItem.productId,
        productName: r.cartItem.name,
        productImage: r.cartItem.image,
        variantColor: r.cartItem.color,
        variantSize: r.cartItem.size,
        type: "sale",
        quantityDelta: -r.cartItem.quantity,
        previousStock: Number(r.productData.stockCount || 0) + r.cartItem.quantity,
        newStock: Number(r.productData.stockCount || 0),
        referenceId: orderNumber,
        note: `Order #${orderNumber} (${input.paymentMethod.toUpperCase()})`,
        performedBy: input.userId ? "Customer Checkout" : "Guest Checkout",
        createdAt: nowIso,
        timestamp: FieldValue.serverTimestamp(),
      });
    }

    // Write initial financial payment record
    const payDocId = `pay_${orderId}`;
    tx.set(db.collection("payments").doc(payDocId), {
      id: payDocId,
      orderId,
      orderNumber,
      userId: newOrder.userId,
      customerName,
      customerPhone: normalizedPhone,
      customerEmail,
      gateway: input.paymentMethod,
      amount: totalAmount,
      currency: "BDT",
      status: input.paymentMethod === "cod" ? "cod_pending" : "initiated",
      isSandbox: input.paymentMethod === "bkash" ? paymentConfig.bkash.isSandbox : false,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    return newOrder;
  });

  // 5. If bKash selected, initiate bKash session strictly with server-calculated `totalAmount`
  if (input.paymentMethod === "bkash") {
    const callbackUrl = `${input.origin}/api/bkash/callback?orderId=${encodeURIComponent(createdOrder.id)}`;
    try {
      const bkashRes = await createBkashPayment({
        config: paymentConfig.bkash,
        orderNumber: createdOrder.orderNumber,
        amount: createdOrder.totalAmount,
        callbackUrl,
        payerReference: normalizedPhone,
      });

      await Promise.all([
        db.collection("orders").doc(createdOrder.id).update({
          bkashPaymentId: bkashRes.paymentID,
          updatedAt: FieldValue.serverTimestamp(),
        }),
        db.collection("payments").doc(`pay_${createdOrder.id}`).update({
          paymentId: bkashRes.paymentID,
          updatedAt: new Date().toISOString(),
        }),
      ]);

      return {
        order: { ...createdOrder, bkashPaymentId: bkashRes.paymentID },
        bkashURL: bkashRes.bkashURL,
        bkashPaymentID: bkashRes.paymentID,
      };
    } catch (bkashErr) {
      // Release reserved stock if bKash session creation itself fails immediately
      await restoreOrderStockServer(createdOrder.id, "bKash gateway session initiation failed").catch(
        (e) => console.warn("[checkout.server] Stock restore after bKash init error failed:", e)
      );
      throw bkashErr;
    }
  }

  // 6. COD confirmed — fire non-blocking SMS / Email (Customer Invoice + Admin Alert) / Telegram & Meta CAPI Purchase
  notifyOrderConfirmed({
    orderId: createdOrder.id,
    orderNumber: createdOrder.orderNumber,
    customerName: createdOrder.customerName,
    customerPhone: createdOrder.customerPhone,
    customerEmail: createdOrder.customerEmail,
    streetAddress: createdOrder.shippingAddress.streetAddress,
    city: createdOrder.shippingAddress.city,
    subDistrict: createdOrder.shippingAddress.subDistrict,
    district: createdOrder.shippingAddress.district,
    subtotal: createdOrder.subtotal,
    discount: createdOrder.discount,
    shippingFee: createdOrder.shippingFee,
    totalAmount: createdOrder.totalAmount,
    paymentMethod: createdOrder.paymentMethod,
    paymentStatus: createdOrder.paymentStatus,
    estimatedDeliveryDate: createdOrder.estimatedDeliveryDate,
    notes: createdOrder.notes,
    items: createdOrder.items.map((it) => ({
      name: it.name,
      quantity: it.quantity,
      price: it.price,
      size: it.size,
      color: it.color,
      image: it.image,
    })),
    siteUrl: input.origin,
  }).catch(() => {});

  sendMetaCapiPurchase({
    orderNumber: createdOrder.orderNumber,
    totalAmount: createdOrder.totalAmount,
    customerEmail: createdOrder.customerEmail,
    customerPhone: createdOrder.customerPhone,
    city: createdOrder.shippingAddress.district,
    items: createdOrder.items.map((it) => ({
      id: String(it.productId || it.id),
      quantity: it.quantity,
      price: it.price,
    })),
  }).catch(() => {});

  return { order: createdOrder };
}

/**
 * Atomically restores reserved stock for a failed/cancelled order (idempotent via `stockDeducted` flag).
 */
export async function restoreOrderStockServer(
  orderId: string,
  reason: string
): Promise<boolean> {
  if (!isAdminSdkConfigured() || !orderId) return false;
  const db = getAdminDb();
  const orderRef = db.collection("orders").doc(orderId);

  return await db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) return false;
    const order = orderSnap.data() || {};
    if (!order.stockDeducted) return false; // Already restored — idempotent!

    const items = Array.isArray(order.items) ? order.items : [];
    const productCache = new Map<
      string,
      { ref: FirebaseFirestore.DocumentReference; data: Record<string, any> }
    >();

    for (const item of items) {
      const pid = item.productId || "";
      if (!pid) continue;
      let cached = productCache.get(pid);
      if (!cached) {
        const ref = db.collection("products").doc(pid);
        const snap = await tx.get(ref);
        if (!snap.exists) continue;
        cached = { ref, data: JSON.parse(JSON.stringify(snap.data() || {})) };
        productCache.set(pid, cached);
      }

      const qty = Math.max(1, Number(item.quantity) || 1);
      const p = cached.data;
      if (Array.isArray(p.variants) && p.variants.length > 0) {
        const vIdx = p.variants.findIndex(
          (v: any) =>
            String(v.color || "").toLowerCase() === String(item.color || "").toLowerCase() &&
            String(v.size || "").toLowerCase() === String(item.size || "").toLowerCase()
        );
        if (vIdx >= 0) {
          p.variants[vIdx].stockCount = Number(p.variants[vIdx].stockCount || 0) + qty;
          p.variants[vIdx].inStock = true;
          p.stockCount = p.variants.reduce(
            (sum: number, v: any) => sum + Math.max(0, Number(v.stockCount) || 0),
            0
          );
          p.inStock = p.stockCount > 0;
        } else {
          p.stockCount = Number(p.stockCount || 0) + qty;
          p.inStock = true;
        }
      } else {
        p.stockCount = Number(p.stockCount || 0) + qty;
        p.inStock = true;
      }
    }

    for (const { ref, data } of productCache.values()) {
      tx.update(ref, {
        stockCount: data.stockCount,
        inStock: data.inStock,
        ...(Array.isArray(data.variants) ? { variants: data.variants } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    tx.update(orderRef, {
      stockDeducted: false,
      stockRestoredReason: reason,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return true;
  });
}
