import React, { useState, useEffect, useRef, useCallback, useId } from "react";
import {
  SparklesIcon,
  XMarkIcon,
  CheckIcon,
  ArrowPathIcon,
  AdjustmentsHorizontalIcon,
  PhotoIcon,
  ArrowUpTrayIcon,
  ArrowUturnLeftIcon,
  PaintBrushIcon,
  CursorArrowRaysIcon,
  CloudArrowUpIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { getAuthHeaders } from "~/lib/authHeaders";
import {
  MODEL_ANATOMICAL_ANCHORS,
  extractChromaKeyCutout,
  extractNeutralStudioCutout,
  extractNeuralBrowserCutout,
  cropAndCompressTransparentCanvas,
  trimTransparentCanvasMargins,
  uploadTryOnOverlayToStorage,
  isLegacyFullCanvasOverlayUrl,
  type AiOverlayAnalysis,
} from "~/services/aiOverlayService";
import type { TryOnCategory, TryOnAvatarGender } from "~/firebase";

interface AdminAiOverlayModalProps {
  isOpen: boolean;
  onClose: () => void;
  availableImages: string[];
  productName: string;
  currentOverlay?: string;
  initialCategory?: TryOnCategory;
  initialAvatars?: TryOnAvatarGender[];
  initialScale?: number;
  initialOffset?: { x: number; y: number };
  onApplyOverlay: (result: {
    overlayUrl: string;
    category: TryOnCategory;
    compatibleAvatars: TryOnAvatarGender[];
    scale: number;
    offset: { x: number; y: number };
    zIndex?: number;
  }) => void;
}

type GenerationMode = "neural-free" | "ai-ghost-mannequin" | "local-fast";
type BrushTool = "erase" | "restore";

const CATEGORY_OPTIONS: { id: TryOnCategory; label: string }[] = [
  { id: "clothing", label: "Tops / Clothing (Hoodies, Shirts, Tees, Jackets)" },
  { id: "bottoms", label: "Bottoms (Pants, Jeans, Chinos, Shorts)" },
  { id: "shoes", label: "Shoes & Sneakers (Footwear)" },
  { id: "cap", label: "Caps & Hats (Headwear)" },
  { id: "glasses", label: "Glasses & Eyewear" },
];

export const AdminAiOverlayModal: React.FC<AdminAiOverlayModalProps> = ({
  isOpen,
  onClose,
  availableImages,
  productName,
  currentOverlay,
  initialCategory = "clothing",
  initialAvatars = ["male", "female"],
  initialScale = 1.0,
  initialOffset = { x: 0, y: 0 },
  onApplyOverlay,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Source image selection
  const [selectedSourceImage, setSelectedSourceImage] = useState<string>("");
  const [customImageUrl, setCustomImageUrl] = useState<string>("");
  const [generationMode, setGenerationMode] = useState<GenerationMode>("neural-free");

  // Processing state
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [stepMessage, setStepMessage] = useState<string>("");
  const [modelUsed, setModelUsed] = useState<string>("");

  // Working images
  const [generatedStudioRaw, setGeneratedStudioRaw] = useState<string>(""); // AI chroma-key or proxied source
  const [activeChromaKey, setActiveChromaKey] = useState<"green" | "magenta" | null>(null);
  const [cutoutUrl, setCutoutUrl] = useState<string>("");
  const [cutoutInfo, setCutoutInfo] = useState<{ w: number; h: number; kb: number } | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<AiOverlayAnalysis | null>(null);

  // Fit & extraction controls
  const [category, setCategory] = useState<TryOnCategory>(initialCategory);
  const [compatibleAvatars, setCompatibleAvatars] = useState<TryOnAvatarGender[]>(initialAvatars);
  const [scale, setScale] = useState<number>(initialScale);
  const [offsetX, setOffsetX] = useState<number>(initialOffset.x || 0); // -20..20 (% of stage width)
  const [offsetY, setOffsetY] = useState<number>(initialOffset.y || 0); // -20..20 (% of stage height)
  const [tolerance, setTolerance] = useState<number>(28);
  const [feather, setFeather] = useState<number>(5);
  const [previewAvatar, setPreviewAvatar] = useState<TryOnAvatarGender>("male");
  const [activeTab, setActiveTab] = useState<"mannequin" | "touchup">("mannequin");
  const [showGuides, setShowGuides] = useState<boolean>(true);

  // Drag-to-position on model stage
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const dragOriginRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startOffX: number;
    startOffY: number;
  } | null>(null);

  // Manual Touch-Up Canvas state
  const editCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalCutoutCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const undoStackRef = useRef<ImageData[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [brushTool, setBrushTool] = useState<BrushTool>("erase");
  const [brushSize, setBrushSize] = useState<number>(22);
  const isPaintingRef = useRef(false);

  // Sync native <dialog> modal open/close cleanly
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Light-dismiss fallback for browsers without native closedby="any"
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !isOpen) return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        onClose();
      }
      pressedOutside = false;
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, [isOpen, onClose]);

  const estimateKb = (dataUrl: string) => {
    if (!dataUrl.startsWith("data:")) return 0;
    const b64 = dataUrl.split(",")[1] || "";
    return Math.round((b64.length * 3) / 4 / 1024);
  };

  // Initialize modal state on open
  useEffect(() => {
    if (!isOpen) return;
    const valid = availableImages.filter((img) => img && img.trim().length > 0);
    if (valid.length > 0) {
      setSelectedSourceImage(valid[0]);
    }
    setCategory(initialCategory || "clothing");
    setCompatibleAvatars(initialAvatars?.length ? initialAvatars : ["male", "female"]);
    setScale(initialScale || 1.0);
    setOffsetX(initialOffset?.x || 0);
    setOffsetY(initialOffset?.y || 0);

    if (currentOverlay && !isLegacyFullCanvasOverlayUrl(currentOverlay)) {
      setCutoutUrl(currentOverlay);
      const img = new Image();
      if (!currentOverlay.startsWith("data:") && !currentOverlay.startsWith("/")) {
        img.crossOrigin = "anonymous";
      }
      img.onload = () => {
        const trimmed = trimTransparentCanvasMargins(img);
        if (trimmed) {
          setCutoutUrl(trimmed);
          setCutoutInfo({
            w: img.naturalWidth,
            h: img.naturalHeight,
            kb: estimateKb(trimmed),
          });
        }
      };
      img.src = currentOverlay;
    } else if (currentOverlay) {
      setCutoutUrl(currentOverlay);
    }
  }, [isOpen, availableImages, currentOverlay, initialCategory, initialAvatars, initialScale, initialOffset]);

  // Run cutout extraction from raw image (either chroma-key AI output or neutral studio source)
  const runExtraction = useCallback(
    (
      srcUrl: string,
      chroma: "green" | "magenta" | null,
      tol: number,
      feath: number,
      cat: TryOnCategory
    ) => {
      if (!srcUrl) return;
      const img = new Image();
      if (!srcUrl.startsWith("data:") && !srcUrl.startsWith("/")) {
        img.crossOrigin = "anonymous";
      }
      img.onload = () => {
        try {
          const result = chroma
            ? extractChromaKeyCutout(img, {
                chromaKey: chroma,
                tolerance: tol,
                feather: feath,
                maxDimension: 560,
              })
            : extractNeutralStudioCutout(img, {
                tolerance: tol,
                feather: feath,
                maxDimension: 560,
                category: cat,
              });
          setCutoutUrl(result.croppedDataUrl);
          setCutoutInfo({
            w: result.croppedWidth,
            h: result.croppedHeight,
            kb: estimateKb(result.croppedDataUrl),
          });
          undoStackRef.current = [];
          setUndoCount(0);
        } catch (err) {
          console.error("Cutout extraction error:", err);
          toast.error("Could not extract transparent cutout from image.");
        }
      };
      img.onerror = () => {
        toast.error("Failed to decode image buffer.");
      };
      img.src = srcUrl;
    },
    []
  );

  // Sync manual touch-up canvas whenever switching to the Touch-Up tab or cutout changes
  useEffect(() => {
    if (activeTab !== "touchup" || !cutoutUrl) return;
    const canvas = editCanvasRef.current;
    if (!canvas) return;
    const img = new Image();
    if (!cutoutUrl.startsWith("data:") && !cutoutUrl.startsWith("/")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => {
      const w = Math.min(560, img.naturalWidth || 400);
      const h = Math.min(560, img.naturalHeight || 400);
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      // Snapshot pristine source for Restore brush
      const orig = document.createElement("canvas");
      orig.width = w;
      orig.height = h;
      const oCtx = orig.getContext("2d", { willReadFrequently: true });
      if (oCtx) {
        oCtx.drawImage(img, 0, 0, w, h);
        originalCutoutCanvasRef.current = orig;
      }
    };
    img.src = cutoutUrl;
  }, [activeTab, cutoutUrl]);

  // Handle direct local file upload
  const handleLocalFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select a PNG, JPG, or WebP image file.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      setCustomImageUrl(dataUrl);
      toast.success(`Loaded "${file.name}" — click Generate to process!`);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  // Main Generation Action
  const handleGenerateOverlay = async () => {
    const targetUrl = customImageUrl.trim() || selectedSourceImage;
    if (!targetUrl) {
      toast.error("Select a product image or upload a photo first.");
      return;
    }

    setLoading(true);
    setModelUsed("");
    setStepMessage(
      generationMode === "ai-ghost-mannequin"
        ? "Analyzing garment & generating ghost-mannequin with Gemini Image AI..."
        : generationMode === "neural-free"
        ? "Detecting target garment with Gemini 3.5 Vision..."
        : "Analyzing garment & running fast studio cutout..."
    );

    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/ai/create-overlay", {
        method: "POST",
        headers,
        body: JSON.stringify({
          imageUrl: targetUrl,
          productName,
          mode: generationMode === "ai-ghost-mannequin" ? "ai-ghost-mannequin" : "analyze-only",
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "Failed to generate overlay.");
      }

      const analysis: AiOverlayAnalysis = data.analysis;
      setAiAnalysis(analysis);
      setCategory(analysis.category);
      if (analysis.compatibleAvatars?.length) {
        setCompatibleAvatars(analysis.compatibleAvatars);
      }
      setScale(analysis.recommendedScale || 1.0);
      setOffsetX(0);
      setOffsetY(0);

      if (data.mode === "ai-ghost-mannequin" && data.generatedDataUrl) {
        const chroma: "green" | "magenta" = data.chromaKey === "magenta" ? "magenta" : "green";
        setGeneratedStudioRaw(data.generatedDataUrl);
        setActiveChromaKey(chroma);
        setModelUsed(data.modelUsed || "gemini-image");
        setStepMessage("Extracting razor-sharp transparent cutout...");
        runExtraction(data.generatedDataUrl, chroma, tolerance, feather, analysis.category);
        setActiveTab("mannequin");
        toast.success("AI Ghost-Mannequin cutout ready! Fine-tune fit on models.");
      } else if (generationMode === "neural-free" || data.mode === "neural-fallback") {
        // Real Deep-Learning In-Browser Neural Segmentation (ISNet ONNX — 100% Free!)
        setGeneratedStudioRaw(data.dataUrl);
        setActiveChromaKey(null);
        if (data.warning) {
          toast.info(data.warning, { duration: 4500 });
        }
        try {
          const neuralCutout = await extractNeuralBrowserCutout(data.dataUrl, {
            garmentBox: analysis.garmentBox,
            maxDimension: 560,
            category: analysis.category,
            onProgress: (stage) => setStepMessage(stage),
          });
          setCutoutUrl(neuralCutout.croppedDataUrl);
          setCutoutInfo({
            w: neuralCutout.croppedWidth,
            h: neuralCutout.croppedHeight,
            kb: estimateKb(neuralCutout.croppedDataUrl),
          });
          setModelUsed("ISNet Neural + Gemini 3.5 Vision");
          undoStackRef.current = [];
          setUndoCount(0);
          setActiveTab("mannequin");
          toast.success("Neural AI transparent cutout ready! Use Brush Touch-Up if needed.");
        } catch (neuralErr) {
          console.warn("Neural matting unavailable, falling back to fast studio cutout:", neuralErr);
          runExtraction(data.dataUrl, null, tolerance, feather, analysis.category);
          setModelUsed("Local Studio Cutout");
          setActiveTab("mannequin");
          toast.warning("Neural model could not load; applied fast local cutout instead.");
        }
      } else {
        // Fast White-Studio local cutout
        setGeneratedStudioRaw(data.dataUrl);
        setActiveChromaKey(null);
        setModelUsed("Fast Studio Cutout");
        runExtraction(data.dataUrl, null, tolerance, feather, analysis.category);
        setActiveTab("mannequin");
        toast.success("Fast studio cutout ready!");
      }
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Could not process image.");
    } finally {
      setLoading(false);
      setStepMessage("");
    }
  };

  // Manual Touch-Up Canvas Brush handlers
  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = editCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const applyBrushAt = (x: number, y: number) => {
    const canvas = editCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const r = brushSize / 2;
    ctx.save();
    if (brushTool === "erase") {
      ctx.globalCompositeOperation = "destination-out";
      const grad = ctx.createRadialGradient(x, y, r * 0.4, x, y, r);
      grad.addColorStop(0, "rgba(0,0,0,1)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    } else if (originalCutoutCanvasRef.current) {
      // Restore brush: paint pixels back from original unedited cutout
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(originalCutoutCanvasRef.current, 0, 0);
    }
    ctx.restore();
  };

  const handleBrushDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = editCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    // Save snapshot for Undo
    const snap = ctx.getImageData(0, 0, canvas.width, canvas.height);
    undoStackRef.current = [...undoStackRef.current.slice(-14), snap];
    setUndoCount(undoStackRef.current.length);

    isPaintingRef.current = true;
    canvas.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    applyBrushAt(pt.x, pt.y);
  };

  const handleBrushMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isPaintingRef.current) return;
    const pt = getCanvasPoint(e);
    applyBrushAt(pt.x, pt.y);
  };

  const commitTouchUpCanvas = () => {
    const canvas = editCanvasRef.current;
    if (!canvas) return;
    const res = cropAndCompressTransparentCanvas(canvas, 560, 4);
    setCutoutUrl(res.croppedDataUrl);
    setCutoutInfo({
      w: res.croppedWidth,
      h: res.croppedHeight,
      kb: estimateKb(res.croppedDataUrl),
    });
  };

  const handleBrushUp = () => {
    if (!isPaintingRef.current) return;
    isPaintingRef.current = false;
    commitTouchUpCanvas();
  };

  const handleUndoBrush = () => {
    const canvas = editCanvasRef.current;
    const prev = undoStackRef.current.pop();
    if (!canvas || !prev) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.putImageData(prev, 0, 0);
    setUndoCount(undoStackRef.current.length);
    commitTouchUpCanvas();
  };

  // Drag-to-position garment directly over photorealistic model
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cutoutUrl || activeTab !== "mannequin") return;
    dragOriginRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startOffX: offsetX,
      startOffY: offsetY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragOriginRef.current;
    const box = stageBoxRef.current;
    if (!drag || !box) return;
    const rect = box.getBoundingClientRect();
    const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;
    setOffsetX(Number(Math.max(-20, Math.min(20, drag.startOffX + dxPct)).toFixed(1)));
    setOffsetY(Number(Math.max(-20, Math.min(20, drag.startOffY + dyPct)).toFixed(1)));
  };

  const handleStagePointerUp = () => {
    dragOriginRef.current = null;
  };

  // Save final compact transparent cutout (uploading to Firebase Storage when available)
  const handleApply = async () => {
    if (!cutoutUrl) {
      toast.error("Generate or upload a 2D overlay first.");
      return;
    }

    setApplying(true);
    try {
      const { url: finalUrl, uploadedToStorage } = await uploadTryOnOverlayToStorage(
        cutoutUrl,
        productName || category
      );

      const defaultZ =
        category === "bottoms"
          ? 20
          : category === "clothing"
          ? 25
          : category === "shoes"
          ? 30
          : category === "cap"
          ? 40
          : 50;

      onApplyOverlay({
        overlayUrl: finalUrl,
        category,
        compatibleAvatars: compatibleAvatars.length > 0 ? compatibleAvatars : ["male", "female"],
        scale,
        offset: { x: offsetX, y: offsetY },
        zIndex: aiAnalysis?.suggestedZIndex ?? defaultZ,
      });

      toast.success(
        uploadedToStorage
          ? "Overlay uploaded to cloud storage & applied to product!"
          : "Compact 2D overlay applied to product!"
      );
      onClose();
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Could not apply overlay.");
    } finally {
      setApplying(false);
    }
  };

  const allAvailable = availableImages.filter((img) => Boolean(img && img.trim()));
  const activeAnchor = MODEL_ANATOMICAL_ANCHORS[previewAvatar][category];
  const isLegacyFullCanvas = isLegacyFullCanvasOverlayUrl(cutoutUrl);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      {...({ closedby: "any" } as Record<string, string>)}
      className="m-auto w-[min(96vw,72rem)] max-h-[92vh] p-0 rounded-3xl bg-white dark:bg-neutral-900 text-gray-900 dark:text-white border border-stone-200 dark:border-neutral-800 shadow-2xl overflow-hidden backdrop:bg-black/75 backdrop:backdrop-blur-xs"
    >
      <div className="flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-stone-200 dark:border-neutral-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-10 rounded-2xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
              <SparklesIcon className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 id={titleId} className="text-base sm:text-lg font-black text-gray-900 dark:text-white truncate">
                AI 2D Garment Studio &amp; Ghost-Mannequin Creator
              </h1>
              <p className="text-xs text-stone-500 dark:text-neutral-400 truncate">
                Generate clean front-facing transparent overlays with Gemini Image AI and calibrate on photorealistic models.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Overlay Studio"
            className="min-w-9 min-h-9 p-2 rounded-xl hover:bg-stone-100 dark:hover:bg-neutral-800 text-stone-500 transition cursor-pointer focus-visible:outline-2 focus-visible:outline-orange-600"
          >
            <XMarkIcon className="size-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* LEFT: Source, AI Mode & Controls (5 cols) */}
          <div className="lg:col-span-5 space-y-4">
            {/* 1. Source Product Image */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-700 dark:text-neutral-300">
                  1. Source Product Photo
                </span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-neutral-800 hover:bg-stone-200 dark:hover:bg-neutral-700 text-[11px] font-bold text-stone-700 dark:text-neutral-200 transition cursor-pointer"
                >
                  <ArrowUpTrayIcon className="size-3.5" aria-hidden="true" />
                  <span>Upload File</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleLocalFileChange}
                  className="hidden"
                />
              </div>

              {allAvailable.length > 0 && (
                <div className="grid grid-cols-4 gap-2">
                  {allAvailable.slice(0, 8).map((imgUrl, idx) => {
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
                            ? "border-orange-600 ring-2 ring-orange-500/25"
                            : "border-stone-200 dark:border-neutral-800 opacity-75 hover:opacity-100"
                        }`}
                      >
                        <img
                          src={imgUrl}
                          alt={`Product source option ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        {isSelected && (
                          <span className="absolute top-1 right-1 size-4 rounded-full bg-orange-600 text-white flex items-center justify-center">
                            <CheckIcon className="size-2.5 stroke-3" aria-hidden="true" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <div>
                <label
                  htmlFor="ai-overlay-custom-url"
                  className="block text-[11px] font-semibold text-stone-500 dark:text-neutral-400 mb-1"
                >
                  Or paste image URL (any model, hanger, or flat-lay photo works):
                </label>
                <input
                  id="ai-overlay-custom-url"
                  type="text"
                  value={customImageUrl.startsWith("data:") ? "[Uploaded local file ready]" : customImageUrl}
                  onChange={(e) => setCustomImageUrl(e.target.value)}
                  placeholder="https://.../product-photo.jpg"
                  className="w-full px-3 py-1.5 rounded-xl border border-stone-200 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-800 text-xs text-gray-900 dark:text-white outline-none focus:border-orange-500"
                />
              </div>
            </div>

            {/* 2. Extraction Engine Mode */}
            <div className="space-y-1.5">
              <span className="block text-xs font-bold uppercase tracking-wider text-stone-700 dark:text-neutral-300">
                2. Creation Engine
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  aria-pressed={generationMode === "neural-free"}
                  onClick={() => setGenerationMode("neural-free")}
                  className={`p-2 rounded-xl border text-left transition cursor-pointer ${
                    generationMode === "neural-free"
                      ? "border-orange-600 bg-orange-50/70 dark:bg-orange-950/35 ring-1 ring-orange-500/30"
                      : "border-stone-200 dark:border-neutral-800 hover:bg-stone-50 dark:hover:bg-neutral-800/50"
                  }`}
                >
                  <div className="text-[11px] font-extrabold text-gray-900 dark:text-white flex items-center gap-1">
                    <SparklesIcon className="size-3 text-emerald-600 shrink-0" aria-hidden="true" />
                    <span>Neural AI</span>
                  </div>
                  <p className="text-[9.5px] text-stone-500 dark:text-neutral-400 mt-0.5 leading-snug">
                    Free ISNet matting + Vision crop. Works on any backdrop.
                  </p>
                </button>

                <button
                  type="button"
                  aria-pressed={generationMode === "ai-ghost-mannequin"}
                  onClick={() => setGenerationMode("ai-ghost-mannequin")}
                  className={`p-2 rounded-xl border text-left transition cursor-pointer ${
                    generationMode === "ai-ghost-mannequin"
                      ? "border-orange-600 bg-orange-50/70 dark:bg-orange-950/35 ring-1 ring-orange-500/30"
                      : "border-stone-200 dark:border-neutral-800 hover:bg-stone-50 dark:hover:bg-neutral-800/50"
                  }`}
                >
                  <div className="text-[11px] font-extrabold text-gray-900 dark:text-white flex items-center gap-1">
                    <SparklesIcon className="size-3 text-orange-600 shrink-0" aria-hidden="true" />
                    <span>AI Re-Pose</span>
                  </div>
                  <p className="text-[9.5px] text-stone-500 dark:text-neutral-400 mt-0.5 leading-snug">
                    Gemini Ghost-Mannequin (needs paid key; auto-fallback).
                  </p>
                </button>

                <button
                  type="button"
                  aria-pressed={generationMode === "local-fast"}
                  onClick={() => setGenerationMode("local-fast")}
                  className={`p-2 rounded-xl border text-left transition cursor-pointer ${
                    generationMode === "local-fast"
                      ? "border-orange-600 bg-orange-50/70 dark:bg-orange-950/35 ring-1 ring-orange-500/30"
                      : "border-stone-200 dark:border-neutral-800 hover:bg-stone-50 dark:hover:bg-neutral-800/50"
                  }`}
                >
                  <div className="text-[11px] font-extrabold text-gray-900 dark:text-white">
                    Instant White
                  </div>
                  <p className="text-[9.5px] text-stone-500 dark:text-neutral-400 mt-0.5 leading-snug">
                    Fastest for PNGs or pure white studio packshots.
                  </p>
                </button>
              </div>
            </div>

            {/* Generate CTA */}
            <button
              type="button"
              onClick={handleGenerateOverlay}
              disabled={loading || (!selectedSourceImage && !customImageUrl)}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-700 hover:to-amber-700 text-white text-xs font-extrabold shadow-md shadow-orange-600/20 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <ArrowPathIcon className="size-4 animate-spin" aria-hidden="true" />
                  <span>{stepMessage || "Processing garment..."}</span>
                </>
              ) : (
                <>
                  <SparklesIcon className="size-4" aria-hidden="true" />
                  <span>
                    {generationMode === "neural-free"
                      ? "Create Transparent Cutout with Neural AI"
                      : generationMode === "ai-ghost-mannequin"
                      ? "Generate Gemini Ghost-Mannequin Overlay"
                      : "Run Instant White-Studio Cutout"}
                  </span>
                </>
              )}
            </button>

            {/* AI Detection Summary */}
            {aiAnalysis && (
              <div className="p-3 rounded-2xl bg-orange-50/70 dark:bg-orange-950/25 border border-orange-200/80 dark:border-orange-900/50 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-orange-900 dark:text-orange-300">
                    {aiAnalysis.garmentType}
                  </span>
                  {modelUsed && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-orange-600/15 text-orange-700 dark:text-orange-300">
                      {modelUsed}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-stone-600 dark:text-neutral-300">
                  Color: <strong>{aiAnalysis.dominantColor}</strong>
                  {activeChromaKey ? ` • Key: ${activeChromaKey}` : ""}
                  {cutoutInfo ? ` • ${cutoutInfo.w}×${cutoutInfo.h}px (~${cutoutInfo.kb} KB)` : ""}
                </p>
              </div>
            )}

            {/* 3. Anatomical Calibration & Matte Controls */}
            <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-neutral-800/60 border border-stone-200 dark:border-neutral-700 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                  <AdjustmentsHorizontalIcon className="size-4 text-stone-500" aria-hidden="true" />
                  <span>Slot, Fit &amp; Matte Calibration</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setScale(1.0);
                    setOffsetX(0);
                    setOffsetY(0);
                  }}
                  className="text-[11px] font-bold text-orange-600 hover:underline cursor-pointer"
                >
                  Reset Fit
                </button>
              </div>

              <div>
                <label
                  htmlFor="ai-overlay-category"
                  className="block text-[11px] font-bold text-stone-600 dark:text-neutral-400 mb-1"
                >
                  Try-On Slot
                </label>
                <select
                  id="ai-overlay-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as TryOnCategory)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-stone-300 dark:border-neutral-600 bg-white dark:bg-neutral-900 text-xs text-gray-900 dark:text-white"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Compatible Avatars */}
              <div>
                <span className="block text-[11px] font-bold text-stone-600 dark:text-neutral-400 mb-1">
                  Compatible Models
                </span>
                <div className="flex items-center gap-3">
                  {(["male", "female", "child"] as TryOnAvatarGender[]).map((av) => {
                    const checked = compatibleAvatars.includes(av);
                    return (
                      <label
                        key={av}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold capitalize cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setCompatibleAvatars([...compatibleAvatars, av]);
                            } else {
                              setCompatibleAvatars(compatibleAvatars.filter((g) => g !== av));
                            }
                          }}
                          className="rounded text-orange-600 focus:ring-orange-500 cursor-pointer"
                        />
                        <span>{av}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Scale */}
              <div>
                <div className="flex items-center justify-between text-[11px] font-bold text-stone-600 dark:text-neutral-400 mb-1">
                  <label htmlFor="ai-overlay-scale">Scale Multiplier</label>
                  <span className="font-mono text-orange-600">{scale.toFixed(2)}x</span>
                </div>
                <input
                  id="ai-overlay-scale"
                  type="range"
                  min="0.65"
                  max="1.45"
                  step="0.02"
                  value={scale}
                  onChange={(e) => setScale(Number(e.target.value))}
                  className="w-full accent-orange-600 cursor-pointer"
                />
              </div>

              {/* X / Y fine offset */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between text-[11px] font-bold text-stone-600 dark:text-neutral-400 mb-1">
                    <label htmlFor="ai-overlay-offx">Horizontal</label>
                    <span className="font-mono text-orange-600">
                      {offsetX > 0 ? `+${offsetX}%` : `${offsetX}%`}
                    </span>
                  </div>
                  <input
                    id="ai-overlay-offx"
                    type="range"
                    min="-15"
                    max="15"
                    step="0.5"
                    value={offsetX}
                    onChange={(e) => setOffsetX(Number(e.target.value))}
                    className="w-full accent-orange-600 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] font-bold text-stone-600 dark:text-neutral-400 mb-1">
                    <label htmlFor="ai-overlay-offy">Vertical</label>
                    <span className="font-mono text-orange-600">
                      {offsetY > 0 ? `+${offsetY}%` : `${offsetY}%`}
                    </span>
                  </div>
                  <input
                    id="ai-overlay-offy"
                    type="range"
                    min="-15"
                    max="15"
                    step="0.5"
                    value={offsetY}
                    onChange={(e) => setOffsetY(Number(e.target.value))}
                    className="w-full accent-orange-600 cursor-pointer"
                  />
                </div>
              </div>

              {/* Live Matte Sensitivity Sliders when raw image exists */}
              {generatedStudioRaw && (
                <div className="pt-2 border-t border-stone-200 dark:border-neutral-700 grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between text-[11px] font-bold text-stone-600 dark:text-neutral-400 mb-1">
                      <label htmlFor="ai-overlay-tol">Matte Cutoff</label>
                      <span className="font-mono">{tolerance}</span>
                    </div>
                    <input
                      id="ai-overlay-tol"
                      type="range"
                      min="10"
                      max="55"
                      step="1"
                      value={tolerance}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setTolerance(val);
                        runExtraction(generatedStudioRaw, activeChromaKey, val, feather, category);
                      }}
                      className="w-full accent-orange-600 cursor-pointer"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[11px] font-bold text-stone-600 dark:text-neutral-400 mb-1">
                      <label htmlFor="ai-overlay-feath">Edge Softness</label>
                      <span className="font-mono">{feather}px</span>
                    </div>
                    <input
                      id="ai-overlay-feath"
                      type="range"
                      min="0"
                      max="14"
                      step="1"
                      value={feather}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setFeather(val);
                        runExtraction(generatedStudioRaw, activeChromaKey, tolerance, val, category);
                      }}
                      className="w-full accent-orange-600 cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT: Live Photorealistic Studio Preview & Brush Touch-Up (7 cols) */}
          <div className="lg:col-span-7 flex flex-col justify-between space-y-3">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-200 dark:border-neutral-800">
              <div className="flex items-center gap-1">
                <span className="text-[11px] font-bold text-stone-500 mr-1">Model:</span>
                {(["male", "female", "child"] as TryOnAvatarGender[]).map((av) => (
                  <button
                    key={av}
                    type="button"
                    aria-pressed={previewAvatar === av}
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

              <div className="flex items-center gap-2">
                {activeTab === "mannequin" && (
                  <button
                    type="button"
                    aria-pressed={showGuides}
                    onClick={() => setShowGuides((g) => !g)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                      showGuides
                        ? "border-orange-500/60 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300"
                        : "border-stone-200 dark:border-neutral-700 text-stone-500"
                    }`}
                  >
                    {showGuides ? "Guides On" : "Guides Off"}
                  </button>
                )}

                <div className="flex items-center gap-1 bg-stone-100 dark:bg-neutral-800 p-0.5 rounded-xl">
                  <button
                    type="button"
                    aria-pressed={activeTab === "mannequin"}
                    onClick={() => setActiveTab("mannequin")}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      activeTab === "mannequin"
                        ? "bg-white dark:bg-neutral-900 text-orange-600 shadow-xs"
                        : "text-stone-500 hover:text-stone-800"
                    }`}
                  >
                    Fit on Model
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeTab === "touchup"}
                    onClick={() => setActiveTab("touchup")}
                    disabled={!cutoutUrl || isLegacyFullCanvas}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer disabled:opacity-40 flex items-center gap-1 ${
                      activeTab === "touchup"
                        ? "bg-white dark:bg-neutral-900 text-orange-600 shadow-xs"
                        : "text-stone-500 hover:text-stone-800"
                    }`}
                  >
                    <PaintBrushIcon className="size-3.5" aria-hidden="true" />
                    <span>Brush Touch-Up</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Stage Area */}
            <div className="relative flex-1 min-h-[460px] rounded-2xl border border-stone-200 dark:border-neutral-800 flex flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-[#F5F3EF] via-[#FBFAF8] to-[#EAE6DF] dark:from-neutral-900 dark:via-neutral-950 dark:to-black p-4">
              {cutoutUrl ? (
                activeTab === "mannequin" ? (
                  <>
                    <div
                      ref={stageBoxRef}
                      onPointerDown={handleStagePointerDown}
                      onPointerMove={handleStagePointerMove}
                      onPointerUp={handleStagePointerUp}
                      onPointerCancel={handleStagePointerUp}
                      className="relative w-[240px] sm:w-[270px] aspect-[1/2] select-none cursor-grab active:cursor-grabbing"
                      title="Drag garment directly to fine-tune placement"
                    >
                      {/* Photorealistic Studio Base Model */}
                      <img
                        src={`/trial-room/avatars/${previewAvatar}.png`}
                        alt={`${previewAvatar} photorealistic studio model`}
                        className="absolute inset-0 w-full h-full object-contain pointer-events-none z-10 drop-shadow-md"
                      />

                      {/* Calibrated Transparent Cutout Layer */}
                      {isLegacyFullCanvas ? (
                        <img
                          src={cutoutUrl}
                          alt="Legacy overlay"
                          className="absolute inset-0 w-full h-full object-contain pointer-events-none z-20"
                          style={{
                            transform: `translate(${offsetX}%, ${offsetY}%) scale(${scale})`,
                          }}
                        />
                      ) : (
                        <div
                          className="absolute pointer-events-none z-20 flex items-start justify-center"
                          style={{
                            left: `${activeAnchor.pctCenterX + offsetX}%`,
                            top: `${activeAnchor.pctTopY + offsetY}%`,
                            width: `${activeAnchor.pctWidth * scale}%`,
                            height: `${activeAnchor.pctMaxHeight * scale}%`,
                            transform: "translateX(-50%)",
                          }}
                        >
                          <img
                            src={cutoutUrl}
                            alt="Calibrated garment overlay"
                            className="max-w-full max-h-full w-auto h-auto object-contain drop-shadow-md"
                          />
                        </div>
                      )}

                      {/* Anatomical Guide Lines */}
                      {showGuides && (
                        <div className="absolute inset-0 pointer-events-none z-30">
                          <div
                            className="absolute inset-x-4 border-t border-dashed border-orange-500/75"
                            style={{
                              top: `${MODEL_ANATOMICAL_ANCHORS[previewAvatar].clothing.pctTopY}%`,
                            }}
                          >
                            <span className="absolute -top-3.5 right-0 text-[9px] font-mono font-bold text-white bg-orange-600/90 px-1 rounded">
                              Collar
                            </span>
                          </div>
                          <div
                            className="absolute inset-x-4 border-t border-dashed border-emerald-500/75"
                            style={{
                              top: `${MODEL_ANATOMICAL_ANCHORS[previewAvatar].bottoms.pctTopY}%`,
                            }}
                          >
                            <span className="absolute -top-3.5 right-0 text-[9px] font-mono font-bold text-white bg-emerald-600/90 px-1 rounded">
                              Waist
                            </span>
                          </div>
                          <div
                            className="absolute inset-x-6 border-t border-dashed border-sky-500/70"
                            style={{
                              top: `${MODEL_ANATOMICAL_ANCHORS[previewAvatar].shoes.pctTopY}%`,
                            }}
                          >
                            <span className="absolute -top-3.5 right-0 text-[9px] font-mono font-bold text-white bg-sky-600/90 px-1 rounded">
                              Ankles
                            </span>
                          </div>
                          <div className="absolute top-[5%] bottom-[4%] left-1/2 border-l border-dotted border-stone-500/40" />
                        </div>
                      )}
                    </div>

                    <p className="mt-2 text-[11px] font-medium text-stone-500 dark:text-neutral-400 flex items-center gap-1">
                      <CursorArrowRaysIcon className="size-3.5 text-orange-600" aria-hidden="true" />
                      <span>Tip: Drag the garment directly on the model to fine-tune alignment.</span>
                    </p>
                  </>
                ) : (
                  /* Interactive Brush Touch-Up Workspace */
                  <div className="w-full h-full flex flex-col items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center justify-center gap-2 bg-white/95 dark:bg-neutral-900/95 px-3 py-2 rounded-xl border border-stone-200 dark:border-neutral-700 shadow-xs text-xs">
                      <button
                        type="button"
                        aria-pressed={brushTool === "erase"}
                        onClick={() => setBrushTool("erase")}
                        className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                          brushTool === "erase"
                            ? "bg-rose-600 text-white"
                            : "bg-stone-100 dark:bg-neutral-800 text-stone-700 dark:text-neutral-300"
                        }`}
                      >
                        Eraser
                      </button>
                      <button
                        type="button"
                        aria-pressed={brushTool === "restore"}
                        onClick={() => setBrushTool("restore")}
                        className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                          brushTool === "restore"
                            ? "bg-emerald-600 text-white"
                            : "bg-stone-100 dark:bg-neutral-800 text-stone-700 dark:text-neutral-300"
                        }`}
                      >
                        Restore
                      </button>
                      <div className="flex items-center gap-1.5 pl-1">
                        <label htmlFor="touchup-brush-size" className="text-[11px] font-bold text-stone-500">
                          Brush:
                        </label>
                        <input
                          id="touchup-brush-size"
                          type="range"
                          min="6"
                          max="48"
                          value={brushSize}
                          onChange={(e) => setBrushSize(Number(e.target.value))}
                          className="w-20 accent-orange-600 cursor-pointer"
                        />
                        <span className="font-mono text-[11px] w-7">{brushSize}px</span>
                      </div>
                      <button
                        type="button"
                        disabled={undoCount === 0}
                        onClick={handleUndoBrush}
                        className="px-2 py-1 rounded-lg border border-stone-200 dark:border-neutral-700 text-[11px] font-bold flex items-center gap-1 hover:bg-stone-100 dark:hover:bg-neutral-800 disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowUturnLeftIcon className="size-3.5" aria-hidden="true" />
                        <span>Undo ({undoCount})</span>
                      </button>
                    </div>

                    <div
                      className="relative flex-1 flex items-center justify-center rounded-xl overflow-hidden border border-stone-300 dark:border-neutral-700 p-3"
                      style={{
                        backgroundImage:
                          "linear-gradient(45deg, #d4d4d8 25%, transparent 25%), linear-gradient(-45deg, #d4d4d8 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #d4d4d8 75%), linear-gradient(-45deg, transparent 75%, #d4d4d8 75%)",
                        backgroundSize: "16px 16px",
                        backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0px",
                        backgroundColor: "#f4f4f5",
                      }}
                    >
                      <canvas
                        ref={editCanvasRef}
                        onPointerDown={handleBrushDown}
                        onPointerMove={handleBrushMove}
                        onPointerUp={handleBrushUp}
                        onPointerCancel={handleBrushUp}
                        style={{ touchAction: "none" }}
                        className="max-h-[340px] max-w-full w-auto h-auto cursor-crosshair"
                      />
                    </div>
                  </div>
                )
              ) : (
                <div className="text-center p-6 max-w-sm">
                  <PhotoIcon className="size-12 mx-auto mb-2 opacity-40 text-orange-600" aria-hidden="true" />
                  <p className="text-sm font-bold text-gray-900 dark:text-white">
                    Ready to Build a Wearable 2D Overlay
                  </p>
                  <p className="text-xs text-stone-500 dark:text-neutral-400 mt-1 leading-relaxed">
                    Click <strong>Generate Clean Ghost-Mannequin Overlay</strong> to have Gemini Image AI extract, straighten, and isolate the product cleanly from any photo.
                  </p>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="pt-2 border-t border-stone-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-stone-500 dark:text-neutral-400 flex items-center gap-1.5">
                <CloudArrowUpIcon className="size-4 text-orange-600 shrink-0" aria-hidden="true" />
                <span>Saves compact transparent cutout + universal alignment for Male, Female &amp; Child.</span>
              </p>

              <div className="flex items-center gap-2 ml-auto">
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
                  disabled={!cutoutUrl || applying}
                  className="px-5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-extrabold shadow-md shadow-orange-600/20 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
                >
                  {applying ? (
                    <>
                      <ArrowPathIcon className="size-3.5 animate-spin" aria-hidden="true" />
                      <span>Saving Overlay...</span>
                    </>
                  ) : (
                    <span>Apply Overlay to Product</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
};

export default AdminAiOverlayModal;
