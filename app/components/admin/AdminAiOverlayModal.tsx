import React, { useState, useEffect, useCallback } from "react";
import { Dialog, DialogPanel, DialogTitle, Transition, TransitionChild } from "@headlessui/react";
import {
  SparklesIcon,
  XMarkIcon,
  CheckIcon,
  ArrowPathIcon,
  AdjustmentsHorizontalIcon,
  PhotoIcon,
  EyeIcon,
  ArrowsPointingOutIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import {
  removeBackgroundFromImageElement,
  createMannequinFittedOverlay,
  trimTransparentCanvasMargins,
  type AiOverlayAnalysis,
} from "~/services/aiOverlayService";
import type { TryOnCategory, TryOnAvatarGender } from "~/firebase";

interface AdminAiOverlayModalProps {
  isOpen: boolean;
  onClose: () => void;
  availableImages: string[];
  productName: string;
  currentOverlay?: string;
  onApplyOverlay: (result: {
    overlayUrl: string;
    category: TryOnCategory;
    compatibleAvatars: TryOnAvatarGender[];
    scale: number;
    zIndex?: number;
  }) => void;
}

export const AdminAiOverlayModal: React.FC<AdminAiOverlayModalProps> = ({
  isOpen,
  onClose,
  availableImages,
  productName,
  currentOverlay,
  onApplyOverlay,
}) => {
  const [selectedSourceImage, setSelectedSourceImage] = useState<string>("");
  const [customImageUrl, setCustomImageUrl] = useState<string>("");

  const [loading, setLoading] = useState(false);
  const [stepMessage, setStepMessage] = useState<string>("");

  const [rawProxiedImage, setRawProxiedImage] = useState<string>("");
  const [croppedCutoutUrl, setCroppedCutoutUrl] = useState<string>("");
  const [fitted400x800Url, setFitted400x800Url] = useState<string>("");
  const [aiAnalysis, setAiAnalysis] = useState<AiOverlayAnalysis | null>(null);

  // Fine-tuning settings
  const [category, setCategory] = useState<TryOnCategory>("clothing");
  const [compatibleAvatars, setCompatibleAvatars] = useState<TryOnAvatarGender[]>([
    "male",
    "female",
  ]);
  const [scale, setScale] = useState<number>(1.0);
  const [offsetY, setOffsetY] = useState<number>(0);
  const [offsetX, setOffsetX] = useState<number>(0);
  const [tolerance, setTolerance] = useState<number>(32);
  const [previewAvatar, setPreviewAvatar] = useState<TryOnAvatarGender>("male");
  const [activeTab, setActiveTab] = useState<"mannequin" | "cutout">("mannequin");
  const [showGuides, setShowGuides] = useState<boolean>(true);

  // Pick first available image on open and safely trim any existing 400x800 overlay margins
  useEffect(() => {
    if (isOpen) {
      const valid = availableImages.filter((img) => img && img.trim().length > 0);
      if (valid.length > 0) {
        setSelectedSourceImage(valid[0]);
      }
      if (currentOverlay) {
        setFitted400x800Url(currentOverlay);
        setCroppedCutoutUrl("");
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          const trimmed = trimTransparentCanvasMargins(img);
          if (trimmed) {
            setCroppedCutoutUrl(trimmed);
          }
        };
        img.src = currentOverlay;
      }
    }
  }, [isOpen, availableImages, currentOverlay]);

  // Re-composite onto 400x800 mannequin canvas
  const updateFittedCanvas = useCallback(
    (cutoutSrc: string, cat: TryOnCategory, s: number, x: number, y: number, av: TryOnAvatarGender) => {
      if (!cutoutSrc) return;
      const img = new Image();
      img.onload = () => {
        try {
          const fitted = createMannequinFittedOverlay(img, {
            category: cat,
            scale: s,
            offsetX: x,
            offsetY: y,
            avatarGender: av,
          });
          setFitted400x800Url(fitted.dataUrl);
        } catch (err) {
          console.warn("Fitted canvas error:", err);
        }
      };
      img.src = cutoutSrc;
    },
    []
  );

  // Auto update fitting when sliders change
  useEffect(() => {
    if (croppedCutoutUrl) {
      updateFittedCanvas(croppedCutoutUrl, category, scale, offsetX, offsetY, previewAvatar);
    }
  }, [croppedCutoutUrl, category, scale, offsetX, offsetY, previewAvatar, updateFittedCanvas]);

  // Re-run background removal with custom tolerance
  const handleRerunTolerance = (srcUrl: string, tol: number) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const res = removeBackgroundFromImageElement(img, {
          tolerance: tol,
          feather: 6,
          autoCrop: true,
          isolatePrimaryGarment: true,
          category,
          extractGarmentOnly: true,
          aiHints: aiAnalysis,
        });
        setCroppedCutoutUrl(res.croppedDataUrl);
        updateFittedCanvas(res.croppedDataUrl, category, scale, offsetX, offsetY, previewAvatar);
      } catch (err: unknown) {
        const error = err as Error;
        toast.error(`Background removal error: ${error.message}`);
      }
    };
    img.src = srcUrl;
  };

  const handleGenerateOverlay = async () => {
    const targetUrl = customImageUrl.trim() || selectedSourceImage;
    if (!targetUrl) {
      toast.error("Please select or enter a product image.");
      return;
    }

    setLoading(true);
    setStepMessage("Analyzing garment anatomy with Gemini Vision AI...");

    try {
      // 1. Server proxy fetch to bypass browser CORS & run Gemini vision
      const res = await fetch("/api/ai/create-overlay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageUrl: targetUrl,
          productName,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "Failed to analyze image with AI.");
      }

      setStepMessage("Isolating garment & draping onto mannequin...");
      const analysis: AiOverlayAnalysis = data.analysis;
      setAiAnalysis(analysis);

      // Pre-fill fields from AI recommendations
      setCategory(analysis.category);
      setCompatibleAvatars(analysis.compatibleAvatars);
      const recommendedScale = analysis.recommendedScale || 1.0;
      setScale(recommendedScale);
      setOffsetY(0);
      setOffsetX(0);

      // 2. Perform client-side background removal & tight auto-crop
      const proxiedDataUrl = data.dataUrl;
      setRawProxiedImage(proxiedDataUrl);

      const img = new Image();
      img.onload = () => {
        try {
          const cutout = removeBackgroundFromImageElement(img, {
            tolerance,
            feather: 6,
            autoCrop: true,
            isolatePrimaryGarment: true,
            category: analysis.category,
            extractGarmentOnly: true,
            aiHints: analysis,
          });
          setCroppedCutoutUrl(cutout.croppedDataUrl);

          // 3. Composite onto standardized 400x800 fashion model canvas
          updateFittedCanvas(
            cutout.croppedDataUrl,
            analysis.category,
            recommendedScale,
            0,
            0,
            previewAvatar
          );

          setLoading(false);
          setStepMessage("");
          setActiveTab("mannequin");
          toast.success("✨ Garment isolated & draped on model!");
        } catch (err: unknown) {
          const error = err as Error;
          setLoading(false);
          toast.error(`Background removal failed: ${error.message}`);
        }
      };
      img.onerror = () => {
        setLoading(false);
        toast.error("Could not load image buffer for background removal.");
      };
      img.src = proxiedDataUrl;
    } catch (err: unknown) {
      const error = err as Error;
      setLoading(false);
      setStepMessage("");
      toast.error(error.message || "Failed to generate overlay.");
    }
  };

  const handleApply = () => {
    const finalOverlay = fitted400x800Url || croppedCutoutUrl;
    if (!finalOverlay) {
      toast.error("Generate or upload a 2D overlay first.");
      return;
    }

    onApplyOverlay({
      overlayUrl: finalOverlay,
      category,
      compatibleAvatars,
      scale,
      zIndex: aiAnalysis?.suggestedZIndex,
    });

    toast.success("2D Virtual Trial Room overlay applied to product!");
    onClose();
  };

  const allAvailable = availableImages.filter((img) => Boolean(img && img.trim()));

  return (
    <Transition show={isOpen} as={React.Fragment}>
      <Dialog as="div" className="relative z-50" onClose={onClose}>
        <TransitionChild
          as={React.Fragment}
          enter="ease-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-200"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-black/75 backdrop-blur-xs" />
        </TransitionChild>

        <div className="fixed inset-0 z-50 overflow-y-auto p-4 sm:p-6 flex items-center justify-center">
          <TransitionChild
            as={React.Fragment}
            enter="ease-out duration-300"
            enterFrom="opacity-0 scale-95"
            enterTo="opacity-100 scale-100"
            leave="ease-in duration-200"
            leaveFrom="opacity-100 scale-100"
            leaveTo="opacity-0 scale-95"
          >
            <DialogPanel className="w-full max-w-5xl bg-white dark:bg-neutral-900 rounded-3xl shadow-2xl border border-stone-200 dark:border-neutral-800 overflow-hidden flex flex-col max-h-[92vh]">
              {/* Modal Header */}
              <div className="p-4 sm:p-6 border-b border-stone-200 dark:border-neutral-800 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="size-10 rounded-2xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 flex items-center justify-center">
                    <SparklesIcon className="size-5" />
                  </div>
                  <div>
                    <DialogTitle className="text-lg font-black text-gray-900 dark:text-white">
                      AI 2D Overlay Generator & Dress-Up Studio
                    </DialogTitle>
                    <p className="text-xs text-stone-500 dark:text-neutral-400">
                      Transform standard product photos into wearable 2D trial-room transparent garments with Gemini AI.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-neutral-800 text-stone-500 transition cursor-pointer"
                >
                  <XMarkIcon className="size-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-4 sm:p-6 overflow-y-auto flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left Column: Image Selection & Fit Adjustment Sliders (5 cols) */}
                <div className="lg:col-span-5 space-y-4">
                  {/* Select Product Image */}
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-stone-700 dark:text-neutral-300 mb-2">
                      1. Select Source Product Photo
                    </label>

                    {allAvailable.length > 0 ? (
                      <div className="grid grid-cols-3 gap-2 mb-2">
                        {allAvailable.map((imgUrl, idx) => {
                          const isSelected = selectedSourceImage === imgUrl && !customImageUrl;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                setSelectedSourceImage(imgUrl);
                                setCustomImageUrl("");
                              }}
                              className={`relative aspect-square rounded-xl overflow-hidden border-2 transition cursor-pointer ${
                                isSelected
                                  ? "border-orange-600 ring-2 ring-orange-500/20"
                                  : "border-stone-200 dark:border-neutral-800 opacity-70 hover:opacity-100"
                              }`}
                            >
                              <img
                                src={imgUrl}
                                alt={`Option ${idx + 1}`}
                                className="w-full h-full object-cover"
                              />
                              {isSelected && (
                                <div className="absolute top-1 right-1 size-4 rounded-full bg-orange-600 text-white flex items-center justify-center">
                                  <CheckIcon className="size-2.5 stroke-3" />
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    {/* Or enter custom image URL */}
                    <div className="mt-2">
                      <span className="text-[11px] text-stone-500 dark:text-neutral-400 font-medium">
                        Or enter image URL:
                      </span>
                      <input
                        type="text"
                        value={customImageUrl}
                        onChange={(e) => setCustomImageUrl(e.target.value)}
                        placeholder="https://.../hoodie.jpg"
                        className="w-full mt-1 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-800 text-xs text-gray-900 dark:text-white outline-none focus:border-orange-500"
                      />
                    </div>

                    {/* Photo Rules Quick Checklist */}
                    <div className="mt-3 p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/50 text-[11px] text-amber-950 dark:text-amber-200 space-y-1">
                      <p className="font-bold text-amber-900 dark:text-amber-300">
                        Admin Photo Rules for Best 2D Model Fit:
                      </p>
                      <ul className="list-disc pl-4 space-y-0.5 text-[10.5px] leading-snug">
                        <li>Use a straight front-facing <strong>ghost-mannequin / invisible-model</strong> shot (sleeves hanging down, no side twist).</li>
                        <li>Use a <strong>solid white or plain light studio backdrop</strong> (or transparent PNG) — avoid brick walls, hangers, or watermarks.</li>
                        <li>Upload <strong>1 single front view</strong> per slot (avoid front+back collages or props blocking collar/hem).</li>
                      </ul>
                    </div>
                  </div>

                  {/* Generate Button */}
                  <button
                    type="button"
                    onClick={handleGenerateOverlay}
                    disabled={loading || (!selectedSourceImage && !customImageUrl)}
                    className="w-full py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold shadow-md shadow-orange-600/20 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {loading ? (
                      <>
                        <ArrowPathIcon className="size-4 animate-spin" />
                        <span>{stepMessage || "Processing with AI..."}</span>
                      </>
                    ) : (
                      <>
                        <SparklesIcon className="size-4" />
                        <span>Generate 2D Wearable Overlay with AI</span>
                      </>
                    )}
                  </button>

                  {/* AI Detection Card */}
                  {aiAnalysis && (
                    <div className="p-3.5 rounded-2xl bg-orange-50/70 dark:bg-orange-950/30 border border-orange-200/80 dark:border-orange-900/60 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-orange-900 dark:text-orange-300 flex items-center gap-1">
                          <SparklesIcon className="size-3.5 text-orange-600" />
                          <span>Gemini Vision Detection:</span>
                        </span>
                        <span className="font-mono font-bold capitalize text-orange-700 dark:text-orange-400 text-[11px]">
                          {aiAnalysis.garmentType}
                        </span>
                      </div>

                      <div className="text-stone-600 dark:text-neutral-300 text-[11px] space-y-0.5">
                        <p>
                          <span className="font-bold">Category: </span>
                          <span className="capitalize">{category}</span> •{" "}
                          <span className="font-bold">Avatars: </span>
                          <span className="capitalize">{compatibleAvatars.join(", ")}</span>
                        </p>
                        {aiAnalysis.description && (
                          <p className="italic text-stone-500 dark:text-neutral-400">
                            &quot;{aiAnalysis.description}&quot;
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Garment Fit & Anatomical Alignment Controls */}
                  <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-neutral-800/60 border border-stone-200 dark:border-neutral-700 space-y-3">
                    <span className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                      <AdjustmentsHorizontalIcon className="size-4 text-stone-500" />
                      <span>Anatomical Fit & Position Tuning</span>
                    </span>

                    {/* Category Selection */}
                    <div>
                      <label className="block text-[11px] font-bold text-stone-600 dark:text-neutral-400 mb-1">
                        Garment Type:
                      </label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value as TryOnCategory)}
                        className="w-full px-2.5 py-1.5 rounded-xl border border-stone-300 dark:border-neutral-600 bg-white dark:bg-neutral-900 text-xs text-gray-900 dark:text-white"
                      >
                        <option value="clothing">Clothing (Hoodies, T-Shirts, Jackets, Dresses)</option>
                        <option value="shoes">Shoes & Sneakers (Pedestal Footwear)</option>
                        <option value="cap">Caps & Hats (Head Crown)</option>
                        <option value="glasses">Glasses & Eyewear (Face Bridge)</option>
                      </select>
                    </div>

                    {/* Scale Multiplier */}
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-stone-600 dark:text-neutral-400 mb-1">
                        <span>Garment Scale:</span>
                        <span className="font-mono text-orange-600">{scale.toFixed(2)}x</span>
                      </div>
                      <input
                        type="range"
                        min="0.75"
                        max="1.35"
                        step="0.02"
                        value={scale}
                        onChange={(e) => setScale(Number(e.target.value))}
                        className="w-full accent-orange-600 cursor-pointer"
                      />
                    </div>

                    {/* Vertical Nudge (Y Offset) */}
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-stone-600 dark:text-neutral-400 mb-1">
                        <span>Vertical Position (Neck / Torso Nudge):</span>
                        <span className="font-mono text-orange-600">{offsetY > 0 ? `+${offsetY}` : offsetY}px</span>
                      </div>
                      <input
                        type="range"
                        min="-50"
                        max="50"
                        step="2"
                        value={offsetY}
                        onChange={(e) => setOffsetY(Number(e.target.value))}
                        className="w-full accent-orange-600 cursor-pointer"
                      />
                    </div>

                    {/* Horizontal Nudge (X Offset) */}
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-stone-600 dark:text-neutral-400 mb-1">
                        <span>Horizontal Center Nudge:</span>
                        <span className="font-mono text-orange-600">{offsetX > 0 ? `+${offsetX}` : offsetX}px</span>
                      </div>
                      <input
                        type="range"
                        min="-30"
                        max="30"
                        step="1"
                        value={offsetX}
                        onChange={(e) => setOffsetX(Number(e.target.value))}
                        className="w-full accent-orange-600 cursor-pointer"
                      />
                    </div>

                    {/* Background Removal Tolerance */}
                    {rawProxiedImage && (
                      <div>
                        <div className="flex items-center justify-between text-[11px] font-bold text-stone-600 dark:text-neutral-400 mb-1">
                          <span>Background Tolerance:</span>
                          <span className="font-mono">{tolerance}%</span>
                        </div>
                        <input
                          type="range"
                          min="15"
                          max="55"
                          step="1"
                          value={tolerance}
                          onChange={(e) => {
                            const tol = Number(e.target.value);
                            setTolerance(tol);
                            handleRerunTolerance(rawProxiedImage, tol);
                          }}
                          className="w-full accent-orange-600 cursor-pointer"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Column: Live Mannequin Dressing Room Preview (7 cols) */}
                <div className="lg:col-span-7 flex flex-col justify-between space-y-3">
                  {/* View Controls & Avatar Switcher */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 dark:border-neutral-800 pb-2">
                    {/* Model Switcher */}
                    <div className="flex items-center gap-1">
                      <span className="text-[11px] font-bold text-stone-500 mr-1">Preview Model:</span>
                      {(["male", "female", "child"] as TryOnAvatarGender[]).map((av) => (
                        <button
                          key={av}
                          type="button"
                          onClick={() => setPreviewAvatar(av)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold capitalize transition cursor-pointer ${
                            previewAvatar === av
                              ? "bg-orange-600 text-white shadow-xs"
                              : "bg-stone-100 dark:bg-neutral-800 text-stone-600 dark:text-neutral-300 hover:bg-stone-200"
                          }`}
                        >
                          {av}
                        </button>
                      ))}
                    </div>

                    {/* Cutout vs Mannequin Tab + Alignment Guides */}
                    <div className="flex items-center gap-2">
                      {activeTab === "mannequin" && (
                        <button
                          type="button"
                          onClick={() => setShowGuides((g) => !g)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                            showGuides
                              ? "border-orange-500/60 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300"
                              : "border-stone-200 dark:border-neutral-700 text-stone-500 hover:text-stone-800"
                          }`}
                          title="Toggle collarbone, shoulder, and waist alignment guides"
                        >
                          {showGuides ? "Guides On" : "Guides Off"}
                        </button>
                      )}

                      <div className="flex items-center gap-1 bg-stone-100 dark:bg-neutral-800 p-0.5 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setActiveTab("mannequin")}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                            activeTab === "mannequin"
                              ? "bg-white dark:bg-neutral-900 text-orange-600 shadow-xs"
                              : "text-stone-500 hover:text-stone-800"
                          }`}
                        >
                          Worn on Model
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab("cutout")}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                            activeTab === "cutout"
                              ? "bg-white dark:bg-neutral-900 text-orange-600 shadow-xs"
                              : "text-stone-500 hover:text-stone-800"
                          }`}
                        >
                          Cutout PNG
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Stage Area */}
                  <div className="relative flex-1 min-h-[440px] rounded-2xl border border-stone-800 flex items-center justify-center overflow-hidden bg-gradient-to-b from-stone-900 via-stone-950 to-black p-4">
                    {/* Radial Stage Grid */}
                    <div className="absolute inset-0 opacity-20 bg-[radial-gradient(#ea580c_1px,transparent_1px)] [background-size:20px_20px] pointer-events-none" />

                    {fitted400x800Url || croppedCutoutUrl ? (
                      activeTab === "mannequin" ? (
                        /* Standard 400x800 Model Dressing Stage */
                        <div className="relative w-[240px] sm:w-[280px] aspect-[1/2] flex items-center justify-center">
                          {/* Base Realistic Human Model */}
                          <img
                            src={`/trial-room/avatars/${previewAvatar}.svg?v=20261201-2`}
                            alt={`${previewAvatar} mannequin`}
                            className="absolute inset-0 w-full h-full object-contain pointer-events-none drop-shadow-2xl z-10"
                          />

                          {/* 400x800 Overlay Perfectly Draped on Model */}
                          <img
                            src={fitted400x800Url || croppedCutoutUrl}
                            alt="Garment on model"
                            className="absolute inset-0 w-full h-full object-contain pointer-events-none filter drop-shadow-lg z-20 transition-all duration-150"
                          />

                          {/* Calibrated Model Fit Alignment Guides */}
                          {showGuides && (
                            <div className="absolute inset-0 pointer-events-none z-30">
                              {/* Collarbone anchor line */}
                              <div
                                className="absolute inset-x-6 border-t border-dashed border-orange-400/70"
                                style={{
                                  top:
                                    previewAvatar === "child"
                                      ? "24.1%"
                                      : previewAvatar === "female"
                                      ? "21.6%"
                                      : "21.1%",
                                }}
                              >
                                <span className="absolute -top-3.5 right-0 text-[9px] font-mono font-bold text-orange-300 bg-black/70 px-1 rounded">
                                  Collar
                                </span>
                              </div>
                              {/* Waistband anchor line */}
                              <div
                                className="absolute inset-x-8 border-t border-dashed border-emerald-400/65"
                                style={{
                                  top: previewAvatar === "child" ? "51%" : "48.2%",
                                }}
                              >
                                <span className="absolute -top-3.5 right-0 text-[9px] font-mono font-bold text-emerald-300 bg-black/70 px-1 rounded">
                                  Waist
                                </span>
                              </div>
                              {/* Center vertical spine axis */}
                              <div className="absolute top-[16%] bottom-[8%] left-1/2 border-l border-dotted border-white/25" />
                            </div>
                          )}
                        </div>
                      ) : (
                        /* Isolated Transparent Cutout */
                        <div className="relative max-w-xs max-h-[360px] flex items-center justify-center p-4">
                          <img
                            src={croppedCutoutUrl}
                            alt="Transparent garment cutout"
                            className="max-h-[340px] object-contain drop-shadow-2xl"
                          />
                        </div>
                      )
                    ) : (
                      <div className="text-center p-6 text-stone-400">
                        <PhotoIcon className="size-12 mx-auto mb-2 opacity-40 text-orange-500" />
                        <p className="text-xs font-bold text-white">No 2D Overlay Ready Yet</p>
                        <p className="text-[11px] text-stone-400 mt-1 max-w-xs">
                          Click &quot;Generate 2D Wearable Overlay with AI&quot; to isolate the garment and preview it draped on the model.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Modal Footer Controls */}
                  <div className="pt-2 border-t border-stone-200 dark:border-neutral-800 flex items-center justify-between gap-3">
                    <p className="text-[11px] text-stone-500 dark:text-neutral-400">
                      Overlay will be applied to product configuration and synchronized with the 2D Trial Room.
                    </p>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 rounded-xl text-xs font-bold text-stone-600 dark:text-neutral-300 hover:bg-stone-100 dark:hover:bg-neutral-800 transition cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleApply}
                        disabled={!fitted400x800Url && !croppedCutoutUrl}
                        className="px-5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold shadow-md shadow-orange-600/20 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Apply AI 2D Overlay to Product
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </DialogPanel>
          </TransitionChild>
        </div>
      </Dialog>
    </Transition>
  );
};

export default AdminAiOverlayModal;
