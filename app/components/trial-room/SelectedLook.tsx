import React, { useState } from "react";
import { Link } from "react-router";
import { useAppDispatch, useAppSelector } from "~/redux/hooks/hook";
import {
  removeItem,
  clearLook,
  setSavedLooksModalOpen,
  saveCurrentLook,
} from "~/redux/features/trialRoomSlice";
import { addToCart, openCart } from "~/redux/features/cart/cartSlice";
import type { TryOnCategory, SavedLook } from "~/firebase";
import {
  ShoppingBagIcon,
  BookmarkIcon,
  TrashIcon,
  XMarkIcon,
  SparklesIcon,
  CheckBadgeIcon,
  FolderIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";

const CATEGORY_NAMES: Record<TryOnCategory, string> = {
  clothing: "Clothing",
  shoes: "Shoes",
  glasses: "Glasses",
  cap: "Cap / Hat",
};

export const SelectedLook: React.FC = () => {
  const dispatch = useAppDispatch();
  const { user, isAuthenticated } = useAppSelector((state) => state.auth);
  const { currentAvatar, selectedItems, savedLooks } = useAppSelector(
    (state) => state.trialRoom
  );

  const [lookNameInput, setLookNameInput] = useState("");
  const [isSavingLook, setIsSavingLook] = useState(false);
  const [showSaveInput, setShowSaveInput] = useState(false);

  const equippedList = (
    ["clothing", "shoes", "glasses", "cap"] as TryOnCategory[]
  )
    .map((category) => {
      const item = selectedItems[category];
      return item ? item : null;
    })
    .filter(Boolean);

  const totalAmount = equippedList.reduce((acc, curr) => acc + (curr?.price || 0), 0);
  const itemCount = equippedList.length;

  // Add all selected items to cart
  const handleAddAllToCart = () => {
    if (itemCount === 0) {
      toast.error("Your outfit is empty! Select at least one item first.");
      return;
    }

    equippedList.forEach((item) => {
      if (!item) return;
      dispatch(
        addToCart({
          id: `${item.product.id}-${item.selectedColor || "std"}-${item.selectedSize || "std"}`,
          name: item.product.name,
          price: item.product.price,
          image: item.image,
          quantity: 1,
          size: item.selectedSize,
          color: item.selectedColor,
          category: item.product.category,
          maxStock: item.product.stockCount,
        })
      );
    });

    toast.success(
      `🎉 Added ${itemCount} ${itemCount === 1 ? "item" : "items"} to your shopping bag!`
    );
    dispatch(openCart());
  };

  // Save current look
  const handleSaveLook = async () => {
    if (itemCount === 0) {
      toast.error("Add at least one item before saving your look.");
      return;
    }

    setIsSavingLook(true);
    const lookName =
      lookNameInput.trim() ||
      `${currentAvatar.charAt(0).toUpperCase() + currentAvatar.slice(1)} Outfit #${savedLooks.length + 1}`;

    const newLook: SavedLook = {
      id: `look-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name: lookName,
      avatarType: currentAvatar,
      items: selectedItems,
      totalPrice: totalAmount,
      createdAt: new Date().toISOString(),
      userId: user?.uid,
    };

    try {
      await dispatch(
        saveCurrentLook({
          name: lookName,
          userId: user?.uid,
          look: newLook,
        })
      ).unwrap();

      if (isAuthenticated) {
        toast.success(`Saved "${lookName}" to your account!`);
      } else {
        toast.info(
          `Look saved on this device! Sign in or register to sync your looks anywhere.`,
          { duration: 5000 }
        );
      }
      setShowSaveInput(false);
      setLookNameInput("");
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Could not save look.");
    } finally {
      setIsSavingLook(false);
    }
  };

  return (
    <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/90 dark:border-neutral-800 shadow-xs p-4 sm:p-5 flex flex-col justify-between">
      <div>
        {/* Header Title */}
        <div className="flex items-center justify-between pb-3 border-b border-stone-200/70 dark:border-neutral-800">
          <div>
            <h3 className="text-sm font-extrabold text-gray-900 dark:text-white flex items-center gap-2">
              <span>Your Custom Look</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400">
                {itemCount} of 4 Slots
              </span>
            </h3>
            <p className="text-[11px] text-stone-500 dark:text-neutral-400 mt-0.5">
              Combine items across all categories for a complete preview.
            </p>
          </div>

          <button
            type="button"
            onClick={() => dispatch(setSavedLooksModalOpen(true))}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-stone-200 dark:border-neutral-700 hover:bg-stone-50 dark:hover:bg-neutral-800 text-stone-700 dark:text-neutral-300 text-xs font-bold transition cursor-pointer"
            title="Browse Saved Looks"
          >
            <FolderIcon className="size-3.5 text-orange-600 dark:text-orange-400" />
            <span>Saved ({savedLooks.length})</span>
          </button>
        </div>

        {/* 4 Category Slots */}
        <div className="divide-y divide-stone-100 dark:divide-neutral-800/80 my-3">
          {(["clothing", "shoes", "glasses", "cap"] as TryOnCategory[]).map((category) => {
            const item = selectedItems[category];

            return (
              <div
                key={category}
                className="py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {/* Slot Image Thumbnail or Empty Silhouette */}
                  <div className="size-11 rounded-xl overflow-hidden bg-stone-100 dark:bg-neutral-800 border border-stone-200/70 dark:border-neutral-700/70 shrink-0 flex items-center justify-center">
                    {item ? (
                      <img
                        src={item.image}
                        alt={item.product.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-base opacity-40">
                        {category === "clothing"
                          ? "👕"
                          : category === "shoes"
                          ? "👟"
                          : category === "glasses"
                          ? "👓"
                          : "🧢"}
                      </span>
                    )}
                  </div>

                  {/* Slot Details */}
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400 dark:text-neutral-500">
                      {CATEGORY_NAMES[category]}
                    </div>
                    {item ? (
                      <div>
                        <div className="font-bold text-gray-900 dark:text-white truncate">
                          {item.product.name}
                        </div>
                        <div className="text-[11px] text-stone-500 dark:text-neutral-400 flex items-center gap-2 mt-0.5">
                          {item.selectedColor && (
                            <span>Color: {item.selectedColor}</span>
                          )}
                          {item.selectedSize && <span>Size: {item.selectedSize}</span>}
                          <span className="font-bold text-orange-600 dark:text-orange-400">
                            ৳{item.price.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="text-stone-400 dark:text-neutral-500 italic text-[11px]">
                        No item selected
                      </div>
                    )}
                  </div>
                </div>

                {/* Remove Action */}
                {item && (
                  <button
                    type="button"
                    onClick={() => dispatch(removeItem(category))}
                    title={`Remove ${item.product.name}`}
                    className="p-1 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                  >
                    <XMarkIcon className="size-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Outfit Total & Action Buttons */}
      <div className="pt-3 border-t border-stone-200/70 dark:border-neutral-800 space-y-3">
        {/* Total Price Display */}
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-stone-600 dark:text-neutral-400">
            Total Outfit Price:
          </span>
          <span className="text-base sm:text-lg font-extrabold text-gray-900 dark:text-white">
            ৳{totalAmount.toLocaleString()}
          </span>
        </div>

        {/* Save Look Expandable Form */}
        {showSaveInput ? (
          <div className="p-3 rounded-2xl bg-stone-50 dark:bg-neutral-800/60 border border-stone-200 dark:border-neutral-700 space-y-2 animate-in fade-in">
            <label className="block text-[11px] font-bold text-stone-700 dark:text-neutral-300">
              Name This Look:
            </label>
            <input
              type="text"
              value={lookNameInput}
              onChange={(e) => setLookNameInput(e.target.value)}
              placeholder="e.g. Dhaka Street Style"
              className="w-full px-3 py-1.5 rounded-xl border border-stone-300 dark:border-neutral-600 bg-white dark:bg-neutral-900 text-xs text-gray-900 dark:text-white outline-none focus:border-orange-500"
              autoFocus
            />
            <div className="flex items-center gap-2 justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowSaveInput(false)}
                className="px-3 py-1 rounded-lg text-xs font-semibold text-stone-600 dark:text-neutral-400 hover:bg-stone-200 dark:hover:bg-neutral-700 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveLook}
                disabled={isSavingLook}
                className="px-3.5 py-1 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-50"
              >
                {isSavingLook ? "Saving..." : "Save Look"}
              </button>
            </div>
          </div>
        ) : null}

        {/* Action Button Row */}
        <div className="flex flex-col sm:flex-row items-center gap-2">
          {/* Add All to Cart */}
          <button
            type="button"
            onClick={handleAddAllToCart}
            disabled={itemCount === 0}
            className="w-full sm:flex-1 py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 active:scale-98 text-white font-extrabold text-xs sm:text-sm shadow-md shadow-orange-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ShoppingBagIcon className="size-4.5 stroke-2" />
            <span>Add All to Cart ({itemCount})</span>
          </button>

          {/* Save Look Button */}
          <button
            id="trigger-save-look-btn"
            type="button"
            onClick={() => setShowSaveInput((prev) => !prev)}
            disabled={itemCount === 0}
            className="w-full sm:w-auto py-3 px-3.5 rounded-xl border border-stone-300 dark:border-neutral-700 hover:bg-stone-50 dark:hover:bg-neutral-800 text-stone-700 dark:text-neutral-200 font-bold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Save This Look"
          >
            <BookmarkIcon className="size-4" />
            <span>Save Look</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default SelectedLook;
