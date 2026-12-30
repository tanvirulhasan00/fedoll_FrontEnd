import React, { useState, useEffect } from "react";
import {
  Cog6ToothIcon,
  BuildingStorefrontIcon,
  PhoneIcon,
  EnvelopeIcon,
  MapPinIcon,
  BanknotesIcon,
  MegaphoneIcon,
  PhotoIcon,
  GlobeAltIcon,
  CheckCircleIcon,
  ArrowPathIcon,
  UserGroupIcon,
  ArrowTopRightOnSquareIcon,
  CreditCardIcon,
  SparklesIcon,
} from "@heroicons/react/24/outline";
import { Link } from "react-router";
import { toast } from "sonner";
import type { StoreGeneralSettings, AdminTab } from "~/firebase";
import { saveStoreSettings } from "~/firebase";
import { useAppDispatch } from "~/redux/hooks/hook";
import { setStoreSettings } from "~/redux/features/storeSettingsSlice";
import { Spinner } from "~/components/ui/spinner";
import { getAuthHeaders } from "~/lib/authHeaders";

interface AdminSettingsTabProps {
  settings: StoreGeneralSettings;
  onRefresh: () => void;
  onNavigateTab?: (tab: AdminTab, subTab?: string) => void;
}

export const AdminSettingsTab: React.FC<AdminSettingsTabProps> = ({
  settings: initialSettings,
  onRefresh,
  onNavigateTab,
}) => {
  const dispatch = useAppDispatch();
  const [form, setForm] = useState<StoreGeneralSettings>(initialSettings);
  const [isSaving, setIsSaving] = useState(false);
  const [isTogglingTrialRoom, setIsTogglingTrialRoom] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState(initialSettings.contactEmail || "");
  const [sendingTestEmail, setSendingTestEmail] = useState(false);

  const handleSendTestEmail = async () => {
    const target = testEmailTo.trim();
    if (!target || !target.includes("@")) {
      toast.error("Please enter a valid recipient email address.");
      return;
    }
    setSendingTestEmail(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/email", {
        method: "POST",
        headers,
        body: JSON.stringify({ intent: "test", to: target }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "Test email failed. Check server .env credentials.");
      }
      toast.success(
        `Test email delivered to ${data.sentTo} via ${String(data.provider || "email").toUpperCase()}!`
      );
    } catch (err: unknown) {
      toast.error((err as Error)?.message || "Could not send test email.");
    } finally {
      setSendingTestEmail(false);
    }
  };

  useEffect(() => {
    setForm(initialSettings);
  }, [initialSettings]);

  // Instant toggle for 2D Virtual Trial Room
  const handleToggleTrialRoom = async () => {
    const nextVal = form.trialRoomEnabled === false;
    setIsTogglingTrialRoom(true);

    const updated: StoreGeneralSettings = {
      ...form,
      trialRoomEnabled: nextVal,
      logoLightUrl: "/silken-drift-logo-light.png",
      logoDarkUrl: "/silken-drift-logo-dark.png",
      logoUrl: "/silken-drift-logo.png",
      faviconUrl: "/favicon.ico",
    };

    setForm(updated);

    try {
      await saveStoreSettings(updated);
      dispatch(setStoreSettings(updated));
      if (nextVal) {
        toast.success("✨ 2D Virtual Trial Room is now ON (Visible on client UI)");
      } else {
        toast.info("🚫 2D Virtual Trial Room is now OFF (Removed from client UI)");
      }
      onRefresh();
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Could not update Trial Room status.");
      // Rollback on error
      setForm((prev) => ({ ...prev, trialRoomEnabled: !nextVal }));
    } finally {
      setIsTogglingTrialRoom(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const sanitized: StoreGeneralSettings = {
        ...form,
        logoLightUrl: "/silken-drift-logo-light.png",
        logoDarkUrl: "/silken-drift-logo-dark.png",
        logoUrl: "/silken-drift-logo.png",
        faviconUrl: "/favicon.ico",
      };
      await saveStoreSettings(sanitized);
      dispatch(setStoreSettings(sanitized));
      toast.success("Store configuration & brand assets saved successfully!");
      onRefresh();
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Could not save store settings.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-neutral-900 p-6 rounded-3xl border border-stone-200/80 dark:border-neutral-800 shadow-xs">
        <h2 className="text-xl font-black text-gray-900 dark:text-white flex items-center gap-2">
          <Cog6ToothIcon className="size-6 text-orange-600" />
          <span>Store Settings &amp; Brand Profile</span>
        </h2>
        <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
          General business metadata, contact lines, currency, social profiles, and storefront ribbons.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-neutral-900 p-6 sm:p-8 rounded-3xl border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-8 text-xs"
      >
        {/* ==================================================================== */}
        {/* Brand Identity & Visual Assets (Permanently served from public/) */}
        {/* ==================================================================== */}
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 dark:border-neutral-800 pb-3">
            <div>
              <h3 className="font-bold uppercase tracking-wider text-gray-900 dark:text-white flex items-center gap-1.5 text-sm">
                <PhotoIcon className="size-4 text-orange-600" />
                <span>Brand Identity: Logos &amp; Favicon</span>
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-neutral-400 mt-0.5">
                Official SilkenDrift logos and favicon served directly from the project&apos;s <code className="font-mono text-orange-600 dark:text-orange-400">public/</code> directory.
              </p>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/70 dark:border-emerald-800/60 rounded-xl text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 w-fit">
              <CheckCircleIcon className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>Served from public/ folder</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Asset 1: Light Mode Logo */}
            <div className="space-y-2 p-4 bg-stone-50/70 dark:bg-neutral-800/40 rounded-2xl border border-stone-200/70 dark:border-neutral-700/60 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-gray-900 dark:text-white text-xs">
                    Light Mode Logo
                  </span>
                  <span className="text-[10px] font-mono text-stone-500 dark:text-neutral-400 bg-stone-200/60 dark:bg-neutral-700/60 px-2 py-0.5 rounded">
                    public/silken-drift-logo-light.png
                  </span>
                </div>
                <p className="text-[10px] text-gray-500 dark:text-neutral-400 mt-0.5">
                  Navigation logo on white &amp; light surfaces.
                </p>
              </div>

              <div className="p-4 bg-white border border-gray-200 rounded-xl flex items-center justify-center min-h-[90px] shadow-2xs">
                <img
                  src="/silken-drift-logo-light.png"
                  alt="SilkenDrift Light Logo"
                  className="h-10 w-auto max-w-full object-contain"
                />
              </div>
            </div>

            {/* Asset 2: Dark Mode Logo */}
            <div className="space-y-2 p-4 bg-stone-50/70 dark:bg-neutral-800/40 rounded-2xl border border-stone-200/70 dark:border-neutral-700/60 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-gray-900 dark:text-white text-xs">
                    Dark Mode Logo
                  </span>
                  <span className="text-[10px] font-mono text-stone-500 dark:text-neutral-400 bg-stone-200/60 dark:bg-neutral-700/60 px-2 py-0.5 rounded">
                    public/silken-drift-logo-dark.png
                  </span>
                </div>
                <p className="text-[10px] text-gray-500 dark:text-neutral-400 mt-0.5">
                  Dark navigation, admin sidebar &amp; footer.
                </p>
              </div>

              <div className="p-4 bg-[#0c0e12] border border-neutral-800 rounded-xl flex items-center justify-center min-h-[90px] shadow-2xs">
                <img
                  src="/silken-drift-logo-dark.png"
                  alt="SilkenDrift Dark Logo"
                  className="h-10 w-auto max-w-full object-contain"
                />
              </div>
            </div>

            {/* Asset 3: Browser Favicon */}
            <div className="space-y-2 p-4 bg-stone-50/70 dark:bg-neutral-800/40 rounded-2xl border border-stone-200/70 dark:border-neutral-700/60 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-gray-900 dark:text-white text-xs">
                    Browser Tab Favicon
                  </span>
                  <span className="text-[10px] font-mono text-stone-500 dark:text-neutral-400 bg-stone-200/60 dark:bg-neutral-700/60 px-2 py-0.5 rounded">
                    public/favicon.ico
                  </span>
                </div>
                <p className="text-[10px] text-gray-500 dark:text-neutral-400 mt-0.5">
                  Tab icon, bookmarks, and mobile shortcuts.
                </p>
              </div>

              {/* Simulated browser tab */}
              <div className="bg-stone-200/90 dark:bg-neutral-950 p-2.5 rounded-xl border border-stone-300 dark:border-neutral-800 space-y-1.5">
                <div className="flex items-center gap-1.5 px-1">
                  <span className="size-2 rounded-full bg-red-400 inline-block" />
                  <span className="size-2 rounded-full bg-amber-400 inline-block" />
                  <span className="size-2 rounded-full bg-emerald-400 inline-block" />
                </div>
                <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-white dark:bg-neutral-900 rounded-t-lg border-t border-x border-stone-300 dark:border-neutral-700 w-full shadow-xs">
                  <img
                    src="/favicon.ico"
                    alt="Favicon"
                    className="size-4 rounded-xs object-contain shrink-0"
                  />
                  <span className="truncate text-[11px] font-medium text-gray-800 dark:text-neutral-200">
                    {form.storeName || "SilkenDrift"} | Official Store
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ==================================================================== */}
        {/* Brand Profile Information */}
        {/* ==================================================================== */}
        <div className="space-y-4 pt-4 border-t border-gray-100 dark:border-neutral-800">
          <h3 className="font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1.5">
            <BuildingStorefrontIcon className="size-4 text-orange-600" />
            <span>Store Profile &amp; Atelier Info</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold mb-1 text-gray-700 dark:text-neutral-300">
                Storefront Name *
              </label>
              <input
                type="text"
                required
                value={form.storeName}
                onChange={(e) => setForm({ ...form, storeName: e.target.value })}
                className="w-full px-3 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1 text-gray-700 dark:text-neutral-300">
                Brand Tagline
              </label>
              <input
                type="text"
                value={form.tagline}
                onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                className="w-full px-3 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-xl focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1 text-gray-700 dark:text-neutral-300">
                Customer Support Email *
              </label>
              <input
                type="email"
                required
                value={form.contactEmail}
                onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                className="w-full px-3 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-xl focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1 text-gray-700 dark:text-neutral-300">
                Support Phone / WhatsApp Line *
              </label>
              <input
                type="text"
                required
                value={form.contactPhone}
                onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                className="w-full px-3 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-xl focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold mb-1 text-gray-700 dark:text-neutral-300">
                Atelier / Headquarters Address
              </label>
              <input
                type="text"
                value={form.headquartersAddress}
                onChange={(e) => setForm({ ...form, headquartersAddress: e.target.value })}
                className="w-full px-3 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-xl focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* ==================================================================== */}
        {/* Currency & Financials */}
        {/* ==================================================================== */}
        <div className="space-y-4 pt-4 border-t border-gray-100 dark:border-neutral-800">
          <h3 className="font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1.5">
            <BanknotesIcon className="size-4 text-orange-600" />
            <span>Currency &amp; Invoicing</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold mb-1 text-gray-700 dark:text-neutral-300">
                Primary Currency
              </label>
              <input
                type="text"
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value })}
                className="w-full px-3 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-xl focus:outline-none uppercase font-mono"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1 text-gray-700 dark:text-neutral-300">
                Currency Symbol
              </label>
              <input
                type="text"
                value={form.currencySymbol}
                onChange={(e) => setForm({ ...form, currencySymbol: e.target.value })}
                className="w-full px-3 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-xl focus:outline-none font-bold"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1 text-gray-700 dark:text-neutral-300">
                Order Number Prefix
              </label>
              <input
                type="text"
                value={form.orderPrefix}
                onChange={(e) => setForm({ ...form, orderPrefix: e.target.value })}
                className="w-full px-3 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-xl focus:outline-none font-mono"
              />
            </div>
          </div>
        </div>

        {/* ==================================================================== */}
        {/* Store Modules: 2D Virtual Trial Room Switch */}
        {/* ==================================================================== */}
        <div className="space-y-4 pt-4 border-t border-gray-100 dark:border-neutral-800">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-stone-50 dark:bg-neutral-800/60 border border-stone-200/80 dark:border-neutral-700/60">
            <div className="flex items-start gap-3.5">
              <div className="size-11 rounded-2xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0 border border-orange-200 dark:border-orange-900/40">
                <SparklesIcon className="size-6" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-sm text-gray-900 dark:text-white">
                    2D Virtual Trial Room
                  </h3>
                  <span
                    className={`text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full ${
                      form.trialRoomEnabled !== false
                        ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800"
                        : "bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800"
                    }`}
                  >
                    {form.trialRoomEnabled !== false ? "Active for Customers" : "Disabled for Customers"}
                  </span>
                </div>
                <p className="text-xs text-gray-500 dark:text-neutral-400 max-w-xl leading-relaxed">
                  Toggle whether the 2D Virtual Trial Room is accessible to customers in the main navigation menu, mobile navigation, and product detail pages. When switched off, staff members can still preview and test the room.
                </p>
              </div>
            </div>

            {/* Toggle Switch Button (Instant Save) */}
            <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
              <span className="text-xs font-bold text-gray-700 dark:text-neutral-200">
                {form.trialRoomEnabled !== false ? "ON" : "OFF"}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={form.trialRoomEnabled !== false}
                disabled={isTogglingTrialRoom}
                onClick={handleToggleTrialRoom}
                title={
                  form.trialRoomEnabled !== false
                    ? "Click to switch OFF 2D Trial Room for customers"
                    : "Click to switch ON 2D Trial Room for customers"
                }
                className={`relative inline-flex h-7 w-13 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-2 ${
                  form.trialRoomEnabled !== false
                    ? "bg-orange-600"
                    : "bg-gray-300 dark:bg-neutral-700"
                } ${isTogglingTrialRoom ? "opacity-60 cursor-wait" : ""}`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block size-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                    form.trialRoomEnabled !== false ? "translate-x-6" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* ==================================================================== */}
        {/* Storefront Announcement Strip */}
        {/* ==================================================================== */}
        <div className="space-y-4 pt-4 border-t border-gray-100 dark:border-neutral-800">
          <h3 className="font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1.5">
            <MegaphoneIcon className="size-4 text-orange-600" />
            <span>Top Announcement Ribbon</span>
          </h3>

          <div className="space-y-3">
            <div>
              <label className="block font-semibold mb-1 text-gray-700 dark:text-neutral-300">
                Announcement Message
              </label>
              <input
                type="text"
                value={form.announcementNotice}
                onChange={(e) => setForm({ ...form, announcementNotice: e.target.value })}
                placeholder="Flash Winter Drop: Use voucher FREEDELIVERY for free delivery!"
                className="w-full px-3 py-2.5 bg-stone-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-xl focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2 cursor-pointer font-semibold text-gray-700 dark:text-neutral-300">
              <input
                type="checkbox"
                checked={form.announcementActive}
                onChange={(e) => setForm({ ...form, announcementActive: e.target.checked })}
                className="rounded text-orange-600 focus:ring-orange-500"
              />
              <span>Display announcement ribbon across website header</span>
            </label>
          </div>
        </div>

        <div className="pt-4 flex justify-end">
          <button
            type="submit"
            disabled={isSaving}
            className="px-6 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 active:scale-98 text-white font-bold text-xs shadow-md transition flex items-center gap-1.5 cursor-pointer"
          >
            {isSaving && <Spinner className="size-3.5 text-white" />}
            <span>Save Store Configuration</span>
          </button>
        </div>
      </form>

      {/* Automated Order Emails Verification Card */}
      <div className="bg-white dark:bg-neutral-900 p-6 sm:p-7 rounded-3xl border border-stone-200/80 dark:border-neutral-800 shadow-xs space-y-4">
        <div className="flex items-start gap-3.5">
          <div className="size-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-100 dark:border-emerald-900/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
            <EnvelopeIcon className="size-6" />
          </div>
          <div className="flex-1">
            <h3 className="text-sm font-bold text-gray-900 dark:text-white flex flex-wrap items-center gap-2">
              <span>Automated Order Emails (Resend / Gmail SMTP)</span>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                Server-Secured
              </span>
            </h3>
            <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5 leading-relaxed">
              Automatically emails itemized invoices on COD placement &amp; bKash verification, courier dispatch updates, and admin alerts (<code className="font-mono">ADMIN_ORDER_EMAIL</code>). Configure <code className="font-mono">RESEND_API_KEY</code> or <code className="font-mono">SMTP_HOST/USER/PASS</code> in your server <code className="font-mono">.env</code> and verify delivery below.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <input
            type="email"
            value={testEmailTo}
            onChange={(e) => setTestEmailTo(e.target.value)}
            placeholder="Recipient email (e.g. tanvirhasan00@gmail.com)"
            className="flex-1 px-3.5 py-2.5 text-xs bg-stone-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-xl text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
          <button
            type="button"
            disabled={sendingTestEmail}
            onClick={handleSendTestEmail}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition cursor-pointer flex items-center justify-center gap-1.5 shrink-0"
          >
            {sendingTestEmail ? (
              <Spinner className="size-3.5 text-white" />
            ) : (
              <EnvelopeIcon className="size-4" />
            )}
            <span>{sendingTestEmail ? "Sending Test..." : "Send Test Email"}</span>
          </button>
        </div>
      </div>

      {/* Payment Gateway Settings Quick Link Card */}
      <div className="bg-white dark:bg-neutral-900 p-6 sm:p-7 rounded-3xl border border-stone-200/80 dark:border-neutral-800 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="size-11 rounded-2xl bg-pink-50 dark:bg-pink-950/60 border border-pink-100 dark:border-pink-900/40 flex items-center justify-center text-[#E2136E] shrink-0">
            <CreditCardIcon className="size-6" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <span>Payment Gateways (bKash &amp; COD)</span>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-pink-100 dark:bg-pink-950/60 text-pink-700 dark:text-pink-300">
                Official Gateway
              </span>
            </h3>
            <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
              Switch between bKash Developer Sandbox and Live Production mode, and configure App Key, App Secret, and passwords.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => (onNavigateTab ? onNavigateTab("finance", "payments") : undefined)}
          className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold shadow-md shadow-orange-500/20 active:scale-98 transition cursor-pointer flex items-center gap-1.5 shrink-0"
        >
          <CreditCardIcon className="size-4" />
          <span>Configure Payment Gateways</span>
        </button>
      </div>

      {/* Storefront Static Pages Quick Links */}
      <div className="bg-white dark:bg-neutral-900 p-6 sm:p-7 rounded-3xl border border-stone-200/80 dark:border-neutral-800 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="size-11 rounded-2xl bg-orange-50 dark:bg-orange-950/60 border border-orange-100 dark:border-orange-900/40 flex items-center justify-center text-orange-600 dark:text-orange-400 shrink-0">
            <UserGroupIcon className="size-6" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <span>Public Brand &amp; Legal Pages</span>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300">
                Storefront
              </span>
            </h3>
            <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
              Preview your live About Us, Privacy Policy, Terms of Service, and Returns pages.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <Link
            to="/about-us"
            target="_blank"
            rel="noreferrer"
            className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-neutral-700 hover:bg-stone-50 dark:hover:bg-neutral-800 text-xs font-semibold text-stone-700 dark:text-neutral-300 transition flex items-center gap-1.5"
          >
            <span>About Us</span>
            <ArrowTopRightOnSquareIcon className="size-3.5 text-stone-400" />
          </Link>
          <Link
            to="/privacy-policy"
            target="_blank"
            rel="noreferrer"
            className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-neutral-700 hover:bg-stone-50 dark:hover:bg-neutral-800 text-xs font-semibold text-stone-700 dark:text-neutral-300 transition flex items-center gap-1.5"
          >
            <span>Privacy</span>
            <ArrowTopRightOnSquareIcon className="size-3.5 text-stone-400" />
          </Link>
          <Link
            to="/returns-and-exchanges"
            target="_blank"
            rel="noreferrer"
            className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-neutral-700 hover:bg-stone-50 dark:hover:bg-neutral-800 text-xs font-semibold text-stone-700 dark:text-neutral-300 transition flex items-center gap-1.5"
          >
            <span>Returns</span>
            <ArrowTopRightOnSquareIcon className="size-3.5 text-stone-400" />
          </Link>
        </div>
      </div>
    </div>
  );
};

export default AdminSettingsTab;
