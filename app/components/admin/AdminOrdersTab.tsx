import React, { useState, useMemo, useEffect } from "react";
import {
  MagnifyingGlassIcon,
  EyeIcon,
  TrashIcon,
  TruckIcon,
  PrinterIcon,
  XMarkIcon,
  ShieldCheckIcon,
  CheckCircleIcon,
  EnvelopeIcon,
  DocumentDuplicateIcon,
  ArrowPathIcon,
  TagIcon,
  ExclamationTriangleIcon,
  XCircleIcon,
  ClockIcon,
} from "@heroicons/react/24/outline";
import { LockClosedIcon, LockOpenIcon } from "@heroicons/react/24/solid";
import { Dialog, DialogPanel, DialogTitle, Transition, TransitionChild } from "@headlessui/react";
import { toast } from "sonner";
import { useAppSelector } from "~/redux/hooks/hook";
import type { Order, OrderStatus, StoreGeneralSettings, ShippingProvider } from "~/firebase";
import {
  updateOrderStatusInFirestore,
  deleteOrderInFirestore,
  reviewOrderCancellationInFirestore,
  findPaymentByOrderId,
  updatePaymentRecordStatus,
  recordCodPaymentInitiated,
  formatPaymentTimestamp,
  isOrderBkashPaid,
  normalizeRole,
} from "~/firebase";
import { Spinner } from "~/components/ui/spinner";
import OrderPackagingStickerModal from "./OrderPackagingStickerModal";
import { getAuthHeaders } from "~/lib/authHeaders";
import AdminPagination from "./AdminPagination";

interface AdminOrdersTabProps {
  orders: Order[];
  shippingProviders?: ShippingProvider[];
  onRefresh: () => void;
  storeSettings?: StoreGeneralSettings;
}

export const AdminOrdersTab: React.FC<AdminOrdersTabProps> = ({
  orders,
  shippingProviders,
  onRefresh,
  storeSettings,
}) => {
  const currentUser = useAppSelector((state) => state.auth.user);
  const currentRole = normalizeRole(currentUser?.role);
  const isAdmin = currentRole === "admin";

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStatus, setSelectedStatus] = useState<"all" | OrderStatus | "cancel_requests">("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, selectedStatus]);

  // Detail Modal State
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const isSelectedOrderBkashPaid = isOrderBkashPaid(selectedOrder);
  const isBkashLocked = isSelectedOrderBkashPaid && !isAdmin;

  const [isUpdating, setIsUpdating] = useState(false);
  const [bookingCourier, setBookingCourier] = useState<"steadfast" | "pathao" | null>(null);
  const [checkingRisk, setCheckingRisk] = useState(false);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [showManualCourier, setShowManualCourier] = useState(false);
  const [codRiskReport, setCodRiskReport] = useState<{
    riskLevel: "low" | "medium" | "high" | "new";
    successRatePercent: number | null;
    internalTotalOrders: number;
    internalDelivered: number;
    internalCancelled: number;
    recommendation: string;
  } | null>(null);
  const [statusDraft, setStatusDraft] = useState<OrderStatus>("placed");
  const handleBookRealCourier = async (courier: "steadfast" | "pathao") => {
    if (!selectedOrder) return;
    setBookingCourier(courier);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/courier/book", {
        method: "POST",
        headers,
        body: JSON.stringify({ orderId: selectedOrder.id, courier }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Failed to book parcel with ${courier}.`);
      }
      toast.success(
        `Booked with ${data.booking.courierName}! Tracking: ${data.booking.trackingCode}`
      );
      setSelectedOrder({
        ...selectedOrder,
        courierName: data.booking.courierName,
        trackingNumber: data.booking.trackingCode,
        courierTrackingUrl: data.booking.trackingUrl,
        orderStatus: "shipped",
      });
      onRefresh();
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Could not book parcel with courier.");
    } finally {
      setBookingCourier(null);
    }
  };

  const handleCheckCodRisk = async (phone: string) => {
    if (!phone) return;
    setCheckingRisk(true);
    setCodRiskReport(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/courier/fraud-check", {
        method: "POST",
        headers,
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok || !data?.report) {
        throw new Error(data?.error || "Could not check customer COD risk.");
      }
      setCodRiskReport(data.report);
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "COD risk check failed.");
    } finally {
      setCheckingRisk(false);
    }
  };

  const handleResendOrderEmail = async () => {
    if (!selectedOrder) return;
    if (!selectedOrder.customerEmail) {
      toast.error("This guest order has no email address on file.");
      return;
    }
    setResendingEmail(true);
    try {
      const headers = await getAuthHeaders();
      const emailType =
        selectedOrder.orderStatus === "shipped"
          ? "dispatched"
          : selectedOrder.orderStatus === "delivered"
          ? "delivered"
          : selectedOrder.orderStatus === "cancelled"
          ? "cancelled"
          : "confirmed";
      const res = await fetch("/api/admin/email", {
        method: "POST",
        headers,
        body: JSON.stringify({
          intent: "resend",
          orderId: selectedOrder.id,
          emailType,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "Could not send email.");
      }
      toast.success(
        `Email sent to ${data.sentTo} via ${String(data.provider || "email").toUpperCase()}!`
      );
    } catch (err: unknown) {
      toast.error((err as Error)?.message || "Failed to resend order email.");
    } finally {
      setResendingEmail(false);
    }
  };

  const [paymentDraft, setPaymentDraft] = useState<"pending" | "paid">("pending");
  const [courierDraft, setCourierDraft] = useState("");
  const [trackingDraft, setTrackingDraft] = useState("");
  const [statusNoteDraft, setStatusNoteDraft] = useState("");

  const defaultCouriers = [
    "Steadfast Courier",
    "Pathao Express",
    "RedX Express",
    "eCourier",
    "Paperfly",
  ];

  const availableCouriers = useMemo(() => {
    if (shippingProviders && shippingProviders.length > 0) {
      const activeNames = shippingProviders.filter((p) => p.active).map((p) => p.name);
      return activeNames.length > 0 ? activeNames : defaultCouriers;
    }
    return defaultCouriers;
  }, [shippingProviders]);

  // Cancellation Review State
  const [adminCancelNote, setAdminCancelNote] = useState("");
  const [isReviewingCancel, setIsReviewingCancel] = useState(false);

  // Packaging Sticker Modal State
  const [stickerOrder, setStickerOrder] = useState<Order | null>(null);
  const [isStickerOpen, setIsStickerOpen] = useState(false);

  // Delete Order Modal State
  const [orderToDelete, setOrderToDelete] = useState<Order | null>(null);
  const [isDeletingOrder, setIsDeletingOrder] = useState(false);

  const handleOpenSticker = (order: Order) => {
    setStickerOrder(order);
    setIsStickerOpen(true);
  };

  const handleCloseSticker = () => {
    setIsStickerOpen(false);
    setStickerOrder(null);
  };

  const handleOpenDetail = (order: Order) => {
    setSelectedOrder(order);
    setStatusDraft(order.orderStatus);
    setPaymentDraft(order.paymentStatus);
    setCourierDraft(order.courierName);
    setTrackingDraft(order.trackingNumber);
    setStatusNoteDraft("");
    setAdminCancelNote("");
  };

  const handleReviewCancellation = async (action: "approve" | "reject") => {
    if (!selectedOrder) return;

    if (action === "reject" && !adminCancelNote.trim()) {
      toast.error("Please provide a note or reason for declining the cancellation request (e.g. package already dispatched).");
      return;
    }

    setIsReviewingCancel(true);
    try {
      const updated = await reviewOrderCancellationInFirestore(
        selectedOrder.id,
        action,
        adminCancelNote.trim() || undefined
      );

      toast.success(
        action === "approve"
          ? `Order #${selectedOrder.orderNumber} cancellation approved and marked as CANCELLED.`
          : `Order #${selectedOrder.orderNumber} cancellation request declined.`
      );

      if (updated) {
        setSelectedOrder(updated);
        setStatusDraft(updated.orderStatus);
      }
      setAdminCancelNote("");
      onRefresh();
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Failed to review cancellation request.");
    } finally {
      setIsReviewingCancel(false);
    }
  };

  const handleCloseDetail = () => {
    setSelectedOrder(null);
  };

  const handleUpdateStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;

    if (isBkashLocked && paymentDraft !== selectedOrder.paymentStatus) {
      toast.error("Permission Denied: Only an Administrator can change the payment status of a verified bKash order.");
      setPaymentDraft(selectedOrder.paymentStatus);
      return;
    }

    setIsUpdating(true);
    try {
      const updated = await updateOrderStatusInFirestore(selectedOrder.id, statusDraft, {
        paymentStatus: isBkashLocked ? selectedOrder.paymentStatus : paymentDraft,
        courierName: courierDraft.trim(),
        trackingNumber: trackingDraft.trim(),
        note: statusNoteDraft.trim() || undefined,
        actorRole: currentRole,
      });

      // Synchronize status with payments collection only if not locked
      if (!isBkashLocked) {
        try {
          const existingPay = await findPaymentByOrderId(selectedOrder.id);
          if (existingPay) {
            await updatePaymentRecordStatus(
              existingPay.id,
              paymentDraft === "paid" ? "COMPLETED" : "PENDING"
            );
          } else if (paymentDraft === "paid") {
            const newPay = await recordCodPaymentInitiated({
              ...selectedOrder,
              paymentStatus: "paid",
            });
            await updatePaymentRecordStatus(newPay.id, "COMPLETED");
          }
        } catch (paySyncErr) {
          console.warn("Could not sync payment status update:", paySyncErr);
        }
      }

      toast.success(`Order #${selectedOrder.orderNumber} updated to "${statusDraft.toUpperCase()}"!`);
      if (updated) setSelectedOrder(updated);
      onRefresh();
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Failed to update order.");
    } finally {
      setIsUpdating(false);
    }
  };

  // Open Delete Order Confirmation Modal
  const handleOpenDeleteOrder = (order: Order) => {
    setOrderToDelete(order);
  };

  // Confirm Delete Order from Modal Alert
  const handleConfirmDeleteOrder = async () => {
    if (!orderToDelete) return;

    setIsDeletingOrder(true);
    try {
      await deleteOrderInFirestore(orderToDelete.id);
      toast.success(`Order #${orderToDelete.orderNumber} deleted.`);
      if (selectedOrder?.id === orderToDelete.id) setSelectedOrder(null);
      setOrderToDelete(null);
      onRefresh();
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Could not delete order.");
    } finally {
      setIsDeletingOrder(false);
    }
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied!`);
  };

  // Count pending cancellation requests
  const pendingCancelCount = orders.filter(
    (o) => o.cancellationRequest?.status === "pending"
  ).length;

  // Filter orders
  const filteredOrders = orders.filter((o) => {
    if (selectedStatus === "cancel_requests") {
      if (o.cancellationRequest?.status !== "pending") return false;
    } else if (selectedStatus !== "all" && o.orderStatus !== selectedStatus) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchNo = o.orderNumber.toLowerCase().includes(q);
      const matchTrack = o.trackingNumber.toLowerCase().includes(q);
      const matchCustomer = o.customerName.toLowerCase().includes(q);
      const matchEmail = o.customerEmail.toLowerCase().includes(q);
      const matchPhone = o.customerPhone.toLowerCase().includes(q);
      const matchReason = o.cancellationRequest?.reason.toLowerCase().includes(q);
      if (!matchNo && !matchTrack && !matchCustomer && !matchEmail && !matchPhone && !matchReason) {
        return false;
      }
    }
    return true;
  });

  const getStatusBadge = (status: OrderStatus) => {
    switch (status) {
      case "placed":
        return "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300";
      case "confirmed":
        return "bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300";
      case "processing":
        return "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300";
      case "shipped":
        return "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300";
      case "delivered":
        return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300";
      case "cancelled":
        return "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300";
      default:
        return "bg-stone-100 text-stone-800";
    }
  };

  return (
    <div className="space-y-6">
      {/* Header and Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-neutral-900 p-6 rounded-3xl border border-stone-200/80 dark:border-neutral-800 shadow-xs">
        <div>
          <h2 className="text-xl font-black text-gray-900 dark:text-white">
            Orders &amp; Courier Dispatch Control
          </h2>
          <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
            Process incoming orders, review customer cancellation requests, assign logistics partners, and manage dispatches.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 hover:bg-stone-50 dark:hover:bg-neutral-800 text-xs font-semibold text-gray-700 dark:text-neutral-200 transition cursor-pointer"
        >
          <ArrowPathIcon className="size-4" />
          <span>Refresh Orders</span>
        </button>
      </div>

      {/* Toolbar & Status Filters */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-neutral-900 p-4 rounded-2xl border border-stone-200/80 dark:border-neutral-800">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {[
            { key: "all", label: "All" },
            {
              key: "cancel_requests",
              label: "Cancel Requests",
              count: pendingCancelCount,
              highlight: pendingCancelCount > 0,
            },
            { key: "placed", label: "Placed" },
            { key: "confirmed", label: "Confirmed" },
            { key: "processing", label: "Processing" },
            { key: "shipped", label: "Shipped" },
            { key: "delivered", label: "Delivered" },
            { key: "cancelled", label: "Cancelled" },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setSelectedStatus(tab.key as any)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 ${
                selectedStatus === tab.key
                  ? "bg-stone-900 dark:bg-white text-white dark:text-stone-900 shadow-xs"
                  : tab.highlight
                  ? "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
                  : "bg-stone-100 dark:bg-neutral-800 text-gray-600 dark:text-neutral-300 hover:bg-stone-200"
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && tab.count > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative min-w-[260px]">
          <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Order #, customer, phone..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-stone-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-orange-600"
          />
        </div>
      </div>

      {/* Orders Table */}
      <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/80 dark:border-neutral-800 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-gray-600 dark:text-neutral-300">
            <thead className="bg-stone-50 dark:bg-neutral-800/60 uppercase text-[10px] font-bold text-gray-500 dark:text-neutral-400 tracking-wider border-b border-gray-100 dark:border-neutral-800">
              <tr>
                <th className="py-3 px-4">Order #</th>
                <th className="py-3 px-4">Placed Date</th>
                <th className="py-3 px-4">Customer Details</th>
                <th className="py-3 px-4">Courier &amp; Tracking</th>
                <th className="py-3 px-4">Total Amount</th>
                <th className="py-3 px-4">Payment</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-neutral-800">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-gray-400">
                    No orders matching selected criteria.
                  </td>
                </tr>
              ) : (
                filteredOrders
                  .slice((page - 1) * pageSize, page * pageSize)
                  .map((o) => (
                  <tr key={o.id} className="hover:bg-stone-50/50 dark:hover:bg-neutral-800/30">
                    <td className="py-3.5 px-4 font-mono font-bold text-gray-900 dark:text-white">
                      <div className="flex flex-col gap-1">
                        <span>#{o.orderNumber}</span>
                        {o.cancellationRequest?.status === "pending" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-700 animate-pulse w-max">
                            ⚠️ Cancel Req
                          </span>
                        )}
                        {o.cancellationRequest?.status === "rejected" && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[9px] font-semibold bg-stone-100 text-stone-600 dark:bg-neutral-800 dark:text-neutral-400 w-max">
                            Cancel Declined
                          </span>
                        )}
                        {o.cancellationRequest?.status === "approved" && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[9px] font-semibold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 w-max">
                            Cancel Approved
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 text-[11px] text-gray-500">
                      {new Date(o.createdAt).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-gray-900 dark:text-white truncate max-w-[140px]">
                        {o.customerName}
                      </div>
                      <span className="text-[11px] text-gray-400 truncate block max-w-[140px]">
                        {o.customerPhone}
                      </span>
                    </td>

                    <td className="py-3.5 px-4">
                      {o.courierName &&
                      o.courierName !== "Pending Assignment" &&
                      o.courierName !== "Unassigned" ? (
                        <div>
                          <span className="font-semibold text-gray-800 dark:text-neutral-200 block text-[11px]">
                            {o.courierName}
                          </span>
                          <span className="font-mono text-orange-600 dark:text-orange-400 text-[10px]">
                            {o.trackingNumber}
                          </span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenDetail(o)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold border border-amber-300 dark:border-amber-700/60 hover:bg-amber-200 dark:hover:bg-amber-900/60 transition cursor-pointer shadow-2xs"
                          title="Click to assign courier partner"
                        >
                          <TruckIcon className="size-3" />
                          <span>Assign Courier</span>
                        </button>
                      )}
                    </td>

                    <td className="py-3.5 px-4 font-bold text-gray-900 dark:text-white">
                      ৳{o.totalAmount.toLocaleString()}
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="uppercase font-semibold block text-[11px]">
                          {o.paymentMethod}
                        </span>
                        {isOrderBkashPaid(o) && (
                          <span
                            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                              isAdmin
                                ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                                : "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                            }`}
                            title={
                              isAdmin
                                ? "Verified bKash Payment — Admin override available"
                                : "Verified bKash Payment — Locked (Only Admin can modify payment status)"
                            }
                          >
                            <LockClosedIcon className="size-2.5 shrink-0" />
                            <span>{isAdmin ? "bKash Paid" : "Locked"}</span>
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-[10px] font-bold capitalize ${
                          o.paymentStatus === "paid"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {o.paymentStatus}
                      </span>
                      {o.paymentDetails?.trxID && (
                        <span
                          className="block font-mono text-[9px] text-[#E2136E] font-bold truncate max-w-[120px]"
                          title={`bKash TrxID: ${o.paymentDetails.trxID}`}
                        >
                          TrxID: {o.paymentDetails.trxID}
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${getStatusBadge(
                          o.orderStatus
                        )}`}
                      >
                        {o.orderStatus}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenSticker(o)}
                          className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-neutral-700 hover:bg-orange-50 dark:hover:bg-orange-950/30 text-gray-800 dark:text-neutral-200 hover:text-orange-600 dark:hover:text-orange-400 font-bold text-[11px] transition cursor-pointer flex items-center gap-1 shadow-2xs"
                          title="Print Shipping Sticker / Parcel Label"
                        >
                          <PrinterIcon className="size-3.5 text-orange-600 dark:text-orange-400" />
                          <span className="hidden sm:inline">Sticker</span>
                        </button>
                        {o.cancellationRequest?.status === "pending" ? (
                          <button
                            type="button"
                            onClick={() => handleOpenDetail(o)}
                            className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] transition cursor-pointer flex items-center gap-1 shadow-xs"
                            title="Review customer cancellation request"
                          >
                            <ExclamationTriangleIcon className="size-3.5" />
                            <span>Review Req</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleOpenDetail(o)}
                            className="px-2.5 py-1 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-[11px] transition cursor-pointer flex items-center gap-1"
                          >
                            <EyeIcon className="size-3.5" />
                            <span>Manage</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenDeleteOrder(o)}
                          className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 transition cursor-pointer"
                          title="Delete order"
                        >
                          <TrashIcon className="size-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 pb-4">
          <AdminPagination
            page={page}
            pageSize={pageSize}
            totalItems={filteredOrders.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      </div>

      {/* Order Management & Invoice Detail Modal */}
      <Transition show={!!selectedOrder} as={React.Fragment}>
        <Dialog as="div" className="relative z-50 font-sans" onClose={handleCloseDetail}>
          <TransitionChild
            as={React.Fragment}
            enter="ease-out duration-300"
            enterFrom="opacity-0"
            enterTo="opacity-100"
            leave="ease-in duration-200"
            leaveFrom="opacity-100"
            leaveTo="opacity-0"
          >
            <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" />
          </TransitionChild>

          <div className="fixed inset-0 z-50 overflow-y-auto">
            <div className="flex min-h-full items-center justify-center p-4 text-center sm:p-6">
              <TransitionChild
                as={React.Fragment}
                enter="ease-out duration-300"
                enterFrom="opacity-0 scale-95"
                enterTo="opacity-100 scale-100"
                leave="ease-in duration-200"
                leaveFrom="opacity-100 scale-100"
                leaveTo="opacity-0 scale-95"
              >
                <DialogPanel className="w-full max-w-3xl transform overflow-hidden rounded-3xl bg-white dark:bg-neutral-900 p-6 sm:p-8 text-left shadow-2xl transition-all border border-stone-200/80 dark:border-neutral-800 text-gray-900 dark:text-white">
                  {selectedOrder && (
                    <div className="space-y-6">
                      {/* Modal Top Header */}
                      <div className="flex items-center justify-between pb-4 border-b border-gray-100 dark:border-neutral-800">
                        <div>
                          <div className="flex items-center gap-2">
                            <DialogTitle className="text-xl font-black text-gray-900 dark:text-white font-mono">
                              Order #{selectedOrder.orderNumber}
                            </DialogTitle>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${getStatusBadge(
                                selectedOrder.orderStatus
                              )}`}
                            >
                              {selectedOrder.orderStatus}
                            </span>
                          </div>
                          <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
                            Customer: {selectedOrder.customerName} ({selectedOrder.customerEmail})
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={resendingEmail || !selectedOrder.customerEmail}
                            onClick={handleResendOrderEmail}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-neutral-700 hover:bg-stone-100 dark:hover:bg-neutral-800 text-gray-800 dark:text-neutral-200 text-xs font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            title={
                              selectedOrder.customerEmail
                                ? `Resend order email to ${selectedOrder.customerEmail}`
                                : "No customer email on this guest order"
                            }
                          >
                            <EnvelopeIcon className="size-4 text-orange-600" />
                            <span>{resendingEmail ? "Sending..." : "Resend Email"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenSticker(selectedOrder)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition cursor-pointer shadow-xs"
                            title="Print Packaging & Courier Shipping Sticker"
                          >
                            <PrinterIcon className="size-4" />
                            <span>Print Sticker</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleCloseDetail}
                            className="size-8 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-900 dark:hover:text-white"
                          >
                            <XMarkIcon className="size-5" />
                          </button>
                        </div>
                      </div>

                      {/* Customer Cancellation Request Review Card */}
                      {selectedOrder.cancellationRequest && (
                        <div
                          className={`p-5 rounded-2xl border text-xs space-y-4 ${
                            selectedOrder.cancellationRequest.status === "pending"
                              ? "bg-amber-50/90 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 shadow-sm"
                              : selectedOrder.cancellationRequest.status === "approved"
                              ? "bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60"
                              : "bg-stone-50 dark:bg-neutral-950 border-stone-200 dark:border-neutral-800"
                          }`}
                        >
                          <div className="flex items-center justify-between pb-3 border-b border-black/5 dark:border-white/5">
                            <div className="flex items-center gap-2.5">
                              {selectedOrder.cancellationRequest.status === "pending" ? (
                                <div className="p-2 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-600 dark:text-amber-400">
                                  <ExclamationTriangleIcon className="size-5 shrink-0" />
                                </div>
                              ) : selectedOrder.cancellationRequest.status === "approved" ? (
                                <div className="p-2 rounded-xl bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-400">
                                  <CheckCircleIcon className="size-5 shrink-0" />
                                </div>
                              ) : (
                                <div className="p-2 rounded-xl bg-stone-200 dark:bg-neutral-800 text-stone-500">
                                  <XCircleIcon className="size-5 shrink-0" />
                                </div>
                              )}
                              <div>
                                <h4 className="font-black text-sm text-gray-900 dark:text-white">
                                  {selectedOrder.cancellationRequest.status === "pending"
                                    ? "Customer Cancellation Request (Action Required)"
                                    : selectedOrder.cancellationRequest.status === "approved"
                                    ? "Cancellation Request Approved"
                                    : "Cancellation Request Declined"}
                                </h4>
                                <p className="text-[11px] text-gray-500 dark:text-neutral-400">
                                  Submitted on{" "}
                                  {new Date(
                                    selectedOrder.cancellationRequest.requestedAt
                                  ).toLocaleString()}
                                </p>
                              </div>
                            </div>

                            <span
                              className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] uppercase border ${
                                selectedOrder.cancellationRequest.status === "pending"
                                  ? "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-900 dark:text-amber-100"
                                  : selectedOrder.cancellationRequest.status === "approved"
                                  ? "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950 dark:text-rose-300"
                                  : "bg-stone-200 text-stone-700 border-stone-300 dark:bg-neutral-800 dark:text-neutral-300"
                              }`}
                            >
                              {selectedOrder.cancellationRequest.status}
                            </span>
                          </div>

                          {/* Reason details */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white/70 dark:bg-neutral-900/70 p-3.5 rounded-xl border border-black/5 dark:border-white/5">
                            <div>
                              <span className="text-[10px] uppercase font-bold text-gray-400 block mb-0.5">
                                Primary Reason:
                              </span>
                              <p className="font-bold text-gray-900 dark:text-white">
                                {selectedOrder.cancellationRequest.reason}
                              </p>
                            </div>
                            <div>
                              <span className="text-[10px] uppercase font-bold text-gray-400 block mb-0.5">
                                Customer's Detailed Note:
                              </span>
                              <p className="text-gray-700 dark:text-neutral-300 italic">
                                "{selectedOrder.cancellationRequest.details || "No explanation provided."}"
                              </p>
                            </div>
                          </div>

                          {/* If already reviewed */}
                          {selectedOrder.cancellationRequest.status !== "pending" && (
                            <div className="text-xs text-gray-600 dark:text-neutral-300 pt-1">
                              <span className="font-bold text-gray-800 dark:text-neutral-200">
                                Admin Decision Note:{" "}
                              </span>
                              <span>
                                {selectedOrder.cancellationRequest.adminNote || "No note recorded."}
                              </span>
                              {selectedOrder.cancellationRequest.reviewedAt && (
                                <span className="text-[11px] text-gray-400 block mt-0.5">
                                  Reviewed on:{" "}
                                  {new Date(
                                    selectedOrder.cancellationRequest.reviewedAt
                                  ).toLocaleString()}
                                </span>
                              )}
                            </div>
                          )}

                          {/* If Pending: Admin Action Controls */}
                          {selectedOrder.cancellationRequest.status === "pending" && (
                            <div className="pt-2 border-t border-amber-200/60 dark:border-amber-800/40 space-y-3">
                              <div>
                                <label className="block font-bold text-gray-800 dark:text-neutral-200 mb-1">
                                  Admin Decision / Restock / Logistics Note:
                                </label>
                                <input
                                  type="text"
                                  value={adminCancelNote}
                                  onChange={(e) => setAdminCancelNote(e.target.value)}
                                  placeholder="e.g. Items returned to inventory / Declined: parcel already picked up by Steadfast Courier"
                                  className="w-full px-3 py-2 bg-white dark:bg-neutral-800 border border-amber-300 dark:border-neutral-700 rounded-xl text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                                />
                              </div>

                              <div className="flex flex-wrap items-center justify-end gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => handleReviewCancellation("reject")}
                                  disabled={isReviewingCancel}
                                  className="px-4 py-2 rounded-xl border border-stone-300 dark:border-neutral-700 hover:bg-stone-100 dark:hover:bg-neutral-800 text-stone-700 dark:text-neutral-200 font-bold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                  <XMarkIcon className="size-4 text-stone-500" />
                                  <span>Decline Cancellation</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleReviewCancellation("approve")}
                                  disabled={isReviewingCancel}
                                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold transition shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                  {isReviewingCancel ? (
                                    <>
                                      <Spinner className="size-4" />
                                      <span>Processing...</span>
                                    </>
                                  ) : (
                                    <>
                                      <CheckCircleIcon className="size-4" />
                                      <span>Approve &amp; Cancel Order</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Recipient & Courier Logistics Box */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-2xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/60 dark:border-neutral-800 text-xs">
                        <div>
                          <span className="text-[10px] uppercase font-bold text-gray-400 block mb-1">
                            Shipping Destination:
                          </span>
                          <p className="font-bold text-gray-900 dark:text-white">
                            {selectedOrder.shippingAddress.fullName}
                          </p>
                          <p className="text-gray-600 dark:text-neutral-300">
                            {selectedOrder.shippingAddress.streetAddress}
                          </p>
                          <p className="text-gray-600 dark:text-neutral-300">
                            {[
                              selectedOrder.shippingAddress.city,
                              selectedOrder.shippingAddress.subDistrict,
                              selectedOrder.shippingAddress.district,
                            ]
                              .filter(Boolean)
                              .filter(
                                (v, i, arr) =>
                                  arr.findIndex((x) => x!.toLowerCase() === v!.toLowerCase()) === i
                              )
                              .join(", ")}
                          </p>
                          <p className="text-gray-500 font-mono mt-1">
                            Phone: {selectedOrder.shippingAddress.phoneNumber}
                          </p>
                          {selectedOrder.shippingAddress.notes && (
                            <p className="text-orange-600 dark:text-orange-400 italic text-[11px] mt-1">
                              Note: {selectedOrder.shippingAddress.notes}
                            </p>
                          )}
                        </div>

                        <div>
                          <span className="text-[10px] uppercase font-bold text-gray-400 block mb-1">
                            Assigned Courier Logistics:
                          </span>
                          {selectedOrder.courierName &&
                          selectedOrder.courierName !== "Pending Assignment" &&
                          selectedOrder.courierName !== "Unassigned" ? (
                            <>
                              <p className="font-bold text-gray-900 dark:text-white">
                                {selectedOrder.courierName}
                              </p>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="font-mono text-orange-600 dark:text-orange-400 font-bold">
                                  {selectedOrder.trackingNumber}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => copyToClipboard(selectedOrder.trackingNumber, "Tracking Code")}
                                  className="text-gray-400 hover:text-gray-600"
                                >
                                  <DocumentDuplicateIcon className="size-3.5" />
                                </button>
                              </div>
                            </>
                          ) : (
                            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 text-[11px] text-amber-900 dark:text-amber-200 space-y-0.5">
                              <span className="font-bold flex items-center gap-1 text-amber-700 dark:text-amber-400">
                                <ExclamationTriangleIcon className="size-3.5 shrink-0" />
                                Courier Partner Not Yet Assigned
                              </span>
                              <p className="text-[10px] text-amber-700/80 dark:text-amber-400/80 leading-snug">
                                Click <strong>Book Steadfast</strong> or <strong>Book Pathao</strong> below for 1-click live API consignment booking.
                              </p>
                            </div>
                          )}
                          <p className="text-gray-500 text-[11px] mt-1.5">
                            Estimated: {selectedOrder.estimatedDeliveryDate}
                          </p>

                          {/* 1-Click Live Steadfast / Pathao Booking + COD Risk Check */}
                          <div className="pt-2.5 mt-2.5 border-t border-stone-200/60 dark:border-neutral-800 space-y-2">
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                disabled={bookingCourier !== null}
                                onClick={() => handleBookRealCourier("steadfast")}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                              >
                                {bookingCourier === "steadfast" ? "Booking..." : "Book Steadfast"}
                              </button>
                              <button
                                type="button"
                                disabled={bookingCourier !== null}
                                onClick={() => handleBookRealCourier("pathao")}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                              >
                                {bookingCourier === "pathao" ? "Booking..." : "Book Pathao"}
                              </button>
                              <button
                                type="button"
                                disabled={checkingRisk}
                                onClick={() =>
                                  handleCheckCodRisk(
                                    selectedOrder.shippingAddress.phoneNumber ||
                                      selectedOrder.customerPhone
                                  )
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-neutral-700 hover:bg-stone-100 dark:hover:bg-neutral-800 text-stone-700 dark:text-neutral-200 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                              >
                                {checkingRisk ? "Checking..." : "Check COD Risk"}
                              </button>
                            </div>

                            {codRiskReport && (
                              <div
                                className={`p-2 rounded-xl border text-[11px] leading-snug ${
                                  codRiskReport.riskLevel === "high"
                                    ? "bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-200"
                                    : codRiskReport.riskLevel === "medium"
                                    ? "bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-200"
                                    : "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-200"
                                }`}
                              >
                                <p className="font-bold uppercase text-[10px]">
                                  COD Risk: {codRiskReport.riskLevel}
                                  {codRiskReport.successRatePercent !== null
                                    ? ` (${codRiskReport.successRatePercent}% delivered)`
                                    : ` (${codRiskReport.internalTotalOrders} prior orders)`}
                                </p>
                                <p className="mt-0.5">{codRiskReport.recommendation}</p>
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() => handleOpenSticker(selectedOrder)}
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                            >
                              <TagIcon className="size-3.5" />
                              <span>Print Courier Packaging Sticker &rarr;</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Order Items Table */}
                      <div className="space-y-3">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                          Ordered Garments ({selectedOrder.items.length})
                        </h4>
                        <div className="divide-y divide-gray-100 dark:divide-neutral-800 border border-gray-100 dark:border-neutral-800 rounded-2xl overflow-hidden">
                          {selectedOrder.items.map((item, idx) => (
                            <div key={idx} className="flex items-center justify-between p-3 text-xs">
                              <div className="flex items-center gap-3">
                                <img
                                  src={item.image || "https://images.unsplash.com/photo-1544441893-675973e31985?auto=format&fit=crop&w=100&q=80"}
                                  alt={item.name}
                                  className="size-12 rounded-lg object-cover bg-stone-100"
                                />
                                <div>
                                  <p className="font-bold text-gray-900 dark:text-white">
                                    {item.name}
                                  </p>
                                  <span className="text-[11px] text-gray-400">
                                    Qty: {item.quantity} {item.size ? `• Size: ${item.size}` : ""}{" "}
                                    {item.color ? `• Color: ${item.color}` : ""}
                                  </span>
                                </div>
                              </div>
                              <span className="font-bold text-gray-900 dark:text-white font-mono">
                                ৳{(item.price * item.quantity).toLocaleString()}
                              </span>
                            </div>
                          ))}
                        </div>

                        {/* Summary Totals */}
                        <div className="p-3 bg-stone-50 dark:bg-neutral-950 rounded-xl space-y-1 text-xs">
                          <div className="flex justify-between text-gray-500">
                            <span>Subtotal:</span>
                            <span className="font-semibold text-gray-800 dark:text-neutral-200">
                              ৳{selectedOrder.subtotal.toLocaleString()}
                            </span>
                          </div>
                          {selectedOrder.discount > 0 && (
                            <div className="flex justify-between text-emerald-600">
                              <span>Promo Discount:</span>
                              <span>-৳{selectedOrder.discount.toLocaleString()}</span>
                            </div>
                          )}
                          <div className="flex justify-between text-gray-500">
                            <span>Courier Delivery Fee:</span>
                            <span>{selectedOrder.shippingFee === 0 ? "FREE" : `৳${selectedOrder.shippingFee}`}</span>
                          </div>
                          <div className="pt-2 border-t border-gray-200 dark:border-neutral-800 flex justify-between font-bold text-sm text-gray-900 dark:text-white">
                            <span>Grand Total Amount:</span>
                            <span className="text-orange-600 dark:text-orange-400">
                              ৳{selectedOrder.totalAmount.toLocaleString()} ({selectedOrder.paymentMethod.toUpperCase()})
                            </span>
                          </div>
                        </div>

                        {/* bKash Verification Box (if online payment) */}
                        {selectedOrder.paymentDetails && (
                          <div className="p-3.5 bg-pink-50/70 dark:bg-pink-950/20 border border-pink-200 dark:border-pink-900/40 rounded-xl space-y-2 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-[#E2136E] flex items-center gap-1.5">
                                <span className="size-2 rounded-full bg-[#E2136E]" />
                                <span>bKash Tokenized Payment Verified</span>
                              </span>
                              <div className="flex items-center gap-1.5">
                                {isSelectedOrderBkashPaid && (
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                                      isBkashLocked
                                        ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                                        : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                                    }`}
                                  >
                                    <LockClosedIcon className="size-3" />
                                    <span>{isBkashLocked ? "Protected (Admin Only)" : "Admin Unlocked"}</span>
                                  </span>
                                )}
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                    selectedOrder.paymentDetails.isSandbox
                                      ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                      : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                  }`}
                                >
                                  {selectedOrder.paymentDetails.isSandbox ? "Sandbox Simulator" : "Live Merchant"}
                                </span>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-pink-100 dark:border-pink-900/30">
                              <div>
                                <span className="text-gray-400 text-[10px] uppercase font-bold block">
                                  Transaction ID (TrxID)
                                </span>
                                <span className="font-mono font-bold text-gray-900 dark:text-white">
                                  {selectedOrder.paymentDetails.trxID}
                                </span>
                              </div>
                              <div>
                                <span className="text-gray-400 text-[10px] uppercase font-bold block">
                                  Payment ID
                                </span>
                                <span
                                  className="font-mono text-gray-700 dark:text-neutral-300 truncate block"
                                  title={selectedOrder.paymentDetails.paymentId}
                                >
                                  {selectedOrder.paymentDetails.paymentId}
                                </span>
                              </div>
                              <div>
                                <span className="text-gray-400 text-[10px] uppercase font-bold block">
                                  Customer Wallet
                                </span>
                                <span className="font-mono text-gray-800 dark:text-neutral-200">
                                  {selectedOrder.paymentDetails.customerMsisdn || selectedOrder.customerPhone}
                                </span>
                              </div>
                              <div>
                                <span className="text-gray-400 text-[10px] uppercase font-bold block">
                                  Payment Time
                                </span>
                                <span className="font-mono text-gray-800 dark:text-neutral-200">
                                  {formatPaymentTimestamp(
                                    selectedOrder.paymentDetails.paymentExecuteTime || selectedOrder.createdAt
                                  )}
                                </span>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Status Update Form */}
                      <form onSubmit={handleUpdateStatus} className="p-4 rounded-2xl bg-orange-50/50 dark:bg-orange-950/20 border border-orange-200/80 dark:border-orange-900/40 space-y-3 text-xs">
                        <div className="flex items-center gap-1.5 font-bold text-orange-900 dark:text-orange-300">
                          <ShieldCheckIcon className="size-4" />
                          <span>Admin Status &amp; Dispatch Updater</span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block font-semibold mb-1">
                              Update Order Status:
                            </label>
                            <select
                              value={statusDraft}
                              onChange={(e) => setStatusDraft(e.target.value as OrderStatus)}
                              className="w-full px-3 py-2 bg-white dark:bg-neutral-800 border border-orange-300 dark:border-neutral-700 rounded-xl font-bold focus:outline-none cursor-pointer"
                            >
                              <option value="placed">Placed</option>
                              <option value="confirmed">Confirmed &amp; Approved</option>
                              <option value="processing">Processing at Atelier</option>
                              <option value="shipped">Dispatched with Courier (Shipped)</option>
                              <option value="delivered">Delivered to Customer</option>
                              <option value="cancelled">Cancelled</option>
                            </select>
                          </div>

                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label className="block font-semibold">
                                Payment Status:
                              </label>
                              {isSelectedOrderBkashPaid && (
                                <span
                                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                    isBkashLocked
                                      ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                                      : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                                  }`}
                                >
                                  <LockClosedIcon className="size-3 shrink-0" />
                                  <span>{isBkashLocked ? "Locked (Admin Only)" : "Admin Unlocked"}</span>
                                </span>
                              )}
                            </div>
                            <select
                              value={paymentDraft}
                              onChange={(e) => setPaymentDraft(e.target.value as any)}
                              disabled={isBkashLocked}
                              className={`w-full px-3 py-2 bg-white dark:bg-neutral-800 border rounded-xl font-bold focus:outline-none transition ${
                                isBkashLocked
                                  ? "opacity-75 cursor-not-allowed bg-stone-100 dark:bg-neutral-900 border-rose-200 dark:border-rose-900/60 text-stone-600 dark:text-stone-400 select-none"
                                  : "border-orange-300 dark:border-neutral-700 cursor-pointer"
                              }`}
                            >
                              <option value="pending">Pending (COD on arrival)</option>
                              <option value="paid">Paid (bKash / Card Verified)</option>
                            </select>
                            {isBkashLocked && (
                              <p className="mt-1.5 text-[11px] text-rose-600 dark:text-rose-400 flex items-start gap-1 leading-snug">
                                <LockClosedIcon className="size-3.5 inline-block shrink-0 mt-0.5" />
                                <span>
                                  <strong>Verified bKash Payment:</strong> This order has a confirmed bKash transaction. Only an <strong>Administrator</strong> can modify or revert this payment status.
                                </span>
                              </p>
                            )}
                            {isSelectedOrderBkashPaid && isAdmin && (
                              <p className="mt-1 text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-medium">
                                <LockOpenIcon className="size-3 inline-block shrink-0" />
                                <span>Administrator privilege: you may modify or revert this bKash payment if required.</span>
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Collapsible Manual Courier Override (for RedX / Own Rider / Local Pickup) */}
                        <div className="pt-2 border-t border-orange-200/70 dark:border-orange-900/40">
                          <button
                            type="button"
                            onClick={() => setShowManualCourier((prev) => !prev)}
                            className="text-[11px] font-bold text-orange-700 dark:text-orange-400 hover:underline flex items-center gap-1.5 cursor-pointer"
                          >
                            <TruckIcon className="size-3.5" />
                            <span>
                              {showManualCourier
                                ? "Hide Manual Courier Override"
                                : "Manual Courier Entry (RedX / Own Rider / Custom Tracking)"}
                            </span>
                          </button>

                          {showManualCourier && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 pt-3 border-t border-orange-200/50 dark:border-orange-900/30">
                              <div>
                                <label className="block font-semibold mb-1">
                                  Manual Courier Name:
                                </label>
                                <div className="flex flex-wrap gap-1.5 mb-2">
                                  {availableCouriers.map((cName) => {
                                    const isSelected =
                                      courierDraft.toLowerCase().trim() ===
                                      cName.toLowerCase().trim();
                                    return (
                                      <button
                                        key={cName}
                                        type="button"
                                        onClick={() => setCourierDraft(cName)}
                                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer border ${
                                          isSelected
                                            ? "bg-orange-600 text-white border-orange-600 shadow-xs"
                                            : "bg-white dark:bg-neutral-800 text-gray-700 dark:text-neutral-300 border-gray-200 dark:border-neutral-700 hover:border-orange-500 hover:text-orange-600"
                                        }`}
                                      >
                                        {cName}
                                      </button>
                                    );
                                  })}
                                </div>
                                <input
                                  type="text"
                                  value={courierDraft}
                                  onChange={(e) => setCourierDraft(e.target.value)}
                                  placeholder="e.g. RedX Logistics or Own Rider"
                                  className="w-full px-3 py-2 bg-white dark:bg-neutral-800 border border-orange-300 dark:border-neutral-700 rounded-xl focus:outline-none font-medium"
                                />
                              </div>

                              <div>
                                <label className="block font-semibold mb-1">
                                  Official Consignment / Tracking Code:
                                </label>
                                <input
                                  type="text"
                                  value={trackingDraft}
                                  onChange={(e) => setTrackingDraft(e.target.value)}
                                  placeholder="Paste real consignment ID from courier"
                                  className="w-full px-3 py-2 bg-white dark:bg-neutral-800 border border-orange-300 dark:border-neutral-700 rounded-xl font-mono focus:outline-none"
                                />
                                <p className="text-[10px] text-gray-500 dark:text-neutral-400 mt-1">
                                  Only enter a real courier tracking ID (for Steadfast/Pathao use the 1-click booking buttons above).
                                </p>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="pt-2 flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => {
                              const target = selectedOrder;
                              setSelectedOrder(null);
                              handleOpenDeleteOrder(target);
                            }}
                            className="px-3.5 py-2 rounded-xl text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                            title="Delete this order"
                          >
                            <TrashIcon className="size-4" />
                            <span>Delete Order</span>
                          </button>

                          <button
                            type="submit"
                            disabled={isUpdating}
                            className="px-6 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 active:scale-98 text-white font-bold text-xs shadow-md transition flex items-center gap-1.5 cursor-pointer"
                          >
                            {isUpdating && <Spinner className="size-3.5 text-white" />}
                            <span>Save Status &amp; Push Milestone Updates</span>
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </DialogPanel>
              </TransitionChild>
            </div>
          </div>
        </Dialog>
      </Transition>

      {/* Packaging & Courier Shipping Sticker Modal */}
      <OrderPackagingStickerModal
        order={stickerOrder}
        isOpen={isStickerOpen}
        onClose={handleCloseSticker}
        storeSettings={storeSettings}
      />

      {/* Delete Order Confirmation Modal Alert */}
      <Transition appear show={!!orderToDelete} as={React.Fragment}>
        <Dialog
          as="div"
          className="relative z-50 font-sans"
          onClose={() => !isDeletingOrder && setOrderToDelete(null)}
        >
          <TransitionChild
            as={React.Fragment}
            enter="ease-out duration-300"
            enterFrom="opacity-0"
            enterTo="opacity-100"
            leave="ease-in duration-200"
            leaveFrom="opacity-100"
            leaveTo="opacity-0"
          >
            <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs" />
          </TransitionChild>

          <div className="fixed inset-0 overflow-y-auto">
            <div className="flex min-h-full items-center justify-center p-4 text-center sm:p-6">
              <TransitionChild
                as={React.Fragment}
                enter="ease-out duration-300"
                enterFrom="opacity-0 scale-95"
                enterTo="opacity-100 scale-100"
                leave="ease-in duration-200"
                leaveFrom="opacity-100 scale-100"
                leaveTo="opacity-0 scale-95"
              >
                <DialogPanel className="w-full max-w-md transform overflow-hidden rounded-3xl bg-white dark:bg-neutral-900 p-6 sm:p-8 text-left shadow-2xl transition-all border border-stone-200/80 dark:border-neutral-800 space-y-5 text-gray-900 dark:text-white">
                  {/* Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3.5">
                      <div className="size-12 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 ring-4 ring-rose-50 dark:ring-rose-950/20">
                        <ExclamationTriangleIcon className="size-6" />
                      </div>
                      <div>
                        <DialogTitle className="text-base font-bold text-gray-900 dark:text-white">
                          Delete Customer Order
                        </DialogTitle>
                        <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
                          This action permanently removes this order from Firestore.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isDeletingOrder}
                      onClick={() => setOrderToDelete(null)}
                      className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-lg hover:bg-stone-100 dark:hover:bg-neutral-800 transition cursor-pointer disabled:opacity-50"
                    >
                      <XMarkIcon className="size-5" />
                    </button>
                  </div>

                  {/* Order Preview Box */}
                  {orderToDelete && (
                    <div className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-800/60 border border-stone-200/80 dark:border-neutral-700/80 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-black text-gray-900 dark:text-white">
                          #{orderToDelete.orderNumber}
                        </span>
                        <span className="text-xs font-bold text-orange-600 dark:text-orange-400">
                          ৳{orderToDelete.totalAmount.toLocaleString()}
                        </span>
                      </div>

                      <div className="text-xs text-gray-600 dark:text-neutral-300">
                        <p className="font-semibold">{orderToDelete.customerName}</p>
                        <p className="text-[11px] text-gray-500 dark:text-neutral-400 font-mono">
                          {orderToDelete.customerPhone}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-stone-200/60 dark:border-neutral-700/60 flex items-center justify-between text-[11px]">
                        <span className="text-gray-500 dark:text-neutral-400">
                          {orderToDelete.items.length} item{orderToDelete.items.length > 1 ? "s" : ""} (
                          {orderToDelete.items.reduce((s, i) => s + i.quantity, 0)} pcs)
                        </span>
                        <span className="capitalize font-bold text-gray-700 dark:text-neutral-300">
                          Status: {orderToDelete.orderStatus}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Danger Notice */}
                  <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/50 text-xs text-rose-900 dark:text-rose-300 leading-relaxed">
                    Are you sure you want to permanently delete Order{" "}
                    <strong className="font-bold">#{orderToDelete?.orderNumber}</strong>? Once deleted, customer shipment history, tracking codes, and billing ledger entries cannot be restored.
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-gray-100 dark:border-neutral-800">
                    <button
                      type="button"
                      disabled={isDeletingOrder}
                      onClick={() => setOrderToDelete(null)}
                      className="px-4 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 text-gray-700 dark:text-neutral-300 font-semibold text-xs hover:bg-stone-50 dark:hover:bg-neutral-800 transition cursor-pointer disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isDeletingOrder}
                      onClick={handleConfirmDeleteOrder}
                      className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-98 text-white font-bold text-xs shadow-md transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isDeletingOrder ? (
                        <>
                          <Spinner className="size-3.5 text-white" />
                          <span>Deleting Order...</span>
                        </>
                      ) : (
                        <>
                          <TrashIcon className="size-3.5" />
                          <span>Delete Order</span>
                        </>
                      )}
                    </button>
                  </div>
                </DialogPanel>
              </TransitionChild>
            </div>
          </div>
        </Dialog>
      </Transition>
    </div>
  );
};

export default AdminOrdersTab;
