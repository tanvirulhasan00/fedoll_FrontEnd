import { redirect, type LoaderFunctionArgs, type ActionFunctionArgs } from "react-router";
import { FieldValue } from "firebase-admin/firestore";
import { getServerPaymentConfig } from "~/services/bkashConfig.server";
import { executeBkashPayment } from "~/services/bkashService";
import { getAdminDb, isAdminSdkConfigured } from "~/services/firebaseAdmin.server";
import { restoreOrderStockServer } from "~/services/checkout.server";
import { notifyOrderConfirmed } from "~/services/notifications.server";
import { sendMetaCapiPurchase } from "~/services/metaCapi.server";
import { createOrderReceiptToken } from "~/services/orderAccess.server";
import { normalizePaymentDate } from "~/firebase/payments";

async function resolveOrderServer(orderIdParam: string, paymentID: string) {
  const db = getAdminDb();
  if (orderIdParam) {
    const snap = await db.collection("orders").doc(orderIdParam).get();
    if (snap.exists) {
      return { id: snap.id, data: snap.data() || {} };
    }
  }
  if (paymentID) {
    const qSnap = await db
      .collection("orders")
      .where("bkashPaymentId", "==", paymentID)
      .limit(1)
      .get();
    if (!qSnap.empty) {
      return { id: qSnap.docs[0].id, data: qSnap.docs[0].data() || {} };
    }
  }
  return null;
}

async function handleBkashCallback(request: Request) {
  const url = new URL(request.url);
  const paymentID = (url.searchParams.get("paymentID") || "").trim();
  const status = (url.searchParams.get("status") || "").toLowerCase().trim();
  const orderIdParam = (url.searchParams.get("orderId") || "").trim();

  if (!isAdminSdkConfigured()) {
    return redirect(
      `/checkout?paymentStatus=failed&orderId=${encodeURIComponent(orderIdParam)}&reason=${encodeURIComponent("Server payment verifier is not configured.")}`
    );
  }

  const db = getAdminDb();
  const resolved = await resolveOrderServer(orderIdParam, paymentID);
  const resolvedOrderId = resolved?.id || orderIdParam;
  const order = resolved?.data || null;

  // Idempotency guard: if already verified paid, redirect directly to receipt without double-executing
  if (order && order.paymentStatus === "paid" && order.paymentDetails?.trxID) {
    const rt = createOrderReceiptToken(resolvedOrderId);
    return redirect(
      `/checkout?orderId=${encodeURIComponent(resolvedOrderId)}&paymentStatus=success&trxID=${encodeURIComponent(order.paymentDetails.trxID)}&rt=${encodeURIComponent(rt)}`
    );
  }

  const markFailedAndRestore = async (reason: string, cancelled: boolean) => {
    const nowIso = new Date().toISOString();
    if (resolvedOrderId) {
      await Promise.allSettled([
        db.collection("orders").doc(resolvedOrderId).update({
          paymentStatus: "pending",
          orderStatus: cancelled ? "cancelled" : "placed",
          paymentError: reason,
          updatedAt: FieldValue.serverTimestamp(),
        }),
        db.collection("payments").doc(`pay_${resolvedOrderId}`).set(
          {
            paymentId: paymentID || undefined,
            status: cancelled ? "cancelled" : "failed",
            failureReason: reason,
            updatedAt: nowIso,
          },
          { merge: true }
        ),
        restoreOrderStockServer(resolvedOrderId, reason),
      ]);
    }
  };

  // 1. Handle Cancelled / Failed callbacks + restore reserved stock atomically
  if (status === "cancel" || status === "cancelled") {
    await markFailedAndRestore("Customer cancelled the bKash payment window.", true);
    return redirect(
      `/checkout?paymentStatus=cancelled&orderId=${encodeURIComponent(resolvedOrderId)}`
    );
  }

  if (status === "failure" || status === "failed") {
    await markFailedAndRestore("bKash transaction declined or failed.", false);
    return redirect(
      `/checkout?paymentStatus=failed&orderId=${encodeURIComponent(resolvedOrderId)}`
    );
  }

  // 2. Execute verified bKash payment server-side
  if (status === "success" && paymentID) {
    try {
      const { bkash: bkashConfig } = await getServerPaymentConfig();
      const executeRes = await executeBkashPayment({
        config: bkashConfig,
        paymentId: paymentID,
      });

      if (executeRes.statusCode !== "0000" || !executeRes.trxID) {
        const errorMsg = executeRes.statusMessage || "bKash transaction was not completed.";
        await markFailedAndRestore(errorMsg, false);
        return redirect(
          `/checkout?paymentStatus=failed&orderId=${encodeURIComponent(resolvedOrderId)}&reason=${encodeURIComponent(errorMsg)}`
        );
      }

      // CRITICAL INTEGRITY CHECK: Confirm paid amount matches authoritative server order total
      const executedAmount = executeRes.amount ? parseFloat(executeRes.amount) : NaN;
      const expectedAmount = order ? Number(order.totalAmount) : NaN;
      if (
        Number.isFinite(expectedAmount) &&
        Number.isFinite(executedAmount) &&
        Math.abs(executedAmount - expectedAmount) > 0.5
      ) {
        const mismatchMsg = `Payment amount mismatch (paid ৳${executedAmount}, expected ৳${expectedAmount}). Flagged for manual verification.`;
        console.error("[bKash Callback] AMOUNT MISMATCH:", {
          orderId: resolvedOrderId,
          paymentID,
          trxID: executeRes.trxID,
          executedAmount,
          expectedAmount,
        });
        await db.collection("orders").doc(resolvedOrderId).update({
          paymentError: mismatchMsg,
          updatedAt: FieldValue.serverTimestamp(),
        });
        return redirect(
          `/checkout?paymentStatus=failed&orderId=${encodeURIComponent(resolvedOrderId)}&reason=${encodeURIComponent(mismatchMsg)}`
        );
      }

      const paymentDetails = {
        gateway: "bkash" as const,
        paymentId: executeRes.paymentID || paymentID,
        trxID: executeRes.trxID,
        transactionStatus: executeRes.transactionStatus || "Completed",
        amount: Number.isFinite(executedAmount) ? executedAmount : expectedAmount,
        currency: executeRes.currency || "BDT",
        customerMsisdn: executeRes.customerMsisdn || "",
        paymentExecuteTime: normalizePaymentDate(executeRes.paymentExecuteTime),
        merchantInvoiceNumber: executeRes.merchantInvoiceNumber || order?.orderNumber || resolvedOrderId,
        isSandbox: bkashConfig.isSandbox,
      };

      const nowIso = new Date().toISOString();
      if (resolvedOrderId) {
        await Promise.all([
          db.collection("orders").doc(resolvedOrderId).update({
            paymentStatus: "paid",
            orderStatus: "confirmed",
            paymentDetails,
            paymentError: FieldValue.delete(),
            updatedAt: FieldValue.serverTimestamp(),
          }),
          db.collection("payments").doc(`pay_${resolvedOrderId}`).set(
            {
              id: `pay_${resolvedOrderId}`,
              orderId: resolvedOrderId,
              orderNumber: order?.orderNumber || resolvedOrderId,
              gateway: "bkash",
              paymentId: paymentDetails.paymentId,
              trxID: paymentDetails.trxID,
              amount: paymentDetails.amount,
              currency: "BDT",
              customerMsisdn: paymentDetails.customerMsisdn,
              status: "completed",
              isSandbox: bkashConfig.isSandbox,
              paidAt: paymentDetails.paymentExecuteTime,
              updatedAt: nowIso,
            },
            { merge: true }
          ),
        ]);
      }

      // Send confirmed SMS / Email (Customer Invoice + Admin Alert) / Telegram & Meta CAPI Purchase non-blockingly
      if (order) {
        const addr = order.shippingAddress || {};
        notifyOrderConfirmed({
          orderId: resolvedOrderId,
          orderNumber: String(order.orderNumber || resolvedOrderId),
          customerName: String(order.customerName || "Customer"),
          customerPhone: String(order.customerPhone || ""),
          customerEmail: String(order.customerEmail || ""),
          streetAddress: String(addr.streetAddress || addr.street || ""),
          city: String(addr.city || ""),
          subDistrict: addr.subDistrict ? String(addr.subDistrict) : undefined,
          district: String(addr.district || "Dhaka"),
          subtotal: Number(order.subtotal || 0),
          discount: Number(order.discount || 0),
          shippingFee: Number(order.shippingFee || 0),
          totalAmount: Number(order.totalAmount || paymentDetails.amount || 0),
          paymentMethod: "bkash",
          paymentStatus: "paid",
          trxID: paymentDetails.trxID,
          estimatedDeliveryDate: order.estimatedDeliveryDate,
          notes: order.notes || addr.notes,
          items: Array.isArray(order.items)
            ? order.items.map((it: any) => ({
                name: String(it.name || "Garment"),
                quantity: Number(it.quantity || 1),
                price: Number(it.price || 0),
                size: it.size,
                color: it.color,
                image: it.image,
              }))
            : [],
          siteUrl: new URL(request.url).origin,
        }).catch(() => {});

        sendMetaCapiPurchase({
          orderNumber: String(order.orderNumber || resolvedOrderId),
          totalAmount: Number(order.totalAmount || paymentDetails.amount || 0),
          customerEmail: String(order.customerEmail || ""),
          customerPhone: String(order.customerPhone || ""),
          city: order.shippingAddress?.district,
          items: Array.isArray(order.items)
            ? order.items.map((it: any) => ({
                id: String(it.productId || it.id || ""),
                quantity: Number(it.quantity || 1),
                price: Number(it.price || 0),
              }))
            : [],
        }).catch(() => {});
      }

      const rt = createOrderReceiptToken(resolvedOrderId);
      return redirect(
        `/checkout?orderId=${encodeURIComponent(resolvedOrderId)}&paymentStatus=success&trxID=${encodeURIComponent(executeRes.trxID)}&rt=${encodeURIComponent(rt)}`
      );
    } catch (err: any) {
      console.error("Error executing bKash payment callback:", err);
      const errMsg = err?.message || "Payment execution exception occurred.";
      await markFailedAndRestore(errMsg, false);
      return redirect(
        `/checkout?paymentStatus=failed&orderId=${encodeURIComponent(resolvedOrderId)}&reason=${encodeURIComponent(errMsg)}`
      );
    }
  }

  return redirect(
    `/checkout?paymentStatus=unknown&orderId=${encodeURIComponent(resolvedOrderId)}`
  );
}

export async function loader({ request }: LoaderFunctionArgs) {
  return handleBkashCallback(request);
}

export async function action({ request }: ActionFunctionArgs) {
  return handleBkashCallback(request);
}
