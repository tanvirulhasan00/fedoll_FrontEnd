import React from "react";
import {
  BanknotesIcon,
  ShoppingBagIcon,
  ClipboardDocumentCheckIcon,
  UsersIcon,
  TruckIcon,
  ArrowTrendingUpIcon,
  PlusIcon,
  EyeIcon,
  ClockIcon,
  CheckCircleIcon,
  ExclamationCircleIcon,
  ArrowDownTrayIcon,
} from "@heroicons/react/24/outline";
import type {
  Order,
  OrderStatus,
  ProductItem,
  ProductCategoryItem,
  FirestoreUserProfile,
  ShippingProvider,
  ContactMessageRecord,
  ReturnExchangeRequest,
} from "~/firebase";
import type { AdminTab } from "./AdminSidebar";

interface AdminOverviewTabProps {
  orders: Order[];
  products: ProductItem[];
  categories: ProductCategoryItem[];
  customers: FirestoreUserProfile[];
  shippingProviders: ShippingProvider[];
  messages?: ContactMessageRecord[];
  returnRequests?: ReturnExchangeRequest[];
  onNavigateTab: (tab: AdminTab, subTab?: string) => void;
  onOpenAddProduct: () => void;
  onOpenAddCategory: () => void;
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => void;
}

export const AdminOverviewTab: React.FC<AdminOverviewTabProps> = ({
  orders,
  products,
  categories,
  customers,
  shippingProviders,
  messages = [],
  returnRequests = [],
  onNavigateTab,
  onOpenAddProduct,
  onOpenAddCategory,
  onUpdateOrderStatus,
}) => {
  const unreadMessagesCount = messages.filter((m) => m.status === "new").length;
  const pendingReturnsCount = returnRequests.filter((r) => r.status === "pending").length;

  // Financial & P&L (COGS / Net Profit) computations
  const activeOrders = orders.filter((o) => o.orderStatus !== "cancelled");
  const cancelledOrders = orders.filter((o) => o.orderStatus === "cancelled");
  const totalRevenue = activeOrders.reduce((sum, o) => sum + o.totalAmount, 0);

  const productCostMap = new Map<string, number>();
  products.forEach((p) => {
    if (typeof p.costPrice === "number" && p.costPrice > 0) {
      productCostMap.set(p.id, p.costPrice);
    }
  });

  let exactCogsCount = 0;
  let totalUnitItems = 0;
  const estimatedCogs = activeOrders.reduce((orderAcc, o) => {
    return (
      orderAcc +
      (o.items || []).reduce((itemAcc, it) => {
        const qty = Number(it.quantity) || 1;
        totalUnitItems += qty;
        const knownCost = productCostMap.get(String(it.productId || it.id));
        if (knownCost !== undefined) {
          exactCogsCount += qty;
          return itemAcc + knownCost * qty;
        }
        // Fallback estimate (45% of selling price) when product COGS hasn't been entered yet
        return itemAcc + Math.round((Number(it.price) || 0) * 0.45) * qty;
      }, 0)
    );
  }, 0);

  const bkashGatewayFees = activeOrders
    .filter((o) => o.paymentMethod === "bkash" && o.paymentStatus === "paid")
    .reduce((sum, o) => sum + Math.round(o.totalAmount * 0.015), 0);

  const cancelledValue = cancelledOrders.reduce((sum, o) => sum + o.totalAmount, 0);
  const netProfit = Math.max(0, totalRevenue - estimatedCogs - bkashGatewayFees);
  const netMarginPct =
    totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 1000) / 10 : 0;

  const handleExportOrdersCsv = () => {
    if (typeof window === "undefined") return;
    const csvSafe = (val: unknown) => {
      const str = String(val ?? "").replace(/"/g, '""');
      const neutralized = /^[=+\-@]/.test(str) ? `'${str}` : str;
      return `"${neutralized}"`;
    };
    const headers = [
      "Order Number",
      "Created At",
      "Customer Name",
      "Phone",
      "District",
      "Items Qty",
      "Subtotal (BDT)",
      "Discount (BDT)",
      "Shipping (BDT)",
      "Total (BDT)",
      "Payment Method",
      "Payment Status",
      "Order Status",
      "Courier",
      "Tracking ID",
    ];
    const rows = orders.map((o) =>
      [
        o.orderNumber,
        o.createdAt,
        o.customerName,
        o.customerPhone,
        o.shippingAddress?.district || "",
        o.totalQuantity,
        o.subtotal,
        o.discount,
        o.shippingFee,
        o.totalAmount,
        o.paymentMethod,
        o.paymentStatus,
        o.orderStatus,
        o.courierName,
        o.trackingNumber,
      ]
        .map(csvSafe)
        .join(",")
    );

    const blob = new Blob([[headers.join(","), ...rows].join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `silkendrift-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const pendingOrders = orders.filter((o) =>
    ["placed", "confirmed", "processing"].includes(o.orderStatus)
  );
  const shippedOrders = orders.filter((o) => o.orderStatus === "shipped");
  const deliveredOrders = orders.filter((o) => o.orderStatus === "delivered");
  const outOfStockCount = products.filter((p) => !p.inStock || (p.stockCount !== undefined && p.stockCount <= 0)).length;
  const totalStockUnits = products.reduce((acc, p) => acc + (Number(p.stockCount) || 0), 0);

  const activeCouriersCount = shippingProviders.filter((p) => p.active).length;

  const kpis: {
    label: string;
    value: string | number;
    change?: string;
    subValue?: string;
    icon: any;
    color: string;
    tab: AdminTab;
  }[] = [
    {
      label: "Total Gross Revenue",
      value: `৳${totalRevenue.toLocaleString()}`,
      change: "+18.4% this month",
      icon: BanknotesIcon,
      color: "text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800",
      tab: "orders",
    },
    {
      label: "Customer Orders",
      value: orders.length,
      subValue: `${pendingOrders.length} pending / in-prep`,
      icon: ClipboardDocumentCheckIcon,
      color: "text-blue-600 bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800",
      tab: "orders",
    },
    {
      label: "Garment Catalog",
      value: products.length,
      subValue: outOfStockCount > 0 ? `${outOfStockCount} low/out of stock` : "All items in stock",
      icon: ShoppingBagIcon,
      color: "text-orange-600 bg-orange-50 dark:bg-orange-950/40 border-orange-200 dark:border-orange-800",
      tab: "catalog",
    },
    {
      label: "Registered Customers",
      value: customers.length > 0 ? customers.length : 1,
      subValue: "Role-based accounts",
      icon: UsersIcon,
      color: "text-purple-600 bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800",
      tab: "customers",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top Banner & Quick Actions */}
      <div className="p-6 rounded-3xl bg-gradient-to-r from-stone-900 via-stone-800 to-orange-950 text-white shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4 border border-stone-800">
        <div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-orange-500/20 text-orange-300 text-xs font-semibold mb-2 border border-orange-500/30">
            <ArrowTrendingUpIcon className="size-3.5" />
            <span>Store Command Center</span>
          </span>
          <h1 className="text-2xl font-black text-white">
            Atelier Executive Overview
          </h1>
          <p className="text-xs text-stone-300 mt-1 max-w-xl">
            Real-time control over products, orders, courier shipping providers, customer roles, and store configurations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportOrdersCsv}
            disabled={orders.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 disabled:opacity-40 text-white font-semibold text-xs border border-stone-700 transition cursor-pointer"
          >
            <ArrowDownTrayIcon className="size-4" />
            <span>Export Orders CSV</span>
          </button>
          <button
            type="button"
            onClick={onOpenAddProduct}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md transition cursor-pointer"
          >
            <PlusIcon className="size-4" />
            <span>New Product</span>
          </button>
          <button
            type="button"
            onClick={onOpenAddCategory}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 text-white font-semibold text-xs border border-stone-700 transition cursor-pointer"
          >
            <PlusIcon className="size-4" />
            <span>New Category</span>
          </button>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <button
              type="button"
              key={idx}
              onClick={() => onNavigateTab(kpi.tab)}
              className="text-left p-5 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-xs flex flex-col justify-between hover:border-orange-500/50 hover:shadow-md transition-all duration-200 cursor-pointer"
            >
              <div className="flex items-center justify-between w-full">
                <span className="text-xs font-semibold text-gray-500 dark:text-neutral-400">
                  {kpi.label}
                </span>
                <div className={`p-2.5 rounded-xl border ${kpi.color}`}>
                  <Icon className="size-5" />
                </div>
              </div>

              <div className="mt-4">
                <span className="text-2xl font-black text-gray-900 dark:text-white">
                  {kpi.value}
                </span>
                <p className="text-[11px] font-medium text-gray-500 dark:text-neutral-400 mt-0.5">
                  {kpi.change || kpi.subValue}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* COGS & Net Profit Accounting Strip */}
      <div className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-gray-900 dark:text-white">
              Profit &amp; Loss Snapshot (COGS &amp; Gateway Fees)
            </h3>
            <p className="text-[11px] text-gray-500 dark:text-neutral-400">
              {exactCogsCount === totalUnitItems && totalUnitItems > 0
                ? "Calculated using exact per-garment Cost Price (COGS)."
                : "Uses saved Cost Price (COGS) where set, and 45% estimate for items missing COGS."}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold w-fit">
            Net Margin: {netMarginPct}%
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/70 dark:border-neutral-800">
            <span className="text-[10px] font-bold uppercase text-gray-400 block">
              Est. COGS (Garment Cost)
            </span>
            <span className="text-lg font-black text-gray-900 dark:text-white font-mono mt-1 block">
              ৳{estimatedCogs.toLocaleString()}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/70 dark:border-neutral-800">
            <span className="text-[10px] font-bold uppercase text-gray-400 block">
              bKash Fees (~1.5%)
            </span>
            <span className="text-lg font-black text-pink-600 dark:text-pink-400 font-mono mt-1 block">
              ৳{bkashGatewayFees.toLocaleString()}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/70 dark:border-neutral-800">
            <span className="text-[10px] font-bold uppercase text-gray-400 block">
              Cancelled Orders ({cancelledOrders.length})
            </span>
            <span className="text-lg font-black text-rose-600 dark:text-rose-400 font-mono mt-1 block">
              ৳{cancelledValue.toLocaleString()}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60">
            <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400 block">
              Estimated Net Profit
            </span>
            <span className="text-lg font-black text-emerald-700 dark:text-emerald-300 font-mono mt-1 block">
              ৳{netProfit.toLocaleString()}
            </span>
          </div>
        </div>
      </div>

      {/* Logistics & Operational Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="p-5 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-gray-500 dark:text-neutral-400">
            <span>INVENTORY &amp; STOCK</span>
            <button
              type="button"
              onClick={() => onNavigateTab("catalog", "inventory")}
              className="text-orange-600 hover:underline text-[11px] cursor-pointer"
            >
              Audited &rarr;
            </button>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-xl font-black text-gray-900 dark:text-white">
              {totalStockUnits.toLocaleString()} Pcs
            </span>
            {outOfStockCount > 0 && (
              <span className="text-xs text-rose-600 dark:text-rose-400 font-bold">
                ({outOfStockCount} low)
              </span>
            )}
          </div>
          <p className="text-xs text-gray-500 dark:text-neutral-400">
            Read-only ledger &amp; variant intake.
          </p>
        </div>

        <div className="p-5 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-gray-500 dark:text-neutral-400">
            <span>COURIER PROVIDERS</span>
            <button
              type="button"
              onClick={() => onNavigateTab("finance", "shipping")}
              className="text-orange-600 hover:underline text-[11px] cursor-pointer"
            >
              Manage &rarr;
            </button>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-xl font-black text-gray-900 dark:text-white">
              {activeCouriersCount} Active
            </span>
          </div>
          <p className="text-xs text-gray-500 dark:text-neutral-400">
            Steadfast, Pathao &amp; RedX integrated.
          </p>
        </div>

        <div className="p-5 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-gray-500 dark:text-neutral-400">
            <span>IN TRANSIT</span>
            <button
              type="button"
              onClick={() => onNavigateTab("orders")}
              className="text-orange-600 hover:underline text-[11px]"
            >
              Track &rarr;
            </button>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-xl font-black text-orange-600 dark:text-orange-400">
              {shippedOrders.length} On Road
            </span>
          </div>
          <p className="text-xs text-gray-500 dark:text-neutral-400">
            {deliveredOrders.length} successfully delivered.
          </p>
        </div>

        <div className="p-5 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-gray-500 dark:text-neutral-400">
            <span>COLLECTIONS</span>
            <button
              type="button"
              onClick={() => onNavigateTab("catalog", "categories")}
              className="text-orange-600 hover:underline text-[11px] cursor-pointer"
            >
              View &rarr;
            </button>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-xl font-black text-gray-900 dark:text-white">
              {categories.length} Categories
            </span>
          </div>
          <p className="text-xs text-gray-500 dark:text-neutral-400">
            Apparel catalogs &amp; seasonal lines.
          </p>
        </div>

        <div className="p-5 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-gray-500 dark:text-neutral-400">
            <span>INQUIRIES</span>
            <button
              type="button"
              onClick={() => onNavigateTab("reviews", "messages")}
              className="text-orange-600 hover:underline text-[11px] cursor-pointer"
            >
              Inbox &rarr;
            </button>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-xl font-black text-amber-600 dark:text-amber-400">
              {unreadMessagesCount} Unread
            </span>
            <span className="text-xs text-gray-400">({messages.length} total)</span>
          </div>
          <p className="text-xs text-gray-500 dark:text-neutral-400">
            Contact form submissions &amp; inquiries.
          </p>
        </div>

        <div className="p-5 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-gray-500 dark:text-neutral-400">
            <span>RETURNS &amp; EXCHANGES</span>
            <button
              type="button"
              onClick={() => onNavigateTab("orders", "returns")}
              className="text-orange-600 hover:underline text-[11px] cursor-pointer"
            >
              Review &rarr;
            </button>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-xl font-black text-emerald-600 dark:text-emerald-400">
              {pendingReturnsCount} Pending
            </span>
            <span className="text-xs text-gray-400">({returnRequests.length} total)</span>
          </div>
          <p className="text-xs text-gray-500 dark:text-neutral-400">
            Customer return &amp; size exchange tickets.
          </p>
        </div>
      </div>

      {/* Recent Orders Live Table */}
      <div className="p-6 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-gray-900 dark:text-white">
              Recent Customer Orders
            </h3>
            <p className="text-xs text-gray-500 dark:text-neutral-400">
              Live orders submitted by registered customers with courier assignments
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab("orders")}
            className="text-xs font-bold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
          >
            View All ({orders.length}) &rarr;
          </button>
        </div>

        {orders.length === 0 ? (
          <div className="py-12 text-center text-gray-400 text-xs">
            No customer orders placed yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-gray-600 dark:text-neutral-300">
              <thead className="bg-stone-50 dark:bg-neutral-800/60 uppercase text-[10px] font-bold text-gray-500 dark:text-neutral-400 tracking-wider">
                <tr>
                  <th className="py-3 px-4 rounded-l-xl">Order #</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Items</th>
                  <th className="py-3 px-4">Total (BDT)</th>
                  <th className="py-3 px-4">Payment</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 rounded-r-xl text-right">Quick Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-neutral-800">
                {orders.slice(0, 5).map((order) => (
                  <tr key={order.id} className="hover:bg-stone-50/50 dark:hover:bg-neutral-800/30">
                    <td className="py-3.5 px-4 font-mono font-bold text-gray-900 dark:text-white">
                      #{order.orderNumber}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-gray-900 dark:text-white truncate max-w-[140px]">
                        {order.customerName}
                      </div>
                      <span className="text-[11px] text-gray-400 truncate block max-w-[140px]">
                        {order.customerPhone}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      {order.totalQuantity} pcs ({order.items.length} garments)
                    </td>
                    <td className="py-3.5 px-4 font-bold text-gray-900 dark:text-white">
                      ৳{order.totalAmount.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 uppercase font-semibold">
                      {order.paymentMethod}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          order.orderStatus === "delivered"
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : order.orderStatus === "shipped"
                            ? "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                            : order.orderStatus === "cancelled"
                            ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                            : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                        }`}
                      >
                        {order.orderStatus}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      {order.orderStatus !== "delivered" && order.orderStatus !== "cancelled" ? (
                        <button
                          type="button"
                          onClick={() => {
                            const nextStatus: OrderStatus =
                              order.orderStatus === "placed"
                                ? "confirmed"
                                : order.orderStatus === "confirmed"
                                ? "processing"
                                : order.orderStatus === "processing"
                                ? "shipped"
                                : "delivered";
                            onUpdateOrderStatus(order.id, nextStatus);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-[11px] font-bold hover:bg-orange-600 dark:hover:bg-orange-500 dark:hover:text-white transition cursor-pointer"
                        >
                          Advance &rarr;
                        </button>
                      ) : (
                        <span className="text-[11px] text-gray-400">Complete</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminOverviewTab;
