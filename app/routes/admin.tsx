import React, { useState, useEffect, Suspense, lazy, useCallback, useRef } from "react";
import { useSearchParams, Link, useNavigate } from "react-router";
import { useAppDispatch, useAppSelector } from "~/redux/hooks/hook";
import { setUser } from "~/redux/features/auth/authSlice";
import { setProductCategories, setProducts as setReduxProducts } from "~/redux/features/productSlice";
import { setHomeProducts } from "~/redux/features/homeSlice";
import {
  fetchProductsFromFirestore,
  fetchCategoriesFromFirestore,
  fetchAllOrdersForAdmin,
  updateOrderStatusInFirestore,
  fetchShippingProviders,
  fetchShippingSettings,
  fetchAllCustomersFromFirestore,
  fetchCouponsFromFirestore,
  fetchStoreSettings,
  fetchContactMessagesFromFirestore,
  logout,
  type ProductItem,
  type ProductCategoryItem,
  type Order,
  type OrderStatus,
  type ShippingProvider,
  type ShippingSettings,
  type FirestoreUserProfile,
  type CouponItem,
  type StoreGeneralSettings,
  type ContactMessageRecord,
  defaultShippingSettings,
  defaultStoreSettings,
  fetchReturnExchangeRequests,
  fetchReturnsExchanges,
  type ReturnExchangeRequest,
  type ReturnsExchangesData,
  defaultReturnsExchanges,
  normalizeRole,
  normalizeAdminTab,
  isStaffRole,
  getUserProfileFromFirestore,
  getVerifiedClaimRole,
  getRoleAllowedTabs,
  getRoleConfig,
  fetchSpotlightBannersFromFirestore,
  type SpotlightBanner,
} from "~/firebase";
import AdminSidebar, { type AdminTab } from "~/components/admin/AdminSidebar";
import { AdminDashboardSkeleton } from "~/components/main/Skeletons";
import { setStoreSettings as setReduxStoreSettings } from "~/redux/features/storeSettingsSlice";
import {
  Bars3Icon,
  ShieldCheckIcon,
  ShieldExclamationIcon,
  ArrowTopRightOnSquareIcon,
  LockClosedIcon,
  ArrowPathIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import ThemeToggle from "~/components/main/Utilities/ThemeToggle";
import { AuthModal } from "~/components/main/Auth/AuthModal";

// Lazy-load every heavy admin tab so `/admin` code-splits into focused chunks
const AdminOverviewTab = lazy(() => import("~/components/admin/AdminOverviewTab"));
const AdminOrdersTab = lazy(() => import("~/components/admin/AdminOrdersTab"));
const AdminReturnsTab = lazy(() => import("~/components/admin/AdminReturnsTab"));
const AdminProductsTab = lazy(() => import("~/components/admin/AdminProductsTab"));
const AdminCategoriesTab = lazy(() => import("~/components/admin/AdminCategoriesTab"));
const AdminStockTab = lazy(() => import("~/components/admin/AdminStockTab"));
const AdminCustomersTab = lazy(() => import("~/components/admin/AdminCustomersTab"));
const AdminCouponsTab = lazy(() => import("~/components/admin/AdminCouponsTab"));
const AdminBannersTab = lazy(() => import("~/components/admin/AdminBannersTab"));
const AdminReviewsTab = lazy(() => import("~/components/admin/AdminReviewsTab"));
const AdminMessagesTab = lazy(() => import("~/components/admin/AdminMessagesTab"));
const AdminPaymentsTab = lazy(() => import("~/components/admin/AdminPaymentsTab"));
const AdminShippingTab = lazy(() => import("~/components/admin/AdminShippingTab"));
const AdminSettingsTab = lazy(() => import("~/components/admin/AdminSettingsTab"));

export function meta() {
  return [
    { title: "Admin Dashboard | SilkenDrift" },
    {
      name: "description",
      content:
        "Operations dashboard for SilkenDrift: orders, Bangladesh couriers, catalog, inventory, customers, marketing, payments, and store settings.",
    },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

const DEFAULT_SUBTAB: Partial<Record<AdminTab, string>> = {
  orders: "orders",
  catalog: "products",
  marketing: "coupons",
  reviews: "reviews",
  finance: "payments",
  settings: "store",
};

/**
 * Resolves both new (`?tab=catalog&sub=inventory`) and legacy (`?tab=inventory`)
 * query parameters into a canonical `(tab, subTab)` pair.
 */
function resolveTabAndSub(
  rawTab?: string | null,
  rawSub?: string | null
): { tab: AdminTab; sub: string } {
  const normalizedTab = normalizeAdminTab(rawTab);
  const cleanRaw = (rawTab || "").toLowerCase().trim();
  const cleanSub = (rawSub || "").toLowerCase().trim();

  if (cleanSub) {
    return { tab: normalizedTab, sub: cleanSub };
  }

  // Preserve legacy deep-link specificity
  const legacySubMap: Record<string, string> = {
    returns: "returns",
    products: "products",
    categories: "categories",
    inventory: "inventory",
    coupons: "coupons",
    banners: "banners",
    messages: "messages",
    shipping: "shipping",
    payments: "payments",
    staff: "staff",
  };

  return {
    tab: normalizedTab,
    sub: legacySubMap[cleanRaw] || DEFAULT_SUBTAB[normalizedTab] || "",
  };
}

const TAB_TITLES: Record<AdminTab, string> = {
  overview: "Overview Dashboard",
  orders: "Orders, Couriers & Returns",
  catalog: "Catalog, Categories & Stock",
  customers: "Shoppers & Customers",
  marketing: "Coupons & Campaign Banners",
  reviews: "Reviews & Customer Inbox",
  finance: "Payments & Shipping",
  settings: "Store Settings & Staff Roles",
};

interface SubTabBarProps {
  options: { id: string; label: string; badge?: number }[];
  active: string;
  onChange: (sub: string) => void;
}

const SubTabBar: React.FC<SubTabBarProps> = ({ options, active, onChange }) => (
  <div
    role="tablist"
    aria-label="Section views"
    className="inline-flex flex-wrap items-center gap-1.5 p-1.5 mb-6 rounded-2xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shadow-2xs"
  >
    {options.map((opt) => {
      const isSelected = active === opt.id;
      return (
        <button
          key={opt.id}
          type="button"
          role="tab"
          aria-selected={isSelected}
          onClick={() => onChange(opt.id)}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 ${
            isSelected
              ? "bg-orange-600 text-white shadow-xs"
              : "text-gray-600 dark:text-neutral-300 hover:bg-stone-100 dark:hover:bg-neutral-800"
          }`}
        >
          <span>{opt.label}</span>
          {typeof opt.badge === "number" && opt.badge > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                isSelected
                  ? "bg-orange-700 text-white"
                  : "bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300"
              }`}
            >
              {opt.badge}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

export default function AdminDashboardPage() {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const [searchParams, setSearchParams] = useSearchParams();

  const { user, loading: authLoading } = useAppSelector((state) => state.auth);
  const userRole = normalizeRole(user?.role);
  const isStaff = isStaffRole(userRole);
  const roleConfig = getRoleConfig(userRole);
  const allowedTabs = getRoleAllowedTabs(userRole);

  const initialNav = resolveTabAndSub(searchParams.get("tab"), searchParams.get("sub"));
  const [currentTab, setCurrentTab] = useState<AdminTab>(initialNav.tab);
  const [subTab, setSubTab] = useState<string>(initialNav.sub);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modal Triggers
  const [isAddCategoryOpen, setIsAddCategoryOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [isCheckingRole, setIsCheckingRole] = useState(false);

  // Datasets
  const [loadingData, setLoadingData] = useState(true);
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [categories, setCategories] = useState<ProductCategoryItem[]>([]);
  const [customers, setCustomers] = useState<FirestoreUserProfile[]>([]);
  const [shippingProviders, setShippingProviders] = useState<ShippingProvider[]>([]);
  const [shippingSettings, setShippingSettings] = useState<ShippingSettings>(defaultShippingSettings);
  const [coupons, setCoupons] = useState<CouponItem[]>([]);
  const [spotlightBanners, setSpotlightBanners] = useState<SpotlightBanner[]>([]);
  const [messages, setMessages] = useState<ContactMessageRecord[]>([]);
  const [storeSettings, setStoreSettings] = useState<StoreGeneralSettings>(defaultStoreSettings);
  const [returnRequests, setReturnRequests] = useState<ReturnExchangeRequest[]>([]);
  const [returnsPolicy, setReturnsPolicy] = useState<ReturnsExchangesData>(defaultReturnsExchanges);

  // Sync tab & subTab with URL changes
  useEffect(() => {
    const resolved = resolveTabAndSub(searchParams.get("tab"), searchParams.get("sub"));
    setCurrentTab(resolved.tab);
    setSubTab(resolved.sub);
  }, [searchParams]);

  const handleSelectTab = useCallback(
    (rawTab: AdminTab | string, nextSub?: string) => {
      const resolved = resolveTabAndSub(rawTab, nextSub);
      setCurrentTab(resolved.tab);
      setSubTab(resolved.sub);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set("tab", resolved.tab);
        if (resolved.sub) {
          next.set("sub", resolved.sub);
        } else {
          next.delete("sub");
        }
        return next;
      });
    },
    [setSearchParams]
  );

  const handleSelectSubTab = useCallback(
    (nextSub: string) => {
      setSubTab(nextSub);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set("tab", currentTab);
        next.set("sub", nextSub);
        return next;
      });
    },
    [currentTab, setSearchParams]
  );

  // On-demand section loading cache so `/admin` only fetches collections needed for active tabs
  const loadedSectionsRef = useRef<Set<string>>(new Set());

  const loadSectionData = useCallback(
    async (tab: AdminTab, force = false) => {
      const needed: string[] = [];
      const addIfNeeded = (key: string) => {
        if (force || !loadedSectionsRef.current.has(key)) {
          needed.push(key);
        }
      };

      // Core metrics needed for sidebar badges & overview
      addIfNeeded("core");
      if (tab === "overview") {
        addIfNeeded("customers");
        addIfNeeded("shipping");
        addIfNeeded("messages");
        addIfNeeded("returns");
      } else if (tab === "orders") {
        addIfNeeded("shipping");
        addIfNeeded("returns");
        addIfNeeded("settings");
      } else if (tab === "customers" || tab === "settings") {
        addIfNeeded("customers");
        addIfNeeded("settings");
      } else if (tab === "marketing") {
        addIfNeeded("marketing");
      } else if (tab === "reviews") {
        addIfNeeded("messages");
      } else if (tab === "finance") {
        addIfNeeded("shipping");
      }

      if (needed.length === 0) return;

      setLoadingData(true);
      try {
        const tasks: Promise<void>[] = [];

        if (needed.includes("core")) {
          tasks.push(
            Promise.all([
              fetchAllOrdersForAdmin(),
              fetchProductsFromFirestore(),
              fetchCategoriesFromFirestore(),
            ]).then(([fetchedOrders, fetchedProducts, fetchedCategories]) => {
              setOrders(fetchedOrders);
              setProducts(fetchedProducts);
              dispatch(setReduxProducts(fetchedProducts));
              dispatch(setHomeProducts(fetchedProducts));
              setCategories(fetchedCategories);
              dispatch(setProductCategories(fetchedCategories));
              loadedSectionsRef.current.add("core");
            })
          );
        }

        if (needed.includes("customers")) {
          tasks.push(
            fetchAllCustomersFromFirestore().then((fetchedCustomers) => {
              setCustomers(fetchedCustomers);
              loadedSectionsRef.current.add("customers");
            })
          );
        }

        if (needed.includes("shipping")) {
          tasks.push(
            Promise.all([fetchShippingProviders(), fetchShippingSettings()]).then(
              ([fetchedProviders, fetchedShipSettings]) => {
                setShippingProviders(fetchedProviders);
                setShippingSettings(fetchedShipSettings);
                loadedSectionsRef.current.add("shipping");
              }
            )
          );
        }

        if (needed.includes("marketing")) {
          tasks.push(
            Promise.all([
              fetchCouponsFromFirestore(),
              fetchSpotlightBannersFromFirestore(),
            ]).then(([fetchedCoupons, fetchedSpotlightBanners]) => {
              setCoupons(fetchedCoupons);
              setSpotlightBanners(fetchedSpotlightBanners);
              loadedSectionsRef.current.add("marketing");
            })
          );
        }

        if (needed.includes("messages")) {
          tasks.push(
            fetchContactMessagesFromFirestore().then((fetchedMessages) => {
              setMessages(fetchedMessages);
              loadedSectionsRef.current.add("messages");
            })
          );
        }

        if (needed.includes("returns")) {
          tasks.push(
            Promise.all([
              fetchReturnExchangeRequests(),
              fetchReturnsExchanges(),
            ]).then(([fetchedReturnRequests, fetchedReturnsPolicy]) => {
              setReturnRequests(fetchedReturnRequests);
              if (fetchedReturnsPolicy) setReturnsPolicy(fetchedReturnsPolicy);
              loadedSectionsRef.current.add("returns");
            })
          );
        }

        if (needed.includes("settings")) {
          tasks.push(
            fetchStoreSettings(true).then((fetchedStoreSettings) => {
              setStoreSettings(fetchedStoreSettings);
              dispatch(setReduxStoreSettings(fetchedStoreSettings));
              loadedSectionsRef.current.add("settings");
            })
          );
        }

        await Promise.all(tasks);
      } catch (err) {
        console.warn("Error loading admin datasets:", err);
      } finally {
        setLoadingData(false);
      }
    },
    [dispatch]
  );

  const loadAllAdminData = useCallback(async () => {
    loadedSectionsRef.current.clear();
    await loadSectionData(currentTab, true);
  }, [currentTab, loadSectionData]);

  useEffect(() => {
    if (isStaff) {
      loadSectionData(currentTab, false);
    }
  }, [isStaff, currentTab, loadSectionData]);

  // Verify role from refreshed Firebase ID token Custom Claims + Firestore profile (no email guessing)
  const handleRecheckRole = async () => {
    if (!user) return;
    setIsCheckingRole(true);
    try {
      const claimRole = await getVerifiedClaimRole(undefined, true);
      const profile = await getUserProfileFromFirestore(user.uid, user.email);
      const resolvedRole = isStaffRole(claimRole)
        ? claimRole
        : normalizeRole(profile?.role);

      dispatch(setUser({ ...user, role: resolvedRole }));

      if (isStaffRole(resolvedRole)) {
        toast.success(`Permission confirmed as ${getRoleConfig(resolvedRole).label}!`);
      } else {
        toast.error(
          `"${user.email}" does not have staff claims assigned. Ask an administrator to grant a role.`
        );
      }
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Failed to verify role.");
    } finally {
      setIsCheckingRole(false);
    }
  };

  // Ensure current tab is permitted for the user's role
  useEffect(() => {
    if (user && isStaff && !allowedTabs.includes(currentTab)) {
      handleSelectTab(allowedTabs[0] || "overview");
    }
  }, [currentTab, user, isStaff, allowedTabs, handleSelectTab]);

  const handleUpdateOrderStatus = async (orderId: string, status: OrderStatus) => {
    try {
      await updateOrderStatusInFirestore(orderId, status);
      toast.success(`Order status updated to "${status.toUpperCase()}".`);
      loadAllAdminData();
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Failed to update order status.");
    }
  };

  const handleSignOut = async () => {
    try {
      await logout();
      dispatch(setUser(null));
      toast.success("Signed out from Admin Dashboard.");
      navigate("/");
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Failed to sign out.");
    }
  };

  // Counts for badges
  const unreadMessagesCount = messages.filter((m) => m.status === "new").length;
  const pendingReturnsCount = returnRequests.filter((r) => r.status === "pending").length;
  const pendingOrdersCount = orders.filter((o) =>
    ["placed", "confirmed", "processing"].includes(o.orderStatus)
  ).length;
  const lowStockCount = products.filter((p) => (Number(p.stockCount) || 0) <= 5).length;

  if (authLoading) {
    return (
      <div className="min-h-screen bg-stone-100 dark:bg-neutral-950 p-6 sm:p-10">
        <AdminDashboardSkeleton />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-100 dark:bg-neutral-950 text-gray-900 dark:text-neutral-100 flex flex-col font-sans transition-colors selection:bg-orange-500 selection:text-white">
      {!isStaff ? (
        <div className="flex-1 flex items-center justify-center p-4 sm:p-8">
          <div className="w-full max-w-lg bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/80 dark:border-neutral-800 shadow-2xl p-8 sm:p-10 text-center space-y-6">
            {user ? (
              <>
                <div className="size-20 rounded-full bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 mx-auto flex items-center justify-center ring-8 ring-red-50 dark:ring-red-950/30">
                  <ShieldExclamationIcon className="size-10" />
                </div>

                <div className="space-y-2">
                  <span className="px-3 py-1 rounded-full bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300 text-xs font-bold uppercase tracking-wider">
                    Access Denied
                  </span>
                  <h1 className="text-2xl font-black text-gray-900 dark:text-white">
                    Staff Privileges Required
                  </h1>
                  <p className="text-xs text-gray-500 dark:text-neutral-400 max-w-sm mx-auto leading-relaxed">
                    This portal is restricted to authorized store staff with verified Firebase Auth role claims (Administrator, Operations Manager, Sales Representative).
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/80 dark:border-neutral-800 text-left space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500">Logged in as:</span>
                    <span className="font-bold text-gray-900 dark:text-white truncate max-w-[200px]">
                      {user.displayName || user.email}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500">Verified Role:</span>
                    <span className="px-2 py-0.5 rounded-full bg-stone-200 dark:bg-neutral-800 text-stone-700 dark:text-neutral-300 font-bold uppercase text-[10px]">
                      {user.role || "customer"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500">Dashboard Access:</span>
                    <span className="font-semibold text-red-600 dark:text-red-400 text-[11px]">
                      Unauthorized
                    </span>
                  </div>
                </div>

                <div className="space-y-3 pt-2">
                  <button
                    type="button"
                    onClick={handleRecheckRole}
                    disabled={isCheckingRole}
                    className="w-full py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 active:scale-98 text-white font-bold text-xs shadow-md transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <ArrowPathIcon className={`size-4 ${isCheckingRole ? "animate-spin" : ""}`} />
                    <span>
                      {isCheckingRole ? "Refreshing Security Claims..." : "Refresh Staff Claims"}
                    </span>
                  </button>
                  <Link
                    to="/"
                    className="w-full py-2.5 px-4 rounded-xl border border-stone-200 dark:border-neutral-800 hover:bg-stone-100 dark:hover:bg-neutral-800 text-gray-700 dark:text-neutral-300 font-semibold text-xs transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    &larr; Return to Storefront
                  </Link>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="w-full py-2.5 px-4 rounded-xl border border-stone-200 dark:border-neutral-800 hover:bg-stone-100 dark:hover:bg-neutral-800 text-gray-700 dark:text-neutral-300 font-semibold text-xs transition cursor-pointer"
                  >
                    Sign Out / Switch Account
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="size-20 rounded-full bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 mx-auto flex items-center justify-center ring-8 ring-orange-50 dark:ring-orange-950/30">
                  <ShieldCheckIcon className="size-10" />
                </div>

                <div className="space-y-2">
                  <span className="px-3 py-1 rounded-full bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 text-xs font-bold uppercase tracking-wider">
                    Restricted Admin Portal
                  </span>
                  <h1 className="text-2xl font-black text-gray-900 dark:text-white">
                    Administrator Login
                  </h1>
                  <p className="text-xs text-gray-500 dark:text-neutral-400 max-w-sm mx-auto leading-relaxed">
                    Sign in with an authorized SilkenDrift staff account to access store operations.
                  </p>
                </div>

                <div className="space-y-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="w-full py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LockClosedIcon className="size-4" />
                    <span>Log In to Admin Dashboard</span>
                  </button>
                  <Link
                    to="/"
                    className="block text-xs font-semibold text-gray-500 dark:text-neutral-400 hover:text-orange-600 dark:hover:text-orange-400 transition pt-1"
                  >
                    &larr; Return to SilkenDrift Storefront
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="flex min-h-screen">
          <AdminSidebar
            currentTab={currentTab}
            onSelectTab={handleSelectTab}
            user={user}
            onSignOut={handleSignOut}
            mobileMenuOpen={mobileMenuOpen}
            onCloseMobileMenu={() => setMobileMenuOpen(false)}
            unreadMessagesCount={unreadMessagesCount}
            pendingReturnsCount={pendingReturnsCount}
            pendingOrdersCount={pendingOrdersCount}
            lowStockCount={lowStockCount}
          />

          {mobileMenuOpen && (
            <div
              className="fixed inset-0 z-30 bg-black/50 backdrop-blur-xs md:hidden"
              onClick={() => setMobileMenuOpen(false)}
            />
          )}

          <div className="flex-1 md:pl-64 flex flex-col min-w-0">
            <header className="sticky top-0 z-20 bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md border-b border-stone-200/80 dark:border-neutral-800 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  className="p-2 -ml-2 rounded-xl text-gray-600 dark:text-neutral-300 hover:bg-stone-100 dark:hover:bg-neutral-800 md:hidden"
                  aria-label="Open Admin Menu"
                >
                  <Bars3Icon className="size-6" />
                </button>

                <h1 className="text-base sm:text-lg font-black text-gray-900 dark:text-white">
                  {TAB_TITLES[currentTab]}
                </h1>
                <span
                  className={`hidden sm:inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${roleConfig.badgeClass}`}
                >
                  {roleConfig.label}
                </span>
              </div>

              <div className="flex items-center gap-3">
                <ThemeToggle />

                <Link
                  to="/"
                  target="_blank"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-neutral-700 hover:bg-stone-50 dark:hover:bg-neutral-800 text-xs font-semibold text-gray-700 dark:text-neutral-200 transition"
                  title="Preview Storefront"
                >
                  <span>Live Store</span>
                  <ArrowTopRightOnSquareIcon className="size-3.5" />
                </Link>

                <button
                  type="button"
                  onClick={loadAllAdminData}
                  disabled={loadingData}
                  className="p-2 rounded-xl border border-gray-200 dark:border-neutral-700 text-gray-600 dark:text-neutral-300 hover:bg-stone-50 dark:hover:bg-neutral-800 transition cursor-pointer"
                  title="Reload admin datasets"
                >
                  <ArrowPathIcon
                    className={`size-4 ${loadingData ? "animate-spin text-orange-600" : ""}`}
                  />
                </button>
              </div>
            </header>

            <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
              {loadingData && products.length === 0 ? (
                <AdminDashboardSkeleton />
              ) : (
                <Suspense fallback={<AdminDashboardSkeleton />}>
                  {currentTab === "overview" && (
                    <AdminOverviewTab
                      orders={orders}
                      products={products}
                      categories={categories}
                      customers={customers}
                      shippingProviders={shippingProviders}
                      messages={messages}
                      returnRequests={returnRequests}
                      onNavigateTab={handleSelectTab}
                      onOpenAddProduct={() => navigate("/admin/products/new")}
                      onOpenAddCategory={() => {
                        handleSelectTab("catalog", "categories");
                        setIsAddCategoryOpen(true);
                      }}
                      onUpdateOrderStatus={handleUpdateOrderStatus}
                    />
                  )}

                  {currentTab === "orders" && (
                    <div>
                      <SubTabBar
                        active={subTab === "returns" ? "returns" : "orders"}
                        onChange={handleSelectSubTab}
                        options={[
                          {
                            id: "orders",
                            label: "Orders & Couriers",
                            badge: pendingOrdersCount,
                          },
                          {
                            id: "returns",
                            label: "Returns & Exchanges",
                            badge: pendingReturnsCount,
                          },
                        ]}
                      />
                      {subTab === "returns" ? (
                        <AdminReturnsTab
                          returnRequests={returnRequests}
                          policyData={returnsPolicy}
                          orders={orders}
                          onRefresh={loadAllAdminData}
                        />
                      ) : (
                        <AdminOrdersTab
                          orders={orders}
                          shippingProviders={shippingProviders}
                          storeSettings={storeSettings}
                          onRefresh={loadAllAdminData}
                        />
                      )}
                    </div>
                  )}

                  {currentTab === "catalog" && (
                    <div>
                      <SubTabBar
                        active={
                          subTab === "categories" || subTab === "inventory"
                            ? subTab
                            : "products"
                        }
                        onChange={handleSelectSubTab}
                        options={[
                          { id: "products", label: "Products" },
                          { id: "categories", label: "Categories" },
                          {
                            id: "inventory",
                            label: "Inventory & Stock",
                            badge: lowStockCount,
                          },
                        ]}
                      />
                      {subTab === "categories" ? (
                        <AdminCategoriesTab
                          categories={categories}
                          products={products}
                          onRefresh={loadAllAdminData}
                          isAddModalOpen={isAddCategoryOpen}
                          onCloseAddModal={() => setIsAddCategoryOpen(false)}
                        />
                      ) : subTab === "inventory" ? (
                        <AdminStockTab
                          products={products}
                          categories={categories}
                          orders={orders}
                          onRefresh={loadAllAdminData}
                          onNavigateTab={handleSelectTab}
                          adminName={user?.displayName || "SilkenDrift Operations"}
                        />
                      ) : (
                        <AdminProductsTab
                          products={products}
                          categories={categories}
                          onRefresh={loadAllAdminData}
                          canManageProducts={userRole === "admin" || userRole === "manager"}
                        />
                      )}
                    </div>
                  )}

                  {currentTab === "customers" && (
                    <AdminCustomersTab
                      customers={customers}
                      onRefresh={loadAllAdminData}
                      currentAdminUid={user?.uid}
                      currentUserRole={userRole}
                      initialSubView="customers"
                      onSubViewChange={(sub) => {
                        if (sub === "staff" && allowedTabs.includes("settings")) {
                          handleSelectTab("settings", "staff");
                        }
                      }}
                    />
                  )}

                  {currentTab === "marketing" && (
                    <div>
                      <SubTabBar
                        active={subTab === "banners" ? "banners" : "coupons"}
                        onChange={handleSelectSubTab}
                        options={[
                          { id: "coupons", label: "Promo Codes & Coupons" },
                          { id: "banners", label: "Campaign Banners" },
                        ]}
                      />
                      {subTab === "banners" ? (
                        <AdminBannersTab
                          banners={spotlightBanners}
                          onRefresh={loadAllAdminData}
                        />
                      ) : (
                        <AdminCouponsTab
                          coupons={coupons}
                          onRefresh={loadAllAdminData}
                        />
                      )}
                    </div>
                  )}

                  {currentTab === "reviews" && (
                    <div>
                      <SubTabBar
                        active={subTab === "messages" ? "messages" : "reviews"}
                        onChange={handleSelectSubTab}
                        options={[
                          { id: "reviews", label: "Customer Reviews" },
                          {
                            id: "messages",
                            label: "Customer Inquiries",
                            badge: unreadMessagesCount,
                          },
                        ]}
                      />
                      {subTab === "messages" ? (
                        <AdminMessagesTab
                          messages={messages}
                          onRefresh={loadAllAdminData}
                          onDeleteMessage={(id) => {
                            setMessages((prev) => prev.filter((m) => m.id !== id));
                          }}
                          onUpdateMessage={(updated) => {
                            setMessages((prev) =>
                              prev.map((m) => (m.id === updated.id ? updated : m))
                            );
                          }}
                        />
                      ) : (
                        <AdminReviewsTab
                          adminName={user?.displayName || "SilkenDrift Atelier"}
                        />
                      )}
                    </div>
                  )}

                  {currentTab === "finance" && (
                    <div>
                      <SubTabBar
                        active={subTab === "shipping" ? "shipping" : "payments"}
                        onChange={handleSelectSubTab}
                        options={[
                          { id: "payments", label: "Payments & bKash" },
                          { id: "shipping", label: "Shipping & Couriers" },
                        ]}
                      />
                      {subTab === "shipping" ? (
                        <AdminShippingTab
                          shippingProviders={shippingProviders}
                          shippingSettings={shippingSettings}
                          onRefresh={loadAllAdminData}
                        />
                      ) : (
                        <AdminPaymentsTab
                          orders={orders}
                          onRefresh={loadAllAdminData}
                        />
                      )}
                    </div>
                  )}

                  {currentTab === "settings" && (
                    <div>
                      <SubTabBar
                        active={subTab === "staff" ? "staff" : "store"}
                        onChange={handleSelectSubTab}
                        options={[
                          { id: "store", label: "Store Settings" },
                          { id: "staff", label: "Staff & Roles" },
                        ]}
                      />
                      {subTab === "staff" ? (
                        <AdminCustomersTab
                          customers={customers}
                          onRefresh={loadAllAdminData}
                          currentAdminUid={user?.uid}
                          currentUserRole={userRole}
                          initialSubView="staff"
                          onSubViewChange={(sub) => {
                            if (sub === "customers") {
                              handleSelectTab("customers");
                            }
                          }}
                        />
                      ) : (
                        <AdminSettingsTab
                          settings={storeSettings}
                          onRefresh={loadAllAdminData}
                          onNavigateTab={handleSelectTab}
                        />
                      )}
                    </div>
                  )}
                </Suspense>
              )}
            </main>
          </div>
        </div>
      )}

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        initialTab="login"
      />
    </div>
  );
}
