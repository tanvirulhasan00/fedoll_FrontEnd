import React, { useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import { useAppDispatch, useAppSelector } from "~/redux/hooks/hook";
import { fetchProducts } from "~/redux/features/productSlice";
import {
  selectItem,
  clearRemovedItemNotice,
  setAvatar,
  setActiveCategory,
  setSavedLooksModalOpen,
  setMobileDrawerOpen,
} from "~/redux/features/trialRoomSlice";
import {
  type TryOnAvatarGender,
  inferTryOnCategory,
  inferCompatibleAvatars,
} from "~/firebase";
import TryOnCanvas from "./TryOnCanvas";
import AvatarSelector from "./AvatarSelector";
import ProductPicker from "./ProductPicker";
import SelectedLook from "./SelectedLook";
import SavedLooksModal from "./SavedLooksModal";
import {
  SparklesIcon,
  ArrowLeftIcon,
  ExclamationTriangleIcon,
  XMarkIcon,
  FolderIcon,
  AdjustmentsHorizontalIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { Dialog, DialogPanel, DialogTitle, Transition, TransitionChild } from "@headlessui/react";

export const TrialRoom: React.FC = () => {
  const [searchParams] = useSearchParams();
  const dispatch = useAppDispatch();

  const { items: allProducts } = useAppSelector((state) => state.products);
  const {
    currentAvatar,
    useCustomPhoto,
    selectedItems,
    removedItemNotice,
    savedLooks,
    mobileDrawerOpen,
  } = useAppSelector((state) => state.trialRoom);

  useEffect(() => {
    if (allProducts.length === 0) {
      dispatch(fetchProducts());
    }
  }, [allProducts.length, dispatch]);

  // Handle URL pre-selection query parameters (/trial-room?productId=...&color=...&size=...)
  useEffect(() => {
    const productId = searchParams.get("productId");
    if (!productId || allProducts.length === 0) return;

    const matchedProduct = allProducts.find((p) => p.id === productId);
    if (!matchedProduct) return;

    const compatibleAvatars = inferCompatibleAvatars(matchedProduct);
    if (!useCustomPhoto && !compatibleAvatars.includes(currentAvatar as TryOnAvatarGender)) {
      if (compatibleAvatars.length > 0) {
        dispatch(setAvatar(compatibleAvatars[0]));
      }
    }

    const queryColor = searchParams.get("color") || undefined;
    const querySize = searchParams.get("size") || undefined;
    const category = inferTryOnCategory(matchedProduct);

    dispatch(setActiveCategory(category));
    dispatch(
      selectItem({
        product: matchedProduct,
        category,
        color: queryColor,
        size: querySize,
      })
    );

    toast.success(`Equipped "${matchedProduct.name}" in the Virtual Trial Room!`, {
      duration: 3200,
    });
  }, [searchParams, allProducts, dispatch]);

  const equippedCount = Object.values(selectedItems).filter(Boolean).length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-9">
      {/* Top Header & Breadcrumbs */}
      <div className="mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-2 text-xs text-stone-500 dark:text-neutral-400 mb-2"
          >
            <Link to="/" className="hover:text-orange-600 transition">
              Home
            </Link>
            <span aria-hidden="true">/</span>
            <Link to="/products" className="hover:text-orange-600 transition">
              Products
            </Link>
            <span aria-hidden="true">/</span>
            <span className="text-gray-900 dark:text-white font-bold">Virtual Trial Room</span>
          </nav>

          <div className="flex items-center gap-3">
            <div className="size-11 rounded-2xl bg-gradient-to-br from-orange-100 to-amber-100 dark:from-orange-950/70 dark:to-amber-950/50 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0 border border-orange-200/70 dark:border-orange-900/50">
              <SparklesIcon className="size-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">
                Virtual Trial Room
              </h1>
              <p className="text-xs sm:text-sm text-stone-500 dark:text-neutral-400 mt-0.5">
                Mix tops, bottoms, shoes, caps &amp; eyewear on photorealistic studio models — or try outfits on your own photo with AI.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => dispatch(setSavedLooksModalOpen(true))}
            className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-neutral-800 hover:bg-stone-50 dark:hover:bg-neutral-800 text-stone-700 dark:text-neutral-200 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
          >
            <FolderIcon className="size-4 text-orange-600 dark:text-orange-400" aria-hidden="true" />
            <span>Saved Looks ({savedLooks.length})</span>
          </button>

          <Link
            to="/products"
            className="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-stone-800 dark:text-neutral-200 text-xs font-bold transition flex items-center gap-1.5"
          >
            <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
            <span>All Products</span>
          </Link>
        </div>
      </div>

      {/* Incompatible Item Notice Banner */}
      {removedItemNotice && (
        <div
          role="status"
          className="mb-6 p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-900/60 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200 shadow-xs"
        >
          <div className="flex items-center gap-2">
            <ExclamationTriangleIcon className="size-5 text-amber-600 shrink-0" aria-hidden="true" />
            <span>{removedItemNotice}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={() => dispatch(clearRemovedItemNotice())}
            className="p-1 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-700 dark:text-amber-300 transition cursor-pointer"
          >
            <XMarkIcon className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Main Two-Column Editorial Fitting Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Left Column on Desktop: 5-Slot Wardrobe Catalog */}
        <div className="hidden lg:block lg:col-span-6 space-y-6">
          <ProductPicker />
        </div>

        {/* Right Column (Sticky on Desktop, Primary on Mobile): Model Mirror + Switcher + Outfit Summary */}
        <div className="lg:col-span-6 space-y-5 lg:sticky lg:top-24">
          <TryOnCanvas
            onOpenSaveLook={() => {
              const el = document.getElementById("selected-look-summary");
              el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
              const btn = document.getElementById("trigger-save-look-btn");
              btn?.click();
            }}
          />
          <AvatarSelector />
          <div id="selected-look-summary">
            <SelectedLook />
          </div>
        </div>
      </div>

      {/* Mobile Floating Bottom Bar */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 p-4 bg-white/95 dark:bg-neutral-900/95 border-t border-stone-200 dark:border-neutral-800 backdrop-blur-md shadow-2xl flex items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-neutral-400">
            Current Outfit
          </div>
          <div className="text-xs font-black text-gray-900 dark:text-white">
            {equippedCount} {equippedCount === 1 ? "item" : "items"} equipped
          </div>
        </div>

        <button
          type="button"
          onClick={() => dispatch(setMobileDrawerOpen(true))}
          className="flex-1 max-w-xs py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 active:scale-98 text-white text-xs font-extrabold shadow-md shadow-orange-600/20 transition flex items-center justify-center gap-2 cursor-pointer"
        >
          <AdjustmentsHorizontalIcon className="size-4 stroke-2" aria-hidden="true" />
          <span>Browse Wardrobe</span>
        </button>
      </div>

      {/* Mobile Bottom Sheet Wardrobe Drawer */}
      <Transition show={mobileDrawerOpen} as={React.Fragment}>
        <Dialog
          as="div"
          className="relative z-50 lg:hidden"
          onClose={() => dispatch(setMobileDrawerOpen(false))}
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
            <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" />
          </TransitionChild>

          <div className="fixed inset-x-0 bottom-0 z-50 max-h-[85vh] flex flex-col">
            <TransitionChild
              as={React.Fragment}
              enter="ease-out duration-300"
              enterFrom="translate-y-full"
              enterTo="translate-y-0"
              leave="ease-in duration-200"
              leaveFrom="translate-y-0"
              leaveTo="translate-y-full"
            >
              <DialogPanel className="w-full bg-white dark:bg-neutral-900 rounded-t-3xl shadow-2xl border-t border-stone-200 dark:border-neutral-800 flex flex-col overflow-hidden max-h-[85vh]">
                <div className="p-3 text-center border-b border-stone-200/80 dark:border-neutral-800 relative">
                  <div className="w-12 h-1.5 rounded-full bg-stone-300 dark:bg-neutral-700 mx-auto mb-2" />
                  <DialogTitle className="text-sm font-extrabold text-gray-900 dark:text-white">
                    {useCustomPhoto
                      ? "Choose Items for Your Photo"
                      : `Choose Items for ${currentAvatar.charAt(0).toUpperCase() + currentAvatar.slice(1)} Model`}
                  </DialogTitle>
                  <button
                    type="button"
                    aria-label="Close wardrobe drawer"
                    onClick={() => dispatch(setMobileDrawerOpen(false))}
                    className="absolute right-3 top-3 p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-neutral-800 text-stone-500 transition cursor-pointer"
                  >
                    <XMarkIcon className="size-5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-2">
                  <ProductPicker />
                </div>

                <div className="p-3 border-t border-stone-200 dark:border-neutral-800 bg-stone-50 dark:bg-neutral-950">
                  <button
                    type="button"
                    onClick={() => dispatch(setMobileDrawerOpen(false))}
                    className="w-full py-2.5 rounded-xl bg-stone-900 hover:bg-black dark:bg-white dark:text-stone-900 text-white text-xs font-bold transition cursor-pointer"
                  >
                    Done &amp; Preview Look
                  </button>
                </div>
              </DialogPanel>
            </TransitionChild>
          </div>
        </Dialog>
      </Transition>

      <SavedLooksModal />
    </div>
  );
};

export default TrialRoom;
