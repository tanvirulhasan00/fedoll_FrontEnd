import React from "react";
import { Link } from "react-router";
import type { Route } from "./+types/trial-room";
import Topbar from "~/components/main/Home/Topbar";
import Header from "~/components/main/Home/Header";
import Footer from "~/components/main/Home/Footer";
import TrialRoom from "~/components/trial-room/TrialRoom";
import { useAppSelector } from "~/redux/hooks/hook";
import { isStaffRole } from "~/firebase";
import {
  SparklesIcon,
  BuildingStorefrontIcon,
  ShieldExclamationIcon,
  WrenchScrewdriverIcon,
} from "@heroicons/react/24/outline";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Virtual Trial Room & AI Fitting Studio | SilkenDrift Bangladesh" },
    {
      name: "description",
      content:
        "Preview SilkenDrift tops, bottoms, footwear, caps, and eyewear on photorealistic Male, Female, and Child studio models — or try outfits on your own photo with Gemini AI.",
    },
  ];
}

export default function TrialRoomPage() {
  const { user } = useAppSelector((state) => state.auth);
  const { settings, initialized } = useAppSelector((state) => state.storeSettings);
  const [staffPreviewActive, setStaffPreviewActive] = React.useState(false);

  const isStaff = isStaffRole(user?.role);
  const isFeatureEnabled = settings?.trialRoomEnabled !== false;

  // When disabled, show the offline page unless staff explicitly clicks preview
  const showOfflineScreen = initialized && !isFeatureEnabled && (!isStaff || !staffPreviewActive);

  return (
    <div className="min-h-screen bg-stone-50/50 dark:bg-neutral-950 text-gray-900 dark:text-neutral-100 flex flex-col font-sans selection:bg-orange-500 selection:text-white transition-colors pb-20 lg:pb-0">
      <Topbar />
      <Header />

      {/* Staff Preview Banner when staff unlocked preview */}
      {!isFeatureEnabled && isStaff && staffPreviewActive && (
        <div className="bg-amber-500/10 dark:bg-amber-950/40 border-b border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 px-4 py-2.5 text-xs font-semibold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 max-w-4xl mx-auto w-full">
            <ShieldExclamationIcon className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <strong>Staff Preview Mode:</strong> The 2D Trial Room is currently switched <strong>OFF</strong> for regular storefront customers in Admin Settings.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStaffPreviewActive(false)}
            className="text-[11px] underline hover:text-amber-700 dark:hover:text-amber-100 shrink-0 font-bold cursor-pointer"
          >
            Exit Preview
          </button>
        </div>
      )}

      <main className="flex-1">
        {showOfflineScreen ? (
          <div className="max-w-2xl mx-auto px-4 py-20 text-center space-y-6">
            <div className="size-20 mx-auto rounded-3xl bg-orange-100 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 flex items-center justify-center border border-orange-200 dark:border-orange-900/50 shadow-inner">
              <WrenchScrewdriverIcon className="size-10" />
            </div>

            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-widest text-orange-600 dark:text-orange-400">
                Atelier Maintenance
              </span>
              <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">
                Virtual Trial Room Temporarily Offline
              </h1>
              <p className="text-sm text-gray-600 dark:text-neutral-400 max-w-md mx-auto leading-relaxed">
                Our 2D Trial Room is currently undergoing scheduled updates and mannequin refinements by our atelier team. Please explore our full product catalog or check back shortly.
              </p>
            </div>

            <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
              <Link
                to="/products"
                className="w-full sm:w-auto px-6 py-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <BuildingStorefrontIcon className="size-4" />
                <span>Browse Products Catalog</span>
              </Link>
              <Link
                to="/"
                className="w-full sm:w-auto px-6 py-3 rounded-xl border border-stone-200 dark:border-neutral-800 hover:bg-stone-100 dark:hover:bg-neutral-800 text-gray-700 dark:text-neutral-300 font-bold text-xs transition flex items-center justify-center cursor-pointer"
              >
                Return to Home
              </Link>
              {isStaff && (
                <button
                  type="button"
                  onClick={() => setStaffPreviewActive(true)}
                  className="w-full sm:w-auto px-6 py-3 rounded-xl border border-amber-500/60 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 font-bold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <SparklesIcon className="size-4" />
                  <span>Preview as Staff</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <TrialRoom />
        )}
      </main>

      <Footer />
    </div>
  );
}
