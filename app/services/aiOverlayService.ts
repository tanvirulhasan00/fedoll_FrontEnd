import { GoogleGenAI } from "@google/genai";
import type { TryOnCategory, TryOnAvatarGender } from "~/firebase";

export interface AiOverlayAnalysis {
  category: TryOnCategory;
  garmentType: string;
  compatibleAvatars: TryOnAvatarGender[];
  recommendedScale: number;
  suggestedZIndex?: number;
  dominantColor?: string;
  description?: string;
  hasHumanModel?: boolean;
  hasHanger?: boolean;
  isSkinTonedFabric?: boolean;
  /** Normalized 0..1000 [ymin, xmin, ymax, xmax] bounding box of ONLY the target garment */
  garmentBox?: [number, number, number, number];
  /** Optional normalized 0..1000 [ymin, xmin, ymax, xmax] inner collar opening showing wall/hanger */
  collarOpeningBox?: [number, number, number, number];
  /** Normalized 0..1000 Y position of the neckline/collar top */
  collarY?: number;
}

export interface RemoveBackgroundOptions {
  tolerance?: number; // 0 - 100 (default: 26)
  feather?: number; // 0 - 20 (default: 6)
  autoCrop?: boolean; // Default: true (crops tightly to visible garment pixels)
  isolatePrimaryGarment?: boolean; // Default: true (splits front+back side-by-side collages cleanly)
  category?: TryOnCategory; // Helps isolate only clothing/shoes/cap/glasses when worn by a model
  extractGarmentOnly?: boolean; // Default: true (strips human head, bare arms, and pants from model-worn photos)
  aiHints?: AiOverlayAnalysis | null;
}

export interface RemoveBackgroundResult {
  dataUrl: string; // Full trimmed or uncropped transparent data URL
  croppedDataUrl: string; // Tightly cropped to garment bounding box (no empty transparent borders)
  width: number;
  height: number;
  croppedWidth: number;
  croppedHeight: number;
  bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  };
}

export interface MannequinAnchorBox {
  centerX: number; // 0..400 coordinate
  topY: number; // 0..800 coordinate
  baseWidth: number; // Target width at scale 1.0
  maxHeight: number; // Target max height at scale 1.0
}

/**
 * Standardized 400x800 Model Anchor Coordinates calibrated per studio model.
 * Keeps clothing, shoes, caps, and glasses aligned seamlessly to real human proportions.
 */
export const MODEL_ANATOMICAL_ANCHORS: Record<
  TryOnAvatarGender,
  Record<TryOnCategory, MannequinAnchorBox>
> = {
  male: {
    clothing: { centerX: 200, topY: 169, baseWidth: 192, maxHeight: 242 },
    shoes: { centerX: 200, topY: 720, baseWidth: 138, maxHeight: 72 },
    cap: { centerX: 200, topY: 42, baseWidth: 112, maxHeight: 78 },
    glasses: { centerX: 200, topY: 94, baseWidth: 88, maxHeight: 38 },
  },
  female: {
    clothing: { centerX: 200, topY: 173, baseWidth: 176, maxHeight: 232 },
    shoes: { centerX: 200, topY: 722, baseWidth: 126, maxHeight: 68 },
    cap: { centerX: 200, topY: 46, baseWidth: 108, maxHeight: 74 },
    glasses: { centerX: 200, topY: 97, baseWidth: 82, maxHeight: 36 },
  },
  child: {
    clothing: { centerX: 200, topY: 193, baseWidth: 168, maxHeight: 218 },
    shoes: { centerX: 200, topY: 722, baseWidth: 126, maxHeight: 68 },
    cap: { centerX: 200, topY: 56, baseWidth: 114, maxHeight: 76 },
    glasses: { centerX: 200, topY: 108, baseWidth: 86, maxHeight: 38 },
  },
};

export interface MannequinFitOptions {
  category: TryOnCategory;
  scale?: number; // Default: 1.0
  offsetX?: number; // In 400x800 coordinate units (default: 0)
  offsetY?: number; // In 400x800 coordinate units (default: 0)
  avatarGender?: TryOnAvatarGender;
}

/**
 * Resolves the Gemini API Key from environment or explicit parameter
 */
export const getGeminiApiKey = (overrideKey?: string): string => {
  if (overrideKey && overrideKey.trim()) return overrideKey.trim();
  if (typeof process !== "undefined") {
    if (process.env?.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
    if (process.env?.VITE_GEMINI_API_KEY) return process.env.VITE_GEMINI_API_KEY;
  }
  if (typeof import.meta !== "undefined" && import.meta.env?.VITE_GEMINI_API_KEY) {
    return import.meta.env.VITE_GEMINI_API_KEY;
  }
  return "";
};

/**
 * Uses Gemini Multimodal AI to inspect a product image and automatically determine:
 * 1. Category (clothing, shoes, cap, glasses)
 * 2. Garment type
 * 3. Compatible avatars (male, female, child)
 * 4. Recommended trial-room scale multiplier
 */
export async function analyzeProductWithGemini(
  imageBase64: string,
  mimeType: string = "image/jpeg",
  productName?: string,
  apiKey?: string
): Promise<AiOverlayAnalysis> {
  const resolvedApiKey = getGeminiApiKey(apiKey);
  if (!resolvedApiKey) {
    throw new Error(
      "Gemini API key is missing. Ensure GEMINI_API_KEY is configured in your .env file."
    );
  }

  const ai = new GoogleGenAI({ apiKey: resolvedApiKey });

  const prompt = `You are an expert fashion computer-vision specialist for an eCommerce 2D virtual trial room.
Analyze this product image ${productName ? `(Product name: "${productName}")` : ""}.

Determine how to extract ONLY the target garment/accessory fabric itself — cleanly EXCLUDING:
- any wooden/plastic/metal clothes hanger or hanger hook above/inside the collar
- any brand watermark text, logo overlays, or price stickers
- any studio props (leaves, plants, pebbles, bags, tags)
- any human model's head, face, neck skin, bare arms/hands, and separate trousers/shorts
- if two views (front + back) appear side by side, bound ONLY the front view.

You MUST reply with ONLY a valid raw JSON object (no markdown fences, no commentary).
Schema:
{
  "category": "clothing" | "shoes" | "cap" | "glasses",
  "garmentType": "e.g. T-Shirt, Hoodie, Oxford Shirt, Denim Jacket, Sneakers, Cap, Sunglasses, Dress",
  "compatibleAvatars": ["male", "female"] (include "child" if appropriate),
  "recommendedScale": number between 0.85 and 1.25 (default 1.0),
  "suggestedZIndex": 20 for clothing, 30 for shoes, 40 for cap, 50 for glasses,
  "dominantColor": "e.g. Royal Blue, Beige, Tan, Navy, Black",
  "description": "Brief 1-sentence description of the isolated garment piece",
  "hasHumanModel": boolean (true if a human model is wearing the product in the photo),
  "hasHanger": boolean (true if the item hangs on a clothes hanger),
  "isSkinTonedFabric": boolean (true ONLY if the garment fabric itself is beige/tan/camel/peach/nude),
  "garmentBox": [ymin, xmin, ymax, xmax] (integers 0..1000 tightly enclosing ONLY the target item fabric: start at the fabric collar shoulder crest below any hanger hook or human chin, span outer sleeves, and stop strictly at bottom hem ABOVE any shorts/jeans),
  "collarOpeningBox": [ymin, xmin, ymax, xmax] | null (optional small box inside the scoop/crew collar opening if hanger crossbar or wall is visible inside the neckline),
  "collarY": integer 0..1000 (vertical start of neckline/collar for upper garments)
}`;

  const modelsToTry = [
    "gemini-2.5-flash",
    "gemini-flash-latest",
    "gemini-3.1-flash-lite",
    "gemini-2.0-flash",
  ];

  for (const modelName of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        config: {
          responseMimeType: "application/json",
        },
        contents: [
          { text: prompt },
          {
            inlineData: {
              mimeType: mimeType || "image/jpeg",
              data: imageBase64,
            },
          },
        ],
      });

      const rawText = (response.text || "").trim();
      const stripped = rawText
        .replace(/```json/gi, "")
        .replace(/```/g, "")
        .trim();
      const jsonMatch = stripped.match(/\{[\s\S]*\}/);
      const cleanJson = jsonMatch ? jsonMatch[0] : stripped;

      const parsed = JSON.parse(cleanJson);
      const isValidBox = (b: unknown): b is [number, number, number, number] =>
        Array.isArray(b) &&
        b.length === 4 &&
        b.every((n: unknown) => typeof n === "number" && n >= 0 && n <= 1000);

      const validBox = isValidBox(parsed.garmentBox) ? parsed.garmentBox : undefined;
      const validCollarBox = isValidBox(parsed.collarOpeningBox)
        ? parsed.collarOpeningBox
        : undefined;

      return {
        category: (["clothing", "shoes", "cap", "glasses"].includes(parsed.category)
          ? parsed.category
          : "clothing") as TryOnCategory,
        garmentType: parsed.garmentType || "Garment",
        compatibleAvatars: Array.isArray(parsed.compatibleAvatars)
          ? parsed.compatibleAvatars.filter((a: string) =>
              ["male", "female", "child"].includes(a)
            )
          : ["male", "female"],
        recommendedScale:
          typeof parsed.recommendedScale === "number" &&
          parsed.recommendedScale >= 0.5 &&
          parsed.recommendedScale <= 2.0
            ? parsed.recommendedScale
            : 1.0,
        suggestedZIndex:
          typeof parsed.suggestedZIndex === "number"
            ? parsed.suggestedZIndex
            : parsed.category === "shoes"
            ? 30
            : parsed.category === "cap"
            ? 40
            : parsed.category === "glasses"
            ? 50
            : 20,
        dominantColor: parsed.dominantColor || "Natural",
        description: parsed.description || "2D Wearable Garment Overlay",
        hasHumanModel: Boolean(parsed.hasHumanModel),
        hasHanger: Boolean(parsed.hasHanger),
        isSkinTonedFabric: Boolean(parsed.isSkinTonedFabric),
        garmentBox: validBox,
        collarOpeningBox: validCollarBox,
        collarY:
          typeof parsed.collarY === "number" && parsed.collarY >= 0 && parsed.collarY <= 1000
            ? parsed.collarY
            : undefined,
      };
    } catch (err: unknown) {
      console.warn(`Gemini vision analysis with ${modelName} failed:`, err);
    }
  }

  // Fallback classification if all API calls fail
  const nameLower = (productName || "").toLowerCase();
  let cat: TryOnCategory = "clothing";
  if (nameLower.includes("shoe") || nameLower.includes("sneaker") || nameLower.includes("boot")) {
    cat = "shoes";
  } else if (nameLower.includes("cap") || nameLower.includes("hat") || nameLower.includes("beanie")) {
    cat = "cap";
  } else if (nameLower.includes("glass") || nameLower.includes("sunglass") || nameLower.includes("frame")) {
    cat = "glasses";
  }

  return {
    category: cat,
    garmentType: "Product Apparel",
    compatibleAvatars: ["male", "female"],
    recommendedScale: 1.0,
    suggestedZIndex: cat === "shoes" ? 30 : cat === "cap" ? 40 : cat === "glasses" ? 50 : 20,
    dominantColor: "Original",
    description: "Auto-generated 2D virtual trial room asset",
  };
}

/**
 * Accurate YCbCr + RGB human skin detector that excludes pale off-white/cream fabrics.
 */
function isHumanSkinPixel(r: number, g: number, b: number): boolean {
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (maxC < 65) return false;
  if (minC > 222 && maxC - minC < 24) return false;

  const rgbRule =
    r > 85 &&
    g > 40 &&
    b > 20 &&
    maxC - minC > 14 &&
    Math.abs(r - g) > 8 &&
    r > g &&
    r > b;
  if (!rgbRule) return false;

  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return cb >= 77 && cb <= 128 && cr >= 133 && cr <= 176;
}

/**
 * Detects neutral studio/checkerboard grey-white background tones vs chromatic fabrics.
 */
function colorDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function getChroma(r: number, g: number, b: number): number {
  return Math.max(r, g, b) - Math.min(r, g, b);
}

/**
 * Inspects an already-saved raster overlay image to detect broken stale cutouts
 * (e.g., baked grey checkerboard boxes, noisy speckles, or oversized padding).
 */
export function inspectRasterOverlayQuality(img: HTMLImageElement): {
  isClean: boolean;
  reason?: string;
} {
  try {
    const w = Math.min(200, img.naturalWidth || img.width || 200);
    const h = Math.min(400, img.naturalHeight || img.height || 400);
    if (w < 20 || h < 20) return { isClean: false, reason: "Image too small" };

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { isClean: true };
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    let opaqueCount = 0;
    let hardNeutralEdgeCount = 0;
    let perimeterChecked = 0;
    let holeSuspects = 0;

    let minX = w, maxX = 0, minY = h, maxY = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (data[idx + 3] > 36) {
          opaqueCount++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;

          const isPerimeterOpaque =
            (x > 0 && data[(y * w + x - 1) * 4 + 3] < 20) ||
            (x < w - 1 && data[(y * w + x + 1) * 4 + 3] < 20) ||
            (y > 0 && data[((y - 1) * w + x) * 4 + 3] < 20) ||
            (y < h - 1 && data[((y + 1) * w + x) * 4 + 3] < 20);
          if (isPerimeterOpaque) {
            perimeterChecked++;
            const r = data[idx], g = data[idx + 1], b = data[idx + 2];
            const chroma = getChroma(r, g, b);
            const lum = (r + g + b) / 3;
            // Detect grey/white rectangular wall or checkerboard fragments left on perimeter
            if (chroma <= 14 && lum >= 155 && lum <= 242) {
              hardNeutralEdgeCount++;
            }
          }
        }
      }
    }

    if (opaqueCount < 40) return { isClean: false, reason: "Empty cutout" };

    // Detect checkerboard / neutral wall clouds still clinging around edges
    const neutralEdgeRatio = perimeterChecked > 0 ? hardNeutralEdgeCount / perimeterChecked : 0;
    if (neutralEdgeRatio > 0.36) {
      return { isClean: false, reason: "Residual neutral background fringe detected" };
    }

    // Check center core transparency ratio (holes eaten into solid shirts)
    const cw1 = minX + Math.floor((maxX - minX) * 0.3);
    const cw2 = minX + Math.floor((maxX - minX) * 0.7);
    const ch1 = minY + Math.floor((maxY - minY) * 0.35);
    const ch2 = minY + Math.floor((maxY - minY) * 0.75);
    let coreTotal = 0;
    for (let y = ch1; y <= ch2; y++) {
      for (let x = cw1; x <= cw2; x++) {
        coreTotal++;
        if (data[(y * w + x) * 4 + 3] < 25) holeSuspects++;
      }
    }
    if (coreTotal > 30 && holeSuspects / coreTotal > 0.14) {
      return { isClean: false, reason: "Interior transparent holes detected" };
    }

    return { isClean: true };
  } catch {
    return { isClean: true };
  }
}

/**
 * Client-Side Edge-Connected Studio Extraction + Garment-Only Segmentation Engine:
 * 1. Builds multi-cluster background prototypes + checkerboard & neutral wall gradient BFS
 *    (even when outer PNG corners are already partially transparent) while respecting high-edge borders.
 * 2. Splits side-by-side front+back collages to keep only the front garment.
 * 3. Strips human model heads/neck skin/bare arms/pants AND wooden/plastic hanger hooks + wall collar pockets.
 * 4. Removes disconnected background islands (watermark text, leaves, floor pebbles) via 4-connected components.
 * 5. Cleans 1px outer border halo for crisp anti-aliased silhouettes.
 */
export function removeBackgroundFromImageElement(
  img: HTMLImageElement | HTMLCanvasElement,
  options?: RemoveBackgroundOptions
): RemoveBackgroundResult {
  const tolerance = options?.tolerance ?? 28;
  const feather = options?.feather ?? 6;
  const autoCrop = options?.autoCrop ?? true;
  const isolatePrimaryGarment = options?.isolatePrimaryGarment ?? true;
  const extractGarmentOnly = options?.extractGarmentOnly ?? true;
  const category = options?.category || "clothing";
  const aiHints = options?.aiHints;

  const naturalW =
    ("naturalWidth" in img ? img.naturalWidth : img.width) || img.width || 600;
  const naturalH =
    ("naturalHeight" in img ? img.naturalHeight : img.height) || img.height || 600;

  const maxDim = 900;
  const downScale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
  const width = Math.max(1, Math.round(naturalW * downScale));
  const height = Math.max(1, Math.round(naturalH * downScale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("Could not initialize 2D canvas context.");
  }

  ctx.drawImage(img, 0, 0, width, height);

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  const totalPixels = width * height;

  // Compute local luminance map + gradient magnitude to protect true garment contours
  const lum = new Float32Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    const dIdx = i * 4;
    lum[i] = 0.299 * data[dIdx] + 0.587 * data[dIdx + 1] + 0.114 * data[dIdx + 2];
  }

  // Build multi-cluster background prototypes from outer border strip + air-adjacent pixels
  const clusterBuckets = new Map<
    string,
    { rSum: number; gSum: number; bSum: number; count: number; chroma: number }
  >();
  const seedPixels: number[] = [];

  const registerBgSample = (pIdx: number) => {
    const dIdx = pIdx * 4;
    const a = data[dIdx + 3];
    if (a < 30) {
      seedPixels.push(pIdx);
      return;
    }
    const r = data[dIdx],
      g = data[dIdx + 1],
      b = data[dIdx + 2];
    const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
    const existing = clusterBuckets.get(key);
    if (existing) {
      existing.rSum += r;
      existing.gSum += g;
      existing.bSum += b;
      existing.count++;
    } else {
      clusterBuckets.set(key, {
        rSum: r,
        gSum: g,
        bSum: b,
        count: 1,
        chroma: getChroma(r, g, b),
      });
    }
  };

  // Sample outer frame border + corners
  const borderPad = Math.max(2, Math.floor(Math.min(width, height) * 0.015));
  for (let x = 0; x < width; x++) {
    registerBgSample(x);
    registerBgSample((height - 1) * width + x);
    if (borderPad < height) registerBgSample(borderPad * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    registerBgSample(y * width);
    registerBgSample(y * width + (width - 1));
    if (borderPad < width) registerBgSample(y * width + borderPad);
  }

  // Pick top 6 border color clusters (captures both white & grey checkerboard tiles + studio wall shadows!)
  const sortedClusters = Array.from(clusterBuckets.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
    .map((c) => ({
      r: c.rSum / c.count,
      g: c.gSum / c.count,
      b: c.bSum / c.count,
      chroma: c.chroma,
      count: c.count,
    }));

  // Detect checkerboard neutral range among top border clusters
  const neutralClusters = sortedClusters.filter((c) => c.chroma <= 20 && (c.r + c.g + c.b) / 3 >= 165);
  const hasCheckerboardOrGradientWall =
    neutralClusters.length >= 2 &&
    Math.abs(
      (neutralClusters[0].r + neutralClusters[0].g + neutralClusters[0].b) / 3 -
        (neutralClusters[1].r + neutralClusters[1].g + neutralClusters[1].b) / 3
    ) >= 16;

  // Estimate dominant garment center color BEFORE flooding so flood-fill respects garment chromaticity
  const coreX1 = Math.floor(width * 0.36);
  const coreX2 = Math.floor(width * 0.64);
  const coreY1 = Math.floor(height * 0.35);
  const coreY2 = Math.floor(height * 0.65);
  let estR = 0,
    estG = 0,
    estB = 0,
    estCnt = 0;
  for (let y = coreY1; y <= coreY2; y += 2) {
    for (let x = coreX1; x <= coreX2; x += 2) {
      const dIdx = (y * width + x) * 4;
      if (data[dIdx + 3] > 200) {
        estR += data[dIdx];
        estG += data[dIdx + 1];
        estB += data[dIdx + 2];
        estCnt++;
      }
    }
  }
  const hasEstCore = estCnt > 20;
  if (hasEstCore) {
    estR /= estCnt;
    estG /= estCnt;
    estB /= estCnt;
  }
  const coreChroma = hasEstCore ? getChroma(estR, estG, estB) : 0;

  // Hue+Luma separated background matching: prevents grey/white walls from ever eating colorful/pastel garments
  const maxHueDist = 14 + tolerance * 0.38; // ~26 at tol 32: strictly rejects sky-blue/tan/red/green
  const maxLumDist = 18 + tolerance * 1.35; // ~61 at tol 32: absorbs grey wall lighting gradients
  const thresholdDist = 16 + tolerance * 1.45;
  const featherDist = (feather / 100) * 180;

  const isWallNeutral =
    sortedClusters.length > 0 &&
    sortedClusters.filter((c) => c.chroma <= 22).length >= Math.ceil(sortedClusters.length * 0.6);
  const neutralBorderLums = sortedClusters
    .filter((c) => c.chroma <= 22)
    .map((c) => (c.r + c.g + c.b) / 3);
  const minWallLum =
    neutralBorderLums.length > 0 ? Math.max(106, Math.min(...neutralBorderLums) - 24) : 112;
  const garmentIsChromatic = hasEstCore && coreChroma >= 24;

  const hueLumaDistToCluster = (
    r: number,
    g: number,
    b: number,
    c: { r: number; g: number; b: number; chroma: number }
  ): { hueD: number; lumD: number; totalD: number } => {
    const lumP = (r + g + b) / 3;
    const lumC = (c.r + c.g + c.b) / 3;
    const lumShift = lumP - lumC;
    const cr = r - lumShift - c.r;
    const cg = g - lumShift - c.g;
    const cb = b - lumShift - c.b;
    const hueD = Math.sqrt(cr * cr + cg * cg + cb * cb);
    const lumD = Math.abs(lumShift);
    return { hueD, lumD, totalD: hueD * 2.1 + lumD * 0.65 };
  };

  const minBgClusterDist = (r: number, g: number, b: number): number => {
    if (sortedClusters.length === 0) return colorDistance(r, g, b, 255, 255, 255);
    let minD = Infinity;
    for (const c of sortedClusters) {
      const { hueD, lumD } = hueLumaDistToCluster(r, g, b, c);
      // Enforce strict hue gate against neutral walls
      const effectiveD = hueD > maxHueDist * 1.15 ? 999 : lumD + hueD * 2.0;
      if (effectiveD < minD) minD = effectiveD;
    }
    return minD;
  };

  // Multi-Seed Adaptive Edge-Connected BFS Flood-Fill
  const visited = new Uint8Array(totalPixels);
  const isBg = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;

  const isEdgeStrong = (x: number, y: number): boolean => {
    if (x <= 0 || x >= width - 1 || y <= 0 || y >= height - 1) return false;
    const p = y * width + x;
    const gx = Math.abs(lum[p + 1] - lum[p - 1]);
    const gy = Math.abs(lum[p + width] - lum[p - width]);
    return gx + gy > 46;
  };

  const matchesWallLookahead = (x: number, y: number, fromX: number, fromY: number): boolean => {
    // Allow bridging thin 1-3px dark neutral grout seams ONLY between two neutral wall stone tiles,
    // NEVER across black prints touching chromatic garment fabric.
    const dx = Math.sign(x - fromX);
    const dy = Math.sign(y - fromY);
    const px = dy === 0 ? 0 : 1;
    const py = dx === 0 ? 0 : 1;

    // Guard perpendicular neighborhood so black ink prints near hem/sleeves are never bridged
    for (let lat = -3; lat <= 3; lat++) {
      if (lat === 0) continue;
      const lx = x + px * lat;
      const ly = y + py * lat;
      if (lx >= 0 && lx < width && ly >= 0 && ly < height) {
        const lIdx = (ly * width + lx) * 4;
        if (data[lIdx + 3] > 32 && getChroma(data[lIdx], data[lIdx + 1], data[lIdx + 2]) > 24) {
          return false;
        }
      }
    }

    // Require confirmed bright neutral wall BOTH behind and ahead of the thin 1-3px grout line
    let hasWallBehind = false;
    const bx = x - dx * 2;
    const by = y - dy * 2;
    if (bx >= 0 && bx < width && by >= 0 && by < height) {
      const bIdx = (by * width + bx) * 4;
      if (data[bIdx + 3] < 32) {
        hasWallBehind = true;
      } else {
        const br = data[bIdx],
          bg = data[bIdx + 1],
          bb = data[bIdx + 2];
        if (getChroma(br, bg, bb) <= 20 && (br + bg + bb) / 3 >= minWallLum) {
          hasWallBehind = true;
        }
      }
    }
    if (!hasWallBehind) return false;

    for (let step = 1; step <= 3; step++) {
      const nx = x + dx * step;
      const ny = y + dy * step;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) return true;
      const nIdx = (ny * width + nx) * 4;
      if (data[nIdx + 3] < 32) return true;
      const nr = data[nIdx],
        ng = data[nIdx + 1],
        nb = data[nIdx + 2];
      const nChroma = getChroma(nr, ng, nb);
      const nLum = (nr + ng + nb) / 3;
      if (nChroma > 22) return false; // Hit colorful shirt edge -> DO NOT bridge!
      if (nChroma <= 18 && nLum >= minWallLum && minBgClusterDist(nr, ng, nb) <= maxLumDist * 1.4) {
        return true;
      }
    }
    return false;
  };

  const tryEnqueue = (x: number, y: number, fromIdx: number) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const pIdx = y * width + x;
    if (visited[pIdx]) return;

    const dIdx = pIdx * 4;
    const a = data[dIdx + 3];
    if (a < 32) {
      visited[pIdx] = 1;
      isBg[pIdx] = 1;
      queue[tail++] = pIdx;
      return;
    }

    const r = data[dIdx],
      g = data[dIdx + 1],
      b = data[dIdx + 2];
    const chroma = getChroma(r, g, b);
    const pLum = lum[pIdx];

    // Strict chroma guard: when background wall is neutral grey/white, NEVER flood chromatic garment colors
    if (isWallNeutral && chroma > Math.max(28, maxHueDist * 1.15)) {
      return;
    }

    let matchesBg = false;
    for (const c of sortedClusters) {
      const { hueD, lumD } = hueLumaDistToCluster(r, g, b, c);
      if (hueD <= maxHueDist && lumD <= maxLumDist) {
        matchesBg = true;
        break;
      }
    }

    // Handle neutral checkerboard / stone wall tile variations & dark grout lines between wall tiles
    if (!matchesBg && isWallNeutral && chroma <= 20) {
      if (hasCheckerboardOrGradientWall && pLum >= 120) {
        matchesBg = true;
      } else if (garmentIsChromatic && pLum >= minWallLum) {
        // Chromatic shirt against grey/stone wall: bright neutral wall tone (excluding dark tree/ink prints < minWallLum)
        matchesBg = true;
      } else if (fromIdx >= 0) {
        const fx = fromIdx % width;
        const fy = Math.floor(fromIdx / width);
        const fIdx = fromIdx * 4;
        if (data[fIdx + 3] >= 32) {
          const stepHueLum = colorDistance(r, g, b, data[fIdx], data[fIdx + 1], data[fIdx + 2]);
          if (stepHueLum <= 14 && !isEdgeStrong(x, y)) {
            if (!hasEstCore || colorDistance(r, g, b, estR, estG, estB) > 28 || pLum > 238) {
              matchesBg = true;
            }
          } else if (pLum < minWallLum && matchesWallLookahead(x, y, fx, fy)) {
            // Bridge thin 1-3px dark tile grout lines separating two grey wall tiles
            matchesBg = true;
          }
        }
      }
    }

    // Also allow bridging thin dark grout seams when garment is chromatic against stone tiles
    if (!matchesBg && isWallNeutral && garmentIsChromatic && chroma <= 18 && pLum < minWallLum && fromIdx >= 0) {
      const fx = fromIdx % width;
      const fy = Math.floor(fromIdx / width);
      if (matchesWallLookahead(x, y, fx, fy)) {
        matchesBg = true;
      }
    }

    if (matchesBg) {
      visited[pIdx] = 1;
      isBg[pIdx] = 1;
      queue[tail++] = pIdx;
    }
  };

  for (let x = 0; x < width; x++) {
    tryEnqueue(x, 0, -1);
    tryEnqueue(x, height - 1, -1);
  }
  for (let y = 1; y < height - 1; y++) {
    tryEnqueue(0, y, -1);
    tryEnqueue(width - 1, y, -1);
  }
  for (const sIdx of seedPixels) {
    if (!visited[sIdx]) {
      visited[sIdx] = 1;
      isBg[sIdx] = 1;
      queue[tail++] = sIdx;
    }
  }

  while (head < tail) {
    const curr = queue[head++];
    const cx = curr % width;
    const cy = Math.floor(curr / width);
    tryEnqueue(cx + 1, cy, curr);
    tryEnqueue(cx - 1, cy, curr);
    tryEnqueue(cx, cy + 1, curr);
    tryEnqueue(cx, cy - 1, curr);
  }

  for (let pIdx = 0; pIdx < totalPixels; pIdx++) {
    if (isBg[pIdx]) {
      data[pIdx * 4 + 3] = 0;
      continue;
    }

    if (featherDist > 0) {
      const x = pIdx % width;
      const y = Math.floor(pIdx / width);
      const touchesBg =
        (x > 0 && isBg[pIdx - 1]) ||
        (x < width - 1 && isBg[pIdx + 1]) ||
        (y > 0 && isBg[pIdx - width]) ||
        (y < height - 1 && isBg[pIdx + width]);

      if (touchesBg) {
        const dIdx = pIdx * 4;
        const dist = minBgClusterDist(data[dIdx], data[dIdx + 1], data[dIdx + 2]);
        if (dist < thresholdDist + featherDist) {
          const factor = Math.max(0, Math.min(1, (dist - thresholdDist) / featherDist));
          data[dIdx + 3] = Math.round(data[dIdx + 3] * factor);
        }
      }
    }
  }

  // Helper to compute current foreground bounding box
  const computeBounds = () => {
    const colCounts = new Int32Array(width);
    let bMinX = width;
    let bMinY = height;
    let bMaxX = 0;
    let bMaxY = 0;
    let count = 0;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const a = data[(y * width + x) * 4 + 3];
        if (a > 24) {
          count++;
          colCounts[x]++;
          if (x < bMinX) bMinX = x;
          if (x > bMaxX) bMaxX = x;
          if (y < bMinY) bMinY = y;
          if (y > bMaxY) bMaxY = y;
        }
      }
    }
    return { colCounts, minX: bMinX, minY: bMinY, maxX: bMaxX, maxY: bMaxY, count };
  };

  let { colCounts, minX, minY, maxX, maxY, count: visiblePixelsCount } = computeBounds();

  if (visiblePixelsCount === 0 || minX > maxX || minY > maxY) {
    minX = 0;
    minY = 0;
    maxX = width - 1;
    maxY = height - 1;
  } else {
    // 3. Split side-by-side front+back collages if present
    if (isolatePrimaryGarment && maxX - minX > width * 0.55) {
      const spanW = maxX - minX;
      const searchStart = minX + Math.floor(spanW * 0.34);
      const searchEnd = minX + Math.floor(spanW * 0.66);
      const minDensity = Math.max(2, Math.floor((maxY - minY) * 0.02));
      let bestGapStart = -1;
      let bestGapLen = 0;
      let curStart = -1;

      for (let x = searchStart; x <= searchEnd; x++) {
        if (colCounts[x] <= minDensity) {
          if (curStart === -1) curStart = x;
        } else if (curStart !== -1) {
          const len = x - curStart;
          if (len > bestGapLen) {
            bestGapLen = len;
            bestGapStart = curStart;
          }
          curStart = -1;
        }
      }
      if (curStart !== -1 && searchEnd - curStart > bestGapLen) {
        bestGapLen = searchEnd - curStart;
        bestGapStart = curStart;
      }

      if (bestGapLen >= Math.max(6, Math.floor(spanW * 0.03))) {
        for (let y = minY; y <= maxY; y++) {
          for (let x = bestGapStart + 1; x <= maxX; x++) {
            data[(y * width + x) * 4 + 3] = 0;
          }
        }
        ({ minX, minY, maxX, maxY, count: visiblePixelsCount } = computeBounds());
      }
    }

    // 4. Garment-Only Extraction (strips human head, neck skin, bare arms, pants, AND hangers/watermarks/props)
    if (extractGarmentOnly) {
      if (aiHints?.garmentBox) {
        const [yMinN, xMinN, yMaxN, xMaxN] = aiHints.garmentBox;
        const padX = Math.round(width * 0.025);
        const padY = Math.round(height * 0.02);
        const boxX1 = Math.max(0, Math.floor((xMinN / 1000) * width) - padX);
        const boxY1 = Math.max(0, Math.floor((yMinN / 1000) * height) - padY);
        const boxX2 = Math.min(width - 1, Math.ceil((xMaxN / 1000) * width) + padX);
        const boxY2 = Math.min(height - 1, Math.ceil((yMaxN / 1000) * height) + padY);

        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            if (x < boxX1 || x > boxX2 || y < boxY1 || y > boxY2) {
              data[(y * width + x) * 4 + 3] = 0;
            }
          }
        }

        // Clean inner collar opening (if hanger bar or studio wall is trapped inside collar scoop)
        if (aiHints.collarOpeningBox) {
          const [cy1, cx1, cy2, cx2] = aiHints.collarOpeningBox;
          const ox1 = Math.max(boxX1, Math.floor((cx1 / 1000) * width));
          const oy1 = Math.max(boxY1, Math.floor((cy1 / 1000) * height));
          const ox2 = Math.min(boxX2, Math.ceil((cx2 / 1000) * width));
          const oy2 = Math.min(boxY2, Math.ceil((cy2 / 1000) * height));
          for (let y = oy1; y <= oy2; y++) {
            for (let x = ox1; x <= ox2; x++) {
              const dIdx = (y * width + x) * 4;
              if (data[dIdx + 3] > 20) {
                const d = minBgClusterDist(data[dIdx], data[dIdx + 1], data[dIdx + 2]);
                if (d <= thresholdDist * 1.4 || isHumanSkinPixel(data[dIdx], data[dIdx + 1], data[dIdx + 2])) {
                  data[dIdx + 3] = 0;
                }
              }
            }
          }
        }

        // Remove bare skin (neck V-opening, bare arms/legs) inside garment box when model is present
        if (aiHints.hasHumanModel && !aiHints.isSkinTonedFabric) {
          for (let y = boxY1; y <= boxY2; y++) {
            for (let x = boxX1; x <= boxX2; x++) {
              const dIdx = (y * width + x) * 4;
              if (data[dIdx + 3] > 20 && isHumanSkinPixel(data[dIdx], data[dIdx + 1], data[dIdx + 2])) {
                data[dIdx + 3] = 0;
              }
            }
          }
        }

        ({ minX, minY, maxX, maxY } = computeBounds());
      } else if (category === "clothing") {
        // Offline Computer Vision Garment Segmentation (human model + hanger + bottom prop cleanup)
        const fgW = maxX - minX + 1;
        const fgH = maxY - minY + 1;

        if (fgW > 40 && fgH > 60) {
          const rowSpan = new Int32Array(height);
          const rowSkinCount = new Int32Array(height);
          const rowFgCount = new Int32Array(height);

          for (let y = minY; y <= maxY; y++) {
            let rMin = width;
            let rMax = -1;
            let fgCnt = 0;
            let skCnt = 0;
            for (let x = minX; x <= maxX; x++) {
              const dIdx = (y * width + x) * 4;
              if (data[dIdx + 3] > 24) {
                fgCnt++;
                if (x < rMin) rMin = x;
                if (x > rMax) rMax = x;
                if (isHumanSkinPixel(data[dIdx], data[dIdx + 1], data[dIdx + 2])) {
                  skCnt++;
                }
              }
            }
            rowFgCount[y] = fgCnt;
            rowSkinCount[y] = skCnt;
            rowSpan[y] = rMax >= rMin ? rMax - rMin + 1 : 0;
          }

          const torsoWidths: number[] = [];
          const midStart = minY + Math.floor(fgH * 0.24);
          const midEnd = minY + Math.floor(fgH * 0.68);
          for (let y = midStart; y <= midEnd; y++) {
            if (rowSpan[y] > 0) torsoWidths.push(rowSpan[y]);
          }
          torsoWidths.sort((a, b) => a - b);
          const refTorsoW =
            torsoWidths.length > 0 ? torsoWidths[Math.floor(torsoWidths.length * 0.85)] : fgW;

          // Check top 24% for a narrow human head OR wooden/metal hanger hook stem
          const headBandStart = minY + Math.floor(fgH * 0.02);
          const headBandEnd = minY + Math.floor(fgH * 0.22);
          const headWidths: number[] = [];
          let headFgSum = 0;
          let headSkinSum = 0;

          for (let y = headBandStart; y <= headBandEnd; y++) {
            if (rowSpan[y] > 0) headWidths.push(rowSpan[y]);
            headFgSum += rowFgCount[y];
            headSkinSum += rowSkinCount[y];
          }
          headWidths.sort((a, b) => a - b);
          const medianHeadW =
            headWidths.length > 0 ? headWidths[Math.floor(headWidths.length * 0.5)] : refTorsoW;
          const topSkinRatio = headFgSum > 0 ? headSkinSum / headFgSum : 0;

          const looksLikeHumanModel =
            medianHeadW < refTorsoW * 0.64 && topSkinRatio >= 0.08;
          const looksLikeHangerOrStem =
            !looksLikeHumanModel && medianHeadW < refTorsoW * 0.38;

          if (looksLikeHumanModel || looksLikeHangerOrStem) {
            let shoulderY = minY + Math.floor(fgH * 0.20);
            const scanTop = minY + Math.floor(fgH * 0.08);
            const scanBot = minY + Math.floor(fgH * 0.42);
            const widenRatio = looksLikeHumanModel ? 0.58 : 0.52;
            for (let y = scanTop; y <= scanBot; y++) {
              if (rowSpan[y] >= refTorsoW * widenRatio) {
                shoulderY = y;
                break;
              }
            }
            const collarCropTop = Math.max(
              minY,
              shoulderY - Math.round(fgH * (looksLikeHumanModel ? 0.025 : 0.015))
            );

            // Clear Head/Hair completely above shoulder crest; for hanger stems only strip non-garment pixels
            if (looksLikeHumanModel) {
              for (let y = minY; y < collarCropTop; y++) {
                for (let x = minX; x <= maxX; x++) {
                  data[(y * width + x) * 4 + 3] = 0;
                }
              }
            } else if (hasEstCore) {
              for (let y = minY; y < collarCropTop; y++) {
                for (let x = minX; x <= maxX; x++) {
                  const dIdx = (y * width + x) * 4;
                  if (
                    data[dIdx + 3] > 20 &&
                    colorDistance(data[dIdx], data[dIdx + 1], data[dIdx + 2], estR, estG, estB) > 48
                  ) {
                    data[dIdx + 3] = 0;
                  }
                }
              }

              // Also remove wooden hanger / trapped grey wall inside top-center collar U-opening
              const neckCenterX = Math.round((minX + maxX) / 2);
              const neckX1 = Math.max(minX, neckCenterX - Math.round(fgW * 0.13));
              const neckX2 = Math.min(maxX, neckCenterX + Math.round(fgW * 0.13));
              const neckY2 = Math.min(maxY, collarCropTop + Math.round(fgH * 0.08));
              for (let y = minY; y <= neckY2; y++) {
                for (let x = neckX1; x <= neckX2; x++) {
                  const dIdx = (y * width + x) * 4;
                  if (data[dIdx + 3] <= 20) continue;
                  const r = data[dIdx],
                    g = data[dIdx + 1],
                    b = data[dIdx + 2];
                  if (colorDistance(r, g, b, estR, estG, estB) <= 46) continue;
                  const chroma = getChroma(r, g, b);
                  const pLum = (r + g + b) / 3;
                  const isWoodHanger = r > g + 8 && g >= b && pLum < 175;
                  const isTrappedWall = chroma <= 18 && pLum >= 95;
                  if (isWoodHanger || isTrappedWall) {
                    data[dIdx + 3] = 0;
                  }
                }
              }
            }

            if (looksLikeHumanModel) {
              // Sample Core Garment Color in upper chest
              const centerX = Math.round((minX + maxX) / 2);
              const chestX1 = Math.max(minX, centerX - Math.round(fgW * 0.14));
              const chestX2 = Math.min(maxX, centerX + Math.round(fgW * 0.14));
              const chestY1 = Math.min(maxY, shoulderY + Math.round(fgH * 0.10));
              const chestY2 = Math.min(maxY, shoulderY + Math.round(fgH * 0.34));

              let coreR = 0,
                coreG = 0,
                coreB = 0,
                coreSamples = 0;
              for (let y = chestY1; y <= chestY2; y++) {
                for (let x = chestX1; x <= chestX2; x++) {
                  const dIdx = (y * width + x) * 4;
                  if (
                    data[dIdx + 3] > 24 &&
                    !isHumanSkinPixel(data[dIdx], data[dIdx + 1], data[dIdx + 2])
                  ) {
                    coreR += data[dIdx];
                    coreG += data[dIdx + 1];
                    coreB += data[dIdx + 2];
                    coreSamples++;
                  }
                }
              }

              let hemY = maxY;
              if (coreSamples > 20) {
                coreR /= coreSamples;
                coreG /= coreSamples;
                coreB /= coreSamples;

                const torsoColorTolerance = 92;
                const hemScanStart = Math.min(maxY, shoulderY + Math.round(fgH * 0.24));
                let consecutiveNonGarment = 0;

                for (let y = hemScanStart; y <= maxY; y++) {
                  let rowMatched = 0;
                  let rowTested = 0;
                  for (let x = chestX1; x <= chestX2; x++) {
                    const dIdx = (y * width + x) * 4;
                    if (data[dIdx + 3] > 24) {
                      rowTested++;
                      const dist = colorDistance(
                        data[dIdx],
                        data[dIdx + 1],
                        data[dIdx + 2],
                        coreR,
                        coreG,
                        coreB
                      );
                      if (dist <= torsoColorTolerance) {
                        rowMatched++;
                      }
                    }
                  }

                  if (rowTested > 4 && rowMatched / rowTested < 0.28) {
                    consecutiveNonGarment++;
                    if (consecutiveNonGarment >= 4) {
                      hemY = y - 4;
                      break;
                    }
                  } else {
                    consecutiveNonGarment = 0;
                  }
                }
              }

              // Clear Trousers / Shorts / Legs below bottom hem
              for (let y = hemY + 1; y <= maxY; y++) {
                for (let x = minX; x <= maxX; x++) {
                  data[(y * width + x) * 4 + 3] = 0;
                }
              }

              // Strip Neck Opening & Bare Forearms/Hands (preserving skin-toned tan/cream fabric)
              const garmentIsSkinToned =
                coreSamples > 0 &&
                isHumanSkinPixel(Math.round(coreR), Math.round(coreG), Math.round(coreB));

              if (!garmentIsSkinToned) {
                for (let y = collarCropTop; y <= hemY; y++) {
                  for (let x = minX; x <= maxX; x++) {
                    const dIdx = (y * width + x) * 4;
                    if (
                      data[dIdx + 3] > 20 &&
                      isHumanSkinPixel(data[dIdx], data[dIdx + 1], data[dIdx + 2])
                    ) {
                      data[dIdx + 3] = 0;
                    }
                  }
                }
              }
            }

            ({ minX, minY, maxX, maxY } = computeBounds());
          }
        }
      }

      // Unconditional Top-Center Hanger & Trapped Collar-Wall Cavity Cleanup (runs for both AI & offline!)
      if (category === "clothing" && hasEstCore && maxX > minX && maxY > minY) {
        const fgW = maxX - minX + 1;
        const fgH = maxY - minY + 1;
        const neckCenterX = Math.round((minX + maxX) / 2);
        const colX1 = Math.max(minX, neckCenterX - Math.round(fgW * 0.21));
        const colX2 = Math.min(maxX, neckCenterX + Math.round(fgW * 0.21));
        const scanMaxY = Math.min(maxY, minY + Math.round(fgH * 0.20));

        for (let x = colX1; x <= colX2; x++) {
          // Locate top edge of actual shirt collar fabric in this column
          let fabricStartY = -1;
          for (let y = minY; y <= scanMaxY; y++) {
            const dIdx = (y * width + x) * 4;
            if (data[dIdx + 3] <= 24) continue;
            const r = data[dIdx],
              g = data[dIdx + 1],
              b = data[dIdx + 2];
            const distToCore = colorDistance(r, g, b, estR, estG, estB);
            const chroma = getChroma(r, g, b);
            const pLum = (r + g + b) / 3;
            const looksLikeWood = r > g + 8 && g >= b && pLum < 185 && distToCore > 46;
            const looksLikeWall = chroma <= 20 && pLum >= 75 && distToCore > 42;
            const isMetalHook = chroma <= 12 && distToCore > 44 && y < minY + fgH * 0.1;
            if (!looksLikeWood && !looksLikeWall && !isMetalHook) {
              fabricStartY = y;
              break;
            }
          }

          const clearUntilY = fabricStartY >= 0 ? fabricStartY : scanMaxY;
          for (let y = minY; y < clearUntilY; y++) {
            const dIdx = (y * width + x) * 4;
            if (data[dIdx + 3] <= 20) continue;
            const r = data[dIdx],
              g = data[dIdx + 1],
              b = data[dIdx + 2];
            const distToCore = colorDistance(r, g, b, estR, estG, estB);
            const chroma = getChroma(r, g, b);
            const pLum = (r + g + b) / 3;
            const looksLikeWood = r > g + 8 && g >= b && pLum < 185 && distToCore > 46;
            const looksLikeWall = chroma <= 20 && pLum >= 75 && distToCore > 42;
            const isMetalHook = chroma <= 12 && distToCore > 44 && y < minY + fgH * 0.1;
            if (looksLikeWood || looksLikeWall || isMetalHook) {
              data[dIdx + 3] = 0;
            }
          }
        }
        ({ minX, minY, maxX, maxY } = computeBounds());
      }
    }

    // 5. Connected-Component Denoising: remove disconnected logo watermarks, leaves, pebbles & stray grey blobs
    const compLabels = new Int32Array(totalPixels);
    const compSizes: number[] = [0];
    const bfsQ = new Int32Array(totalPixels);
    let labelId = 0;

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const startIdx = y * width + x;
        if (compLabels[startIdx] === 0 && data[startIdx * 4 + 3] > 12) {
          labelId++;
          let area = 0;
          let qH = 0;
          let qT = 0;
          compLabels[startIdx] = labelId;
          bfsQ[qT++] = startIdx;

          while (qH < qT) {
            const cur = bfsQ[qH++];
            area++;
            const cx = cur % width;
            const cy = Math.floor(cur / width);

            const neighbors = [
              cx > minX ? cur - 1 : -1,
              cx < maxX ? cur + 1 : -1,
              cy > minY ? cur - width : -1,
              cy < maxY ? cur + width : -1,
            ];
            for (const nIdx of neighbors) {
              if (nIdx >= 0 && compLabels[nIdx] === 0 && data[nIdx * 4 + 3] > 12) {
                compLabels[nIdx] = labelId;
                bfsQ[qT++] = nIdx;
              }
            }
          }
          compSizes[labelId] = area;
        }
      }
    }

    if (labelId >= 1) {
      let maxCompArea = 0;
      for (let id = 1; id <= labelId; id++) {
        if (compSizes[id] > maxCompArea) maxCompArea = compSizes[id];
      }
      // Keep only main garment (or both left/right shoes in pair >= 12% of largest component)
      const minKeepRatio = category === "shoes" || category === "glasses" ? 0.12 : 0.25;
      const minKeepArea = maxCompArea * minKeepRatio;

      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const pIdx = y * width + x;
          const lbl = compLabels[pIdx];
          if (lbl === 0 || compSizes[lbl] < minKeepArea) {
            data[pIdx * 4 + 3] = 0;
          } else if (data[pIdx * 4 + 3] <= 24) {
            data[pIdx * 4 + 3] = 0;
          }
        }
      }
      ({ minX, minY, maxX, maxY } = computeBounds());
    }

    // 6. Fringe Despill: soften/remove 1px neutral background halo pixels right on silhouette perimeter
    for (let y = Math.max(1, minY); y <= Math.min(height - 2, maxY); y++) {
      for (let x = Math.max(1, minX); x <= Math.min(width - 2, maxX); x++) {
        const pIdx = y * width + x;
        const dIdx = pIdx * 4;
        const a = data[dIdx + 3];
        if (a === 0 || a > 235) continue;

        const r = data[dIdx],
          g = data[dIdx + 1],
          b = data[dIdx + 2];
        if (getChroma(r, g, b) <= 18 && minBgClusterDist(r, g, b) <= thresholdDist * 1.45) {
          data[dIdx + 3] = Math.min(a, 60);
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  const fullDataUrl = canvas.toDataURL("image/png");

  // 7. Create tightly cropped canvas
  let croppedDataUrl = fullDataUrl;
  let croppedWidth = width;
  let croppedHeight = height;

  if (autoCrop && minX <= maxX && minY <= maxY) {
    const pad = 2;
    const cropX = Math.max(0, minX - pad);
    const cropY = Math.max(0, minY - pad);
    const cropW = Math.min(width - cropX, maxX - minX + pad * 2);
    const cropH = Math.min(height - cropY, maxY - minY + pad * 2);

    if (cropW > 10 && cropH > 10) {
      const cropCanvas = document.createElement("canvas");
      cropCanvas.width = cropW;
      cropCanvas.height = cropH;
      const cropCtx = cropCanvas.getContext("2d");
      if (cropCtx) {
        cropCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
        croppedDataUrl = cropCanvas.toDataURL("image/png");
        croppedWidth = cropW;
        croppedHeight = cropH;
      }
    }
  }

  return {
    dataUrl: fullDataUrl,
    croppedDataUrl,
    width,
    height,
    croppedWidth,
    croppedHeight,
    bounds: { minX, minY, maxX, maxY },
  };
}

/**
 * Trims transparent outer margins from an existing 400x800 overlay so it can be re-scaled
 * cleanly without double-shrinking inside another 400x800 pass.
 */
export function trimTransparentCanvasMargins(img: HTMLImageElement | HTMLCanvasElement): string | null {
  try {
    const w = ("naturalWidth" in img ? img.naturalWidth : img.width) || 400;
    const h = ("naturalHeight" in img ? img.naturalHeight : img.height) || 800;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    let minX = w, maxX = 0, minY = h, maxY = 0, found = false;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 20) {
          found = true;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (!found || maxX <= minX || maxY <= minY) return null;

    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;
    const out = document.createElement("canvas");
    out.width = cropW;
    out.height = cropH;
    const outCtx = out.getContext("2d");
    if (!outCtx) return null;
    outCtx.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
    return out.toDataURL("image/png");
  } catch {
    return null;
  }
}

/**
 * Measures the median torso/chest span inside the lower-middle (46%..76%) region of a garment
 * cutout so both slim cuts and wide-sleeve tees calibrate identically to the 2D model's chest width.
 */
function measureClothingTorsoRatio(croppedImg: HTMLImageElement | HTMLCanvasElement): number | null {
  try {
    const w = Math.min(180, ("naturalWidth" in croppedImg ? croppedImg.naturalWidth : croppedImg.width) || 180);
    const h = Math.min(240, ("naturalHeight" in croppedImg ? croppedImg.naturalHeight : croppedImg.height) || 240);
    if (w < 20 || h < 20) return null;

    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(croppedImg, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    const spans: number[] = [];
    const yStart = Math.floor(h * 0.48);
    const yEnd = Math.floor(h * 0.78);
    for (let y = yStart; y <= yEnd; y++) {
      let rMin = w;
      let rMax = -1;
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 32) {
          if (x < rMin) rMin = x;
          if (x > rMax) rMax = x;
        }
      }
      if (rMax > rMin) spans.push((rMax - rMin + 1) / w);
    }
    if (spans.length < 4) return null;
    spans.sort((a, b) => a - b);
    return spans[Math.floor(spans.length * 0.5)];
  } catch {
    return null;
  }
}

/**
 * Standard Mannequin Coordinate System (400x800):
 * Places a tightly cropped garment cutout onto the standardized 400x800 canvas
 * at the calibrated anatomical position of the selected studio model.
 */
export function createMannequinFittedOverlay(
  croppedImg: HTMLImageElement | HTMLCanvasElement,
  options: MannequinFitOptions
): { dataUrl: string; width: number; height: number } {
  const {
    category,
    scale = 1.0,
    offsetX = 0,
    offsetY = 0,
    avatarGender = "male",
  } = options;

  const canvas = document.createElement("canvas");
  canvas.width = 400;
  canvas.height = 800;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize 400x800 canvas context.");
  }

  const srcW = ("naturalWidth" in croppedImg ? croppedImg.naturalWidth : croppedImg.width) || 200;
  const srcH = ("naturalHeight" in croppedImg ? croppedImg.naturalHeight : croppedImg.height) || 200;
  const aspect = srcW / srcH;

  const anchor =
    MODEL_ANATOMICAL_ANCHORS[avatarGender]?.[category] ||
    MODEL_ANATOMICAL_ANCHORS.male[category] || {
      centerX: 200,
      topY: 170,
      baseWidth: 190,
      maxHeight: 240,
    };

  let destW = anchor.baseWidth * scale;
  let destH = destW / aspect;

  // For clothing, calibrate shoulder/torso width & reach waistband cleanly without exposing bare midriff
  if (category === "clothing") {
    const torsoRatio = measureClothingTorsoRatio(croppedImg);
    const modelChestWidth =
      avatarGender === "female" ? 106 : avatarGender === "child" ? 102 : 120;

    if (torsoRatio && torsoRatio > 0.32 && torsoRatio <= 0.98) {
      const torsoCalibratedW = (modelChestWidth / torsoRatio) * scale;
      destW = Math.min(234 * scale, Math.max(150 * scale, torsoCalibratedW));
      destH = destW / aspect;
    }

    // Ensure full torso garments extend cleanly down to the model's waistband (~y 390 male / 386 female)
    const minHemBottomY = avatarGender === "child" ? 412 : 390;
    const minTorsoHeight = (minHemBottomY - anchor.topY) * scale;
    if (destH < minTorsoHeight) {
      destH = Math.min(minTorsoHeight, destH * 1.18);
      if (destW < 184 * scale) {
        destW = Math.min(192 * scale, destW * 1.06);
      }
    }
  }

  // Clamp height for tall garments/coats while preserving reasonable torso fullness
  if (destH > anchor.maxHeight * scale * 1.25) {
    destH = anchor.maxHeight * scale * 1.25;
    destW = destH * aspect;
  }

  const destX = anchor.centerX - destW / 2 + offsetX;
  const destY = (category === "clothing" ? anchor.topY - 2 : anchor.topY) + offsetY;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(croppedImg, destX, destY, destW, destH);

  return {
    dataUrl: canvas.toDataURL("image/png"),
    width: 400,
    height: 800,
  };
}

/**
 * Convenience helper: Converts any image URL into a ready-to-wear 400x800 transparent mannequin overlay
 */
export async function createWearableOverlayFromUrl(
  imageUrl: string,
  category: TryOnCategory,
  options?: {
    tolerance?: number;
    scale?: number;
    offsetX?: number;
    offsetY?: number;
    avatarGender?: TryOnAvatarGender;
  }
): Promise<{
  fullCanvasOverlay: string; // 400x800 overlay
  croppedCutoutUrl: string; // Tightly cropped PNG
}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const cutout = removeBackgroundFromImageElement(img, {
          tolerance: options?.tolerance ?? 32,
          feather: 8,
          autoCrop: true,
        });

        // Load cropped image to composite onto 400x800 canvas
        const croppedImg = new Image();
        croppedImg.onload = () => {
          try {
            const fitted = createMannequinFittedOverlay(croppedImg, {
              category,
              scale: options?.scale ?? 1.0,
              offsetX: options?.offsetX ?? 0,
              offsetY: options?.offsetY ?? 0,
              avatarGender: options?.avatarGender,
            });

            resolve({
              fullCanvasOverlay: fitted.dataUrl,
              croppedCutoutUrl: cutout.croppedDataUrl,
            });
          } catch (fitErr) {
            reject(fitErr);
          }
        };
        croppedImg.onerror = () => reject(new Error("Could not load cropped image."));
        croppedImg.src = cutout.croppedDataUrl;
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error("Could not load source image for cutout."));
    img.src = imageUrl;
  });
}
