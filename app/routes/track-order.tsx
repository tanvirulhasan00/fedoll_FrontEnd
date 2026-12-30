import React, { useState, useEffect, useCallback } from "react";
import { useSearchParams, Link } from "react-router";
import Topbar from "~/components/main/Home/Topbar";
import Header from "~/components/main/Home/Header";
import Footer from "~/components/main/Home/Footer";
import {
  fetchOrderByTrackingOrNumber,
  fetchCustomerOrders,
  type Order,
  isStaffRole,
} from "~/firebase";
import { useAppSelector } from "~/redux/hooks/hook";
import {
  TruckIcon,
  MagnifyingGlassIcon,
  ShieldCheckIcon,
  QuestionMarkCircleIcon,
  ArrowRightIcon,
  PhoneIcon,
  ShoppingBagIcon,
  UserIcon,
} from "@heroicons/react/24/outline";
import { Spinner } from "~/components/ui/spinner";
import OrderTrackerView from "~/components/main/Profile/OrderTrackerView";
import { OrderTrackerSkeleton } from "~/components/main/Skeletons";
import { AuthModal } from "~/components/main/Auth/AuthModal";
import { toast } from "sonner";

export function meta() {
  return [
    { title: "Track Courier Order | SilkenDrift Bangladesh" },
    {
      name: "description",
      content:
        "Track your SilkenDrift apparel order live across Bangladesh — works for both Express Guest orders (Order # + Phone) and registered customer accounts.",
    },
  ];
}

interface SavedGuestOrderRef {
  orderNumber: string;
  phone: string;
  totalAmount?: number;
  createdAt?: string;
}

export default function TrackOrderPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, isAuthenticated, loading: authLoading } = useAppSelector(
    (state) => state.auth
  );

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialTab, setAuthInitialTab] = useState<"login" | "signup">("login");

  const [searchQuery, setSearchQuery] = useState(
    searchParams.get("order") || searchParams.get("tracking") || ""
  );
  const [phoneInput, setPhoneInput] = useState(searchParams.get("phone") || "");
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recentOrders, setRecentOrders] = useState<Order[]>([]);
  const [guestSavedOrders, setGuestSavedOrders] = useState<SavedGuestOrderRef[]>([]);

  // Load saved guest order refs from browser storage for 1-click re-tracking
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem("silkendrift_guest_orders");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setGuestSavedOrders(parsed);
        }
      }
    } catch {
      // ignore storage issues
    }
  }, []);

  // Server-verified guest lookup (Order # + Phone) OR signed-in customer lookup
  const handleSearch = useCallback(
    async (overrideCode?: string, overridePhone?: string) => {
      const code = (overrideCode ?? searchQuery).trim().replace(/^#/, "").toUpperCase();
      const phone = (overridePhone ?? phoneInput).trim();

      if (!code) {
        toast.error("Please enter your Order Number (e.g. SD-2026-0001) or Tracking ID.");
        return;
      }

      setLoading(true);
      setError(null);

      try {
        // Path A: Guest or Phone-verified Server Lookup via `/api/orders/track`
        if (!isAuthenticated || !user || phone) {
          if (!phone && (!isAuthenticated || !user)) {
            setError(
              "Please enter the 11-digit Bangladesh phone number used when placing the order."
            );
            setLoading(false);
            return;
          }

          if (phone) {
            const res = await fetch("/api/orders/track", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ orderCode: code, phone }),
            });
            const data = await res.json();

            if (res.ok && data?.success && data?.order) {
              setOrder(data.order as Order);
              setSearchParams({ order: code });
              return;
            }

            if (!isAuthenticated || !user) {
              setOrder(null);
              setError(
                data?.error ||
                  `No shipment found matching "${code}" and that phone number.`
              );
              return;
            }
          }
        }

        // Path B: Authenticated Customer or Staff lookup
        if (isAuthenticated && user) {
          const found = await fetchOrderByTrackingOrNumber(code);
          if (found) {
            const isOwner =
              !found.userId ||
              found.userId === user.uid ||
              (found.customerEmail &&
                user.email &&
                found.customerEmail.toLowerCase() === user.email.toLowerCase()) ||
              isStaffRole(user.role);

            if (!isOwner) {
              setOrder(null);
              setError(
                `Order "${code}" does not belong to your signed-in account. If you placed it as a guest, enter the checkout phone number above.`
              );
              return;
            }

            setOrder(found);
            setSearchParams({ order: code });
            return;
          }
        }

        setOrder(null);
        setError(
          `No shipment found matching "${code}". Please double-check your Order Number (e.g. SD-2026-0001) or Courier Consignment ID.`
        );
      } catch (err: unknown) {
        const e = err as Error;
        setError(e.message || "Failed to look up order status.");
      } finally {
        setLoading(false);
      }
    },
    [isAuthenticated, phoneInput, searchQuery, setSearchParams, user]
  );

  // Load recent signed-in customer orders
  useEffect(() => {
    if (user?.uid) {
      fetchCustomerOrders(user.uid)
        .then((orders) => {
          setRecentOrders(orders);
          const fromUrl = searchParams.get("order") || searchParams.get("tracking");
          if (!fromUrl && orders.length > 0 && !order) {
            setSearchQuery(orders[0].orderNumber);
            setOrder(orders[0]);
          }
        })
        .catch(console.warn);
    } else {
      setRecentOrders([]);
    }
  }, [user?.uid]);

  // Auto-run lookup if URL has `?order=...` (+ optional `&phone=...`)
  useEffect(() => {
    const codeFromUrl = searchParams.get("order") || searchParams.get("tracking");
    const phoneFromUrl = searchParams.get("phone") || "";
    if (!codeFromUrl) return;

    setSearchQuery(codeFromUrl);
    if (phoneFromUrl) {
      setPhoneInput(phoneFromUrl);
      handleSearch(codeFromUrl, phoneFromUrl);
    } else if (isAuthenticated && user) {
      handleSearch(codeFromUrl, "");
    }
  }, [isAuthenticated, user?.uid]);

  return (
    <div className="min-h-screen bg-stone-50/50 dark:bg-neutral-950 text-gray-900 dark:text-neutral-100 flex flex-col font-sans transition-colors selection:bg-orange-500 selection:text-white">
      <Topbar />
      <Header />

      <main className="flex-1 py-10 md:py-16">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          {/* Breadcrumb */}
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-2 text-xs text-gray-500 dark:text-neutral-400"
          >
            <Link
              to="/"
              className="hover:text-orange-600 dark:hover:text-orange-400 transition"
            >
              Home
            </Link>
            <span>/</span>
            <span className="text-gray-900 dark:text-white font-semibold">
              Live Courier Tracking
            </span>
          </nav>

          {/* Header */}
          <div className="text-center space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 text-xs font-bold uppercase tracking-wider">
              <TruckIcon className="size-4" />
              <span>Guest &amp; Member Courier Tracking (Bangladesh)</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-black text-gray-900 dark:text-white">
              Track Your SilkenDrift Order
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 dark:text-neutral-400 max-w-lg mx-auto">
              Real-time Steadfast &amp; Pathao parcel updates. Bought as a guest? Enter your{" "}
              <strong className="text-gray-700 dark:text-neutral-200">Order #</strong> and{" "}
              <strong className="text-gray-700 dark:text-neutral-200">Checkout Phone Number</strong> — no login needed.
            </p>
          </div>

          {/* Unified Guest + Registered Search Card */}
          <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/80 dark:border-neutral-800 shadow-md p-6 sm:p-8 space-y-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSearch();
              }}
              className="grid grid-cols-1 sm:grid-cols-12 gap-3"
            >
              <div className={`relative ${isAuthenticated ? "sm:col-span-6" : "sm:col-span-5"}`}>
                <label htmlFor="track-order-code" className="sr-only">
                  Order Number or Tracking ID
                </label>
                <MagnifyingGlassIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-gray-400" />
                <input
                  id="track-order-code"
                  type="text"
                  required
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Order # (e.g. SD-2026-0001)"
                  className="w-full pl-10 pr-4 py-3 text-xs sm:text-sm bg-stone-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-2xl text-gray-900 dark:text-white font-mono uppercase focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>

              <div className={`relative ${isAuthenticated ? "sm:col-span-3" : "sm:col-span-4"}`}>
                <label htmlFor="track-order-phone" className="sr-only">
                  Checkout Phone Number
                </label>
                <PhoneIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-gray-400" />
                <input
                  id="track-order-phone"
                  type="tel"
                  required={!isAuthenticated}
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder={isAuthenticated ? "Phone (for guest orders)" : "Phone (017XXXXXXXX) *"}
                  className="w-full pl-10 pr-4 py-3 text-xs sm:text-sm bg-stone-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-2xl text-gray-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="sm:col-span-3 px-5 py-3 bg-orange-600 hover:bg-orange-700 active:scale-98 disabled:opacity-50 text-white font-bold text-xs sm:text-sm rounded-2xl shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Spinner className="size-4 text-white" />
                    <span>Locating...</span>
                  </>
                ) : (
                  <>
                    <TruckIcon className="size-4" />
                    <span>Track Order</span>
                  </>
                )}
              </button>
            </form>

            {/* Quick-pick recent signed-in customer orders */}
            {isAuthenticated && recentOrders.length > 0 && (
              <div className="pt-1 flex flex-wrap items-center gap-2 text-xs">
                <span className="text-gray-400 text-[11px]">Your recent orders:</span>
                {recentOrders.slice(0, 5).map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => {
                      setSearchQuery(o.orderNumber);
                      setOrder(o);
                      setSearchParams({ order: o.orderNumber });
                    }}
                    className={`px-3 py-1 rounded-xl text-xs font-mono font-bold transition cursor-pointer ${
                      order?.id === o.id
                        ? "bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-400 border border-orange-300 dark:border-orange-800"
                        : "bg-stone-100 dark:bg-neutral-800 text-gray-700 dark:text-neutral-300 hover:bg-stone-200 dark:hover:bg-neutral-700"
                    }`}
                  >
                    #{o.orderNumber}
                  </button>
                ))}
              </div>
            )}

            {/* Quick-pick recent Guest orders placed on this device */}
            {!isAuthenticated && guestSavedOrders.length > 0 && (
              <div className="pt-1 flex flex-wrap items-center gap-2 text-xs">
                <span className="text-gray-400 text-[11px]">Recent orders on this device:</span>
                {guestSavedOrders.slice(0, 4).map((g) => (
                  <button
                    key={g.orderNumber}
                    type="button"
                    onClick={() => {
                      setSearchQuery(g.orderNumber);
                      setPhoneInput(g.phone);
                      handleSearch(g.orderNumber, g.phone);
                    }}
                    className="px-3 py-1 rounded-xl text-xs font-mono font-bold bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-800 hover:bg-orange-100 transition cursor-pointer"
                  >
                    #{g.orderNumber}
                  </button>
                ))}
              </div>
            )}

            {/* Optional Sign-In Hint for Guests */}
            {!authLoading && !isAuthenticated && (
              <div className="pt-3 border-t border-stone-100 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <span className="text-gray-500 dark:text-neutral-400 flex items-center gap-1.5">
                  <ShieldCheckIcon className="size-4 text-emerald-600 shrink-0" />
                  <span>Your delivery details stay private — matching phone verification is required.</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAuthInitialTab("login");
                    setAuthModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1 text-orange-600 dark:text-orange-400 font-bold hover:underline shrink-0 cursor-pointer"
                >
                  <UserIcon className="size-3.5" />
                  <span>Have an account? Sign In</span>
                </button>
              </div>
            )}

            {error && (
              <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                <QuestionMarkCircleIcon className="size-4 shrink-0 mt-0.5" />
                <p>{error}</p>
              </div>
            )}
          </div>

          {/* Results */}
          {loading && !order ? (
            <OrderTrackerSkeleton />
          ) : order ? (
            <div className="space-y-4">
              <OrderTrackerView
                order={order}
                onRefresh={() => handleSearch(order.orderNumber, phoneInput)}
                isRefreshing={loading}
              />

              {isAuthenticated && (
                <div className="text-center pt-2">
                  <Link
                    to="/profile?tab=orders"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-600 dark:text-orange-400 hover:underline"
                  >
                    <span>View all your past orders in Customer Profile</span>
                    <ArrowRightIcon className="size-3.5" />
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <div className="p-8 text-center bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/80 dark:border-neutral-800 space-y-4">
              <div className="size-14 rounded-2xl bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 mx-auto flex items-center justify-center">
                <ShoppingBagIcon className="size-7" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-gray-900 dark:text-white">
                  Ready to Track Your Delivery
                </h3>
                <p className="text-xs text-gray-500 dark:text-neutral-400 max-w-md mx-auto">
                  Enter your Order Number (like <code className="font-mono">SD-2026-0001</code>) and checkout mobile number above to view live Steadfast or Pathao courier status.
                </p>
              </div>
              <Link
                to="/products"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs transition"
              >
                <span>Browse Collection</span>
                <ArrowRightIcon className="size-3.5" />
              </Link>
            </div>
          )}

          {/* Delivery Policy Info */}
          <div className="p-6 rounded-3xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 text-xs space-y-2">
            <h4 className="font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <ShieldCheckIcon className="size-4 text-emerald-600" />
              <span>SilkenDrift Nationwide Courier Dispatch</span>
            </h4>
            <p className="text-gray-500 dark:text-neutral-400 leading-relaxed text-[11px]">
              Inside Dhaka deliveries typically arrive within 24–48 hours. Nationwide deliveries across all 64 districts of Bangladesh arrive within 2–4 business days via Steadfast Courier and Pathao Express. Both Express Guest orders and registered member orders include live tracking.
            </p>
          </div>
        </div>
      </main>

      <Footer />

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        initialTab={authInitialTab}
      />
    </div>
  );
}
