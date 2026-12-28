import React, { useRef, useState, useEffect, useMemo } from "react";
import { useAppDispatch, useAppSelector } from "~/redux/hooks/hook";
import {
  zoomIn,
  zoomOut,
  resetZoom,
  toggleFullscreen,
  clearLook,
  removeItem,
  setItemOverlay,
  setActiveCategory,
  setViewPreset,
  adjustItemFit,
  resetItemFit,
  setStudioTheme,
  setViewMode,
  setFitStyle,
  toggleTopTucked,
  cacheAiRender,
  type CameraViewPreset,
  type StudioBackdropTheme,
  type OutfitFitStyle,
} from "~/redux/features/trialRoomSlice";
import {
  MODEL_ANATOMICAL_ANCHORS,
  isLegacyFullCanvasOverlayUrl,
  extractNeuralBrowserCutout,
  export2DLookSnapshot,
} from "~/services/aiOverlayService";
import {
  ALL_TRYON_CATEGORIES,
  getTryOnLayerZIndex,
  resolveEffectiveOverlay,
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
  BookmarkIcon,
  ArrowDownTrayIcon,
  EyeIcon,
  Squares2X2Icon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";

const CATEGORY_LABELS: Record<TryOnCategory, string> = {
  clothing: "Top",
  bottoms: "Bottoms",
  shoes: "Shoes",
  cap: "Cap / Hat",
  glasses: "Glasses",
};

const STUDIO_THEMES: { id: StudioBackdropTheme; label: string; dotClass: string }[] = [
  { id: "light", label: "Daylight Studio", dotClass: "bg-[#F5F3EF] border-stone-300" },
  { id: "warm", label: "Warm Atelier", dotClass: "bg-[#EAE0D2] border-amber-300" },
  { id: "dark", label: "Dark Runway", dotClass: "bg-stone-900 border-stone-600" },
];

const AI_LOADING_STEPS = [
  "Analyzing garment textures & colors...",
  "Matching pose & draping fabrics naturally...",
  "Harmonizing studio shadows & fit...",
  "Finishing high-resolution lookbook photo...",
];

interface TryOnCanvasProps {
  onOpenSaveLook?: () => void;
}

export const TryOnCanvas: React.FC<TryOnCanvasProps> = ({ onOpenSaveLook }) => {
  const dispatch = useAppDispatch();
  const {
    currentAvatar,
    useCustomPhoto,
    customUserPhoto,
    activeCategory,
    selectedItems,
    fitAdjustments,
    studioTheme,
    viewMode,
    fitStyle,
    topTucked,
    aiRenderCache,
    zoomLevel,
    viewPreset,
    isFullscreen,
  } = useAppSelector((state) => state.trialRoom);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [imgErrorMap, setImgErrorMap] = useState<Record<string, boolean>>({});
  const [snapTriggered, setSnapTriggered] = useState(false);
  const [showFitPanel, setShowFitPanel] = useState(false);
  const [adjustTargetCat, setAdjustTargetCat] = useState<TryOnCategory>("clothing");

  // Photorealistic AI Try-On & Free Neural 2D Cutout state
  const [generatingAi, setGeneratingAi] = useState(false);
  const [extractingNeural, setExtractingNeural] = useState(false);
  const [neuralProgressMsg, setNeuralProgressMsg] = useState("");
  const [loadingStepIdx, setLoadingStepIdx] = useState(0);
  const [compareBase, setCompareBase] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Dragging in 2D Studio mode when Adjust Fit panel is open
  const dragRef = useRef<{
    cat: TryOnCategory;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
  } | null>(null);

  useEffect(() => {
    setImgErrorMap({});
    setAiError(null);
  }, [currentAvatar, useCustomPhoto, selectedItems]);

  // Cycle helpful loading status lines while Gemini renders the try-on photo
  useEffect(() => {
    if (!generatingAi) {
      setLoadingStepIdx(0);
      return;
    }
    const timer = setInterval(() => {
      setLoadingStepIdx((prev) => (prev + 1) % AI_LOADING_STEPS.length);
    }, 2400);
    return () => clearInterval(timer);
  }, [generatingAi]);

  // Keep adjustTargetCat synced to an equipped slot
  useEffect(() => {
    if (selectedItems[activeCategory]) {
      setAdjustTargetCat(activeCategory);
    } else if (!selectedItems[adjustTargetCat]) {
      const first = ALL_TRYON_CATEGORIES.find((c) => Boolean(selectedItems[c]));
      if (first) setAdjustTargetCat(first);
    }
  }, [activeCategory, selectedItems, adjustTargetCat]);

  useEffect(() => {
    setSnapTriggered(true);
    const timer = setTimeout(() => setSnapTriggered(false), 260);
    return () => clearTimeout(timer);
  }, [selectedItems]);

  const equippedSlots = useMemo(
    () => ALL_TRYON_CATEGORIES.filter((cat) => Boolean(selectedItems[cat])),
    [selectedItems]
  );
  const equippedCount = equippedSlots.length;

  // Deterministic cache key for the current exact outfit + model + styling options
  const currentOutfitCacheKey = useMemo(() => {
    const subjectKey = useCustomPhoto
      ? `custom:${customUserPhoto ? customUserPhoto.slice(-28) : "none"}`
      : `studio:${currentAvatar}`;
    const itemsKey = equippedSlots
      .map((cat) => {
        const it = selectedItems[cat]!;
        return `${cat}:${it.product.id}:${it.selectedColor || ""}:${it.selectedSize || ""}`;
      })
      .join("|");
    return `${subjectKey}|${studioTheme}|${fitStyle}|${topTucked ? "tucked" : "untucked"}|${itemsKey}`;
  }, [
    useCustomPhoto,
    customUserPhoto,
    currentAvatar,
    studioTheme,
    fitStyle,
    topTucked,
    equippedSlots,
    selectedItems,
  ]);

  const activeAiRender = aiRenderCache[currentOutfitCacheKey] || null;

  // Most recent AI render (shown softly with "Outfit changed — Re-render" badge if stale)
  const latestCachedAiRender = useMemo(() => {
    if (activeAiRender) return { entry: activeAiRender, isStale: false };
    const entries = Object.values(aiRenderCache);
    if (entries.length === 0) return null;
    const newest = [...entries].sort((a, b) => b.createdAt - a.createdAt)[0];
    return { entry: newest, isStale: true };
  }, [activeAiRender, aiRenderCache]);

  // Identify equipped items that do NOT have a prepared transparent 2D cutout overlay
  const itemsNeedingAiOnly = useMemo(() => {
    return equippedSlots.filter((cat) => {
      const item = selectedItems[cat];
      if (!item) return false;
      const resolved = resolveEffectiveOverlay(item, currentAvatar as TryOnAvatarGender);
      return !resolved.overlayUrl;
    });
  }, [equippedSlots, selectedItems, currentAvatar]);

  // Extract clean neural transparent 2D cutout directly in browser (100% Free!)
  const handleExtractMissing2DNeural = async () => {
    if (itemsNeedingAiOnly.length === 0) return;
    setExtractingNeural(true);
    setNeuralProgressMsg("Detecting garments with Gemini Vision...");
    dispatch(setViewMode("2d"));

    try {
      for (const cat of itemsNeedingAiOnly) {
        const item = selectedItems[cat];
        if (!item || !item.image) continue;

        setNeuralProgressMsg(`Isolating "${item.product.name}"...`);
        const res = await fetch("/api/ai/create-overlay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageUrl: item.image,
            productName: item.product.name,
            mode: "analyze-only",
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.dataUrl) {
          throw new Error(data?.error || `Could not fetch "${item.product.name}".`);
        }

        const cutout = await extractNeuralBrowserCutout(data.dataUrl, {
          garmentBox: data.analysis?.garmentBox,
          maxDimension: 560,
          category: cat,
          onProgress: (stage) => setNeuralProgressMsg(stage),
        });

        dispatch(setItemOverlay({ category: cat, overlayUrl: cutout.croppedDataUrl }));
      }
      toast.success("Clean neural 2D garment cutout applied onto studio model!");
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Could not extract 2D cutout.");
    } finally {
      setExtractingNeural(false);
      setNeuralProgressMsg("");
    }
  };

  // Trigger Photorealistic Gemini AI Try-On
  const handleRenderAiTryOn = async () => {
    if (equippedCount === 0) {
      toast.error("Equip at least one product first to generate an AI Try-On look.");
      return;
    }

    if (activeAiRender) {
      dispatch(setViewMode("ai"));
      setCompareBase(false);
      return;
    }

    setGeneratingAi(true);
    setAiError(null);
    dispatch(setViewMode("ai"));
    setCompareBase(false);

    try {
      const payloadItems = equippedSlots
        .map((cat) => {
          const item = selectedItems[cat]!;
          return {
            category: cat,
            name: item.product.name,
            color: item.selectedColor,
            size: item.selectedSize,
            imageUrl: item.image || item.product.images?.[0] || "",
          };
        })
        .filter((x) => Boolean(x.imageUrl));

      const res = await fetch("/api/ai/virtual-try-on", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          avatarType: useCustomPhoto && customUserPhoto ? "custom" : currentAvatar,
          customUserPhotoDataUrl: useCustomPhoto ? customUserPhoto : undefined,
          studioTheme,
          fitStyle,
          tuckTop: topTucked,
          items: payloadItems,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error || !data.imageDataUrl) {
        throw new Error(data.error || "Could not generate realistic AI Try-On.");
      }

      dispatch(
        cacheAiRender({
          key: currentOutfitCacheKey,
          entry: {
            imageDataUrl: data.imageDataUrl,
            modelUsed: data.modelUsed || "gemini-image",
            dressedItemsCount: data.dressedItemsCount || payloadItems.length,
            createdAt: Date.now(),
          },
        })
      );
      toast.success("Photorealistic AI Try-On ready!");
    } catch (err: unknown) {
      const error = err as Error;
      setAiError(error.message || "AI Try-On failed. Please try again.");
      toast.error(error.message || "Could not render AI Try-On.");
    } finally {
      setGeneratingAi(false);
    }
  };

  // Download crisp PNG snapshot (either AI Try-On or composited 2D Studio Look)
  const handleDownloadSnapshot = async () => {
    setDownloading(true);
    try {
      let dataUrl = "";
      let filename = `silkdrift-look-${Date.now()}.png`;

      if (viewMode === "ai" && activeAiRender) {
        dataUrl = activeAiRender.imageDataUrl;
        filename = `silkdrift-ai-tryon-${Date.now()}.png`;
      } else {
        const layers = equippedSlots
          .map((cat) => {
            const item = selectedItems[cat]!;
            const resolved = resolveEffectiveOverlay(item, currentAvatar as TryOnAvatarGender);
            if (!resolved.overlayUrl) return null;
            const prodOffset = item.product.tryOnOffset || { x: 0, y: 0 };
            const userAdj = fitAdjustments[cat] || { x: 0, y: 0, scale: 1 };
            const baseZ = getTryOnLayerZIndex(cat, item.product.tryOnZIndex);
            const effectiveZ = cat === "clothing" && topTucked ? 18 : baseZ;
            return {
              category: cat,
              src: resolved.overlayUrl,
              zIndex: effectiveZ,
              offsetX: prodOffset.x + userAdj.x,
              offsetY: prodOffset.y + userAdj.y,
              scale: (item.product.tryOnScale || 1) * userAdj.scale,
              isFullCanvas: isLegacyFullCanvasOverlayUrl(resolved.overlayUrl),
            };
          })
          .filter(Boolean) as Parameters<typeof export2DLookSnapshot>[0]["layers"];

        dataUrl = await export2DLookSnapshot({
          avatar: currentAvatar as TryOnAvatarGender,
          studioTheme,
          layers,
        });
      }

      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = filename;
      link.click();
      toast.success("Outfit snapshot downloaded!");
    } catch (err) {
      console.error("Snapshot export failed:", err);
      toast.error("Could not export snapshot.");
    } finally {
      setDownloading(false);
    }
  };

  // Pointer drag handlers for direct garment adjustment in 2D Studio mode
  const handleLayerDragStart = (
    cat: TryOnCategory,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (!showFitPanel || viewMode !== "2d") return;
    e.stopPropagation();
    const cur = fitAdjustments[cat] || { x: 0, y: 0, scale: 1 };
    setAdjustTargetCat(cat);
    dragRef.current = {
      cat,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: cur.x,
      startY: cur.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleLayerDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;
    const rect = stage.getBoundingClientRect();
    const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;
    dispatch(
      adjustItemFit({
        category: drag.cat,
        x: drag.startX + dxPct,
        y: drag.startY + dyPct,
      })
    );
  };

  const handleLayerDragEnd = () => {
    dragRef.current = null;
  };

  const getStageTransform = () => {
    if (viewMode === "ai") {
      return {
        transform: `scale(${zoomLevel})`,
        transformOrigin: "center center",
      };
    }
    switch (viewPreset) {
      case "head":
        return {
          transform: `scale(${Math.max(zoomLevel, 1.6)}) translateY(22%)`,
          transformOrigin: "50% 10%",
        };
      case "torso":
        return {
          transform: `scale(${Math.max(zoomLevel, 1.32)}) translateY(5%)`,
          transformOrigin: "50% 34%",
        };
      case "bottoms":
        return {
          transform: `scale(${Math.max(zoomLevel, 1.32)}) translateY(-10%)`,
          transformOrigin: "50% 66%",
        };
      case "shoes":
        return {
          transform: `scale(${Math.max(zoomLevel, 1.5)}) translateY(-22%)`,
          transformOrigin: "50% 90%",
        };
      case "full":
      default:
        return {
          transform: `scale(${zoomLevel})`,
          transformOrigin: "center center",
        };
    }
  };

  const isDarkStage = studioTheme === "dark";
  const stageBgClass =
    studioTheme === "dark"
      ? "bg-gradient-to-b from-stone-900 via-neutral-950 to-black border-stone-800 text-white"
      : studioTheme === "warm"
      ? "bg-gradient-to-b from-[#F5EFE6] via-[#F0E8DC] to-[#E2D6C5] border-amber-200/80 text-stone-900"
      : "bg-gradient-to-b from-[#F6F5F2] via-[#FAF9F7] to-[#EAE6DF] border-stone-200 text-stone-900";

  const avatarPngSrc = `/trial-room/avatars/${currentAvatar}.png`;

  // Render a single 2D transparent overlay layer anchored to photorealistic model landmarks
  const render2DLayer = (cat: TryOnCategory) => {
    const item = selectedItems[cat];
    if (!item || imgErrorMap[cat]) return null;

    const resolved = resolveEffectiveOverlay(item, currentAvatar as TryOnAvatarGender);
    if (!resolved.overlayUrl) return null;

    const isFullCanvas = isLegacyFullCanvasOverlayUrl(resolved.overlayUrl);
    const anchor = MODEL_ANATOMICAL_ANCHORS[currentAvatar as TryOnAvatarGender][cat];
    const prodOffset = item.product.tryOnOffset || { x: 0, y: 0 };
    const userAdj = fitAdjustments[cat] || { x: 0, y: 0, scale: 1 };

    const effectiveX = prodOffset.x + userAdj.x;
    const effectiveY = prodOffset.y + userAdj.y;
    const effectiveScale = (item.product.tryOnScale || 1) * userAdj.scale;

    const baseZ = getTryOnLayerZIndex(cat, item.product.tryOnZIndex);
    const effectiveZ = cat === "clothing" && topTucked ? 18 : baseZ;
    const isSelectedForAdjust = showFitPanel && adjustTargetCat === cat;

    if (isFullCanvas) {
      return (
        <div
          key={`${cat}-full-${resolved.overlayUrl.slice(0, 40)}`}
          onPointerDown={(e) => handleLayerDragStart(cat, e)}
          onPointerMove={handleLayerDragMove}
          onPointerUp={handleLayerDragEnd}
          onPointerCancel={handleLayerDragEnd}
          className={`absolute inset-0 w-full h-full flex items-center justify-center transition-transform duration-150 ${
            showFitPanel ? "cursor-grab active:cursor-grabbing" : "pointer-events-none"
          }`}
          style={{
            zIndex: effectiveZ,
            transform: `translate(${effectiveX}%, ${effectiveY}%) scale(${effectiveScale})`,
          }}
        >
          <img
            src={resolved.overlayUrl}
            alt={item.product.name}
            onError={() => setImgErrorMap((prev) => ({ ...prev, [cat]: true }))}
            className="w-full h-full object-contain pointer-events-none drop-shadow-sm"
          />
        </div>
      );
    }

    return (
      <div
        key={`${cat}-cutout-${resolved.overlayUrl.slice(0, 40)}`}
        onPointerDown={(e) => handleLayerDragStart(cat, e)}
        onPointerMove={handleLayerDragMove}
        onPointerUp={handleLayerDragEnd}
        onPointerCancel={handleLayerDragEnd}
        className={`absolute flex items-start justify-center transition-transform duration-150 ${
          showFitPanel
            ? `cursor-grab active:cursor-grabbing ${
                isSelectedForAdjust
                  ? "ring-2 ring-orange-500/80 ring-dashed rounded-xl bg-orange-500/5"
                  : ""
              }`
            : "pointer-events-none"
        }`}
        style={{
          zIndex: effectiveZ,
          left: `${anchor.pctCenterX + effectiveX}%`,
          top: `${anchor.pctTopY + effectiveY}%`,
          width: `${anchor.pctWidth * effectiveScale}%`,
          height: `${anchor.pctMaxHeight * effectiveScale}%`,
          transform: "translateX(-50%)",
        }}
      >
        <img
          src={resolved.overlayUrl}
          alt={item.product.name}
          onError={() => setImgErrorMap((prev) => ({ ...prev, [cat]: true }))}
          className="max-w-full max-h-full w-auto h-auto object-contain pointer-events-none drop-shadow-md"
        />
      </div>
    );
  };

  const activeAdjustValues = fitAdjustments[adjustTargetCat] || { x: 0, y: 0, scale: 1 };

  return (
    <div
      className={`relative flex flex-col items-center justify-between rounded-3xl border transition-all duration-300 overflow-hidden shadow-lg ${stageBgClass} ${
        isFullscreen
          ? "fixed inset-0 z-50 rounded-none w-screen h-screen p-4 sm:p-6"
          : "w-full min-h-[610px] sm:min-h-[690px] p-3 sm:p-4"
      }`}
    >
      {/* Studio Cyclorama Floor Gradient */}
      <div
        className={`absolute inset-x-0 bottom-0 h-28 pointer-events-none ${
          isDarkStage
            ? "bg-gradient-to-t from-black/80 via-stone-900/20 to-transparent"
            : "bg-gradient-to-t from-stone-400/25 via-stone-200/15 to-transparent"
        }`}
      />

      {/* TOP STUDIO TOOLBAR: View Mode (2D Studio vs Realistic AI) + Camera + Backdrop + Fullscreen */}
      <div className="relative z-20 w-full flex flex-wrap items-center justify-between gap-2">
        {/* View Mode Switcher */}
        <div
          className={`inline-flex items-center p-1 rounded-2xl border backdrop-blur-md shadow-xs ${
            isDarkStage
              ? "bg-stone-900/90 border-stone-700"
              : "bg-white/90 border-stone-200/90"
          }`}
          role="tablist"
          aria-label="Fitting Room View Mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "2d"}
            disabled={useCustomPhoto}
            onClick={() => {
              dispatch(setViewMode("2d"));
              setCompareBase(false);
            }}
            title={
              useCustomPhoto
                ? "Your uploaded photo uses Photorealistic AI Try-On"
                : "Instant 2D Studio layering"
            }
            className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] font-extrabold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              viewMode === "2d"
                ? "bg-stone-900 text-white dark:bg-white dark:text-stone-900 shadow-xs"
                : isDarkStage
                ? "text-stone-300 hover:text-white"
                : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <Squares2X2Icon className="size-3.5" aria-hidden="true" />
            <span>2D Studio</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "ai"}
            onClick={() => dispatch(setViewMode("ai"))}
            className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] font-extrabold transition flex items-center gap-1.5 cursor-pointer ${
              viewMode === "ai"
                ? "bg-gradient-to-r from-orange-600 to-amber-600 text-white shadow-xs"
                : isDarkStage
                ? "text-orange-300 hover:text-white"
                : "text-orange-700 hover:bg-orange-50"
            }`}
          >
            <SparklesIcon className="size-3.5" aria-hidden="true" />
            <span>Realistic AI</span>
            {activeAiRender && (
              <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Camera Presets + Backdrop Swatches + Fullscreen */}
        <div
          className={`flex items-center gap-1 p-1 rounded-2xl border backdrop-blur-md shadow-xs ${
            isDarkStage
              ? "bg-stone-900/90 border-stone-700"
              : "bg-white/90 border-stone-200/90"
          }`}
        >
          {viewMode === "2d" && (
            <>
              {(
                [
                  { id: "full", label: "Full" },
                  { id: "head", label: "Head" },
                  { id: "torso", label: "Top" },
                  { id: "bottoms", label: "Legs" },
                  { id: "shoes", label: "Feet" },
                ] as { id: CameraViewPreset; label: string }[]
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={viewPreset === preset.id}
                  onClick={() => dispatch(setViewPreset(preset.id))}
                  className={`px-2 py-1 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                    viewPreset === preset.id
                      ? "bg-orange-600 text-white shadow-xs"
                      : isDarkStage
                      ? "text-stone-400 hover:text-white hover:bg-stone-800"
                      : "text-stone-600 hover:text-stone-900 hover:bg-stone-100"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              <div
                className={`h-4 w-px mx-0.5 ${isDarkStage ? "bg-stone-700" : "bg-stone-200"}`}
              />
            </>
          )}

          {/* 3 Editorial Backdrop Swatches */}
          <div className="flex items-center gap-1 px-1" role="group" aria-label="Studio backdrop">
            {STUDIO_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-label={t.label}
                aria-pressed={studioTheme === t.id}
                title={t.label}
                onClick={() => dispatch(setStudioTheme(t.id))}
                className={`size-5 rounded-full border-2 transition cursor-pointer ${t.dotClass} ${
                  studioTheme === t.id ? "ring-2 ring-orange-500 scale-110" : "opacity-75 hover:opacity-100"
                }`}
              />
            ))}
          </div>

          <div
            className={`h-4 w-px mx-0.5 ${isDarkStage ? "bg-stone-700" : "bg-stone-200"}`}
          />

          <button
            type="button"
            onClick={() => dispatch(toggleFullscreen())}
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen Mirror"}
            aria-label={isFullscreen ? "Exit Fullscreen" : "Fullscreen Mirror"}
            className={`p-1.5 rounded-xl transition cursor-pointer ${
              isDarkStage
                ? "text-stone-300 hover:bg-stone-800 hover:text-orange-400"
                : "text-stone-600 hover:bg-stone-100 hover:text-orange-600"
            }`}
          >
            {isFullscreen ? (
              <ArrowsPointingInIcon className="size-4" aria-hidden="true" />
            ) : (
              <ArrowsPointingOutIcon className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* MAIN STUDIO MIRROR STAGE */}
      <div className="relative flex-1 w-full flex flex-col items-center justify-center overflow-hidden py-2">
        {viewMode === "ai" ? (
          /* ================= PHOTOREALISTIC AI TRY-ON STAGE ================= */
          <div className="relative w-full h-full flex flex-col items-center justify-center">
            <div
              className="relative w-[280px] sm:w-[330px] md:w-[350px] aspect-[9/16] max-h-[60vh] rounded-2xl overflow-hidden flex items-center justify-center transition-transform duration-300"
              style={getStageTransform()}
            >
              {/* Generating Loader */}
              {generatingAi ? (
                <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 text-center bg-black/55 backdrop-blur-md text-white rounded-2xl">
                  <div className="size-14 rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center shadow-lg shadow-orange-600/30 mb-4 animate-pulse">
                    <SparklesIcon className="size-7 text-white" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-black tracking-tight">
                    Dressing Your Look in Studio AI
                  </p>
                  <p
                    className="text-xs text-stone-200 mt-1.5 min-h-[2rem]"
                    aria-live="polite"
                  >
                    {AI_LOADING_STEPS[loadingStepIdx]}
                  </p>
                  <progress
                    aria-label="Generating photorealistic try-on image"
                    className="w-44 h-1.5 mt-3 rounded-full overflow-hidden accent-orange-500"
                  />
                </div>
              ) : null}

              {/* Show Base Photo or AI Render */}
              {compareBase || (!activeAiRender && !latestCachedAiRender) ? (
                <img
                  src={useCustomPhoto && customUserPhoto ? customUserPhoto : avatarPngSrc}
                  alt={useCustomPhoto ? "Your uploaded base photo" : `${currentAvatar} studio base model`}
                  className="w-full h-full object-contain drop-shadow-xl"
                />
              ) : (
                <img
                  src={
                    activeAiRender
                      ? activeAiRender.imageDataUrl
                      : latestCachedAiRender!.entry.imageDataUrl
                  }
                  alt="Photorealistic AI virtual try-on outfit render"
                  className="w-full h-full object-contain rounded-2xl shadow-2xl"
                />
              )}

              {/* Stale or Prompt Overlay when AI image needs rendering */}
              {!generatingAi && !activeAiRender && equippedCount > 0 && (
                <div className="absolute inset-x-3 bottom-3 z-20 p-3 rounded-2xl bg-black/75 backdrop-blur-md border border-white/15 text-white text-center space-y-2 shadow-2xl">
                  <p className="text-[11px] font-semibold text-stone-200">
                    {latestCachedAiRender
                      ? "Outfit changed — re-render to see your updated look realistically."
                      : `Ready to drape ${equippedCount} ${equippedCount === 1 ? "item" : "items"} with real fabric folds & lighting.`}
                  </p>
                  {aiError && (
                    <div className="space-y-2" role="alert">
                      <p className="text-[11px] text-rose-300 font-semibold leading-snug">
                        {aiError}
                      </p>
                      {!useCustomPhoto && itemsNeedingAiOnly.length > 0 && (
                        <button
                          type="button"
                          onClick={handleExtractMissing2DNeural}
                          className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold transition cursor-pointer"
                        >
                          Switch to Free Neural 2D Cutout Instead
                        </button>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleRenderAiTryOn}
                    className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-orange-600 to-amber-500 hover:from-orange-500 hover:to-amber-400 text-white text-xs font-extrabold shadow-lg transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <SparklesIcon className="size-4" aria-hidden="true" />
                    <span>
                      {latestCachedAiRender ? "Re-Render Updated AI Look" : "Render Realistic AI Look"}
                    </span>
                  </button>
                </div>
              )}

              {/* Compare Base Badge */}
              {activeAiRender && !generatingAi && (
                <button
                  type="button"
                  aria-pressed={compareBase}
                  onClick={() => setCompareBase((prev) => !prev)}
                  className="absolute top-2.5 right-2.5 z-20 px-2.5 py-1 rounded-full bg-black/70 hover:bg-black/85 backdrop-blur-md text-white text-[10px] font-bold flex items-center gap-1 border border-white/20 transition cursor-pointer"
                >
                  <EyeIcon className="size-3.5" aria-hidden="true" />
                  <span>{compareBase ? "Show AI Look" : "Compare Before"}</span>
                </button>
              )}
            </div>

            {/* Fit Style + AI Disclaimer Bar */}
            <div className="relative z-20 mt-2 flex flex-wrap items-center justify-center gap-2 text-[11px]">
              <div
                className={`inline-flex items-center gap-1 p-0.5 rounded-xl border ${
                  isDarkStage
                    ? "bg-stone-900/90 border-stone-700"
                    : "bg-white/90 border-stone-200"
                }`}
                role="group"
                aria-label="Garment fit drape style"
              >
                {(["slim", "regular", "relaxed"] as OutfitFitStyle[]).map((style) => (
                  <button
                    key={style}
                    type="button"
                    aria-pressed={fitStyle === style}
                    onClick={() => dispatch(setFitStyle(style))}
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-bold capitalize transition cursor-pointer ${
                      fitStyle === style
                        ? "bg-orange-600 text-white"
                        : isDarkStage
                        ? "text-stone-400 hover:text-white"
                        : "text-stone-600 hover:text-stone-900"
                    }`}
                  >
                    {style}
                  </button>
                ))}
              </div>

              {selectedItems.clothing && selectedItems.bottoms && (
                <button
                  type="button"
                  aria-pressed={topTucked}
                  onClick={() => dispatch(toggleTopTucked())}
                  className={`px-2.5 py-1 rounded-xl border text-[10px] font-bold transition cursor-pointer ${
                    topTucked
                      ? "bg-stone-900 text-white border-stone-900 dark:bg-white dark:text-stone-900"
                      : isDarkStage
                      ? "bg-stone-900/90 border-stone-700 text-stone-300"
                      : "bg-white/90 border-stone-200 text-stone-700"
                  }`}
                >
                  {topTucked ? "Top: Tucked In" : "Top: Untucked"}
                </button>
              )}
            </div>

            {activeAiRender && (
              <p className="mt-1 text-[10px] text-stone-500 dark:text-neutral-400 text-center">
                AI-generated styling preview ({activeAiRender.modelUsed}). Actual garment drape &amp; shade may vary slightly.
              </p>
            )}
          </div>
        ) : (
          /* ================= INSTANT 2D PHOTOREALISTIC STUDIO STAGE ================= */
          <>
            <div
              className={`relative transition-all duration-300 ease-out flex items-center justify-center select-none ${
                snapTriggered ? "scale-[1.01]" : ""
              }`}
              style={getStageTransform()}
            >
              <div
                ref={stageRef}
                className="relative w-[260px] sm:w-[300px] md:w-[320px] aspect-[1/2] max-h-[60vh]"
              >
                {/* Ground contact shadow under model feet */}
                <div
                  className="absolute left-1/2 -translate-x-1/2 bottom-[2.2%] w-[48%] h-[2.4%] rounded-full bg-black/20 blur-xs pointer-events-none z-0"
                  aria-hidden="true"
                />

                {/* LAYER 1: Photorealistic Studio Base Model */}
                <img
                  src={avatarPngSrc}
                  alt={`${currentAvatar} photorealistic studio model`}
                  className="absolute inset-0 w-full h-full object-contain pointer-events-none z-10 transition-opacity duration-200"
                  loading="eager"
                />

                {/* LAYER 2–6: Calibrated Transparent Cutout Layers */}
                {ALL_TRYON_CATEGORIES.map((cat) => render2DLayer(cat))}
              </div>
            </div>

            {/* Clean prompt badge when equipped item has no 2D cutout yet -> Free Neural 2D OR Realistic AI */}
            {itemsNeedingAiOnly.length > 0 && (
              <div
                className={`relative z-20 mt-2 px-3 py-2.5 rounded-2xl border backdrop-blur-md shadow-sm flex flex-wrap items-center justify-center gap-2 max-w-md text-xs ${
                  isDarkStage
                    ? "bg-stone-900/90 border-orange-500/40 text-stone-200"
                    : "bg-white/95 border-orange-200 text-stone-700"
                }`}
              >
                <span className="text-[11px] font-medium text-center w-full">
                  {extractingNeural ? (
                    <span className="text-orange-600 dark:text-orange-400 font-bold">
                      {neuralProgressMsg || "Running neural garment cutout..."}
                    </span>
                  ) : (
                    <>
                      <strong>
                        {itemsNeedingAiOnly.map((c) => CATEGORY_LABELS[c]).join(" & ")}
                      </strong>{" "}
                      has no saved 2D cutout yet
                    </>
                  )}
                </span>
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  <button
                    type="button"
                    disabled={extractingNeural}
                    onClick={handleExtractMissing2DNeural}
                    className="px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-black dark:bg-white dark:text-stone-900 text-white text-[11px] font-extrabold shadow-xs transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {extractingNeural ? (
                      <ArrowPathIcon className="size-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <SparklesIcon className="size-3.5 text-emerald-400 dark:text-emerald-600" aria-hidden="true" />
                    )}
                    <span>{extractingNeural ? "Cutting..." : "Try in 2D (Free Neural AI)"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={extractingNeural}
                    onClick={handleRenderAiTryOn}
                    className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-700 hover:to-amber-700 text-white text-[11px] font-extrabold shadow-xs transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <SparklesIcon className="size-3.5" aria-hidden="true" />
                    <span>Realistic AI Look</span>
                  </button>
                </div>
              </div>
            )}

            {/* FLOATING 2D ADJUST FIT PANEL */}
            {showFitPanel && equippedCount > 0 && (
              <div
                className={`absolute bottom-2 left-1/2 -translate-x-1/2 z-30 w-[94%] max-w-sm p-3.5 rounded-2xl border shadow-2xl backdrop-blur-md space-y-2.5 text-xs ${
                  isDarkStage
                    ? "bg-stone-900/95 border-stone-700 text-white"
                    : "bg-white/95 border-stone-200 text-stone-800"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 flex-wrap">
                    {equippedSlots.map((cat) => {
                      const active = adjustTargetCat === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setAdjustTargetCat(cat)}
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                            active
                              ? "bg-orange-600 text-white"
                              : isDarkStage
                              ? "bg-stone-800 text-stone-300 hover:bg-stone-700"
                              : "bg-stone-100 text-stone-700 hover:bg-stone-200"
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
                    aria-label="Close Fit Adjuster"
                    className="p-1 rounded-lg hover:bg-stone-200/60 dark:hover:bg-stone-800 cursor-pointer"
                  >
                    <XMarkIcon className="size-4" aria-hidden="true" />
                  </button>
                </div>

                {selectedItems[adjustTargetCat] && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label="Move left"
                          onClick={() =>
                            dispatch(
                              adjustItemFit({
                                category: adjustTargetCat,
                                x: activeAdjustValues.x - 1,
                              })
                            )
                          }
                          className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 hover:border-orange-400 cursor-pointer"
                        >
                          <ChevronLeftIcon className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label="Move up"
                          onClick={() =>
                            dispatch(
                              adjustItemFit({
                                category: adjustTargetCat,
                                y: activeAdjustValues.y - 1,
                              })
                            )
                          }
                          className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 hover:border-orange-400 cursor-pointer"
                        >
                          <ChevronUpIcon className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label="Move down"
                          onClick={() =>
                            dispatch(
                              adjustItemFit({
                                category: adjustTargetCat,
                                y: activeAdjustValues.y + 1,
                              })
                            )
                          }
                          className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 hover:border-orange-400 cursor-pointer"
                        >
                          <ChevronDownIcon className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label="Move right"
                          onClick={() =>
                            dispatch(
                              adjustItemFit({
                                category: adjustTargetCat,
                                x: activeAdjustValues.x + 1,
                              })
                            )
                          }
                          className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 hover:border-orange-400 cursor-pointer"
                        >
                          <ChevronRightIcon className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="flex items-center gap-2 flex-1">
                        <label
                          htmlFor="canvas-fit-scale"
                          className="text-[10px] font-bold uppercase text-stone-500"
                        >
                          Size
                        </label>
                        <input
                          id="canvas-fit-scale"
                          type="range"
                          min={0.7}
                          max={1.4}
                          step={0.04}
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

                    <div className="flex items-center justify-between pt-1 border-t border-stone-200/70 dark:border-stone-800 text-[10px]">
                      <span className="text-stone-500">Drag item directly on model</span>
                      <div className="flex items-center gap-2">
                        {selectedItems.clothing && selectedItems.bottoms && (
                          <button
                            type="button"
                            onClick={() => dispatch(toggleTopTucked())}
                            className="font-bold text-stone-700 dark:text-stone-300 hover:text-orange-600 cursor-pointer"
                          >
                            {topTucked ? "Untuck Top" : "Tuck Top"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => dispatch(resetItemFit(adjustTargetCat))}
                          className="font-bold text-orange-600 hover:underline cursor-pointer"
                        >
                          Reset Fit
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* BOTTOM STUDIO ACTION DOCK */}
      <div className="relative z-20 w-full space-y-2 pt-2">
        {/* Primary Realistic AI Try-On Action Strip */}
        {equippedCount > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={generatingAi}
              onClick={handleRenderAiTryOn}
              className="flex-1 py-2.5 px-4 rounded-2xl bg-gradient-to-r from-orange-600 via-orange-600 to-amber-500 hover:from-orange-700 hover:to-amber-600 text-white text-xs font-extrabold shadow-md shadow-orange-600/25 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {generatingAi ? (
                <>
                  <ArrowPathIcon className="size-4 animate-spin" aria-hidden="true" />
                  <span>Rendering Photorealistic AI Try-On...</span>
                </>
              ) : activeAiRender && viewMode === "ai" ? (
                <>
                  <SparklesIcon className="size-4" aria-hidden="true" />
                  <span>Viewing Realistic AI Look ({activeAiRender.dressedItemsCount} items draped)</span>
                </>
              ) : (
                <>
                  <SparklesIcon className="size-4" aria-hidden="true" />
                  <span>
                    {useCustomPhoto
                      ? `Render Realistic Look on My Photo (${equippedCount})`
                      : activeAiRender
                      ? "View Cached Realistic AI Look"
                      : `Render Realistic AI Try-On (${equippedCount} ${equippedCount === 1 ? "item" : "items"})`}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={downloading || generatingAi}
              onClick={handleDownloadSnapshot}
              title="Download Look Snapshot (PNG)"
              aria-label="Download Look Snapshot"
              className={`p-2.5 rounded-2xl border backdrop-blur-md transition cursor-pointer disabled:opacity-40 ${
                isDarkStage
                  ? "bg-stone-900/90 border-stone-700 text-stone-200 hover:border-orange-500"
                  : "bg-white/95 border-stone-200 text-stone-700 hover:border-orange-500 hover:text-orange-600"
              }`}
            >
              <ArrowDownTrayIcon className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Secondary Dock: Clear, Zoom, Adjust Fit, Save */}
        <div
          className={`w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl border backdrop-blur-md shadow-xs ${
            isDarkStage
              ? "bg-stone-900/95 border-stone-800 text-white"
              : "bg-white/95 border-stone-200/90 text-stone-800"
          }`}
        >
          <button
            type="button"
            onClick={() => dispatch(clearLook())}
            disabled={equippedCount === 0}
            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
              isDarkStage
                ? "hover:bg-rose-950/60 hover:text-rose-400 text-stone-300"
                : "hover:bg-rose-50 hover:text-rose-600 text-stone-600"
            }`}
          >
            <ArrowPathIcon className="size-3.5" aria-hidden="true" />
            <span>Clear</span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => dispatch(zoomOut())}
              disabled={zoomLevel <= 0.85}
              aria-label="Zoom Out"
              className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-30 transition cursor-pointer"
            >
              <MagnifyingGlassMinusIcon className="size-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => {
                dispatch(resetZoom());
                dispatch(setViewPreset("full"));
              }}
              title="Reset Zoom"
              className="px-2 py-0.5 rounded-lg text-[11px] font-mono font-bold hover:bg-stone-100 dark:hover:bg-stone-800 transition cursor-pointer"
            >
              {Math.round(zoomLevel * 100)}%
            </button>

            <button
              type="button"
              onClick={() => dispatch(zoomIn())}
              disabled={zoomLevel >= 1.85}
              aria-label="Zoom In"
              className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-30 transition cursor-pointer"
            >
              <MagnifyingGlassPlusIcon className="size-4" aria-hidden="true" />
            </button>

            {viewMode === "2d" && (
              <>
                <div
                  className={`h-4 w-px mx-1 ${isDarkStage ? "bg-stone-700" : "bg-stone-200"}`}
                />
                <button
                  type="button"
                  disabled={equippedCount === 0}
                  aria-pressed={showFitPanel}
                  onClick={() => setShowFitPanel((prev) => !prev)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                    showFitPanel
                      ? "bg-orange-600 text-white shadow-xs"
                      : isDarkStage
                      ? "bg-stone-800 hover:bg-stone-700 text-stone-200"
                      : "bg-stone-100 hover:bg-stone-200 text-stone-700"
                  }`}
                >
                  <ArrowsUpDownIcon className="size-3.5" aria-hidden="true" />
                  <span>Adjust 2D</span>
                </button>
              </>
            )}
          </div>

          {onOpenSaveLook ? (
            <button
              type="button"
              onClick={onOpenSaveLook}
              disabled={equippedCount === 0}
              className="px-3 py-1.5 rounded-xl bg-stone-900 dark:bg-orange-600 hover:bg-orange-600 text-white text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <BookmarkIcon className="size-3.5" aria-hidden="true" />
              <span>Save</span>
            </button>
          ) : (
            <span className="text-[11px] font-bold text-orange-600 dark:text-orange-400 px-2">
              {equippedCount}/5 Worn
            </span>
          )}
        </div>

        {/* Equipped Outfit Quick Chips */}
        {equippedCount > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {equippedSlots.map((cat) => {
              const item = selectedItems[cat]!;
              return (
                <div
                  key={cat}
                  className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full border text-[11px] font-semibold shadow-2xs ${
                    isDarkStage
                      ? "bg-stone-900/90 border-stone-700 text-white"
                      : "bg-white/95 border-stone-200 text-stone-800"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      dispatch(setActiveCategory(cat));
                      setAdjustTargetCat(cat);
                      if (viewMode === "2d") setShowFitPanel(true);
                    }}
                    className="flex items-center gap-1 hover:text-orange-600 transition cursor-pointer"
                  >
                    <span className="font-extrabold text-orange-600 dark:text-orange-400">
                      {CATEGORY_LABELS[cat]}:
                    </span>
                    <span className="truncate max-w-[120px]">{item.product.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => dispatch(removeItem(cat))}
                    aria-label={`Remove ${item.product.name}`}
                    className="size-4 rounded-full hover:bg-rose-100 dark:hover:bg-rose-950/60 text-stone-400 hover:text-rose-600 transition flex items-center justify-center cursor-pointer"
                  >
                    <XMarkIcon className="size-3 stroke-2" aria-hidden="true" />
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
