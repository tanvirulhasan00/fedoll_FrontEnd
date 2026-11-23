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

  const prompt = `You are an expert fashion technologist and computer-vision specialist for an eCommerce 2D virtual trial room.
Analyze this product image ${productName ? `(Product name: "${productName}")` : ""}.

Determine how this item should be categorized and positioned in a 2D fashion dressing room.
You MUST reply with ONLY a valid, raw JSON object (no markdown code fences, no extra words).
Schema:
{
  "category": "clothing" | "shoes" | "cap" | "glasses",
  "garmentType": "e.g. Hoodie, Oxford Shirt, Denim Jacket, Sneakers, Baseball Cap, Sunglasses, T-Shirt, Dress",
  "compatibleAvatars": ["male", "female"] (include "child" if appropriate for youth),
  "recommendedScale": number between 0.85 and 1.25 (default 1.0),
  "suggestedZIndex": 20 for clothing, 30 for shoes, 40 for cap, 50 for glasses,
  "dominantColor": "e.g. Vintage Ash Grey, Navy Blue, White, Black",
  "description": "Brief 1-sentence description of the isolated garment piece"
}`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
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
    const cleanJson = rawText
      .replace(/```json/gi, "")
      .replace(/```/g, "")
      .trim();

    const parsed = JSON.parse(cleanJson);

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
    };
  } catch (err: unknown) {
    const error = err as Error;
    console.warn("Gemini vision analysis failed, falling back to smart defaults:", error);
    // Fallback classification if API fails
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
}

/**
 * Client-Side AI Background Removal Engine:
 * Converts an image into a clean, transparent PNG cutout with smooth alpha feathering.
 * Removes white, studio-grey, or solid colored backgrounds around the garment.
 * Also performs automatic tight cropping to remove outer whitespace padding.
 */
export function removeBackgroundFromImageElement(
  img: HTMLImageElement | HTMLCanvasElement,
  options?: {
    tolerance?: number; // 0 - 100 (default: 32)
    feather?: number; // 0 - 20 (default: 8)
    autoCrop?: boolean; // Default: true (crops tightly to visible garment pixels)
  }
): RemoveBackgroundResult {
  const tolerance = options?.tolerance ?? 32;
  const feather = options?.feather ?? 8;
  const autoCrop = options?.autoCrop ?? true;

  const width = ("naturalWidth" in img ? img.naturalWidth : img.width) || img.width || 600;
  const height = ("naturalHeight" in img ? img.naturalHeight : img.height) || img.height || 600;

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

  // 1. Sample perimeter background color (corners and border midpoints)
  const samplePoints = [
    [0, 0], // Top-Left
    [width - 1, 0], // Top-Right
    [0, height - 1], // Bottom-Left
    [width - 1, height - 1], // Bottom-Right
    [Math.floor(width / 2), 0], // Top-Center
    [Math.floor(width / 2), height - 1], // Bottom-Center
    [0, Math.floor(height / 2)], // Left-Center
    [width - 1, Math.floor(height / 2)], // Right-Center
  ];

  let rSum = 0,
    gSum = 0,
    bSum = 0;
  for (const [x, y] of samplePoints) {
    const idx = (y * width + x) * 4;
    rSum += data[idx];
    gSum += data[idx + 1];
    bSum += data[idx + 2];
  }

  const bgR = rSum / samplePoints.length;
  const bgG = gSum / samplePoints.length;
  const bgB = bSum / samplePoints.length;

  // 2. Process pixels: distance calculation with antialiased feathering
  const thresholdDist = (tolerance / 100) * 441.67; // max Euclidean distance is ~441.67
  const featherDist = (feather / 100) * 441.67;

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let visiblePixelsCount = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];

    if (a === 0) continue;

    // Euclidean color distance from background
    const dist = Math.sqrt(
      (r - bgR) * (r - bgR) +
      (g - bgG) * (g - bgG) +
      (b - bgB) * (b - bgB)
    );

    if (dist <= thresholdDist) {
      // 100% transparent background
      data[i + 3] = 0;
    } else if (dist < thresholdDist + featherDist && featherDist > 0) {
      // Smooth antialiased edge
      const alphaFactor = (dist - thresholdDist) / featherDist;
      const newAlpha = Math.round(a * alphaFactor);
      data[i + 3] = newAlpha;

      if (newAlpha > 15) {
        visiblePixelsCount++;
        const pxIndex = i / 4;
        const pxX = pxIndex % width;
        const pxY = Math.floor(pxIndex / width);
        if (pxX < minX) minX = pxX;
        if (pxX > maxX) maxX = pxX;
        if (pxY < minY) minY = pxY;
        if (pxY > maxY) maxY = pxY;
      }
    } else {
      // Opaque garment pixel
      visiblePixelsCount++;
      const pxIndex = i / 4;
      const pxX = pxIndex % width;
      const pxY = Math.floor(pxIndex / width);
      if (pxX < minX) minX = pxX;
      if (pxX > maxX) maxX = pxX;
      if (pxY < minY) minY = pxY;
      if (pxY > maxY) maxY = pxY;
    }
  }

  // Safety fallback if entire image was flagged as background
  if (visiblePixelsCount === 0 || minX > maxX || minY > maxY) {
    minX = 0;
    minY = 0;
    maxX = width - 1;
    maxY = height - 1;
  }

  ctx.putImageData(imgData, 0, 0);

  const fullDataUrl = canvas.toDataURL("image/png");

  // 3. Create tightly cropped canvas (removes empty outer margins so garment fills frame)
  let croppedDataUrl = fullDataUrl;
  let croppedWidth = width;
  let croppedHeight = height;

  if (autoCrop && minX <= maxX && minY <= maxY) {
    // Add 2px safety padding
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
 * Standard Mannequin Coordinate System:
 * The 2D Trial Room model stage uses a 400x800 coordinate system (viewBox="0 0 400 800").
 * This function places a tightly cropped garment cutout onto the standardized 400x800 canvas
 * at the exact anatomical position of the human fashion model.
 */
export function createMannequinFittedOverlay(
  croppedImg: HTMLImageElement | HTMLCanvasElement,
  options: MannequinFitOptions
): { dataUrl: string; width: number; height: number } {
  const { category, scale = 1.0, offsetX = 0, offsetY = 0 } = options;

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

  let destX = 0;
  let destY = 0;
  let destW = 0;
  let destH = 0;

  switch (category) {
    case "clothing": {
      // Mannequin Torso & Shoulders:
      // Shoulders span X: 100 to 300 (width ~200px), Neckline at Y: ~165, Waist at Y: ~385
      // Base target width for torso clothing is ~220px, height ~240px
      const baseW = 225 * scale;
      destW = baseW;
      destH = baseW / aspect;

      // Center horizontally on torso (X = 200)
      destX = 200 - destW / 2 + offsetX;
      // Anchor top just below collarbone (Y = 175)
      destY = 175 + offsetY;
      break;
    }

    case "shoes": {
      // Mannequin Feet & Shoes:
      // Shoes sit at bottom pedestal Y: ~735 to 770, width across both feet is ~130px
      const baseW = 145 * scale;
      destW = baseW;
      destH = baseW / aspect;

      destX = 200 - destW / 2 + offsetX;
      destY = 735 + offsetY;
      break;
    }

    case "cap": {
      // Mannequin Head & Crown:
      // Head spans Y: 50 to 140, Crown at Y: ~40 to 60, width ~120px
      const baseW = 125 * scale;
      destW = baseW;
      destH = baseW / aspect;

      destX = 200 - destW / 2 + offsetX;
      destY = 40 + offsetY;
      break;
    }

    case "glasses": {
      // Mannequin Eyes & Bridge:
      // Eyes are at Y: ~100 to 110, eye span ~100px
      const baseW = 105 * scale;
      destW = baseW;
      destH = baseW / aspect;

      destX = 200 - destW / 2 + offsetX;
      destY = 96 + offsetY;
      break;
    }

    default: {
      destW = 200 * scale;
      destH = destW / aspect;
      destX = 200 - destW / 2 + offsetX;
      destY = 200 + offsetY;
      break;
    }
  }

  // Draw garment on 400x800 canvas with smooth interpolation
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
