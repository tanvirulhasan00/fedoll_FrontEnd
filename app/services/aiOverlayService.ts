import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "~/firebase/firebase.config";
import type { TryOnCategory, TryOnAvatarGender } from "~/firebase";

export interface AiOverlayAnalysis {
  category: TryOnCategory;
  garmentType: string;
  compatibleAvatars: TryOnAvatarGender[];
  recommendedScale: number;
  suggestedZIndex?: number;
  dominantColor?: string;
  isGreenDominant?: boolean;
  description?: string;
  hasHumanModel?: boolean;
  hasHanger?: boolean;
  isSkinTonedFabric?: boolean;
  /** Normalized 0..1000 [ymin, xmin, ymax, xmax] bounding box enclosing ONLY the target garment */
  garmentBox?: [number, number, number, number];
}

export interface MannequinAnchorBox {
  centerX: number; // 0..400 coordinate
  topY: number; // 0..800 coordinate
  baseWidth: number; // Target width at scale 1.0 (in 400-wide space)
  maxHeight: number; // Target max height at scale 1.0 (in 800-tall space)
  /** Visual percentage box for non-destructive CSS placement over the 1:2 stage */
  pctCenterX: number;
  pctTopY: number;
  pctWidth: number;
  pctMaxHeight: number;
}

function makeAnchor(
  centerX: number,
  topY: number,
  baseWidth: number,
  maxHeight: number
): MannequinAnchorBox {
  return {
    centerX,
    topY,
    baseWidth,
    maxHeight,
    pctCenterX: Number(((centerX / 400) * 100).toFixed(2)),
    pctTopY: Number(((topY / 800) * 100).toFixed(2)),
    pctWidth: Number(((baseWidth / 400) * 100).toFixed(2)),
    pctMaxHeight: Number(((maxHeight / 800) * 100).toFixed(2)),
  };
}

/**
 * Calibrated 400x800 Anatomical Anchor Coordinates measured directly from
 * public/trial-room/avatars/{male,female,child}.png (600x1200 photorealistic studio models).
 */
export const MODEL_ANATOMICAL_ANCHORS: Record<
  TryOnAvatarGender,
  Record<TryOnCategory, MannequinAnchorBox>
> = {
  male: {
    clothing: makeAnchor(200, 158, 224, 286),
    bottoms: makeAnchor(200, 412, 166, 330),
    shoes: makeAnchor(200, 712, 174, 68),
    cap: makeAnchor(200, 30, 96, 68),
    glasses: makeAnchor(200, 84, 80, 34),
  },
  female: {
    clothing: makeAnchor(200, 168, 206, 266),
    bottoms: makeAnchor(200, 398, 162, 334),
    shoes: makeAnchor(200, 714, 150, 64),
    cap: makeAnchor(200, 36, 92, 64),
    glasses: makeAnchor(200, 90, 78, 32),
  },
  child: {
    clothing: makeAnchor(200, 208, 204, 254),
    bottoms: makeAnchor(200, 438, 148, 294),
    shoes: makeAnchor(200, 714, 158, 64),
    cap: makeAnchor(200, 62, 104, 70),
    glasses: makeAnchor(200, 127, 90, 36),
  },
};

export interface CutoutExtractionResult {
  croppedDataUrl: string;
  croppedWidth: number;
  croppedHeight: number;
  hasTransparency: boolean;
}

export interface ChromaKeyOptions {
  chromaKey: "green" | "magenta";
  /** 10..60 (default 28): higher removes more near-key pixels */
  tolerance?: number;
  /** 0..15 (default 5): edge anti-aliasing feather smoothness */
  feather?: number;
  /** Max longest edge for compact storage (default 560) */
  maxDimension?: number;
}

export interface LocalCutoutOptions {
  tolerance?: number; // 10..60 (default 26)
  feather?: number; // 0..15 (default 5)
  maxDimension?: number; // default 560
  category?: TryOnCategory;
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function getChroma(r: number, g: number, b: number): number {
  return Math.max(r, g, b) - Math.min(r, g, b);
}

function colorDist(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Keeps only significant connected foreground components (removes stray 1–20px speckles).
 */
function pruneTinyComponents(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  minKeepRatio = 0.04
): void {
  const total = width * height;
  const labels = new Int32Array(total);
  const queue = new Int32Array(total);
  const sizes: number[] = [0];
  let curLabel = 0;

  for (let i = 0; i < total; i++) {
    if (labels[i] === 0 && data[i * 4 + 3] > 24) {
      curLabel++;
      let qh = 0;
      let qt = 0;
      let area = 0;
      labels[i] = curLabel;
      queue[qt++] = i;
      while (qh < qt) {
        const p = queue[qh++];
        area++;
        const x = p % width;
        const y = (p - x) / width;
        if (x > 0 && labels[p - 1] === 0 && data[(p - 1) * 4 + 3] > 24) {
          labels[p - 1] = curLabel;
          queue[qt++] = p - 1;
        }
        if (x < width - 1 && labels[p + 1] === 0 && data[(p + 1) * 4 + 3] > 24) {
          labels[p + 1] = curLabel;
          queue[qt++] = p + 1;
        }
        if (y > 0 && labels[p - width] === 0 && data[(p - width) * 4 + 3] > 24) {
          labels[p - width] = curLabel;
          queue[qt++] = p - width;
        }
        if (y < height - 1 && labels[p + width] === 0 && data[(p + width) * 4 + 3] > 24) {
          labels[p + width] = curLabel;
          queue[qt++] = p + width;
        }
      }
      sizes[curLabel] = area;
    }
  }

  if (curLabel <= 1) return;
  let maxArea = 0;
  for (let l = 1; l <= curLabel; l++) {
    if (sizes[l] > maxArea) maxArea = sizes[l];
  }
  const threshold = Math.max(36, maxArea * minKeepRatio);
  for (let i = 0; i < total; i++) {
    const lbl = labels[i];
    if (lbl === 0 || sizes[lbl] < threshold) {
      data[i * 4 + 3] = 0;
    }
  }
}

/**
 * Tightly crops a canvas to opaque content and scales down cleanly to maxDimension
 * so exported transparent cutouts stay crisp and lightweight (typically 25–80 KB).
 */
export function cropAndCompressTransparentCanvas(
  sourceCanvas: HTMLCanvasElement,
  maxDimension = 560,
  pad = 4
): CutoutExtractionResult {
  const width = sourceCanvas.width;
  const height = sourceCanvas.height;
  const ctx = sourceCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return {
      croppedDataUrl: sourceCanvas.toDataURL("image/png"),
      croppedWidth: width,
      croppedHeight: height,
      hasTransparency: true,
    };
  }

  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 18) {
        found = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!found || maxX <= minX || maxY <= minY) {
    return {
      croppedDataUrl: sourceCanvas.toDataURL("image/png"),
      croppedWidth: width,
      croppedHeight: height,
      hasTransparency: false,
    };
  }

  const cropX = Math.max(0, minX - pad);
  const cropY = Math.max(0, minY - pad);
  const cropW = Math.min(width - cropX, maxX - minX + 1 + pad * 2);
  const cropH = Math.min(height - cropY, maxY - minY + 1 + pad * 2);

  const scale = Math.min(1, maxDimension / Math.max(cropW, cropH));
  const outW = Math.max(16, Math.round(cropW * scale));
  const outH = Math.max(16, Math.round(cropH * scale));

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext("2d");
  if (outCtx) {
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = "high";
    outCtx.drawImage(sourceCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);
  }

  // Prefer crisp WebP with alpha (40–70% smaller than PNG) when browser supports it; fallback PNG
  let dataUrl = outCanvas.toDataURL("image/webp", 0.9);
  if (!dataUrl.startsWith("data:image/webp")) {
    dataUrl = outCanvas.toDataURL("image/png");
  }

  return {
    croppedDataUrl: dataUrl,
    croppedWidth: outW,
    croppedHeight: outH,
    hasTransparency: true,
  };
}

/**
 * Surgical Chroma-Key Alpha Matte + Edge Color-Spill Suppression Engine.
 * Designed specifically for AI-generated ghost-mannequin assets rendered against
 * flat #00FF00 green or #FF00FF magenta backgrounds.
 */
export function extractChromaKeyCutout(
  img: HTMLImageElement | HTMLCanvasElement,
  options: ChromaKeyOptions
): CutoutExtractionResult {
  const chromaKey = options.chromaKey || "green";
  const tolerance = options.tolerance ?? 28;
  const feather = options.feather ?? 5;
  const maxDimension = options.maxDimension ?? 560;

  const naturalW = ("naturalWidth" in img ? img.naturalWidth : img.width) || 600;
  const naturalH = ("naturalHeight" in img ? img.naturalHeight : img.height) || 600;
  const workScale = Math.min(1, 900 / Math.max(naturalW, naturalH));
  const width = Math.max(1, Math.round(naturalW * workScale));
  const height = Math.max(1, Math.round(naturalH * workScale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Could not initialize 2D canvas context.");

  ctx.drawImage(img, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  const total = width * height;
  const alphaFloat = new Float32Array(total);

  // Calibrate ramp from tolerance (10..60)
  const lowExcess = Math.max(8, 30 - tolerance * 0.45);
  const rampWidth = Math.max(24, 34 + feather * 4.5);

  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    const origA = data[idx + 3] / 255;
    if (origA <= 0.05) {
      alphaFloat[i] = 0;
      continue;
    }

    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const { h: hue, s, v } = rgbToHsv(r, g, b);

    let a = origA;
    if (chromaKey === "green") {
      const greenExcess = g - Math.max(r, b);
      const isGreenHue = hue >= 72 && hue <= 168;
      if (isGreenHue && greenExcess > lowExcess && s > 0.2 && v > 0.16) {
        const t = (greenExcess - lowExcess) / rampWidth;
        a = origA * (1 - Math.max(0, Math.min(1, t)));
        if (greenExcess > lowExcess + rampWidth * 1.1 && s > 0.45) a = 0;
      }
    } else {
      // Magenta chroma key (#FF00FF): high R & B, low G
      const magentaExcess = Math.min(r, b) - g;
      const isMagentaHue = hue >= 265 && hue <= 340;
      if (isMagentaHue && magentaExcess > lowExcess && s > 0.22 && v > 0.16) {
        const t = (magentaExcess - lowExcess) / rampWidth;
        a = origA * (1 - Math.max(0, Math.min(1, t)));
        if (magentaExcess > lowExcess + rampWidth * 1.1 && s > 0.45) a = 0;
      }
    }

    alphaFloat[i] = a;
  }

  // Pass 2: Edge Despill (removes colored fringe on anti-aliased boundary pixels)
  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    const a = alphaFloat[i];
    if (a <= 0.02) {
      data[idx] = 0;
      data[idx + 1] = 0;
      data[idx + 2] = 0;
      data[idx + 3] = 0;
      continue;
    }

    let r = data[idx];
    let g = data[idx + 1];
    let b = data[idx + 2];

    if (chromaKey === "green") {
      const maxRB = Math.max(r, b);
      if (g > maxRB) {
        const avgRB = (r + b) * 0.5;
        g = Math.round(a < 0.96 ? avgRB : maxRB);
      }
    } else {
      const avgLimit = g + 10;
      if (a < 0.96 && r > avgLimit && b > avgLimit) {
        const cap = Math.round((Math.min(r, b) + g) * 0.5);
        r = Math.min(r, cap);
        b = Math.min(b, cap);
      }
    }

    data[idx] = r;
    data[idx + 1] = g;
    data[idx + 2] = b;
    data[idx + 3] = Math.round(a * 255);
  }

  // Prune isolated background noise speckles (allow paired items like shoes/glasses)
  pruneTinyComponents(data, width, height, 0.04);

  ctx.putImageData(imgData, 0, 0);
  return cropAndCompressTransparentCanvas(canvas, maxDimension, 4);
}

/**
 * Clean Local Cutout for already-transparent PNGs or pure solid studio packshots
 * (used in Fast Local Cutout mode or as graceful fallback).
 */
export function extractNeutralStudioCutout(
  img: HTMLImageElement | HTMLCanvasElement,
  options?: LocalCutoutOptions
): CutoutExtractionResult {
  const tolerance = options?.tolerance ?? 26;
  const feather = options?.feather ?? 5;
  const maxDimension = options?.maxDimension ?? 560;

  const naturalW = ("naturalWidth" in img ? img.naturalWidth : img.width) || 600;
  const naturalH = ("naturalHeight" in img ? img.naturalHeight : img.height) || 600;
  const workScale = Math.min(1, 900 / Math.max(naturalW, naturalH));
  const width = Math.max(1, Math.round(naturalW * workScale));
  const height = Math.max(1, Math.round(naturalH * workScale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Could not initialize 2D canvas context.");

  ctx.drawImage(img, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  const total = width * height;

  // Check if image ALREADY has a clean transparent background (>= 15% transparent perimeter)
  let borderTotal = 0;
  let borderTransparent = 0;
  const sampleBorder = (x: number, y: number) => {
    borderTotal++;
    if (data[(y * width + x) * 4 + 3] < 24) borderTransparent++;
  };
  for (let x = 0; x < width; x++) {
    sampleBorder(x, 0);
    sampleBorder(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    sampleBorder(0, y);
    sampleBorder(width - 1, y);
  }
  if (borderTotal > 0 && borderTransparent / borderTotal > 0.35) {
    return cropAndCompressTransparentCanvas(canvas, maxDimension, 4);
  }

  // Sample 4 corner clusters as backdrop color reference
  const bgSamples: { r: number; g: number; b: number }[] = [];
  const corners = [
    [2, 2],
    [width - 3, 2],
    [2, height - 3],
    [width - 3, height - 3],
    [Math.floor(width / 2), 2],
    [2, Math.floor(height / 2)],
    [width - 3, Math.floor(height / 2)],
  ];
  for (const [cx, cy] of corners) {
    const idx = (Math.max(0, cy) * width + Math.max(0, cx)) * 4;
    if (data[idx + 3] > 200) {
      bgSamples.push({ r: data[idx], g: data[idx + 1], b: data[idx + 2] });
    }
  }
  if (bgSamples.length === 0) {
    bgSamples.push({ r: 255, g: 255, b: 255 });
  }

  const maxDist = 14 + tolerance * 1.4;
  const featherSpan = feather * 4;

  const minDistToBg = (r: number, g: number, b: number) => {
    let best = Infinity;
    for (const c of bgSamples) {
      const d = colorDist(r, g, b, c.r, c.g, c.b);
      if (d < best) best = d;
    }
    return best;
  };

  // Edge-connected BFS flood-fill from image border
  const visited = new Uint8Array(total);
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const tryPush = (x: number, y: number) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const p = y * width + x;
    if (visited[p]) return;
    const idx = p * 4;
    if (data[idx + 3] < 24 || minDistToBg(data[idx], data[idx + 1], data[idx + 2]) <= maxDist) {
      visited[p] = 1;
      isBg[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < width; x++) {
    tryPush(x, 0);
    tryPush(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    tryPush(0, y);
    tryPush(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    const y = (p - x) / width;
    tryPush(x + 1, y);
    tryPush(x - 1, y);
    tryPush(x, y + 1);
    tryPush(x, y - 1);
  }

  for (let p = 0; p < total; p++) {
    if (isBg[p]) {
      data[p * 4 + 3] = 0;
    } else if (featherSpan > 0) {
      const x = p % width;
      const y = (p - x) / width;
      const touchesBg =
        (x > 0 && isBg[p - 1]) ||
        (x < width - 1 && isBg[p + 1]) ||
        (y > 0 && isBg[p - width]) ||
        (y < height - 1 && isBg[p + width]);
      if (touchesBg) {
        const idx = p * 4;
        const d = minDistToBg(data[idx], data[idx + 1], data[idx + 2]);
        if (d < maxDist + featherSpan) {
          const factor = Math.max(0, Math.min(1, (d - maxDist) / featherSpan));
          data[idx + 3] = Math.round(data[idx + 3] * factor);
        }
      }
    }
  }

  pruneTinyComponents(
    data,
    width,
    height,
    options?.category === "shoes" || options?.category === "glasses" ? 0.08 : 0.15
  );

  ctx.putImageData(imgData, 0, 0);
  return cropAndCompressTransparentCanvas(canvas, maxDimension, 4);
}

/**
 * Helper to detect whether an overlay URL is a legacy 1:2 full-canvas asset
 * (e.g., /trial-room/overlays/*.svg or legacy baked 400x800 PNG) vs a tightly cropped cutout.
 */
export function isLegacyFullCanvasOverlayUrl(url: string): boolean {
  if (!url) return false;
  const clean = url.split("?")[0].toLowerCase();
  return clean.startsWith("/trial-room/overlays/") && clean.endsWith(".svg");
}

/**
 * Converts a data URL to Blob for Firebase Storage upload.
 */
function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(",");
  const mime = header.match(/data:([^;]+)/)?.[1] || "image/png";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Uploads a compact transparent overlay cutout to Firebase Storage so Firestore product documents
 * store a tiny CDN URL instead of large base64 strings. Gracefully falls back to compact data URL
 * if Firebase Storage is offline/blocked/unconfigured.
 */
export async function uploadTryOnOverlayToStorage(
  dataUrl: string,
  productHint = "garment"
): Promise<{ url: string; uploadedToStorage: boolean }> {
  if (!dataUrl.startsWith("data:")) {
    return { url: dataUrl, uploadedToStorage: false };
  }

  if (!storage || !storage.app?.options?.storageBucket) {
    return { url: dataUrl, uploadedToStorage: false };
  }

  try {
    const blob = dataUrlToBlob(dataUrl);
    const ext = blob.type.includes("webp") ? "webp" : "png";
    const safeSlug = productHint
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 32) || "garment";
    const filePath = `trial-room-overlays/${safeSlug}-${Date.now()}.${ext}`;
    const fileRef = storageRef(storage, filePath);

    const uploadPromise = uploadBytes(fileRef, blob, {
      contentType: blob.type,
      cacheControl: "public, max-age=31536000",
    }).then((snap) => getDownloadURL(snap.ref));

    // 6-second timeout so admin never hangs if storage rules aren't deployed yet
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Storage upload timed out")), 6000)
    );

    const downloadUrl = await Promise.race([uploadPromise, timeoutPromise]);
    return { url: downloadUrl, uploadedToStorage: true };
  } catch (err) {
    console.warn("[OverlayStorage] Falling back to compact inline data URL:", err);
    return { url: dataUrl, uploadedToStorage: false };
  }
}

/**
 * Prepares a customer-uploaded photo in the browser for 'Try On Me' AI Virtual Try-On.
 * Resizes to max 1024px portrait JPEG (~120–240 KB) for fast, private ephemeral processing.
 */
export async function prepareUserPhotoForTryOn(
  file: File,
  maxDimension = 1024
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Please upload a valid image file (JPG, PNG, or WebP)."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read uploaded photo."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Could not decode uploaded photo."));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Could not initialize photo processor."));
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.88));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Trims transparent outer margins from an existing overlay image (e.g. legacy 400x800 PNG)
 * into a tight cutout for re-calibration.
 */
export function trimTransparentCanvasMargins(
  img: HTMLImageElement | HTMLCanvasElement,
  maxDimension = 560
): string | null {
  try {
    const w = ("naturalWidth" in img ? img.naturalWidth : img.width) || 400;
    const h = ("naturalHeight" in img ? img.naturalHeight : img.height) || 800;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const res = cropAndCompressTransparentCanvas(canvas, maxDimension, 4);
    return res.hasTransparency ? res.croppedDataUrl : null;
  } catch {
    return null;
  }
}

/**
 * Loads an image cleanly as a Promise (with crossOrigin anonymous when remote).
 */
export function loadImageAsync(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith("data:") && !src.startsWith("/")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src.slice(0, 64)}`));
    img.src = src;
  });
}

/**
 * Composites a downloadable 800x1600 snapshot of the current 2D Studio Look.
 */
export async function export2DLookSnapshot(params: {
  avatar: TryOnAvatarGender;
  studioTheme: "light" | "warm" | "dark";
  layers: {
    category: TryOnCategory;
    src: string;
    zIndex: number;
    offsetX: number;
    offsetY: number;
    scale: number;
    isFullCanvas: boolean;
  }[];
}): Promise<string> {
  const W = 800;
  const H = 1600;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable.");

  // Studio cyclorama backdrop
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  if (params.studioTheme === "dark") {
    grad.addColorStop(0, "#1c1917");
    grad.addColorStop(0.7, "#0c0a09");
    grad.addColorStop(1, "#000000");
  } else if (params.studioTheme === "warm") {
    grad.addColorStop(0, "#f5efe6");
    grad.addColorStop(0.75, "#ede4d7");
    grad.addColorStop(1, "#dfd3c2");
  } else {
    grad.addColorStop(0, "#f6f5f2");
    grad.addColorStop(0.75, "#faf9f7");
    grad.addColorStop(1, "#e8e4dd");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle floor shadow under model feet
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.14)";
  ctx.beginPath();
  ctx.ellipse(W / 2, H * 0.968, 150, 20, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Base photorealistic studio model
  const avatarImg = await loadImageAsync(`/trial-room/avatars/${params.avatar}.png`);
  ctx.drawImage(avatarImg, 0, 0, W, H);

  // Draw sorted garment layers
  const sorted = [...params.layers].sort((a, b) => a.zIndex - b.zIndex);
  for (const layer of sorted) {
    try {
      const img = await loadImageAsync(layer.src);
      if (layer.isFullCanvas) {
        const dx = (layer.offsetX / 100) * W;
        const dy = (layer.offsetY / 100) * H;
        ctx.save();
        ctx.translate(W / 2 + dx, H / 2 + dy);
        ctx.scale(layer.scale, layer.scale);
        ctx.drawImage(img, -W / 2, -H / 2, W, H);
        ctx.restore();
      } else {
        const anchor = MODEL_ANATOMICAL_ANCHORS[params.avatar][layer.category];
        const aspect = (img.naturalWidth || 1) / (img.naturalHeight || 1);
        let drawW = anchor.baseWidth * 2 * layer.scale;
        let drawH = drawW / aspect;
        const maxH = anchor.maxHeight * 2 * layer.scale * 1.15;
        if (drawH > maxH) {
          drawH = maxH;
          drawW = drawH * aspect;
        }
        const cx = anchor.centerX * 2 + (layer.offsetX / 100) * W;
        const ty = anchor.topY * 2 + (layer.offsetY / 100) * H;
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.18)";
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 6;
        ctx.drawImage(img, cx - drawW / 2, ty, drawW, drawH);
        ctx.restore();
      }
    } catch {
      // Skip layer if external image lacks CORS
    }
  }

  return canvas.toDataURL("image/png");
}

/**
 * Deep-Learning In-Browser Neural Segmentation Cutout powered by @imgly/background-removal
 * (ISNet/U2Net ONNX via WebGPU/WASM — 100% free, zero API billing, works on complex walls,
 * outdoor shots, shadows, and patterned studio backgrounds).
 *
 * When Gemini Vision provides a `garmentBox`, we crop cleanly around the target garment first
 * (excluding human heads, separate pants/tops, hangers, or side-by-side back views) before
 * neural matting!
 */
export async function extractNeuralBrowserCutout(
  sourceUrl: string,
  options?: {
    garmentBox?: [number, number, number, number];
    maxDimension?: number;
    category?: TryOnCategory;
    onProgress?: (stage: string, ratio: number) => void;
  }
): Promise<CutoutExtractionResult> {
  const maxDimension = options?.maxDimension ?? 560;
  const img = await loadImageAsync(sourceUrl);

  // 1. Pre-crop to Gemini Vision's target garmentBox (when present) and downscale to <= 900px for speed
  const natW = img.naturalWidth || 600;
  const natH = img.naturalHeight || 600;
  let sx = 0;
  let sy = 0;
  let sw = natW;
  let sh = natH;

  if (options?.garmentBox && options.garmentBox.length === 4) {
    const [yMin, xMin, yMax, xMax] = options.garmentBox;
    const padX = Math.round(natW * 0.03);
    const padY = Math.round(natH * 0.03);
    sx = Math.max(0, Math.floor((xMin / 1000) * natW) - padX);
    sy = Math.max(0, Math.floor((yMin / 1000) * natH) - padY);
    const ex = Math.min(natW, Math.ceil((xMax / 1000) * natW) + padX);
    const ey = Math.min(natH, Math.ceil((yMax / 1000) * natH) + padY);
    if (ex - sx > 48 && ey - sy > 48) {
      sw = ex - sx;
      sh = ey - sy;
    }
  }

  const workScale = Math.min(1, 900 / Math.max(sw, sh));
  const preCanvas = document.createElement("canvas");
  preCanvas.width = Math.max(32, Math.round(sw * workScale));
  preCanvas.height = Math.max(32, Math.round(sh * workScale));
  const preCtx = preCanvas.getContext("2d");
  if (!preCtx) throw new Error("Canvas context unavailable.");
  preCtx.imageSmoothingEnabled = true;
  preCtx.imageSmoothingQuality = "high";
  preCtx.drawImage(img, sx, sy, sw, sh, 0, 0, preCanvas.width, preCanvas.height);

  const preBlob = await new Promise<Blob>((resolve, reject) => {
    preCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not encode image blob."))),
      "image/png"
    );
  });

  // 2. Dynamically load @imgly/background-removal on client only
  options?.onProgress?.("Loading neural matting model...", 0.15);
  const { removeBackground } = await import("@imgly/background-removal");

  const resultBlob = await removeBackground(preBlob, {
    model: "isnet_fp16",
    output: {
      format: "image/png",
      quality: 0.92,
    },
    progress: (key: string, current: number, total: number) => {
      const ratio = total > 0 ? Math.min(1, current / total) : 0.5;
      if (key.includes("fetch")) {
        options?.onProgress?.(
          `Downloading neural matting weights (${Math.round(ratio * 100)}%)...`,
          0.15 + ratio * 0.45
        );
      } else {
        options?.onProgress?.("Isolating garment with neural segmentation...", 0.65 + ratio * 0.3);
      }
    },
  });

  options?.onProgress?.("Trimming & optimizing transparent cutout...", 0.96);
  const objUrl = URL.createObjectURL(resultBlob);
  try {
    const matteImg = await loadImageAsync(objUrl);
    const outCanvas = document.createElement("canvas");
    outCanvas.width = matteImg.naturalWidth || preCanvas.width;
    outCanvas.height = matteImg.naturalHeight || preCanvas.height;
    const outCtx = outCanvas.getContext("2d", { willReadFrequently: true });
    if (!outCtx) throw new Error("Canvas context unavailable.");
    outCtx.drawImage(matteImg, 0, 0);
    return cropAndCompressTransparentCanvas(outCanvas, maxDimension, 4);
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

// Re-export subtle chroma helper if needed elsewhere
export { getChroma };
