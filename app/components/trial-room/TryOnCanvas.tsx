import React, { useRef, useState, useEffect, useMemo } from "react";
import { useAppDispatch, useAppSelector } from "~/redux/hooks/hook";
import {
  zoomIn,
  zoomOut,
  resetZoom,
  toggleFullscreen,
  clearLook,
  removeItem,
  selectItem,
  setItemOverlay,
  setActiveCategory,
  setViewPreset,
  toggleHotspots,
  type CameraViewPreset,
} from "~/redux/features/trialRoomSlice";
import {
  removeBackgroundFromImageElement,
  createMannequinFittedOverlay,
} from "~/services/aiOverlayService";
import {
  getTryOnLayerZIndex,
  inferTryOnCategory,
  isProductCompatibleWithAvatar,
  getVariantImages,
  resolveEffectiveOverlay,
  type TryOnCategory,
  type TryOnAvatarGender,
  type ProductItem,
} from "~/firebase";
import {
  MagnifyingGlassPlusIcon,
  MagnifyingGlassMinusIcon,
  ArrowsPointingOutIcon,
  ArrowsPointingInIcon,
  ArrowPathIcon,
  XMarkIcon,
  SparklesIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ViewfinderCircleIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";

interface HotspotConfig {
  id: string;
  category: TryOnCategory;
  name: string;
  topPercent: number;
  leftPercent: number;
  targetXPercent: number;
  targetYPercent: number;
  icon: string;
  cameraPreset: CameraViewPreset;
}

const MODEL_HOTSPOTS: HotspotConfig[] = [
  {
    id: "head",
    category: "cap",
    name: "Headwear & Glasses",
    topPercent: 10,
    leftPercent: 82,
    targetXPercent: 50,
    targetYPercent: 10,
    icon: "🧢",
    cameraPreset: "head",
  },
  {
    id: "torso",
    category: "clothing",
    name: "Tops & Hoodies",
    topPercent: 32,
    leftPercent: 84,
    targetXPercent: 50,
    targetYPercent: 32,
    icon: "👕",
    cameraPreset: "torso",
  },
  {
    id: "feet",
    category: "shoes",
    name: "Footwear & Shoes",
    topPercent: 86,
    leftPercent: 82,
    targetXPercent: 50,
    targetYPercent: 88,
    icon: "👟",
    cameraPreset: "shoes",
  },
];

export const TryOnCanvas: React.FC = () => {
  const dispatch = useAppDispatch();
  const { items: allProducts } = useAppSelector((state) => state.products);
  const {
    currentAvatar,
    activeCategory,
    selectedItems,
    zoomLevel,
    viewPreset,
    hotspotsVisible,
    isFullscreen,
  } = useAppSelector((state) => state.trialRoom);

  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const railScrollRef = useRef<HTMLDivElement | null>(null);

  const [imgErrorMap, setImgErrorMap] = useState<{ [key: string]: boolean }>({});
  const [snapTriggered, setSnapTriggered] = useState(false);
  const [generatingCutoutCat, setGeneratingCutoutCat] = useState<TryOnCategory | null>(null);
  const [autoFittingMap, setAutoFittingMap] = useState<{ [key in TryOnCategory]?: boolean }>({});

  // Reset img errors when avatar or items change
  useEffect(() => {
    setImgErrorMap({});
  }, [currentAvatar, selectedItems]);

  // AI Background Removal & 400x800 Mannequin Fitting
  const handleGenerateAiCutout = async (cat: TryOnCategory) => {
    const item = selectedItems[cat];
    if (!item) return;

    setGeneratingCutoutCat(cat);
    toast.info(`Draping "${item.product.name}" onto ${currentAvatar} model with AI...`);

    try {
      const res = await fetch("/api/ai/create-overlay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageUrl: item.image,
          productName: item.product.name,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "Failed to process image with AI");
      }

      if (data.dataUrl) {
        const img = new Image();
        img.onload = () => {
          try {
            // 1. Remove background and auto-crop tight to garment
            const cutout = removeBackgroundFromImageElement(img, {
              tolerance: 32,
              feather: 8,
              autoCrop: true,
            });

            // 2. Composite onto standardized 400x800 mannequin coordinates
            const croppedImg = new Image();
            croppedImg.onload = () => {
              const fitted = createMannequinFittedOverlay(croppedImg, {
                category: cat,
                scale: item.product.tryOnScale || data.analysis?.recommendedScale || 1.0,
                avatarGender: currentAvatar as TryOnAvatarGender,
              });

              dispatch(setItemOverlay({ category: cat, overlayUrl: fitted.dataUrl }));
              setGeneratingCutoutCat(null);
              toast.success(`✨ Fitted "${item.product.name}" perfectly on ${currentAvatar} model!`);
            };
            croppedImg.onerror = () => {
              dispatch(setItemOverlay({ category: cat, overlayUrl: cutout.croppedDataUrl }));
              setGeneratingCutoutCat(null);
            };
            croppedImg.src = cutout.croppedDataUrl;
          } catch (err: unknown) {
            const error = err as Error;
            setGeneratingCutoutCat(null);
            toast.error(error.message || "Failed to remove background.");
          }
        };
        img.onerror = () => {
          setGeneratingCutoutCat(null);
          toast.error("Could not load image buffer.");
        };
        img.src = data.dataUrl;
      }
    } catch (err: unknown) {
      const error = err as Error;
      setGeneratingCutoutCat(null);
      toast.error(error.message || "Failed to generate AI cutout.");
    }
  };

  // Automatic Background Removal & Fitting for un-configured catalog items
  useEffect(() => {
    const cats: TryOnCategory[] = ["clothing", "shoes", "cap", "glasses"];
    for (const cat of cats) {
      const item = selectedItems[cat];
      if (item && !item.customOverlayUrl && !item.product.tryOnOverlay && !autoFittingMap[cat]) {
        // Start auto-fitting so customer doesn't see a raw square photo
        setAutoFittingMap((prev) => ({ ...prev, [cat]: true }));

        // Attempt client-side canvas background removal
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          try {
            const cutout = removeBackgroundFromImageElement(img, {
              tolerance: 30,
              feather: 8,
              autoCrop: true,
            });

            const croppedImg = new Image();
            croppedImg.onload = () => {
              const fitted = createMannequinFittedOverlay(croppedImg, {
                category: cat,
                scale: item.product.tryOnScale || 1.0,
                avatarGender: currentAvatar as TryOnAvatarGender,
              });
              dispatch(setItemOverlay({ category: cat, overlayUrl: fitted.dataUrl }));
            };
            croppedImg.src = cutout.croppedDataUrl;
          } catch (e) {
            console.warn("Client auto-cutout fallback:", e);
          }
        };
        img.onerror = () => {
          // If cross-origin prevents client canvas, silently trigger server proxy
          fetch("/api/ai/create-overlay", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              imageUrl: item.image,
              productName: item.product.name,
            }),
          })
            .then((r) => r.json())
            .then((d) => {
              if (d.dataUrl) {
                const pImg = new Image();
                pImg.onload = () => {
                  const cutout = removeBackgroundFromImageElement(pImg, {
                    tolerance: 30,
                    feather: 8,
                    autoCrop: true,
                  });
                  const crImg = new Image();
                  crImg.onload = () => {
                    const fitted = createMannequinFittedOverlay(crImg, {
                      category: cat,
                      scale: item.product.tryOnScale || 1.0,
                      avatarGender: currentAvatar as TryOnAvatarGender,
                    });
                    dispatch(setItemOverlay({ category: cat, overlayUrl: fitted.dataUrl }));
                  };
                  crImg.src = cutout.croppedDataUrl;
                };
                pImg.src = d.dataUrl;
              }
            })
            .catch(() => {});
        };
        img.src = item.image;
      }
    }
  }, [selectedItems, currentAvatar, dispatch, autoFittingMap]);

  // Trigger brief snap micro-animation when items change
  useEffect(() => {
    setSnapTriggered(true);
    const timer = setTimeout(() => setSnapTriggered(false), 450);
    return () => clearTimeout(timer);
  }, [selectedItems]);

  // Avatar base model path (realistic fashion model silhouette in tailored denim and studio sneakers)
  const avatarSrc = `/trial-room/avatars/${currentAvatar}.svg?v=20261124`;

  // Equipped items by category
  const clothingItem = selectedItems.clothing;
  const shoesItem = selectedItems.shoes;
  const capItem = selectedItems.cap;
  const glassesItem = selectedItems.glasses;

  // Real-fit overlay resolution with smart garment drape fallbacks
  const resolvedClothing = useMemo(
    () => resolveEffectiveOverlay(clothingItem, currentAvatar as TryOnAvatarGender),
    [clothingItem, currentAvatar]
  );
  const resolvedShoes = useMemo(
    () => resolveEffectiveOverlay(shoesItem, currentAvatar as TryOnAvatarGender),
    [shoesItem, currentAvatar]
  );
  const resolvedCap = useMemo(
    () => resolveEffectiveOverlay(capItem, currentAvatar as TryOnAvatarGender),
    [capItem, currentAvatar]
  );
  const resolvedGlasses = useMemo(
    () => resolveEffectiveOverlay(glassesItem, currentAvatar as TryOnAvatarGender),
    [glassesItem, currentAvatar]
  );

  // Active outfit count
  const equippedCount = [clothingItem, shoesItem, capItem, glassesItem].filter(Boolean).length;

  const handleImageError = (key: string) => {
    setImgErrorMap((prev) => ({ ...prev, [key]: true }));
  };

  // Products available for quick styling rail (filtered for active category & current avatar)
  const quickRailProducts = useMemo(() => {
    return allProducts.filter((product) => {
      return (
        inferTryOnCategory(product) === activeCategory &&
        isProductCompatibleWithAvatar(product, currentAvatar as TryOnAvatarGender)
      );
    });
  }, [allProducts, activeCategory, currentAvatar]);

  // Scroll rail left/right
  const handleScrollRail = (direction: "left" | "right") => {
    if (!railScrollRef.current) return;
    const distance = direction === "left" ? -240 : 240;
    railScrollRef.current.scrollBy({ left: distance, behavior: "smooth" });
  };

  // Instant snap product from studio rail
  const handleSnapProduct = (product: ProductItem) => {
    const defaultColor =
      product.colors && product.colors.length > 0 ? product.colors[0].name : undefined;
    const defaultSize =
      product.sizes && product.sizes.length > 0 ? product.sizes[0] : undefined;

    dispatch(
      selectItem({
        product,
        category: activeCategory,
        color: defaultColor,
        size: defaultSize,
      })
    );
    toast.success(`Dressed model in "${product.name}"!`, { duration: 2500 });
  };

  // Handle Hotspot Tap: Switch category and focus camera smoothly without blocking model
  const handleHotspotClick = (hotspot: HotspotConfig) => {
    dispatch(setActiveCategory(hotspot.category));
    dispatch(setViewPreset(hotspot.cameraPreset));
  };

  // Compute camera view transform styles
  const getStageTransform = () => {
    switch (viewPreset) {
      case "head":
        return {
          transform: `scale(${Math.max(zoomLevel, 1.55)}) translateY(18%)`,
          transformOrigin: "50% 12%",
        };
      case "torso":
        return {
          transform: `scale(${Math.max(zoomLevel, 1.3)}) translateY(2%)`,
          transformOrigin: "50% 36%",
        };
      case "shoes":
        return {
          transform: `scale(${Math.max(zoomLevel, 1.45)}) translateY(-20%)`,
          transformOrigin: "50% 86%",
        };
      case "full":
      default:
        return {
          transform: `scale(${zoomLevel})`,
          transformOrigin: "center center",
        };
    }
  };

  return (
    <div
      ref={canvasContainerRef}
      className={`relative flex flex-col items-center justify-between bg-gradient-to-b from-stone-900 via-stone-950 to-black text-white rounded-3xl border border-stone-800 shadow-2xl transition-all duration-300 overflow-hidden ${
        isFullscreen
          ? "fixed inset-0 z-50 rounded-none w-screen h-screen p-4 sm:p-8 bg-black/95 backdrop-blur-md"
          : "w-full min-h-[580px] sm:min-h-[660px] p-3 sm:p-5"
      }`}
    >
      {/* Studio Lighting & Dramatic Radial Backdrop */}
      <div className="absolute inset-0 opacity-25 bg-[radial-gradient(#ea580c_1px,transparent_1px)] [background-size:28px_28px] pointer-events-none" />
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[340px] sm:w-[480px] h-[320px] bg-gradient-to-b from-orange-500/15 via-amber-500/5 to-transparent blur-3xl pointer-events-none" />

      {/* Top Controls Toolbar */}
      <div className="relative z-20 w-full flex items-center justify-between gap-2">
        {/* Model & Count Pill */}
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-stone-900/90 border border-stone-800 text-xs font-bold text-white shadow-xs backdrop-blur-md">
            <span className="size-2 rounded-full bg-orange-500 animate-pulse" />
            <span className="capitalize">{currentAvatar} Model</span>
          </div>

          {equippedCount > 0 && (
            <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full bg-orange-950/60 text-orange-400 border border-orange-800/50 text-[11px] font-bold">
              {equippedCount} of 4 equipped
            </span>
          )}
        </div>

        {/* Action Controls: Hotspots Toggle & Camera Presets & Zoom & Fullscreen */}
        <div className="flex items-center gap-1 sm:gap-1.5 bg-stone-900/90 p-1 rounded-2xl border border-stone-800 shadow-xs backdrop-blur-md">
          {/* Hotspots Toggle */}
          <button
            type="button"
            onClick={() => dispatch(toggleHotspots())}
            title={hotspotsVisible ? "Hide Model Touchpoints" : "Show Model Touchpoints"}
            aria-label="Toggle Model Hotspots"
            className={`p-1.5 rounded-xl transition cursor-pointer flex items-center gap-1 text-xs font-bold ${
              hotspotsVisible
                ? "bg-orange-600 text-white shadow-xs"
                : "text-stone-400 hover:text-white hover:bg-stone-800"
            }`}
          >
            <ViewfinderCircleIcon className="size-4 stroke-2" />
            <span className="hidden md:inline text-[11px]">Pins</span>
          </button>

          <div className="h-4 w-px bg-stone-800 mx-0.5" />

          {/* Camera View Preset Pills */}
          <div className="hidden sm:flex items-center gap-0.5 bg-stone-950/80 p-0.5 rounded-xl border border-stone-800/80">
            {(
              [
                { id: "full", label: "Full" },
                { id: "torso", label: "Torso" },
                { id: "head", label: "Head" },
                { id: "shoes", label: "Feet" },
              ] as { id: CameraViewPreset; label: string }[]
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => dispatch(setViewPreset(preset.id))}
                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                  viewPreset === preset.id
                    ? "bg-stone-800 text-orange-400 shadow-xs"
                    : "text-stone-400 hover:text-stone-200"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="h-4 w-px bg-stone-800 mx-0.5" />

          {/* Zoom Out */}
          <button
            type="button"
            onClick={() => dispatch(zoomOut())}
            disabled={zoomLevel <= 0.85}
            title="Zoom Out"
            aria-label="Zoom Out Preview"
            className="p-1.5 rounded-xl text-stone-300 hover:bg-stone-800 hover:text-orange-400 disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
          >
            <MagnifyingGlassMinusIcon className="size-4" />
          </button>

          {/* Reset Zoom */}
          <button
            type="button"
            onClick={() => {
              dispatch(resetZoom());
              dispatch(setViewPreset("full"));
            }}
            title="Reset Zoom to 100%"
            aria-label="Reset Zoom"
            className="px-1.5 py-0.5 text-[11px] font-mono font-bold text-stone-300 hover:text-orange-400 hover:bg-stone-800 rounded-lg transition cursor-pointer"
          >
            {Math.round(zoomLevel * 100)}%
          </button>

          {/* Zoom In */}
          <button
            type="button"
            onClick={() => dispatch(zoomIn())}
            disabled={zoomLevel >= 1.85}
            title="Zoom In"
            aria-label="Zoom In Preview"
            className="p-1.5 rounded-xl text-stone-300 hover:bg-stone-800 hover:text-orange-400 disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
          >
            <MagnifyingGlassPlusIcon className="size-4" />
          </button>

          <div className="h-4 w-px bg-stone-800 mx-0.5" />

          {/* Reset Look */}
          <button
            type="button"
            onClick={() => dispatch(clearLook())}
            disabled={equippedCount === 0}
            title="Reset Outfit Look"
            aria-label="Reset Outfit"
            className="p-1.5 rounded-xl text-stone-300 hover:bg-rose-950/60 hover:text-rose-400 disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
          >
            <ArrowPathIcon className="size-4" />
          </button>

          {/* Toggle Fullscreen */}
          <button
            type="button"
            onClick={() => dispatch(toggleFullscreen())}
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen View"}
            aria-label={isFullscreen ? "Exit Fullscreen" : "Fullscreen View"}
            className="p-1.5 rounded-xl text-stone-300 hover:bg-stone-800 hover:text-orange-400 transition cursor-pointer"
          >
            {isFullscreen ? (
              <ArrowsPointingInIcon className="size-4" />
            ) : (
              <ArrowsPointingOutIcon className="size-4" />
            )}
          </button>
        </div>
      </div>

      {/* Main Mannequin Stage */}
      <div className="relative flex-1 w-full flex items-center justify-center overflow-hidden py-3">
        {/* Studio Pedestal Floor Ring & Shadow */}
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 w-48 sm:w-64 h-10 rounded-[100%] bg-gradient-to-t from-stone-500/20 via-orange-500/10 to-transparent blur-md pointer-events-none" />
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-36 sm:w-48 h-4 rounded-[100%] bg-black/60 blur-xs pointer-events-none" />

        <div
          className={`relative transition-all duration-300 ease-out flex items-center justify-center select-none ${
            snapTriggered ? "scale-102 filter brightness-110" : ""
          }`}
          style={getStageTransform()}
        >
          {/* Aspect-Locked Avatar & Overlays Stage (400 x 800 proportion) */}
          <div className="relative w-[280px] sm:w-[320px] md:w-[340px] aspect-[1/2] max-h-[64vh]">
            {/* LAYER 1: Base Human Fashion Model (Z-Index: 10) */}
            <img
              src={avatarSrc}
              alt={`${currentAvatar} fashion model`}
              className="absolute inset-0 w-full h-full object-contain pointer-events-none drop-shadow-2xl z-10 transition-opacity duration-300"
              loading="eager"
            />

            {/* LAYER 2: Clothing / Dress Layer (Z-Index: 20 or custom tryOnZIndex) */}
            {clothingItem && !imgErrorMap["clothing"] && (() => {
              const clothingOverlay =
                clothingItem.customOverlayUrl ||
                clothingItem.product.tryOnOverlay ||
                resolvedClothing.overlayUrl;
              const isFullCanvas = Boolean(
                clothingOverlay &&
                  (clothingOverlay.startsWith("/trial-room/overlays/") ||
                    clothingOverlay.startsWith("data:image/png"))
              );

              return (
                <div
                  className="absolute pointer-events-none transition-all duration-300 animate-in fade-in zoom-in-95 flex items-center justify-center"
                  style={{
                    zIndex: getTryOnLayerZIndex("clothing", clothingItem.product.tryOnZIndex),
                    ...(isFullCanvas
                      ? { inset: 0, width: "100%", height: "100%" }
                      : {
                          top: "17%",
                          left: "50%",
                          transform: `translateX(-50%) ${
                            clothingItem.product.tryOnScale
                              ? `scale(${clothingItem.product.tryOnScale})`
                              : ""
                          }`,
                          width: "74%",
                          height: "37%",
                        }),
                  }}
                >
                  <img
                    src={clothingOverlay || clothingItem.image}
                    alt={clothingItem.product.name}
                    onError={() => handleImageError("clothing")}
                    className={`w-full h-full object-contain ${
                      isFullCanvas ? "" : "object-top"
                    } pointer-events-none transition-all duration-300 ${
                      !clothingOverlay
                        ? "rounded-2xl opacity-90 filter drop-shadow-xl"
                        : "filter drop-shadow-md"
                    }`}
                  />
                </div>
              );
            })()}

            {/* LAYER 3: Shoes Layer (Z-Index: 30 or custom tryOnZIndex) */}
            {shoesItem && !imgErrorMap["shoes"] && (() => {
              const shoesOverlay =
                shoesItem.customOverlayUrl ||
                shoesItem.product.tryOnOverlay ||
                resolvedShoes.overlayUrl;
              const isFullCanvas = Boolean(
                shoesOverlay &&
                  (shoesOverlay.startsWith("/trial-room/overlays/") ||
                    shoesOverlay.startsWith("data:image/png"))
              );

              return (
                <div
                  className="absolute pointer-events-none transition-all duration-300 animate-in fade-in zoom-in-95 flex items-center justify-center"
                  style={{
                    zIndex: getTryOnLayerZIndex("shoes", shoesItem.product.tryOnZIndex),
                    ...(isFullCanvas
                      ? { inset: 0, width: "100%", height: "100%" }
                      : {
                          top: "87%",
                          left: "50%",
                          transform: `translateX(-50%) ${
                            shoesItem.product.tryOnScale
                              ? `scale(${shoesItem.product.tryOnScale})`
                              : ""
                          }`,
                          width: "38%",
                          height: "12%",
                        }),
                  }}
                >
                  <img
                    src={shoesOverlay || shoesItem.image}
                    alt={shoesItem.product.name}
                    onError={() => handleImageError("shoes")}
                    className="w-full h-full object-contain pointer-events-none transition-all duration-300 filter drop-shadow-md"
                  />
                </div>
              );
            })()}

            {/* LAYER 4: Cap / Hat Layer (Z-Index: 40 or custom tryOnZIndex) */}
            {capItem && !imgErrorMap["cap"] && (() => {
              const capOverlay =
                capItem.customOverlayUrl ||
                capItem.product.tryOnOverlay ||
                resolvedCap.overlayUrl;
              const isFullCanvas = Boolean(
                capOverlay &&
                  (capOverlay.startsWith("/trial-room/overlays/") ||
                    capOverlay.startsWith("data:image/png"))
              );

              return (
                <div
                  className="absolute pointer-events-none transition-all duration-300 animate-in fade-in zoom-in-95 flex items-center justify-center"
                  style={{
                    zIndex: getTryOnLayerZIndex("cap", capItem.product.tryOnZIndex),
                    ...(isFullCanvas
                      ? { inset: 0, width: "100%", height: "100%" }
                      : {
                          top: "3.5%",
                          left: "50%",
                          transform: `translateX(-50%) ${
                            capItem.product.tryOnScale
                              ? `scale(${capItem.product.tryOnScale})`
                              : ""
                          }`,
                          width: "32%",
                          height: "14%",
                        }),
                  }}
                >
                  <img
                    src={capOverlay || capItem.image}
                    alt={capItem.product.name}
                    onError={() => handleImageError("cap")}
                    className="w-full h-full object-contain pointer-events-none transition-all duration-300 filter drop-shadow-md"
                  />
                </div>
              );
            })()}

            {/* LAYER 5: Glasses Layer (Z-Index: 50 or custom tryOnZIndex) */}
            {glassesItem && !imgErrorMap["glasses"] && (() => {
              const glassesOverlay =
                glassesItem.customOverlayUrl ||
                glassesItem.product.tryOnOverlay ||
                resolvedGlasses.overlayUrl;
              const isFullCanvas = Boolean(
                glassesOverlay &&
                  (glassesOverlay.startsWith("/trial-room/overlays/") ||
                    glassesOverlay.startsWith("data:image/png"))
              );

              return (
                <div
                  className="absolute pointer-events-none transition-all duration-300 animate-in fade-in zoom-in-95 flex items-center justify-center"
                  style={{
                    zIndex: getTryOnLayerZIndex("glasses", glassesItem.product.tryOnZIndex),
                    ...(isFullCanvas
                      ? { inset: 0, width: "100%", height: "100%" }
                      : {
                          top: "10.5%",
                          left: "50%",
                          transform: `translateX(-50%) ${
                            glassesItem.product.tryOnScale
                              ? `scale(${glassesItem.product.tryOnScale})`
                              : ""
                          }`,
                          width: "25%",
                          height: "6%",
                        }),
                  }}
                >
                  <img
                    src={glassesOverlay || glassesItem.image}
                    alt={glassesItem.product.name}
                    onError={() => handleImageError("glasses")}
                    className="w-full h-full object-contain pointer-events-none transition-all duration-300 filter drop-shadow-md"
                  />
                </div>
              );
            })()}

            {/* INTERACTIVE MODEL TOUCHPOINTS (Subtly Positioned on the Side - Never Blocking Clothes) */}
            {hotspotsVisible && (
              <div className="absolute inset-0 z-60 pointer-events-auto">
                {MODEL_HOTSPOTS.map((hotspot) => {
                  const equippedForCat =
                    hotspot.id === "head"
                      ? capItem || glassesItem
                      : selectedItems[hotspot.category];

                  const isCatActive =
                    activeCategory === hotspot.category ||
                    (hotspot.id === "head" && activeCategory === "glasses");

                  return (
                    <div
                      key={hotspot.id}
                      className="absolute -translate-x-1/2 -translate-y-1/2"
                      style={{
                        top: `${hotspot.topPercent}%`,
                        left: `${hotspot.leftPercent}%`,
                      }}
                    >
                      {/* Subtle Touchpoint Button */}
                      <button
                        type="button"
                        onClick={() => handleHotspotClick(hotspot)}
                        className={`relative flex items-center justify-center size-6 sm:size-7 rounded-full border transition-all duration-200 cursor-pointer shadow-lg backdrop-blur-md ${
                          isCatActive
                            ? "bg-orange-600 border-white text-white scale-110 ring-4 ring-orange-500/40"
                            : equippedForCat
                            ? "bg-stone-900/90 border-orange-500/80 text-orange-400 hover:scale-105"
                            : "bg-black/75 border-white/40 text-white hover:border-orange-400 hover:bg-orange-600"
                        }`}
                        title={`Style ${hotspot.name}`}
                      >
                        <span className="text-[11px] leading-none">{hotspot.icon}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* FLOATING STUDIO QUICK-RAIL (The direct garment switcher) */}
      <div className="relative z-20 w-full mt-2 pt-2 border-t border-stone-800/80">
        <div className="flex items-center justify-between mb-1.5 px-1">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-orange-400 flex items-center gap-1">
              <SparklesIcon className="size-3" />
              <span>Studio Rail:</span>
            </span>
            <span className="text-[11px] font-bold text-white capitalize">
              {activeCategory} ({quickRailProducts.length})
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleScrollRail("left")}
              className="p-1 rounded-lg bg-stone-900 hover:bg-stone-800 text-stone-300 border border-stone-800 transition cursor-pointer"
              title="Scroll left"
            >
              <ChevronLeftIcon className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleScrollRail("right")}
              className="p-1 rounded-lg bg-stone-900 hover:bg-stone-800 text-stone-300 border border-stone-800 transition cursor-pointer"
              title="Scroll right"
            >
              <ChevronRightIcon className="size-3.5" />
            </button>
          </div>
        </div>

        {/* Horizontal Scrollable Product Track */}
        <div
          ref={railScrollRef}
          className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar scroll-smooth"
        >
          {quickRailProducts.length === 0 ? (
            <div className="py-2 text-center w-full text-stone-400 text-xs italic">
              No items available in this category for {currentAvatar} model.
            </div>
          ) : (
            quickRailProducts.map((product) => {
              const isEquipped = selectedItems[activeCategory]?.product.id === product.id;
              const defaultColor =
                product.colors && product.colors.length > 0 ? product.colors[0].name : "";
              const variantImages = getVariantImages(product, defaultColor);
              const thumbImage =
                variantImages.length > 0
                  ? variantImages[0]
                  : product.images && product.images.length > 0
                  ? product.images[0]
                  : "";

              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => handleSnapProduct(product)}
                  className={`group relative shrink-0 w-24 sm:w-28 p-1.5 rounded-2xl border transition-all duration-200 cursor-pointer flex flex-col text-left ${
                    isEquipped
                      ? "bg-orange-950/80 border-orange-500 shadow-md ring-2 ring-orange-500/30 scale-102"
                      : "bg-stone-900/80 border-stone-800 hover:border-stone-700 hover:bg-stone-900"
                  }`}
                  title={`Snap ${product.name} onto model`}
                >
                  <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-stone-950 mb-1">
                    <img
                      src={thumbImage}
                      alt={product.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />

                    {/* Wearing checkmark */}
                    {isEquipped && (
                      <div className="absolute top-1 right-1 bg-orange-600 text-white rounded-full p-0.5 shadow-sm">
                        <CheckIcon className="size-2.5 stroke-3" />
                      </div>
                    )}
                  </div>

                  <p className="text-[10px] font-bold text-white truncate leading-tight">
                    {product.name}
                  </p>
                  <p className="text-[10px] font-extrabold text-orange-400">
                    ৳{product.price.toLocaleString()}
                  </p>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Bottom Floating Worn Items Chips */}
      {equippedCount > 0 && (
        <div className="relative z-20 w-full pt-2 flex flex-wrap items-center justify-center gap-1.5">
          {(["clothing", "shoes", "glasses", "cap"] as TryOnCategory[]).map((cat) => {
            const item = selectedItems[cat];
            if (!item) return null;
            const effectiveOverlay =
              cat === "clothing"
                ? resolvedClothing.overlayUrl
                : cat === "shoes"
                ? resolvedShoes.overlayUrl
                : cat === "cap"
                ? resolvedCap.overlayUrl
                : resolvedGlasses.overlayUrl;

            const hasTransparentOverlay = Boolean(
              item.customOverlayUrl || item.product.tryOnOverlay || effectiveOverlay
            );

            return (
              <div
                key={cat}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-0.5 rounded-full bg-stone-900/90 border border-stone-800 text-xs font-semibold text-white shadow-xs backdrop-blur-md"
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-orange-400">
                  {cat}:
                </span>
                <span className="truncate max-w-[110px] sm:max-w-[150px] text-[11px]">
                  {item.product.name}
                </span>

                {/* Instant AI Background Removal Cutout Trigger */}
                {!hasTransparentOverlay ? (
                  <button
                    type="button"
                    onClick={() => handleGenerateAiCutout(cat)}
                    disabled={generatingCutoutCat === cat}
                    title="Generate transparent 2D cutout with AI"
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-orange-600/30 hover:bg-orange-600 border border-orange-500/40 text-[9px] font-bold text-orange-300 hover:text-white transition cursor-pointer"
                  >
                    <SparklesIcon className="size-2.5" />
                    <span>{generatingCutoutCat === cat ? "Fitting..." : "Fit with AI"}</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-emerald-400 bg-emerald-950/60 px-1.5 py-0.5 rounded-full border border-emerald-800/40">
                    <SparklesIcon className="size-2" />
                    <span>Fitted</span>
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => dispatch(removeItem(cat))}
                  title={`Remove ${item.product.name}`}
                  className="size-4 rounded-full bg-stone-800 hover:bg-rose-950/60 text-stone-400 hover:text-rose-400 transition flex items-center justify-center cursor-pointer ml-0.5"
                >
                  <XMarkIcon className="size-2.5 stroke-2" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default TryOnCanvas;
