import React, { useRef, useState, useEffect, useMemo } from "react";
import { useAppDispatch, useAppSelector } from "~/redux/hooks/hook";
import {
  zoomIn,
  zoomOut,
  resetZoom,
  toggleFullscreen,
  clearLook,
  removeItem,
  setAvatar,
  setItemOverlay,
  setActiveCategory,
  setViewPreset,
  adjustItemFit,
  resetItemFit,
  setItemFitMode,
  setStudioTheme,
  type CameraViewPreset,
} from "~/redux/features/trialRoomSlice";
import {
  removeBackgroundFromImageElement,
  createMannequinFittedOverlay,
  inspectRasterOverlayQuality,
} from "~/services/aiOverlayService";
import {
  getTryOnLayerZIndex,
  resolveEffectiveOverlay,
  type AvatarType,
  type TryOnCategory,
  type TryOnAvatarGender,
} from "~/firebase";
import {
  MagnifyingGlassPlusIcon,
  MagnifyingGlassMinusIcon,
  ArrowsPointingOutIcon,
  ArrowsPointingInIcon,
  ArrowPathIcon,
  XMarkIcon,
  SparklesIcon,
  ArrowsUpDownIcon,
  ChevronUpIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  SunIcon,
  MoonIcon,
  BookmarkIcon,
  PhotoIcon,
  SwatchIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";

/**
 * Per-avatar anatomical alignment calibration for full-canvas 400x800 overlays
 * so caps, glasses, tops, and shoes fit Male, Female, and Child proportions accurately.
 */
const AVATAR_LAYER_CALIBRATION: Record<
  AvatarType,
  Record<TryOnCategory, { tx: number; ty: number; sx: number; sy: number }>
> = {
  male: {
    clothing: { tx: 0, ty: 0, sx: 1, sy: 1 },
    shoes: { tx: 0, ty: 0, sx: 1, sy: 1 },
    cap: { tx: 0, ty: 0, sx: 1, sy: 1 },
    glasses: { tx: 0, ty: 0, sx: 1, sy: 1 },
  },
  female: {
    clothing: { tx: 0, ty: 0.4, sx: 0.94, sy: 0.98 },
    shoes: { tx: 0, ty: 0, sx: 0.96, sy: 1 },
    cap: { tx: 0, ty: 0.25, sx: 0.97, sy: 0.97 },
    glasses: { tx: 0, ty: 0.15, sx: 0.95, sy: 0.95 },
  },
  child: {
    clothing: { tx: 0, ty: 2.2, sx: 0.92, sy: 0.93 },
    shoes: { tx: 0, ty: 0, sx: 0.96, sy: 1 },
    cap: { tx: 0, ty: 2.05, sx: 0.98, sy: 0.98 },
    glasses: { tx: 0, ty: 2.35, sx: 0.96, sy: 0.96 },
  },
};

const MODEL_BUTTONS: { id: AvatarType; label: string }[] = [
  { id: "male", label: "Male" },
  { id: "female", label: "Female" },
  { id: "child", label: "Child" },
];

const CATEGORY_LABELS: Record<TryOnCategory, string> = {
  clothing: "Clothing",
  shoes: "Shoes",
  cap: "Cap / Hat",
  glasses: "Glasses",
};

interface TryOnCanvasProps {
  onOpenSaveLook?: () => void;
}

export const TryOnCanvas: React.FC<TryOnCanvasProps> = ({ onOpenSaveLook }) => {
  const dispatch = useAppDispatch();
  const {
    currentAvatar,
    activeCategory,
    selectedItems,
    fitAdjustments,
    fitModes,
    studioTheme,
    zoomLevel,
    viewPreset,
    isFullscreen,
  } = useAppSelector((state) => state.trialRoom);

  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const [imgErrorMap, setImgErrorMap] = useState<{ [key: string]: boolean }>({});
  const [snapTriggered, setSnapTriggered] = useState(false);
  const [showFitPanel, setShowFitPanel] = useState(false);
  const [adjustTargetCat, setAdjustTargetCat] = useState<TryOnCategory>("clothing");
  const [generatingCutoutCat, setGeneratingCutoutCat] = useState<TryOnCategory | null>(null);
  const [extractedImageKeys, setExtractedImageKeys] = useState<{ [key in TryOnCategory]?: string }>({});
  const [dirtySavedOverlays, setDirtySavedOverlays] = useState<{ [key in TryOnCategory]?: string }>({});

  useEffect(() => {
    setImgErrorMap({});
  }, [currentAvatar, selectedItems]);

  // Keep adjustTargetCat pointed at an equipped category when possible
  useEffect(() => {
    if (selectedItems[activeCategory]) {
      setAdjustTargetCat(activeCategory);
    } else if (!selectedItems[adjustTargetCat]) {
      const firstEquipped = (["clothing", "shoes", "cap", "glasses"] as TryOnCategory[]).find(
        (c) => Boolean(selectedItems[c])
      );
      if (firstEquipped) setAdjustTargetCat(firstEquipped);
    }
  }, [activeCategory, selectedItems, adjustTargetCat]);

  // Inspect saved raster PNG tryOnOverlays so stale/corrupted checkerboard cutouts never poison the canvas
  useEffect(() => {
    const cats: TryOnCategory[] = ["clothing", "shoes", "cap", "glasses"];
    for (const cat of cats) {
      const saved = selectedItems[cat]?.product.tryOnOverlay?.trim();
      if (!saved || saved.startsWith("/trial-room/overlays/")) continue;
      if (dirtySavedOverlays[cat] === saved) continue;

      const probe = new Image();
      probe.crossOrigin = "anonymous";
      probe.onload = () => {
        const quality = inspectRasterOverlayQuality(probe);
        if (!quality.isClean) {
          setDirtySavedOverlays((prev) => ({ ...prev, [cat]: saved }));
        }
      };
      probe.src = saved;
    }
  }, [selectedItems, dirtySavedOverlays]);

  // Automatic real-photo cutout extraction when item lacks clean studio overlay, switches color variant, or uses Photo Fit
  useEffect(() => {
    const cats: TryOnCategory[] = ["clothing", "shoes", "cap", "glasses"];

    for (const cat of cats) {
      const item = selectedItems[cat];
      if (!item || !item.image) continue;

      const savedOverlay = item.product.tryOnOverlay?.trim() || "";
      const isCuratedSvg = savedOverlay.startsWith("/trial-room/overlays/");
      const isDirtySavedPng = Boolean(savedOverlay && dirtySavedOverlays[cat] === savedOverlay);
      const isVariantImageDifferent = Boolean(
        item.product.images?.[0] &&
          item.image !== item.product.images[0] &&
          !item.image.endsWith(".svg")
      );

      const requestKey = `${item.product.id}|${item.image}|${currentAvatar}|${isDirtySavedPng}`;
      const shouldAutoExtract =
        extractedImageKeys[cat] !== requestKey &&
        (!savedOverlay ||
          !isCuratedSvg && isDirtySavedPng ||
          isVariantImageDifferent ||
          fitModes[cat] === "photo");

      if (shouldAutoExtract) {
        setExtractedImageKeys((prev) => ({ ...prev, [cat]: requestKey }));

        const processImageElement = (
          sourceImg: HTMLImageElement,
          aiHints?: Parameters<typeof removeBackgroundFromImageElement>[1] extends infer T
            ? T extends { aiHints?: infer H }
              ? H
              : never
            : never
        ) => {
          try {
            const cutout = removeBackgroundFromImageElement(sourceImg, {
              tolerance: 28,
              feather: 6,
              autoCrop: true,
              isolatePrimaryGarment: true,
              category: cat,
              extractGarmentOnly: true,
              aiHints,
            });
            const croppedImg = new Image();
            croppedImg.onload = () => {
              const fitted = createMannequinFittedOverlay(croppedImg, {
                category: cat,
                scale: item.product.tryOnScale || aiHints?.recommendedScale || 1.0,
                avatarGender: currentAvatar as TryOnAvatarGender,
              });
              dispatch(setItemOverlay({ category: cat, overlayUrl: fitted.dataUrl }));
            };
            croppedImg.src = cutout.croppedDataUrl;
          } catch (err) {
            console.warn(`Auto photo-fit skipped for ${cat}:`, err);
          }
        };

        // 1. Instant client-side garment extraction (strips background, hanger, head, bare arms, pants)
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          processImageElement(img);
          // 2. Also enrich with Gemini Vision garmentBox asynchronously for complex outfits/hangers
          fetch("/api/ai/create-overlay", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              imageUrl: item.image,
              productName: item.product.name,
            }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (d?.analysis?.garmentBox) {
                processImageElement(img, d.analysis);
              }
            })
            .catch(() => {});
        };
        img.onerror = () => {
          // Proxy via server endpoint if CDN lacks CORS headers
          fetch("/api/ai/create-overlay", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              imageUrl: item.image,
              productName: item.product.name,
            }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (d?.dataUrl) {
                const pImg = new Image();
                pImg.onload = () => processImageElement(pImg, d.analysis);
                pImg.src = d.dataUrl;
              }
            })
            .catch(() => {});
        };
        img.src = item.image;
      }
    }
  }, [selectedItems, currentAvatar, fitModes, extractedImageKeys, dirtySavedOverlays, dispatch]);

  // Manual AI Enhancement trigger
  const handleGenerateAiCutout = async (cat: TryOnCategory) => {
    const item = selectedItems[cat];
    if (!item) return;

    setGeneratingCutoutCat(cat);
    dispatch(setItemFitMode({ category: cat, mode: "photo" }));
    toast.info(`Extracting clean real-photo cutout of "${item.product.name}"...`);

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
        throw new Error(data.error || "Could not process product photo");
      }
      if (data.dataUrl) {
        const img = new Image();
        img.onload = () => {
          const cutout = removeBackgroundFromImageElement(img, {
            tolerance: 28,
            feather: 6,
            autoCrop: true,
            isolatePrimaryGarment: true,
            category: cat,
            extractGarmentOnly: true,
            aiHints: data.analysis,
          });
          const croppedImg = new Image();
          croppedImg.onload = () => {
            const fitted = createMannequinFittedOverlay(croppedImg, {
              category: cat,
              scale: item.product.tryOnScale || data.analysis?.recommendedScale || 1.0,
              avatarGender: currentAvatar as TryOnAvatarGender,
            });
            dispatch(setItemOverlay({ category: cat, overlayUrl: fitted.dataUrl }));
            setGeneratingCutoutCat(null);
            toast.success(`Fitted real photo cutout of "${item.product.name}"!`);
          };
          croppedImg.src = cutout.croppedDataUrl;
        };
        img.onerror = () => {
          setGeneratingCutoutCat(null);
          toast.error("Could not decode extracted image.");
        };
        img.src = data.dataUrl;
      }
    } catch (err: unknown) {
      const error = err as Error;
      setGeneratingCutoutCat(null);
      toast.error(error.message || "AI cutout failed; using Studio overlay.");
    }
  };

  useEffect(() => {
    setSnapTriggered(true);
    const timer = setTimeout(() => setSnapTriggered(false), 320);
    return () => clearTimeout(timer);
  }, [selectedItems]);

  const avatarSrc = `/trial-room/avatars/${currentAvatar}.svg?v=20261201-2`;

  const clothingItem = selectedItems.clothing;
  const shoesItem = selectedItems.shoes;
  const capItem = selectedItems.cap;
  const glassesItem = selectedItems.glasses;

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

  const equippedCount = [clothingItem, shoesItem, capItem, glassesItem].filter(Boolean).length;

  const handleImageError = (key: string) => {
    setImgErrorMap((prev) => ({ ...prev, [key]: true }));
  };

  const getStageTransform = () => {
    switch (viewPreset) {
      case "head":
        return {
          transform: `scale(${Math.max(zoomLevel, 1.55)}) translateY(18%)`,
          transformOrigin: "50% 12%",
        };
      case "torso":
        return {
          transform: `scale(${Math.max(zoomLevel, 1.3)}) translateY(4%)`,
          transformOrigin: "50% 34%",
        };
      case "shoes":
        return {
          transform: `scale(${Math.max(zoomLevel, 1.48)}) translateY(-20%)`,
          transformOrigin: "50% 88%",
        };
      case "full":
      default:
        return {
          transform: `scale(${zoomLevel})`,
          transformOrigin: "center center",
        };
    }
  };

  const isLightStage = studioTheme !== "dark";

  // Helper to resolve which image source + transforms to render for a given slot
  const renderOverlayLayer = (
    cat: TryOnCategory,
    resolvedFallbackUrl: string
  ) => {
    const item = selectedItems[cat];
    if (!item || imgErrorMap[cat]) return null;

    const mode = fitModes[cat];
    const savedOverlay = item.product.tryOnOverlay?.trim() || "";
    const isDirtySavedPng = Boolean(savedOverlay && dirtySavedOverlays[cat] === savedOverlay);
    const isVariantImageDifferent = Boolean(
      item.product.images?.[0] &&
        item.image !== item.product.images[0] &&
        !item.image.endsWith(".svg")
    );
    const hasCustomPngOrSvg = Boolean(savedOverlay && !isDirtySavedPng && !isVariantImageDifferent);
    const hasPhotoCutout = Boolean(item.customOverlayUrl);

    // Choose clean extracted photo cutout when toggled, variant changed, or saved raster PNG is dirty
    let overlaySrc = "";
    if (mode === "photo" || isDirtySavedPng || isVariantImageDifferent) {
      overlaySrc = item.customOverlayUrl || resolvedFallbackUrl || item.image;
    } else if (hasCustomPngOrSvg) {
      overlaySrc = savedOverlay;
    } else if (hasPhotoCutout) {
      overlaySrc = item.customOverlayUrl!;
    } else {
      overlaySrc = resolvedFallbackUrl || item.image;
    }

    const isFullCanvas = Boolean(
      overlaySrc &&
        (overlaySrc.startsWith("/trial-room/overlays/") ||
          overlaySrc.startsWith("data:image/png"))
    );

    const cal = AVATAR_LAYER_CALIBRATION[currentAvatar][cat];
    const userAdj = fitAdjustments[cat] || { x: 0, y: 0, scale: 1 };

    // Studio SVG overlays ignore avatar scale distortion lightly except calibrated percentages;
    // custom PNGs/400x800 cutouts use exact avatar + user adjustment.
    const tx = cal.tx + userAdj.x;
    const ty = cal.ty + userAdj.y;
    const sx = cal.sx * userAdj.scale * (item.product.tryOnScale && !isFullCanvas ? item.product.tryOnScale : 1);
    const sy = cal.sy * userAdj.scale * (item.product.tryOnScale && !isFullCanvas ? item.product.tryOnScale : 1);

    return (
      <div
        key={`${cat}-${overlaySrc.slice(0, 48)}`}
        className="absolute pointer-events-none transition-transform duration-200 flex items-center justify-center"
        style={{
          zIndex: getTryOnLayerZIndex(cat, item.product.tryOnZIndex),
          ...(isFullCanvas
            ? {
                inset: 0,
                width: "100%",
                height: "100%",
                transform: `translate(${tx}%, ${ty}%) scale(${sx}, ${sy})`,
                transformOrigin:
                  cat === "cap"
                    ? "50% 8%"
                    : cat === "glasses"
                    ? "50% 13%"
                    : cat === "shoes"
                    ? "50% 94%"
                    : "50% 24%",
              }
            : {
                top: cat === "clothing" ? "20%" : cat === "shoes" ? "88%" : cat === "cap" ? "4%" : "11%",
                left: "50%",
                transform: `translate(calc(-50% + ${tx}%), ${ty}%) scale(${sx}, ${sy})`,
                width: cat === "clothing" ? "58%" : cat === "shoes" ? "34%" : cat === "cap" ? "28%" : "22%",
                height: cat === "clothing" ? "34%" : cat === "shoes" ? "10%" : cat === "cap" ? "11%" : "5%",
              }),
        }}
      >
        <img
          src={overlaySrc}
          alt={item.product.name}
          onError={() => handleImageError(cat)}
          className={`w-full h-full object-contain pointer-events-none ${
            isFullCanvas ? "drop-shadow-sm" : "rounded-lg drop-shadow-md"
          }`}
        />
      </div>
    );
  };

  const activeAdjustItem = selectedItems[adjustTargetCat];
  const activeAdjustValues = fitAdjustments[adjustTargetCat] || { x: 0, y: 0, scale: 1 };
  const activeMode =
    fitModes[adjustTargetCat] ||
    (activeAdjustItem?.product.tryOnOverlay ? "studio" : "photo");

  return (
    <div
      ref={canvasContainerRef}
      className={`relative flex flex-col items-center justify-between rounded-3xl border transition-all duration-300 overflow-hidden shadow-lg ${
        isLightStage
          ? "bg-gradient-to-b from-[#F5F3EF] via-[#FBFAF8] to-[#EAE6DF] border-stone-200 text-stone-900"
          : "bg-gradient-to-b from-stone-900 via-stone-950 to-black border-stone-800 text-white"
      } ${
        isFullscreen
          ? "fixed inset-0 z-50 rounded-none w-screen h-screen p-4 sm:p-6"
          : "w-full min-h-[600px] sm:min-h-[680px] p-3 sm:p-4"
      }`}
    >
      {/* Subtle Studio Cyclorama Horizon Floor */}
      <div
        className={`absolute inset-x-0 bottom-0 h-28 pointer-events-none ${
          isLightStage
            ? "bg-gradient-to-t from-stone-300/50 via-stone-200/20 to-transparent"
            : "bg-gradient-to-t from-black/70 via-stone-900/20 to-transparent"
        }`}
      />

      {/* TOP STUDIO TOOLBAR: Model Switcher + Camera Presets + Lighting */}
      <div className="relative z-20 w-full flex flex-wrap items-center justify-between gap-2">
        {/* Direct Model Switcher (Male / Female / Child) */}
        <div
          className={`inline-flex items-center p-1 rounded-2xl border backdrop-blur-md shadow-xs ${
            isLightStage
              ? "bg-white/90 border-stone-200/90"
              : "bg-stone-900/90 border-stone-800"
          }`}
          role="radiogroup"
          aria-label="Select Fitting Model"
        >
          {MODEL_BUTTONS.map((btn) => {
            const active = currentAvatar === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => dispatch(setAvatar(btn.id))}
                className={`px-2.5 sm:px-3 py-1 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                  active
                    ? "bg-orange-600 text-white shadow-xs"
                    : isLightStage
                    ? "text-stone-600 hover:text-stone-900 hover:bg-stone-100"
                    : "text-stone-300 hover:text-white hover:bg-stone-800"
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>

        {/* Camera Focus + Lighting + Fullscreen */}
        <div
          className={`flex items-center gap-1 p-1 rounded-2xl border backdrop-blur-md shadow-xs ${
            isLightStage
              ? "bg-white/90 border-stone-200/90"
              : "bg-stone-900/90 border-stone-800"
          }`}
        >
          {(
            [
              { id: "full", label: "Full" },
              { id: "head", label: "Head" },
              { id: "torso", label: "Torso" },
              { id: "shoes", label: "Feet" },
            ] as { id: CameraViewPreset; label: string }[]
          ).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => dispatch(setViewPreset(preset.id))}
              className={`px-2 py-1 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                viewPreset === preset.id
                  ? "bg-stone-900 text-white dark:bg-orange-600 shadow-xs"
                  : isLightStage
                  ? "text-stone-600 hover:text-stone-900 hover:bg-stone-100"
                  : "text-stone-400 hover:text-white hover:bg-stone-800"
              }`}
            >
              {preset.label}
            </button>
          ))}

          <div
            className={`h-4 w-px mx-0.5 ${
              isLightStage ? "bg-stone-200" : "bg-stone-700"
            }`}
          />

          {/* Daylight vs Dark Studio Backdrop Toggle */}
          <button
            type="button"
            onClick={() => dispatch(setStudioTheme(isLightStage ? "dark" : "light"))}
            title={isLightStage ? "Switch to Dark Studio Backdrop" : "Switch to Daylight Studio Backdrop"}
            className={`p-1.5 rounded-xl transition cursor-pointer ${
              isLightStage
                ? "text-stone-600 hover:bg-stone-100 hover:text-orange-600"
                : "text-amber-400 hover:bg-stone-800"
            }`}
          >
            {isLightStage ? <MoonIcon className="size-4" /> : <SunIcon className="size-4" />}
          </button>

          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={() => dispatch(toggleFullscreen())}
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen Fitting Mirror"}
            aria-label={isFullscreen ? "Exit Fullscreen" : "Fullscreen Fitting Mirror"}
            className={`p-1.5 rounded-xl transition cursor-pointer ${
              isLightStage
                ? "text-stone-600 hover:bg-stone-100 hover:text-orange-600"
                : "text-stone-300 hover:bg-stone-800 hover:text-orange-400"
            }`}
          >
            {isFullscreen ? (
              <ArrowsPointingInIcon className="size-4" />
            ) : (
              <ArrowsPointingOutIcon className="size-4" />
            )}
          </button>
        </div>
      </div>

      {/* MAIN STUDIO FITTING STAGE */}
      <div className="relative flex-1 w-full flex items-center justify-center overflow-hidden py-2">
        <div
          className={`relative transition-all duration-300 ease-out flex items-center justify-center select-none ${
            snapTriggered ? "scale-[1.015]" : ""
          }`}
          style={getStageTransform()}
        >
          {/* Standardized 400x800 (1:2) Model Stage */}
          <div className="relative w-[260px] sm:w-[300px] md:w-[320px] aspect-[1/2] max-h-[62vh]">
            {/* LAYER 1: Base Human Studio Model */}
            <img
              src={avatarSrc}
              alt={`${currentAvatar} studio model`}
              className="absolute inset-0 w-full h-full object-contain pointer-events-none z-10 transition-opacity duration-200"
              loading="eager"
            />

            {/* LAYER 2: Clothing */}
            {renderOverlayLayer("clothing", resolvedClothing.overlayUrl)}

            {/* LAYER 3: Shoes */}
            {renderOverlayLayer("shoes", resolvedShoes.overlayUrl)}

            {/* LAYER 4: Cap / Hat */}
            {renderOverlayLayer("cap", resolvedCap.overlayUrl)}

            {/* LAYER 5: Glasses */}
            {renderOverlayLayer("glasses", resolvedGlasses.overlayUrl)}
          </div>
        </div>

        {/* FLOATING ADJUST FIT PANEL (Nudge X/Y, Scale, Photo Cutout vs Studio Overlay) */}
        {showFitPanel && equippedCount > 0 && (
          <div
            className={`absolute bottom-2 left-1/2 -translate-x-1/2 z-30 w-[94%] max-w-sm p-3.5 rounded-2xl border shadow-2xl backdrop-blur-md space-y-2.5 text-xs ${
              isLightStage
                ? "bg-white/95 border-stone-200 text-stone-800"
                : "bg-stone-900/95 border-stone-700 text-white"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 flex-wrap">
                {(["clothing", "shoes", "cap", "glasses"] as TryOnCategory[]).map((cat) => {
                  if (!selectedItems[cat]) return null;
                  const active = adjustTargetCat === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setAdjustTargetCat(cat)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                        active
                          ? "bg-orange-600 text-white"
                          : isLightStage
                          ? "bg-stone-100 text-stone-700 hover:bg-stone-200"
                          : "bg-stone-800 text-stone-300 hover:bg-stone-700"
                      }`}
                    >
                      {CATEGORY_LABELS[cat]}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setShowFitPanel(false)}
                className="p-1 rounded-lg hover:bg-stone-200/60 dark:hover:bg-stone-800 cursor-pointer"
                aria-label="Close Fit Adjuster"
              >
                <XMarkIcon className="size-4" />
              </button>
            </div>

            {activeAdjustItem && (
              <div className="space-y-2.5">
                {/* Directional Move + Scale */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        dispatch(adjustItemFit({ category: adjustTargetCat, x: activeAdjustValues.x - 1.5 }))
                      }
                      className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 hover:bg-orange-50 hover:border-orange-400 cursor-pointer"
                      title="Move Left"
                    >
                      <ChevronLeftIcon className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        dispatch(adjustItemFit({ category: adjustTargetCat, y: activeAdjustValues.y - 1.5 }))
                      }
                      className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 hover:bg-orange-50 hover:border-orange-400 cursor-pointer"
                      title="Move Up"
                    >
                      <ChevronUpIcon className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        dispatch(adjustItemFit({ category: adjustTargetCat, y: activeAdjustValues.y + 1.5 }))
                      }
                      className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 hover:bg-orange-50 hover:border-orange-400 cursor-pointer"
                      title="Move Down"
                    >
                      <ChevronDownIcon className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        dispatch(adjustItemFit({ category: adjustTargetCat, x: activeAdjustValues.x + 1.5 }))
                      }
                      className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 hover:bg-orange-50 hover:border-orange-400 cursor-pointer"
                      title="Move Right"
                    >
                      <ChevronRightIcon className="size-3.5" />
                    </button>
                  </div>

                  {/* Size slider */}
                  <div className="flex items-center gap-2 flex-1">
                    <span className="text-[10px] font-bold uppercase text-stone-500">Size</span>
                    <input
                      type="range"
                      min={0.75}
                      max={1.35}
                      step={0.05}
                      value={activeAdjustValues.scale}
                      onChange={(e) =>
                        dispatch(
                          adjustItemFit({
                            category: adjustTargetCat,
                            scale: Number(e.target.value),
                          })
                        )
                      }
                      className="flex-1 accent-orange-600 cursor-pointer"
                    />
                    <span className="text-[10px] font-mono font-bold w-8 text-right">
                      {Math.round(activeAdjustValues.scale * 100)}%
                    </span>
                  </div>
                </div>

                {/* Overlay Mode Switch: Real Photo Cutout vs Studio Fit + Reset */}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-stone-200/70 dark:border-stone-800">
                  <div className="flex items-center gap-1">
                    {activeAdjustItem.product.tryOnOverlay && (
                      <button
                        type="button"
                        onClick={() =>
                          dispatch(setItemFitMode({ category: adjustTargetCat, mode: "studio" }))
                        }
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer transition ${
                          activeMode === "studio"
                            ? "bg-stone-900 text-white dark:bg-white dark:text-stone-900"
                            : "bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300"
                        }`}
                      >
                        <SwatchIcon className="size-3" />
                        <span>Studio Overlay</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleGenerateAiCutout(adjustTargetCat)}
                      disabled={generatingCutoutCat === adjustTargetCat}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer transition ${
                        activeMode === "photo"
                          ? "bg-orange-600 text-white"
                          : "bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 hover:bg-orange-100"
                      }`}
                    >
                      <PhotoIcon className="size-3" />
                      <span>
                        {generatingCutoutCat === adjustTargetCat ? "Cutting..." : "Real Photo Cutout"}
                      </span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => dispatch(resetItemFit(adjustTargetCat))}
                    className="text-[10px] font-bold text-stone-500 hover:text-orange-600 cursor-pointer"
                  >
                    Reset Fit
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* GLAMSTORM-INSPIRED BOTTOM STUDIO DOCK */}
      <div className="relative z-20 w-full space-y-2 pt-2">
        <div
          className={`w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl border backdrop-blur-md shadow-sm ${
            isLightStage
              ? "bg-white/95 border-stone-200/90 text-stone-800"
              : "bg-stone-900/95 border-stone-800 text-white"
          }`}
        >
          {/* Left: Clear Look */}
          <button
            type="button"
            onClick={() => dispatch(clearLook())}
            disabled={equippedCount === 0}
            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
              isLightStage
                ? "hover:bg-rose-50 hover:text-rose-600 text-stone-600"
                : "hover:bg-rose-950/60 hover:text-rose-400 text-stone-300"
            }`}
            title="Clear all equipped items"
          >
            <ArrowPathIcon className="size-3.5" />
            <span>Clear</span>
          </button>

          {/* Center: Zoom & 4-Way Adjust Fit Tool */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => dispatch(zoomOut())}
              disabled={zoomLevel <= 0.85}
              title="Zoom Out"
              aria-label="Zoom Out Preview"
              className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-30 transition cursor-pointer"
            >
              <MagnifyingGlassMinusIcon className="size-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                dispatch(resetZoom());
                dispatch(setViewPreset("full"));
              }}
              title="Reset Zoom to 100%"
              className="px-2 py-0.5 rounded-lg text-[11px] font-mono font-bold hover:bg-stone-100 dark:hover:bg-stone-800 transition cursor-pointer"
            >
              {Math.round(zoomLevel * 100)}%
            </button>

            <button
              type="button"
              onClick={() => dispatch(zoomIn())}
              disabled={zoomLevel >= 1.85}
              title="Zoom In"
              aria-label="Zoom In Preview"
              className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-30 transition cursor-pointer"
            >
              <MagnifyingGlassPlusIcon className="size-4" />
            </button>

            <div className={`h-4 w-px mx-1 ${isLightStage ? "bg-stone-200" : "bg-stone-700"}`} />

            <button
              type="button"
              disabled={equippedCount === 0}
              onClick={() => setShowFitPanel((prev) => !prev)}
              title="Adjust Item Position & Scale"
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                showFitPanel
                  ? "bg-orange-600 text-white shadow-xs"
                  : isLightStage
                  ? "bg-stone-100 hover:bg-stone-200 text-stone-700"
                  : "bg-stone-800 hover:bg-stone-700 text-stone-200"
              }`}
            >
              <ArrowsUpDownIcon className="size-3.5" />
              <span>Adjust Fit</span>
            </button>
          </div>

          {/* Right: Quick Save Look */}
          {onOpenSaveLook ? (
            <button
              type="button"
              onClick={onOpenSaveLook}
              disabled={equippedCount === 0}
              className="px-3 py-1.5 rounded-xl bg-stone-900 dark:bg-orange-600 hover:bg-orange-600 text-white text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <BookmarkIcon className="size-3.5" />
              <span>Save</span>
            </button>
          ) : (
            <span className="text-[11px] font-bold text-orange-600 dark:text-orange-400 px-2">
              {equippedCount}/4 Worn
            </span>
          )}
        </div>

        {/* Equipped Outfit Quick Chips (Click name to adjust, Photo/Studio toggle, × to remove) */}
        {equippedCount > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {(["clothing", "shoes", "glasses", "cap"] as TryOnCategory[]).map((cat) => {
              const item = selectedItems[cat];
              if (!item) return null;
              const isPhotoMode = fitModes[cat] === "photo";
              const isBusy = generatingCutoutCat === cat;
              return (
                <div
                  key={cat}
                  className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full border text-[11px] font-semibold shadow-2xs ${
                    isLightStage
                      ? "bg-white/95 border-stone-200 text-stone-800"
                      : "bg-stone-900/90 border-stone-700 text-white"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      dispatch(setActiveCategory(cat));
                      setAdjustTargetCat(cat);
                      setShowFitPanel(true);
                    }}
                    className="flex items-center gap-1 hover:text-orange-600 transition cursor-pointer"
                    title="Click to adjust fit or switch photo/studio mode"
                  >
                    <SparklesIcon className="size-3 text-orange-600 dark:text-orange-400" />
                    <span className="font-bold capitalize">{cat}:</span>
                    <span className="truncate max-w-[115px]">{item.product.name}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      if (isPhotoMode && item.product.tryOnOverlay) {
                        dispatch(setItemFitMode({ category: cat, mode: "studio" }));
                      } else {
                        handleGenerateAiCutout(cat);
                      }
                    }}
                    title={
                      isPhotoMode && item.product.tryOnOverlay
                        ? "Switch back to saved Studio Overlay"
                        : "Extract clean garment cutout from current photo with AI"
                    }
                    className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider transition cursor-pointer ${
                      isPhotoMode
                        ? "bg-orange-600 text-white"
                        : isLightStage
                        ? "bg-orange-50 text-orange-700 hover:bg-orange-100"
                        : "bg-orange-950/60 text-orange-300 hover:bg-orange-900/60"
                    }`}
                  >
                    {isBusy
                      ? "..."
                      : isPhotoMode && item.product.tryOnOverlay
                      ? "Photo"
                      : "AI Extract"}
                  </button>
                  <button
                    type="button"
                    onClick={() => dispatch(removeItem(cat))}
                    title={`Remove ${item.product.name}`}
                    className="size-4 rounded-full hover:bg-rose-100 dark:hover:bg-rose-950/60 text-stone-400 hover:text-rose-600 transition flex items-center justify-center cursor-pointer"
                  >
                    <XMarkIcon className="size-3 stroke-2" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default TryOnCanvas;
