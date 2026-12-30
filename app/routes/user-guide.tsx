import React, { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import Topbar from "~/components/main/Home/Topbar";
import Header from "~/components/main/Home/Header";
import Footer from "~/components/main/Home/Footer";
import {
  BookOpenIcon,
  ShoppingBagIcon,
  ShieldCheckIcon,
  TruckIcon,
  SparklesIcon,
  CreditCardIcon,
  UserGroupIcon,
  PrinterIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  ClipboardDocumentListIcon,
  Cog6ToothIcon,
  ExclamationTriangleIcon,
} from "@heroicons/react/24/outline";

export function meta() {
  return [
    { title: "User Manual & Operations Guide | SilkenDrift Bangladesh" },
    {
      name: "description",
      content:
        "Complete SilkenDrift user manual for shoppers (Express Guest Checkout, 2D Virtual Trial Room, bKash/COD, Live Order Tracking) and store staff (Admin, Manager, Salesman SOP).",
    },
  ];
}

export default function UserGuidePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialMode = searchParams.get("role") === "staff" ? "staff" : "customer";
  const [activeGuide, setActiveGuide] = useState<"customer" | "staff">(initialMode);

  useEffect(() => {
    const param = searchParams.get("role");
    if (param === "staff" || param === "customer") {
      setActiveGuide(param);
    }
  }, [searchParams]);

  const switchGuide = (mode: "customer" | "staff") => {
    setActiveGuide(mode);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("role", mode);
      return next;
    });
  };

  return (
    <div className="min-h-screen bg-stone-50/50 dark:bg-neutral-950 text-gray-900 dark:text-neutral-100 flex flex-col font-sans transition-colors">
      <div className="print:hidden">
        <Topbar />
        <Header />
      </div>

      <main className="flex-1 py-10 md:py-14">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          {/* Header Hero */}
          <div className="bg-gradient-to-br from-stone-900 via-stone-800 to-orange-950 text-white rounded-3xl p-6 sm:p-10 border border-stone-800 shadow-xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-orange-500/20 text-orange-300 border border-orange-500/30 text-xs font-bold uppercase tracking-wider">
                  <BookOpenIcon className="size-3.5" />
                  <span>Official SilkenDrift Documentation</span>
                </span>
                <h1 className="text-2xl sm:text-4xl font-black tracking-tight">
                  User Manual &amp; Operations Guide
                </h1>
                <p className="text-xs sm:text-sm text-stone-300 max-w-2xl leading-relaxed">
                  Step-by-step instructions for shoppers (Guest Checkout, Virtual Trial Room, bKash/COD, Live Tracking) and store teams (Administrator, Manager &amp; Sales Representative workflows).
                </p>
              </div>

              <button
                type="button"
                onClick={() => window.print()}
                className="print:hidden inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-bold transition cursor-pointer shrink-0"
              >
                <PrinterIcon className="size-4" />
                <span>Print / Save PDF</span>
              </button>
            </div>

            {/* Role Switcher Tabs */}
            <div
              role="tablist"
              aria-label="User Manual Audience"
              className="print:hidden inline-flex flex-wrap gap-2 p-1.5 rounded-2xl bg-black/30 border border-white/10"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeGuide === "customer"}
                onClick={() => switchGuide("customer")}
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  activeGuide === "customer"
                    ? "bg-orange-600 text-white shadow-md"
                    : "text-stone-300 hover:bg-white/10"
                }`}
              >
                <ShoppingBagIcon className="size-4" />
                <span>Customer Guide (Guest &amp; Member)</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeGuide === "staff"}
                onClick={() => switchGuide("staff")}
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  activeGuide === "staff"
                    ? "bg-orange-600 text-white shadow-md"
                    : "text-stone-300 hover:bg-white/10"
                }`}
              >
                <ShieldCheckIcon className="size-4" />
                <span>Admin &amp; Staff Manual</span>
              </button>
            </div>
          </div>

          {/* ================================================================= */}
          {/* TAB 1: CUSTOMER & GUEST MANUAL                                    */}
          {/* ================================================================= */}
          {activeGuide === "customer" ? (
            <div className="space-y-6">
              {/* Guest vs Registered Comparison */}
              <section className="bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/80 dark:border-neutral-800 p-6 sm:p-8 shadow-xs space-y-4">
                <h2 className="text-lg sm:text-xl font-black text-gray-900 dark:text-white flex items-center gap-2">
                  <ShoppingBagIcon className="size-5 text-orange-600" />
                  <span>1. Express Guest Buying vs. Registered Account</span>
                </h2>
                <p className="text-xs sm:text-sm text-gray-600 dark:text-neutral-400">
                  You can complete any purchase on SilkenDrift in under 60 seconds **without creating an account**. Creating an optional free account adds cross-device order history, saved addresses, and self-service returns.
                </p>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-stone-200 dark:border-neutral-800 bg-stone-50 dark:bg-neutral-800/60 text-[11px] uppercase tracking-wider text-gray-500">
                        <th className="py-3 px-4 rounded-tl-xl">Feature</th>
                        <th className="py-3 px-4">Express Guest</th>
                        <th className="py-3 px-4 rounded-tr-xl">Registered Account</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-neutral-800">
                      {[
                        ["Cash on Delivery (COD) & bKash Checkout", "Yes — No login needed", "Yes — Auto-filled address"],
                        ["Promo / Voucher Codes", "Yes (server-verified)", "Yes (server-verified)"],
                        ["Official Printable Receipt", "Yes (COD & bKash)", "Yes + Saved in Profile"],
                        ["Live Steadfast / Pathao Tracking", "Yes (Order # + Phone)", "Yes (1-click list)"],
                        ["2D Virtual Trial Room & AI Try-On", "Yes", "Yes + Save Outfits"],
                        ["Self-Service Cancellation & Returns", "Via Contact Support", "Direct in /profile"],
                      ].map(([feat, guest, member]) => (
                        <tr key={feat}>
                          <td className="py-3 px-4 font-semibold text-gray-900 dark:text-white">{feat}</td>
                          <td className="py-3 px-4 text-emerald-700 dark:text-emerald-400 font-medium">{guest}</td>
                          <td className="py-3 px-4 text-gray-600 dark:text-neutral-300">{member}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Step-by-Step Guest Checkout */}
              <section className="bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/80 dark:border-neutral-800 p-6 sm:p-8 shadow-xs space-y-5">
                <h2 className="text-lg sm:text-xl font-black text-gray-900 dark:text-white flex items-center gap-2">
                  <CreditCardIcon className="size-5 text-orange-600" />
                  <span>2. How to Buy as a Guest (4 Quick Steps)</span>
                </h2>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  {[
                    {
                      step: "Step 1 — Pick Garment & Variant",
                      text: "Open any garment page, choose your color and size (check Size Guide if unsure), and click Add to Bag or Buy Now.",
                    },
                    {
                      step: "Step 2 — Enter Delivery Details",
                      text: "On /checkout, enter Full Name, 11-digit BD mobile (01XXXXXXXXX), District/Thana, and Street Address. No password needed.",
                    },
                    {
                      step: "Step 3 — Choose COD or bKash",
                      text: "Apply any valid promo code, then choose Cash on Delivery or bKash Tokenized Checkout. Cancelled bKash attempts never charge you.",
                    },
                    {
                      step: "Step 4 — Save Order # & Track Live",
                      text: "Save or print your official receipt with Order # (e.g. SD-2026-0001). Track parcel status anytime on /track-order with Order # + Phone.",
                    },
                  ].map((item) => (
                    <div
                      key={item.step}
                      className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/70 dark:border-neutral-800 space-y-1.5"
                    >
                      <h3 className="font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                        <CheckCircleIcon className="size-4 text-orange-600 shrink-0" />
                        <span>{item.step}</span>
                      </h3>
                      <p className="text-gray-600 dark:text-neutral-400 leading-relaxed">
                        {item.text}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-3 pt-1">
                  <Link
                    to="/products"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition"
                  >
                    <span>Start Shopping</span>
                    <ArrowRightIcon className="size-3.5" />
                  </Link>
                  <Link
                    to="/track-order"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-stone-300 dark:border-neutral-700 text-gray-800 dark:text-neutral-200 text-xs font-bold hover:bg-stone-100 dark:hover:bg-neutral-800 transition"
                  >
                    <TruckIcon className="size-4 text-orange-600" />
                    <span>Open Guest Order Tracker</span>
                  </Link>
                </div>
              </section>

              {/* 2D Virtual Trial Room Guide */}
              <section className="bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/80 dark:border-neutral-800 p-6 sm:p-8 shadow-xs space-y-4">
                <h2 className="text-lg sm:text-xl font-black text-gray-900 dark:text-white flex items-center gap-2">
                  <SparklesIcon className="size-5 text-orange-600" />
                  <span>3. Using the 2D Virtual Trial Room &amp; AI Try-On</span>
                </h2>
                <ul className="space-y-2.5 text-xs sm:text-sm text-gray-600 dark:text-neutral-400 list-disc pl-5">
                  <li>
                    <strong className="text-gray-900 dark:text-white">Studio Models:</strong> Switch between Male, Female, and Child photorealistic models in <Link to="/trial-room" className="text-orange-600 underline font-semibold">/trial-room</Link>.
                  </li>
                  <li>
                    <strong className="text-gray-900 dark:text-white">5-Slot Outfit Layering:</strong> Mix Tops/Outerwear, Bottoms, Footwear, Caps, and Eyewear together, and drag or resize garments right on the canvas.
                  </li>
                  <li>
                    <strong className="text-gray-900 dark:text-white">AI Realistic Try-On &amp; &ldquo;Try On Me&rdquo;:</strong> Render natural fabric draping onto the model, or upload your own front-facing photo to see the outfit on yourself.
                  </li>
                  <li>
                    <strong className="text-gray-900 dark:text-white">1-Click Bag:</strong> Add your entire styled outfit to the Shopping Bag in one click.
                  </li>
                </ul>
              </section>

              {/* Tracking, Delivery & Returns */}
              <section className="bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/80 dark:border-neutral-800 p-6 sm:p-8 shadow-xs space-y-4">
                <h2 className="text-lg sm:text-xl font-black text-gray-900 dark:text-white flex items-center gap-2">
                  <TruckIcon className="size-5 text-orange-600" />
                  <span>4. Live Tracking, Delivery &amp; 7-Day Returns</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/70 dark:border-neutral-800 space-y-1">
                    <h3 className="font-bold text-gray-900 dark:text-white">Delivery Time</h3>
                    <p className="text-gray-600 dark:text-neutral-400">
                      Inside Dhaka: 24–48 hrs. All other 63 districts: 2–4 business days via Steadfast &amp; Pathao.
                    </p>
                  </div>
                  <div className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/70 dark:border-neutral-800 space-y-1">
                    <h3 className="font-bold text-gray-900 dark:text-white">Cancellations</h3>
                    <p className="text-gray-600 dark:text-neutral-400">
                      Allowed while order is Placed, Confirmed, or Processing — closed once handed to courier (Shipped).
                    </p>
                  </div>
                  <div className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/70 dark:border-neutral-800 space-y-1">
                    <h3 className="font-bold text-gray-900 dark:text-white">7-Day Exchange</h3>
                    <p className="text-gray-600 dark:text-neutral-400">
                      Unworn items with original tags qualify for easy size exchange or return via{" "}
                      <Link to="/returns-and-exchanges" className="text-orange-600 underline font-semibold">
                        Returns Policy
                      </Link>.
                    </p>
                  </div>
                </div>
              </section>
            </div>
          ) : (
            /* ================================================================= */
            /* TAB 2: ADMIN & STAFF OPERATIONS MANUAL                            */
            /* ================================================================= */
            <div className="space-y-6">
              {/* Role Matrix */}
              <section className="bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/80 dark:border-neutral-800 p-6 sm:p-8 shadow-xs space-y-4">
                <h2 className="text-lg sm:text-xl font-black text-gray-900 dark:text-white flex items-center gap-2">
                  <UserGroupIcon className="size-5 text-orange-600" />
                  <span>1. Staff Role &amp; Permission Matrix</span>
                </h2>
                <p className="text-xs sm:text-sm text-gray-600 dark:text-neutral-400">
                  All staff permissions are cryptographically enforced via **Firebase Auth Custom Claims** and **`firestore.rules`**. Never grant admin access via email strings.
                </p>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-stone-200 dark:border-neutral-800 bg-stone-50 dark:bg-neutral-800/60 text-[11px] uppercase tracking-wider text-gray-500">
                        <th className="py-3 px-4 rounded-tl-xl">Admin Section</th>
                        <th className="py-3 px-4">Administrator</th>
                        <th className="py-3 px-4">Operations Manager</th>
                        <th className="py-3 px-4 rounded-tr-xl">Sales Representative</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-neutral-800">
                      {[
                        ["Overview (KPIs, COGS/Net Profit, CSV)", "Full Access", "Full Access", "View"],
                        ["Orders & Returns (Steadfast/Pathao, COD Risk)", "Full Access", "Full Access", "Fulfill (bKash locked)"],
                        ["Catalog & Stock (Products, Variants, Restock)", "Create / Edit / Delete", "Create / Edit / Restock", "View & Lookup Stock"],
                        ["Customers Directory", "Full Access", "View", "View"],
                        ["Marketing (Coupons & Banners)", "Full Access", "Full Access", "No Access"],
                        ["Reviews & Customer Inbox", "Full Access", "Full Access", "Reply & Moderate"],
                        ["Payments & Couriers (bKash & Shipping)", "Full (bKash = Admin only)", "Shipping & Ledger", "No Access"],
                        ["Settings & Staff Roles", "Full (no self-delete)", "Own + Salesman", "Own Profile Only"],
                      ].map(([sec, adm, mgr, sales]) => (
                        <tr key={sec}>
                          <td className="py-3 px-4 font-semibold text-gray-900 dark:text-white">{sec}</td>
                          <td className="py-3 px-4 text-purple-700 dark:text-purple-300 font-semibold">{adm}</td>
                          <td className="py-3 px-4 text-blue-700 dark:text-blue-300">{mgr}</td>
                          <td className="py-3 px-4 text-emerald-700 dark:text-emerald-300">{sales}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Daily Fulfillment & Courier SOP */}
              <section className="bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/80 dark:border-neutral-800 p-6 sm:p-8 shadow-xs space-y-4">
                <h2 className="text-lg sm:text-xl font-black text-gray-900 dark:text-white flex items-center gap-2">
                  <ClipboardDocumentListIcon className="size-5 text-orange-600" />
                  <span>2. Daily Order Fulfillment &amp; Bangladesh Courier SOP</span>
                </h2>
                <ol className="space-y-2.5 text-xs sm:text-sm text-gray-600 dark:text-neutral-400 list-decimal pl-5">
                  <li>
                    Open <Link to="/admin?tab=orders" className="text-orange-600 underline font-semibold">/admin?tab=orders</Link> and filter by <strong>Placed</strong> or <strong>Cancel Requests</strong>.
                  </li>
                  <li>
                    For Cash on Delivery orders, click <strong>Check COD Risk</strong> inside the order detail modal to review delivery success rate and flag repeat returners before dispatch.
                  </li>
                  <li>
                    Pack garments, print the <strong>Packaging Sticker</strong> or <strong>Invoice</strong>, and click <strong>Book Steadfast</strong> or <strong>Book Pathao</strong> for 1-click live consignment creation.
                  </li>
                  <li>
                    Once courier partners call your webhook (<code className="font-mono text-xs">/api/webhooks/courier?token=...</code>), delivery &amp; return milestones update automatically.
                  </li>
                </ol>
              </section>

              {/* Catalog, COGS & Trial Room Overlays */}
              <section className="bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/80 dark:border-neutral-800 p-6 sm:p-8 shadow-xs space-y-4">
                <h2 className="text-lg sm:text-xl font-black text-gray-900 dark:text-white flex items-center gap-2">
                  <Cog6ToothIcon className="size-5 text-orange-600" />
                  <span>3. Catalog, COGS Accounting &amp; Trial Room Overlays</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/70 dark:border-neutral-800 space-y-1.5">
                    <h3 className="font-bold text-gray-900 dark:text-white">COGS &amp; SEO Slugs</h3>
                    <p className="text-gray-600 dark:text-neutral-400 leading-relaxed">
                      Enter each garment&apos;s private <strong>Unit Cost / COGS (৳)</strong> on the product form so Overview calculates accurate Net Profit &amp; Net Margin %. SEO slugs are auto-generated for clean URLs and sitemap indexing.
                    </p>
                  </div>
                  <div className="p-4 rounded-2xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/70 dark:border-neutral-800 space-y-1.5">
                    <h3 className="font-bold text-gray-900 dark:text-white">Trial Room Garment Overlays</h3>
                    <p className="text-gray-600 dark:text-neutral-400 leading-relaxed">
                      Use the built-in <strong>Free Neural Background Remover + Brush Touch-Up</strong> or <strong>AI Ghost-Mannequin</strong> tool to generate clean transparent garment overlays for Tops, Bottoms, Footwear, Caps, and Eyewear.
                    </p>
                  </div>
                </div>
              </section>

              {/* Owner Bootstrap & Security */}
              <section className="bg-amber-50/80 dark:bg-amber-950/30 rounded-3xl border border-amber-200 dark:border-amber-900/60 p-6 sm:p-8 space-y-3 text-xs">
                <h2 className="text-base sm:text-lg font-black text-amber-950 dark:text-amber-200 flex items-center gap-2">
                  <ExclamationTriangleIcon className="size-5 text-amber-600" />
                  <span>4. Owner Bootstrap &amp; Security Commands</span>
                </h2>
                <div className="space-y-2 font-mono text-[11px] bg-stone-900 text-stone-100 p-4 rounded-2xl overflow-x-auto">
                  <div># 1. Grant owner admin custom claim (sign out &amp; back in after)</div>
                  <div className="text-orange-400">node scripts/set-admin-claim.mjs owner@silkendrift.com admin</div>
                  <div className="pt-2"># 2. Deploy strict Firestore &amp; Storage security rules</div>
                  <div className="text-orange-400">firebase deploy --only firestore:rules,storage</div>
                  <div className="pt-2"># 3. Verify production build &amp; live security smoke checks</div>
                  <div className="text-orange-400">npm run typecheck &amp;&amp; npm run build &amp;&amp; npm run test:smoke</div>
                </div>
                <p className="text-amber-900/80 dark:text-amber-300/80">
                  Full markdown manuals are also stored in the repository under <code className="font-mono">docs/CLIENT_USER_MANUAL.md</code> and <code className="font-mono">docs/ADMIN_AND_STAFF_MANUAL.md</code>.
                </p>
              </section>
            </div>
          )}
        </div>
      </main>

      <div className="print:hidden">
        <Footer />
      </div>
    </div>
  );
}
