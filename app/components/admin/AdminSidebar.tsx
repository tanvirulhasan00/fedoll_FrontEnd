import React from "react";
import { Link } from "react-router";
import BrandLogo from "~/components/ui/BrandLogo";
import {
  ChartBarIcon,
  ShoppingBagIcon,
  ClipboardDocumentListIcon,
  UsersIcon,
  TagIcon,
  Cog6ToothIcon,
  ArrowRightStartOnRectangleIcon,
  ArrowTopRightOnSquareIcon,
  ShieldCheckIcon,
  ChatBubbleLeftRightIcon,
  CreditCardIcon,
} from "@heroicons/react/24/outline";
import type { AuthUser } from "~/redux/features/auth/authSlice";
import {
  getRoleAllowedTabs,
  getRoleConfig,
  type AdminTab,
} from "~/firebase";

export type { AdminTab };

interface AdminSidebarProps {
  currentTab: AdminTab;
  onSelectTab: (tab: AdminTab, subTab?: string) => void;
  user: AuthUser | null;
  onSignOut: () => void;
  mobileMenuOpen?: boolean;
  onCloseMobileMenu?: () => void;
  unreadMessagesCount?: number;
  pendingReturnsCount?: number;
  pendingOrdersCount?: number;
  lowStockCount?: number;
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  currentTab,
  onSelectTab,
  user,
  onSignOut,
  mobileMenuOpen,
  onCloseMobileMenu,
  unreadMessagesCount = 0,
  pendingReturnsCount = 0,
  pendingOrdersCount = 0,
  lowStockCount = 0,
}) => {
  const ordersBadge =
    pendingReturnsCount > 0
      ? `${pendingReturnsCount} Ret`
      : pendingOrdersCount > 0
      ? `${pendingOrdersCount}`
      : undefined;

  const navItems: {
    id: AdminTab;
    label: string;
    subtitle: string;
    icon: React.ElementType;
    badge?: string;
  }[] = [
    {
      id: "overview",
      label: "Overview",
      subtitle: "KPIs & Live Activity",
      icon: ChartBarIcon,
    },
    {
      id: "orders",
      label: "Orders & Returns",
      subtitle: "Fulfillment & Couriers",
      icon: ClipboardDocumentListIcon,
      badge: ordersBadge,
    },
    {
      id: "catalog",
      label: "Catalog & Stock",
      subtitle: "Products, Categories, Ledger",
      icon: ShoppingBagIcon,
      badge: lowStockCount > 0 ? `${lowStockCount} Low` : undefined,
    },
    {
      id: "customers",
      label: "Customers",
      subtitle: "Shopper Directory",
      icon: UsersIcon,
    },
    {
      id: "marketing",
      label: "Marketing",
      subtitle: "Coupons & Banners",
      icon: TagIcon,
    },
    {
      id: "reviews",
      label: "Reviews & Inbox",
      subtitle: "Ratings & Inquiries",
      icon: ChatBubbleLeftRightIcon,
      badge: unreadMessagesCount > 0 ? `${unreadMessagesCount} New` : undefined,
    },
    {
      id: "finance",
      label: "Payments & Couriers",
      subtitle: "bKash, COD, Shipping",
      icon: CreditCardIcon,
    },
    {
      id: "settings",
      label: "Settings & Staff",
      subtitle: "Store Config & Roles",
      icon: Cog6ToothIcon,
    },
  ];

  const roleConfig = getRoleConfig(user?.role);
  const allowedTabs = getRoleAllowedTabs(user?.role);
  const visibleNavItems = navItems.filter((item) => allowedTabs.includes(item.id));

  const handleTabClick = (tab: AdminTab) => {
    onSelectTab(tab);
    if (onCloseMobileMenu) onCloseMobileMenu();
  };

  return (
    <aside
      aria-label="Admin navigation"
      className={`fixed inset-y-0 left-0 z-40 w-64 bg-stone-900 dark:bg-neutral-950 text-stone-200 flex flex-col border-r border-stone-800 transition-transform duration-300 md:translate-x-0 ${
        mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
      }`}
    >
      {/* Brand Header */}
      <div className="p-4 border-b border-stone-800/80 flex items-center justify-between">
        <Link to="/" className="flex flex-col gap-0.5" title="Go to storefront">
          <BrandLogo variant="dark" className="h-7 sm:h-8 w-auto max-w-[145px]" />
          <span className="text-[10px] text-orange-400 font-semibold uppercase tracking-wider pl-0.5">
            {roleConfig.shortLabel} Workspace
          </span>
        </Link>

        <span className="px-2 py-0.5 rounded-full bg-orange-950/80 text-[10px] text-orange-400 font-mono border border-orange-800/60 font-bold">
          v2.0
        </span>
      </div>

      {/* Navigation Menu */}
      <nav className="flex-1 overflow-y-auto overscroll-contain px-3 py-4 space-y-1">
        <div className="px-3 pb-2 text-[10px] font-bold uppercase tracking-wider text-stone-400">
          SilkenDrift Operations
        </div>

        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={() => handleTabClick(item.id)}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-left text-xs font-semibold transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 ${
                isActive
                  ? "bg-orange-600 text-white shadow-sm font-bold"
                  : "text-stone-300 hover:bg-stone-800/70 hover:text-white"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Icon className={`size-4.5 shrink-0 ${isActive ? "text-white" : "text-stone-400"}`} />
                <div className="truncate">
                  <div className="truncate leading-tight">{item.label}</div>
                  <div
                    className={`text-[10px] font-normal truncate mt-0.5 ${
                      isActive ? "text-orange-100" : "text-stone-500"
                    }`}
                  >
                    {item.subtitle}
                  </div>
                </div>
              </div>
              {item.badge && (
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-md font-mono shrink-0 ${
                    isActive
                      ? "bg-orange-700 text-white"
                      : "bg-stone-800 text-orange-400 border border-stone-700"
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}

        <div className="pt-4 px-3 pb-2 text-[10px] font-bold uppercase tracking-wider text-stone-400">
          Storefront
        </div>

        <Link
          to="/"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-stone-300 hover:bg-stone-800/70 hover:text-white transition"
        >
          <div className="flex items-center gap-3">
            <ArrowTopRightOnSquareIcon className="size-4.5 text-stone-400" />
            <span>Open Live Website</span>
          </div>
          <span className="text-[10px] text-stone-400">New Tab</span>
        </Link>

        <Link
          to="/user-guide?role=staff"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-stone-300 hover:bg-stone-800/70 hover:text-white transition"
        >
          <div className="flex items-center gap-3">
            <ShieldCheckIcon className="size-4.5 text-orange-400" />
            <span>Staff &amp; Admin Manual</span>
          </div>
          <span className="text-[10px] text-stone-400">Guide</span>
        </Link>
      </nav>

      {/* Admin User Footer Card */}
      <div className="p-4 border-t border-stone-800/80 bg-stone-950/60 space-y-3">
        <div className="flex items-center gap-3">
          {user?.photoURL ? (
            <img
              src={user.photoURL}
              alt="Admin"
              className="size-9 rounded-xl object-cover ring-2 ring-orange-500/30"
            />
          ) : (
            <div className="size-9 rounded-xl bg-orange-600/30 border border-orange-500/40 text-orange-400 font-bold flex items-center justify-center text-xs">
              {(user?.displayName || user?.email || "A").charAt(0).toUpperCase()}
            </div>
          )}

          <div className="truncate flex-1">
            <p className="text-xs font-bold text-white truncate">
              {user?.displayName || "Staff User"}
            </p>
            <div className="flex items-center gap-1 text-[11px] font-semibold text-orange-400">
              <ShieldCheckIcon className="size-3" />
              <span>{roleConfig.label}</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-stone-800 bg-stone-900 hover:bg-stone-800 text-rose-400 text-xs font-semibold transition cursor-pointer"
        >
          <ArrowRightStartOnRectangleIcon className="size-4" />
          <span>Exit Dashboard</span>
        </button>
      </div>
    </aside>
  );
};

export default AdminSidebar;
