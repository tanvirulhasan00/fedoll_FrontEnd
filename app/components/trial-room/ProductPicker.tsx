import React, { useState, useMemo } from "react";
import { useAppDispatch, useAppSelector } from "~/redux/hooks/hook";
import {
  selectItem,
  removeItem,
  setActiveCategory,
  setSearchQuery,
  updateSelectedItemVariant,
  setViewPreset,
} from "~/redux/features/trialRoomSlice";
import { toast } from "sonner";
import {
  type ProductItem,
  type TryOnCategory,
  type TryOnAvatarGender,
  inferTryOnCategory,
  isProductCompatibleWithAvatar,
  getVariantImages,
  resolveEffectiveOverlay,
} from "~/firebase";
import {
  MagnifyingGlassIcon,
  CheckIcon,
  PlusIcon,
  SparklesIcon,
  XMarkIcon,
  FunnelIcon,
} from "@heroicons/react/24/outline";

interface CategoryTab {
  id: TryOnCategory;
  name: string;
  icon: string;
}

const CATEGORY_TABS: CategoryTab[] = [
  { id: "clothing", name: "Clothing", icon: "👕" },
  { id: "shoes", name: "Shoes", icon: "👟" },
  { id: "glasses", name: "Glasses", icon: "👓" },
  { id: "cap", name: "Caps", icon: "🧢" },
];

export const ProductPicker: React.FC = () => {
  const dispatch = useAppDispatch();
  const { items: allProducts } = useAppSelector((state) => state.products);
  const {
    currentAvatar,
    activeCategory,
    searchQuery,
    selectedItems,
  } = useAppSelector((state) => state.trialRoom);

  const [onlyWithOverlay, setOnlyWithOverlay] = useState(false);
  const [selectedVariants, setSelectedVariants] = useState<{
    [productId: string]: { color?: string; size?: string };
  }>({});

  // Count compatible items per category tab
  const categoryCounts = useMemo(() => {
    const counts: Record<TryOnCategory, number> = {
      clothing: 0,
      shoes: 0,
      glasses: 0,
      cap: 0,
    };
    allProducts.forEach((product) => {
      const cat = inferTryOnCategory(product);
      if (isProductCompatibleWithAvatar(product, currentAvatar as TryOnAvatarGender)) {
        counts[cat] = (counts[cat] || 0) + 1;
      }
    });
    return counts;
  }, [allProducts, currentAvatar]);

  // Filter products for active category and current avatar compatibility
  const filteredProducts = useMemo(() => {
    return allProducts.filter((product) => {
      // 1. Check category match
      const productCategory = inferTryOnCategory(product);
      if (productCategory !== activeCategory) {
        return false;
      }

      // 2. Check avatar compatibility
      const isCompatible = isProductCompatibleWithAvatar(
        product,
        currentAvatar as TryOnAvatarGender
      );
      if (!isCompatible) {
        return false;
      }

      // 3. Optional filter: only with 2D overlay
      if (
        onlyWithOverlay &&
        !product.tryOnOverlay &&
        !resolveEffectiveOverlay(
          { product, category: activeCategory },
          currentAvatar as TryOnAvatarGender
        ).overlayUrl
      ) {
        return false;
      }

      // 4. Text Search filter
      if (searchQuery.trim()) {
        const query = searchQuery.trim().toLowerCase();
        const matchesName = product.name.toLowerCase().includes(query);
        const matchesCat = (product.category || "").toLowerCase().includes(query);
        const matchesDesc = (product.description || "").toLowerCase().includes(query);
        if (!matchesName && !matchesCat && !matchesDesc) {
          return false;
        }
      }

      return true;
    });
  }, [allProducts, activeCategory, currentAvatar, onlyWithOverlay, searchQuery]);

  // Currently equipped product in the active category
  const equippedItem = selectedItems[activeCategory];

  const handleSelectProduct = (product: ProductItem) => {
    const variantState = selectedVariants[product.id];
    const color =
      variantState?.color ||
      (product.colors && product.colors.length > 0 ? product.colors[0].name : undefined);
    const size =
      variantState?.size ||
      (product.sizes && product.sizes.length > 0 ? product.sizes[0] : undefined);

    dispatch(
      selectItem({
        product,
        category: activeCategory,
        color,
        size,
      })
    );
    toast.success(`Equipped "${product.name}" onto model!`, { duration: 2500 });
  };

  const handleTabClick = (tabId: TryOnCategory) => {
    dispatch(setActiveCategory(tabId));
    if (tabId === "clothing") {
      dispatch(setViewPreset("torso"));
    } else if (tabId === "shoes") {
      dispatch(setViewPreset("shoes"));
    } else if (tabId === "glasses" || tabId === "cap") {
      dispatch(setViewPreset("head"));
    }
  };

  const handleColorChange = (
    productId: string,
    colorName: string,
    isCurrentlyEquipped: boolean
  ) => {
    setSelectedVariants((prev) => ({
      ...prev,
      [productId]: {
        ...prev[productId],
        color: colorName,
      },
    }));

    if (isCurrentlyEquipped) {
      dispatch(
        updateSelectedItemVariant({
          category: activeCategory,
          color: colorName,
        })
      );
    }
  };

  const handleSizeChange = (
    productId: string,
    sizeName: string,
    isCurrentlyEquipped: boolean
  ) => {
    setSelectedVariants((prev) => ({
      ...prev,
      [productId]: {
        ...prev[productId],
        size: sizeName,
      },
    }));

    if (isCurrentlyEquipped) {
      dispatch(
        updateSelectedItemVariant({
          category: activeCategory,
          size: sizeName,
        })
      );
    }
  };

  return (
    <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-stone-200/90 dark:border-neutral-800 shadow-xs flex flex-col overflow-hidden">
      {/* Category Tabs Header */}
      <div className="border-b border-stone-200/80 dark:border-neutral-800 bg-stone-50/70 dark:bg-neutral-900/60 p-2 sm:p-3">
        <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
          {CATEGORY_TABS.map((tab) => {
            const isActive = activeCategory === tab.id;
            const hasEquipped = Boolean(selectedItems[tab.id]);

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabClick(tab.id)}
                className={`relative flex flex-col items-center justify-center py-2.5 px-1 sm:px-3 rounded-2xl font-bold text-xs transition-all duration-200 cursor-pointer ${
                  isActive
                    ? "bg-white dark:bg-neutral-800 text-orange-600 dark:text-orange-400 shadow-sm border border-stone-200 dark:border-neutral-700"
                    : "text-stone-600 dark:text-neutral-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-neutral-800/60"
                }`}
              >
                <span className="text-lg leading-none mb-1">{tab.icon}</span>
                <span className="truncate w-full text-center">
                  {tab.name}{" "}
                  <span className="text-[10px] opacity-65 font-semibold">
                    ({categoryCounts[tab.id]})
                  </span>
                </span>

                {/* Equipped dot indicator */}
                {hasEquipped && (
                  <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-orange-600 ring-2 ring-white dark:ring-neutral-900" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="p-3 sm:p-4 border-b border-stone-200/60 dark:border-neutral-800/80 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        <div className="relative flex-1">
          <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-stone-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => dispatch(setSearchQuery(e.target.value))}
            placeholder={`Search ${activeCategory}...`}
            className="w-full pl-9 pr-8 py-2 rounded-xl bg-stone-100/80 dark:bg-neutral-800/80 border border-transparent focus:border-orange-500 focus:bg-white dark:focus:bg-neutral-900 text-xs text-gray-900 dark:text-white placeholder-stone-400 transition outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => dispatch(setSearchQuery(""))}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-stone-200 dark:hover:bg-neutral-700 text-stone-400 transition cursor-pointer"
            >
              <XMarkIcon className="size-3.5" />
            </button>
          )}
        </div>

        {/* Toggle only with 2D overlay */}
        <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-stone-600 dark:text-neutral-400 select-none">
          <input
            type="checkbox"
            checked={onlyWithOverlay}
            onChange={(e) => setOnlyWithOverlay(e.target.checked)}
            className="rounded border-stone-300 text-orange-600 focus:ring-orange-500 cursor-pointer size-4"
          />
          <span className="flex items-center gap-1">
            <SparklesIcon className="size-3.5 text-orange-600 dark:text-orange-400" />
            <span>2D Overlay Ready</span>
          </span>
        </label>
      </div>

      {/* Products Grid Area */}
      <div className="p-3 sm:p-4 flex-1 overflow-y-auto max-h-[600px] lg:max-h-[720px]">
        {filteredProducts.length === 0 ? (
          <div className="p-8 text-center flex flex-col items-center justify-center text-stone-500 dark:text-neutral-400">
            <div className="size-12 rounded-full bg-stone-100 dark:bg-neutral-800 flex items-center justify-center mb-3">
              <FunnelIcon className="size-6 text-stone-400" />
            </div>
            <p className="text-sm font-bold text-gray-900 dark:text-white">
              No products found
            </p>
            <p className="text-xs text-stone-500 dark:text-neutral-400 mt-1 max-w-xs leading-relaxed">
              No {activeCategory} items match your filter for the {currentAvatar} model.
            </p>
            {(searchQuery || onlyWithOverlay) && (
              <button
                type="button"
                onClick={() => {
                  dispatch(setSearchQuery(""));
                  setOnlyWithOverlay(false);
                }}
                className="mt-3 text-xs font-bold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
              >
                Clear all filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            {filteredProducts.map((product) => {
              const isEquipped = equippedItem?.product.id === product.id;
              const hasCustomOverlay = Boolean(
                product.tryOnOverlay && product.tryOnOverlay.trim()
              );
              const variantState = selectedVariants[product.id];

              const currentColor =
                (isEquipped ? equippedItem.selectedColor : variantState?.color) ||
                (product.colors && product.colors.length > 0 ? product.colors[0].name : "");

              const currentSize =
                (isEquipped ? equippedItem.selectedSize : variantState?.size) ||
                (product.sizes && product.sizes.length > 0 ? product.sizes[0] : "");

              const variantImages = getVariantImages(product, currentColor);
              const cardImage =
                variantImages.length > 0
                  ? variantImages[0]
                  : product.images && product.images.length > 0
                  ? product.images[0]
                  : "";

              return (
                <div
                  key={product.id}
                  className={`group relative rounded-2xl border transition-all duration-200 p-3 flex flex-col justify-between ${
                    isEquipped
                      ? "bg-orange-50/50 dark:bg-orange-950/20 border-orange-500 dark:border-orange-500/80 shadow-md ring-2 ring-orange-500/20"
                      : "bg-white dark:bg-neutral-900 border-stone-200/90 dark:border-neutral-800 hover:border-stone-300 dark:hover:border-neutral-700 hover:shadow-sm"
                  }`}
                >
                  <div>
                    {/* Thumbnail & Badges (Click photo directly to Try / Toggle on model) */}
                    <button
                      type="button"
                      onClick={() =>
                        isEquipped ? dispatch(removeItem(activeCategory)) : handleSelectProduct(product)
                      }
                      className="relative aspect-[4/5] w-full rounded-xl overflow-hidden bg-[#F7F6F3] dark:bg-neutral-800 mb-2.5 cursor-pointer block text-left"
                      title={isEquipped ? `Remove ${product.name}` : `Try ${product.name} on model`}
                    >
                      <img
                        src={cardImage}
                        alt={product.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        loading="lazy"
                      />

                      {/* 2D Overlay Ready Badge */}
                      {hasCustomOverlay ? (
                        <div className="absolute top-2 left-2 bg-black/75 backdrop-blur-xs text-white text-[9px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 border border-white/20">
                          <SparklesIcon className="size-2.5 text-orange-400" />
                          <span>2D Studio Fit</span>
                        </div>
                      ) : (
                        <div className="absolute top-2 left-2 bg-black/65 backdrop-blur-xs text-orange-300 text-[9px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 border border-white/10">
                          <SparklesIcon className="size-2.5 text-orange-400" />
                          <span>Auto Dress Extract</span>
                        </div>
                      )}

                      {/* Wearing Status Badge */}
                      {isEquipped && (
                        <div className="absolute top-2 right-2 bg-orange-600 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full flex items-center gap-1 shadow-md">
                          <CheckIcon className="size-3 stroke-3" />
                          <span>Wearing</span>
                        </div>
                      )}
                    </button>

                    {/* Product Name & Price */}
                    <h4 className="text-xs font-bold text-gray-900 dark:text-white line-clamp-1 leading-snug">
                      {product.name}
                    </h4>

                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs font-extrabold text-orange-600 dark:text-orange-400">
                        ৳{product.price.toLocaleString()}
                      </span>
                      {product.originalPrice && product.originalPrice > product.price && (
                        <span className="text-[10px] text-stone-400 line-through">
                          ৳{product.originalPrice.toLocaleString()}
                        </span>
                      )}
                    </div>

                    {/* Color Swatches */}
                    {product.colors && product.colors.length > 1 && (
                      <div className="flex items-center gap-1.5 mt-2.5">
                        <span className="text-[10px] text-stone-500 dark:text-neutral-400 font-semibold">
                          Color:
                        </span>
                        <div className="flex items-center gap-1 flex-wrap">
                          {product.colors.map((color) => {
                            const isSelected =
                              currentColor.toLowerCase() === color.name.toLowerCase();
                            return (
                              <button
                                key={color.name}
                                type="button"
                                onClick={() =>
                                  handleColorChange(product.id, color.name, isEquipped)
                                }
                                title={color.name}
                                className={`size-4.5 rounded-full border transition-all cursor-pointer ${
                                  isSelected
                                    ? "ring-2 ring-offset-1 ring-orange-600 dark:ring-offset-neutral-900 scale-110"
                                    : "border-black/10 dark:border-white/10 opacity-70 hover:opacity-100"
                                }`}
                                style={{ backgroundColor: color.hex }}
                              />
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Size Selector */}
                    {product.sizes && product.sizes.length > 0 && (
                      <div className="flex items-center gap-1.5 mt-2">
                        <span className="text-[10px] text-stone-500 dark:text-neutral-400 font-semibold">
                          Size:
                        </span>
                        <div className="flex items-center gap-1 flex-wrap">
                          {product.sizes.slice(0, 4).map((size) => {
                            const isSelected = currentSize === size;
                            return (
                              <button
                                key={size}
                                type="button"
                                onClick={() =>
                                  handleSizeChange(product.id, size, isEquipped)
                                }
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition cursor-pointer ${
                                  isSelected
                                    ? "bg-stone-900 dark:bg-white text-white dark:text-stone-900"
                                    : "bg-stone-100 dark:bg-neutral-800 text-stone-600 dark:text-neutral-300 hover:bg-stone-200"
                                }`}
                              >
                                {size}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Equip / Remove Button */}
                  <div className="mt-3 pt-2.5 border-t border-stone-100 dark:border-neutral-800/80">
                    {isEquipped ? (
                      <button
                        type="button"
                        onClick={() => dispatch(removeItem(activeCategory))}
                        className="w-full py-1.5 px-3 rounded-xl border border-rose-200 dark:border-rose-900/60 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <XMarkIcon className="size-3.5" />
                        <span>Remove Item</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSelectProduct(product)}
                        className="w-full py-1.5 px-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold shadow-xs transition flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <PlusIcon className="size-3.5 stroke-2" />
                        <span>{equippedItem ? "Replace on Model" : "Try on Model"}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default ProductPicker;
