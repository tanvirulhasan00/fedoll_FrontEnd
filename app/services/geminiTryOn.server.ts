import { GoogleGenAI } from "@google/genai";
import fs from "node:fs/promises";
import path from "node:path";
import type { TryOnCategory, TryOnAvatarGender } from "~/firebase";
import { normalizeGoogleDriveImageUrl } from "~/firebase";

export interface ServerAiOverlayAnalysis {
  category: TryOnCategory;
  garmentType: string;
  compatibleAvatars: TryOnAvatarGender[];
  recommendedScale: number;
  suggestedZIndex: number;
  dominantColor: string;
  isGreenDominant: boolean;
  description: string;
  hasHumanModel: boolean;
  hasHanger: boolean;
  isSkinTonedFabric: boolean;
  /** Optional normalized 0..1000 [ymin, xmin, ymax, xmax] bounding box enclosing ONLY the target garment */
  garmentBox?: [number, number, number, number];
}

export interface FetchedImagePayload {
  base64: string;
  mimeType: string;
  dataUrl: string;
}

const VISION_MODELS = [
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-flash-latest",
];

const IMAGE_GEN_MODELS = [
  "gemini-3.1-flash-image",
  "gemini-2.5-flash-image",
  "gemini-3.1-flash-image-preview",
];

export function isQuotaOrBillingError(err: unknown): boolean {
  const msg = String((err as Error)?.message || err || "");
  return (
    msg.includes("429") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("quota") ||
    msg.includes("FreeTier") ||
    msg.includes("limit: 0")
  );
}

export function resolveServerGeminiApiKey(overrideKey?: string): string {
  if (overrideKey && overrideKey.trim()) return overrideKey.trim();
  if (typeof process !== "undefined") {
    if (process.env?.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
    if (process.env?.VITE_GEMINI_API_KEY) return process.env.VITE_GEMINI_API_KEY.trim();
  }
  return "";
}

function detectMimeFromBuffer(buf: Buffer, fallbackMime = "image/jpeg"): string {
  if (buf.length >= 12) {
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return "image/png";
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      return "image/jpeg";
    }
    if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
      return "image/webp";
    }
  }
  if (["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"].includes(fallbackMime)) {
    return fallbackMime;
  }
  return "image/jpeg";
}

/**
 * Loads an image from a data URL, local public path (e.g. /trial-room/avatars/male.png),
 * or remote URL (including Google Drive share links) into base64 + normalized MIME.
 */
export async function fetchImageAsBase64(imageUrl: string): Promise<FetchedImagePayload> {
  const trimmed = (imageUrl || "").trim();
  if (!trimmed) {
    throw new Error("Empty image URL provided.");
  }

  if (trimmed.startsWith("data:")) {
    const match = trimmed.match(/^data:([^;]+);base64,(.+)$/s);
    if (!match) {
      throw new Error("Invalid base64 image data format.");
    }
    const mimeType = match[1].toLowerCase();
    const base64 = match[2].replace(/\s+/g, "");
    return { base64, mimeType, dataUrl: `data:${mimeType};base64,${base64}` };
  }

  // Local static public asset (e.g. /trial-room/avatars/male.png)
  if (trimmed.startsWith("/")) {
    const cleanRel = trimmed.split("?")[0].replace(/^\/+/, "");
    const publicDir = path.resolve(process.cwd(), "public");
    const absPath = path.resolve(publicDir, cleanRel);
    if (!absPath.startsWith(publicDir + path.sep)) {
      throw new Error("Invalid local asset path.");
    }
    const buf = await fs.readFile(absPath);
    if (cleanRel.endsWith(".svg")) {
      throw new Error("SVG files cannot be sent directly as raster reference images.");
    }
    const mimeType = detectMimeFromBuffer(buf, cleanRel.endsWith(".png") ? "image/png" : "image/jpeg");
    const base64 = buf.toString("base64");
    return { base64, mimeType, dataUrl: `data:${mimeType};base64,${base64}` };
  }

  const fetchTargetUrl = normalizeGoogleDriveImageUrl(trimmed) || trimmed;
  const response = await fetch(fetchTargetUrl);
  if (!response.ok) {
    throw new Error(`Could not fetch image from URL (${response.status} ${response.statusText}).`);
  }
  const rawContentType = (response.headers.get("content-type") || "image/jpeg")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const arrayBuffer = await response.arrayBuffer();
  const buf = Buffer.from(arrayBuffer);
  if (buf.length < 32) {
    throw new Error("Fetched image buffer is empty or corrupted.");
  }
  const mimeType = detectMimeFromBuffer(buf, rawContentType);
  const base64 = buf.toString("base64");
  return { base64, mimeType, dataUrl: `data:${mimeType};base64,${base64}` };
}

function defaultZIndexForCategory(cat: TryOnCategory): number {
  switch (cat) {
    case "bottoms":
      return 20;
    case "clothing":
      return 25;
    case "shoes":
      return 30;
    case "cap":
      return 40;
    case "glasses":
      return 50;
    default:
      return 25;
  }
}

function inferCategoryFallback(productName?: string): TryOnCategory {
  const lower = (productName || "").toLowerCase();
  if (/\b(pants?|trousers?|jeans?|chinos?|joggers?|shorts|skirts?|leggings?|bottoms?)\b/.test(lower)) {
    return "bottoms";
  }
  if (/\b(shoes?|sneakers?|boots?|loafers?|sandals?|footwear)\b/.test(lower) || (lower.includes("oxford") && !lower.includes("shirt"))) {
    return "shoes";
  }
  if (/\b(caps?|hats?|beanies?|headwear|snapback|fedora|bucket)\b/.test(lower)) {
    return "cap";
  }
  if (/\b(glasses|sunglasses|spectacles|eyewear|shades|aviators?)\b/.test(lower)) {
    return "glasses";
  }
  return "clothing";
}

/**
 * Step 1: Gemini Vision analysis to determine slot category, avatars, and chroma-key safety.
 */
export async function analyzeProductWithGeminiServer(
  imageBase64: string,
  mimeType: string,
  productName?: string,
  apiKey?: string
): Promise<ServerAiOverlayAnalysis> {
  const resolvedKey = resolveServerGeminiApiKey(apiKey);
  if (!resolvedKey) {
    throw new Error("Gemini API key is missing. Set GEMINI_API_KEY in your .env file.");
  }

  const ai = new GoogleGenAI({ apiKey: resolvedKey });
  const prompt = `You are a fashion e-commerce computer-vision specialist for a virtual trial room.
Analyze this product image ${productName ? `(Product title: "${productName}")` : ""}.

Classify the MAIN product being sold into one of 5 exact try-on slots:
- "clothing": upper-body tops, t-shirts, shirts, hoodies, sweaters, jackets, coats, blazers, or full dresses
- "bottoms": pants, trousers, jeans, chinos, joggers, shorts, skirts
- "shoes": sneakers, boots, loafers, oxfords, sandals, footwear
- "cap": baseball caps, hats, beanies, headwear
- "glasses": sunglasses, spectacles, eyewear

Also detect whether the garment itself contains prominent green, olive, sage, mint, teal, or lime color (so we avoid green-screen collision and use magenta chroma-key instead).

Reply ONLY with valid JSON (no markdown fences):
{
  "category": "clothing" | "bottoms" | "shoes" | "cap" | "glasses",
  "garmentType": "e.g. Heavyweight Hoodie, Slim Chinos, Oxford Shirt, Leather Sneakers, Baseball Cap",
  "compatibleAvatars": ["male", "female"] (include "child" if youth/kids or unisex accessory),
  "recommendedScale": number between 0.85 and 1.15 (default 1.0),
  "dominantColor": "e.g. Navy Blue, Olive Green, Crisp White, Sand Beige",
  "isGreenDominant": boolean (true if the item has any green/olive/sage/teal/emerald/mint/lime color),
  "description": "Concise 1-sentence visual description of the garment fabric, color, and key print/details",
  "hasHumanModel": boolean,
  "hasHanger": boolean,
  "isSkinTonedFabric": boolean,
  "garmentBox": [ymin, xmin, ymax, xmax] (integers 0..1000 tightly bounding ONLY the single front view of the target product fabric — excluding human head/face/chin, separate pants/shorts if target is a top, separate tops/shoes if target is bottoms, hangers above collar, and any side-by-side back view)
}`;

  for (const modelName of VISION_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        config: { responseMimeType: "application/json" },
        contents: [
          { text: prompt },
          { inlineData: { mimeType, data: imageBase64 } },
        ],
      });

      const raw = (response.text || "").trim().replace(/```json|```/gi, "").trim();
      const match = raw.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(match ? match[0] : raw);

      const validCats: TryOnCategory[] = ["clothing", "bottoms", "shoes", "cap", "glasses"];
      const category: TryOnCategory = validCats.includes(parsed.category)
        ? parsed.category
        : inferCategoryFallback(productName);

      const compatibleAvatars = Array.isArray(parsed.compatibleAvatars)
        ? (parsed.compatibleAvatars.filter((a: string) =>
            ["male", "female", "child"].includes(a)
          ) as TryOnAvatarGender[])
        : (["male", "female"] as TryOnAvatarGender[]);

      const domColor = String(parsed.dominantColor || "Natural");
      const isGreen =
        Boolean(parsed.isGreenDominant) ||
        /\b(green|olive|sage|mint|emerald|teal|lime|forest|khaki|moss)\b/i.test(
          `${domColor} ${productName || ""}`
        );

      const validBox =
        Array.isArray(parsed.garmentBox) &&
        parsed.garmentBox.length === 4 &&
        parsed.garmentBox.every((n: unknown) => typeof n === "number" && n >= 0 && n <= 1000) &&
        parsed.garmentBox[2] > parsed.garmentBox[0] + 40 &&
        parsed.garmentBox[3] > parsed.garmentBox[1] + 40
          ? (parsed.garmentBox as [number, number, number, number])
          : undefined;

      return {
        category,
        garmentType: String(parsed.garmentType || "Apparel"),
        compatibleAvatars: compatibleAvatars.length > 0 ? compatibleAvatars : ["male", "female"],
        recommendedScale:
          typeof parsed.recommendedScale === "number" &&
          parsed.recommendedScale >= 0.7 &&
          parsed.recommendedScale <= 1.4
            ? parsed.recommendedScale
            : 1.0,
        suggestedZIndex: defaultZIndexForCategory(category),
        dominantColor: domColor,
        isGreenDominant: isGreen,
        description: String(parsed.description || "Isolated studio garment overlay"),
        hasHumanModel: Boolean(parsed.hasHumanModel),
        hasHanger: Boolean(parsed.hasHanger),
        isSkinTonedFabric: Boolean(parsed.isSkinTonedFabric),
        garmentBox: validBox,
      };
    } catch (err) {
      console.warn(`[Vision] ${modelName} failed:`, err);
    }
  }

  const fallbackCat = inferCategoryFallback(productName);
  const isGreen = /\b(green|olive|sage|mint|emerald|teal|lime|khaki)\b/i.test(productName || "");
  return {
    category: fallbackCat,
    garmentType: "Product Item",
    compatibleAvatars: ["male", "female"],
    recommendedScale: 1.0,
    suggestedZIndex: defaultZIndexForCategory(fallbackCat),
    dominantColor: "Original",
    isGreenDominant: isGreen,
    description: "Product studio asset",
    hasHumanModel: false,
    hasHanger: false,
    isSkinTonedFabric: false,
  };
}

function buildGhostMannequinPrompt(
  analysis: ServerAiOverlayAnalysis,
  chromaKey: "green" | "magenta",
  productName?: string
): string {
  const chromaLabel =
    chromaKey === "magenta"
      ? "PURE SOLID FLAT CHROMA-KEY MAGENTA (#FF00FF)"
      : "PURE SOLID FLAT CHROMA-KEY BRIGHT GREEN (#00FF00)";

  const titleHint = productName ? ` ("${productName}", ${analysis.garmentType})` : ` (${analysis.garmentType})`;

  const slotDirectives: Record<TryOnCategory, string> = {
    clothing: `Extract ONLY the upper-body garment${titleHint} and render it as a crisp, photorealistic, straight front-facing INVISIBLE GHOST-MANNEQUIN studio packshot.
- Pose normalization: symmetrical straight front-facing orthographic view, shoulders perfectly horizontal and level, sleeves hanging naturally straight downward at a subtle 10–14 degree angle away from the sides (matching a neutral standing A-pose fitting model). Never show folded arms or twisted torso.
- Neckline/collar: clean hollow ghost-mannequin neckline showing the inside back collar naturally, ZERO human neck/head/chin/skin, ZERO wooden/plastic/metal clothes hanger or hook.
- Bottom edge: stop cleanly at the natural garment hem, ZERO pants, jeans, shorts, or legs attached.`,

    bottoms: `Extract ONLY the lower-body garment${titleHint} (pants/trousers/jeans/chinos/shorts/skirt) and render it as a crisp, photorealistic, straight front-facing INVISIBLE GHOST-MANNEQUIN studio packshot.
- Pose normalization: symmetrical straight front-facing orthographic view, waistband completely horizontal and level at top, both legs hanging straight down cleanly with a subtle natural gap between the ankles matching a standing front-facing model.
- Remove ALL upper-body shirts, belts/hands blocking the waist, shoes, feet, hangers, and props.`,

    shoes: `Extract ONLY the footwear${titleHint} and render a neat, symmetrical, straight FRONT-FACING MATCHED PAIR of shoes (left shoe and right shoe side by side with a small natural stance gap, toes pointing mostly forward toward the camera at a subtle 8-degree natural outward angle, level soles) ready to overlay onto a standing front-facing model's feet.
- Remove ALL human ankles, legs, socks, shoeboxes, hands, and floor shadows.`,

    cap: `Extract ONLY the headwear${titleHint} (cap/hat/beanie) and render it as a crisp, straight FRONT-FACING symmetrical studio packshot level horizontally, ready to sit naturally on a front-facing model's head.
- Remove ALL human head, hair, face, mannequin head, tags, or props.`,

    glasses: `Extract ONLY the eyewear${titleHint} (sunglasses/spectacles) and render them straight FRONT-FACING, completely level horizontally, with temple arms neatly tucked/invisible behind the front frame so only the clean front frames, bridge, and lenses show.
- Remove ALL human face, eyes, nose, hands, cases, or props.`,
  };

  return `You are a professional e-commerce fashion retoucher creating a clean 2D virtual trial-room overlay asset.

${slotDirectives[analysis.category]}

FAITHFULNESS & QUALITY RULES:
1. Preserve 100% of the real garment's exact visual identity from the input image: exact fabric texture, weave, wash, stitching, colors, buttons, zippers, pockets, graphics, artwork, logos, and print placement.
2. If the source image shows two views side-by-side (e.g., front and back), output ONLY the single front view.
3. Completely remove all watermarks, price badges, studio props, plants, hangers, and human body parts.
4. Use soft, even, neutral daylight studio illumination on the garment itself — ZERO colored tint or chroma bounce light on the fabric edges.
5. BACKGROUND (CRITICAL): Place the isolated item cleanly centered with ~10% empty margin on all four sides against a COMPLETELY FLAT, UNIFORM, SHADOWLESS ${chromaLabel} background. Do NOT draw ANY drop shadow, floor shadow, gradient, vignette, or studio wall texture on the background.`;
}

function extractImageFromGeminiResponse(response: any): { base64: string; mimeType: string } | null {
  for (const candidate of response?.candidates || []) {
    for (const part of candidate?.content?.parts || []) {
      if (part?.inlineData?.data) {
        return {
          base64: part.inlineData.data,
          mimeType: part.inlineData.mimeType || "image/png",
        };
      }
    }
  }
  return null;
}

/**
 * Step 2: Native Gemini Image Generation to produce a clean straight-on ghost-mannequin
 * garment on a solid contrasting chroma-key backdrop for surgical transparent cutout extraction.
 */
export async function generateGhostMannequinOverlayServer(
  imageBase64: string,
  mimeType: string,
  analysis: ServerAiOverlayAnalysis,
  productName?: string,
  apiKey?: string
): Promise<{
  generatedDataUrl: string;
  chromaKey: "green" | "magenta";
  modelUsed: string;
}> {
  const resolvedKey = resolveServerGeminiApiKey(apiKey);
  if (!resolvedKey) {
    throw new Error("Gemini API key is missing.");
  }

  const ai = new GoogleGenAI({ apiKey: resolvedKey });
  const chromaKey: "green" | "magenta" = analysis.isGreenDominant ? "magenta" : "green";
  const prompt = buildGhostMannequinPrompt(analysis, chromaKey, productName);

  const aspectRatio =
    analysis.category === "bottoms"
      ? "3:4"
      : analysis.category === "glasses" || analysis.category === "shoes"
      ? "4:3"
      : "1:1";

  let lastError: unknown = null;

  for (const modelName of IMAGE_GEN_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: [
          { text: prompt },
          { inlineData: { mimeType, data: imageBase64 } },
        ],
        config: {
          responseModalities: ["IMAGE"],
          imageConfig: { aspectRatio },
        },
      });

      const extracted = extractImageFromGeminiResponse(response);
      if (extracted) {
        return {
          generatedDataUrl: `data:${extracted.mimeType};base64,${extracted.base64}`,
          chromaKey,
          modelUsed: modelName,
        };
      }
      lastError = new Error(`Model ${modelName} returned no image data.`);
    } catch (err) {
      lastError = err;
      console.warn(`[GhostMannequin] ${modelName} failed:`, err);
    }
  }

  if (isQuotaOrBillingError(lastError)) {
    throw new Error(
      "GEMINI_IMAGE_BILLING_REQUIRED: Gemini Image Generation models require an API key with Google AI Studio billing enabled (Free Tier image quota is 0)."
    );
  }

  throw new Error(
    (lastError as Error)?.message ||
      "Gemini image generation could not produce a ghost-mannequin overlay right now."
  );
}

export interface VirtualTryOnItemInput {
  category: TryOnCategory;
  name: string;
  color?: string;
  size?: string;
  imageUrl: string;
}

export interface VirtualTryOnRequestInput {
  avatarType: "male" | "female" | "child" | "custom";
  customUserPhotoDataUrl?: string;
  studioTheme?: "light" | "warm" | "dark";
  fitStyle?: "slim" | "regular" | "relaxed";
  tuckTop?: boolean;
  items: VirtualTryOnItemInput[];
  apiKey?: string;
}

/**
 * Photorealistic Full-Outfit AI Virtual Try-On powered by Gemini Native Image Generation.
 * Dresses either the chosen studio model (Male / Female / Child) OR the shopper's own photo
 * in ALL selected real garments with authentic draping, folds, shadows, and pose preservation.
 */
export async function generateVirtualTryOnServer(
  input: VirtualTryOnRequestInput
): Promise<{
  imageDataUrl: string;
  modelUsed: string;
  dressedItemsCount: number;
}> {
  const resolvedKey = resolveServerGeminiApiKey(input.apiKey);
  if (!resolvedKey) {
    throw new Error("Gemini API key is missing. Configure GEMINI_API_KEY in .env.");
  }

  if (!input.items || input.items.length === 0) {
    throw new Error("Select at least one product before generating an AI Try-On look.");
  }

  // 1. Load base subject photo (either studio model PNG or user uploaded photo)
  let subjectImage: FetchedImagePayload;
  if (input.avatarType === "custom") {
    if (!input.customUserPhotoDataUrl) {
      throw new Error("Please upload your photo first to use 'Try On Me' mode.");
    }
    subjectImage = await fetchImageAsBase64(input.customUserPhotoDataUrl);
  } else {
    const safeAvatar = ["male", "female", "child"].includes(input.avatarType)
      ? input.avatarType
      : "male";
    subjectImage = await fetchImageAsBase64(`/trial-room/avatars/${safeAvatar}.png`);
  }

  // 2. Load each equipped product's real catalog photo
  const loadedItems: {
    item: VirtualTryOnItemInput;
    payload: FetchedImagePayload;
    imageIndex: number;
  }[] = [];

  for (const item of input.items) {
    if (!item.imageUrl || item.imageUrl.endsWith(".svg")) continue;
    try {
      const payload = await fetchImageAsBase64(item.imageUrl);
      loadedItems.push({
        item,
        payload,
        imageIndex: loadedItems.length + 2, // Image 1 is the model/user
      });
    } catch (err) {
      console.warn(`[VirtualTryOn] Skipped item image "${item.name}":`, err);
    }
  }

  if (loadedItems.length === 0) {
    throw new Error("Could not load any product reference photos for AI Try-On.");
  }

  const themeBackdrop =
    input.studioTheme === "dark"
      ? "a sleek dark charcoal luxury fashion editorial studio cyclorama (#18181B) with crisp soft key lighting and subtle floor shadow"
      : input.studioTheme === "warm"
      ? "a warm sand-beige boutique fashion editorial studio cyclorama (#EFEAE2) with soft natural window light and gentle floor shadow"
      : "a clean minimalist off-white daylight fashion e-commerce studio cyclorama (#F5F4F0) with soft even studio lighting and realistic floor contact shadow";

  const fitDirective =
    input.fitStyle === "slim"
      ? "tailored close-fitting silhouette"
      : input.fitStyle === "relaxed"
      ? "relaxed slightly oversized contemporary drape"
      : "clean true-to-size regular studio fit";

  const hasBottoms = loadedItems.some((x) => x.item.category === "bottoms");
  const hasTop = loadedItems.some((x) => x.item.category === "clothing");
  const hasShoes = loadedItems.some((x) => x.item.category === "shoes");

  const slotLabels: Record<TryOnCategory, string> = {
    clothing: "UPPER-BODY GARMENT (replace the base top/shirt)",
    bottoms: "LOWER-BODY GARMENT (replace the base shorts/pants)",
    shoes: "FOOTWEAR (wear naturally on both feet, replacing socks/base shoes)",
    cap: "HEADWEAR (wear naturally resting on the head)",
    glasses: "EYEWEAR (wear naturally resting on the bridge of the nose and ears)",
  };

  const itemLines = loadedItems
    .map(({ item, imageIndex }) => {
      const colorNote = item.color ? ` in color "${item.color}"` : "";
      const sizeNote = item.size ? ` (size ${item.size})` : "";
      return `- Image ${imageIndex}: ${slotLabels[item.category]} — "${item.name}"${colorNote}${sizeNote}.`;
    })
    .join("\n");

  const stylingNotes = [
    hasTop && hasBottoms
      ? input.tuckTop
        ? "Tuck the upper garment hem neatly into the waistband of the bottoms."
        : "Leave the upper garment naturally untucked draping cleanly over the waistband of the bottoms."
      : null,
    !hasBottoms && input.avatarType !== "custom"
      ? "Keep the model's existing clean fitted dark charcoal neutral bottoms untouched (or pair cleanly with understated tailored dark charcoal trousers only if the top is a formal coat/shirt; otherwise keep the model's exact basewear)."
      : null,
    !hasShoes && input.avatarType !== "custom"
      ? "Keep the model's existing clean neutral feet/socks untouched."
      : null,
  ]
    .filter(Boolean)
    .join(" ");

  const prompt = `You are a world-class fashion e-commerce virtual try-on photography engine (similar to Google Shopping Virtual Try-On and Looklet).

TASK: Dress the exact person shown in Image 1 in ALL of the garments/accessories provided in the subsequent reference images:
${itemLines}

CRITICAL RULES:
1. IDENTITY & POSE PRESERVATION: Keep the EXACT same person from Image 1 — identical face, facial features, expression, hairstyle (except naturally covered by a cap if provided), skin tone, body proportions, arms, hands, and full-body standing pose.
2. GARMENT FIDELITY: Reproduce EVERY garment's exact fabric texture, color, print/graphic artwork, embroidery, collar shape, buttons, zippers, seams, and material weight faithfully from its reference image. Do NOT invent different logos or alter patterns.
3. REALISTIC DRAPE & FIT: Render with a ${fitDirective}. Sleeves must wrap naturally around the arms with realistic creases; fabrics must obey gravity and cast subtle natural shadows onto the body and overlapping layers. ${stylingNotes}
4. PHOTOGRAPHY & FRAMING: Keep full-body head-to-toe framing matching Image 1, standing centered against ${
    input.avatarType === "custom"
      ? "the natural environment/lighting of Image 1 (or clean cohesive studio lighting matching Image 1 seamlessly)"
      : themeBackdrop
  }. Output a crisp, photorealistic, high-fashion e-commerce lookbook photograph with zero artifacts, zero text overlays, and zero collages.`;

  const contents: any[] = [
    { text: prompt },
    { inlineData: { mimeType: subjectImage.mimeType, data: subjectImage.base64 } },
    ...loadedItems.map(({ payload }) => ({
      inlineData: { mimeType: payload.mimeType, data: payload.base64 },
    })),
  ];

  const ai = new GoogleGenAI({ apiKey: resolvedKey });
  let lastError: unknown = null;

  for (const modelName of IMAGE_GEN_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents,
        config: {
          responseModalities: ["IMAGE"],
          imageConfig: {
            aspectRatio: input.avatarType === "custom" ? "3:4" : "9:16",
          },
        },
      });

      const extracted = extractImageFromGeminiResponse(response);
      if (extracted) {
        return {
          imageDataUrl: `data:${extracted.mimeType};base64,${extracted.base64}`,
          modelUsed: modelName,
          dressedItemsCount: loadedItems.length,
        };
      }
      lastError = new Error(`Model ${modelName} returned no generated image.`);
    } catch (err) {
      lastError = err;
      console.warn(`[VirtualTryOn] ${modelName} failed:`, err);
    }
  }

  if (isQuotaOrBillingError(lastError)) {
    throw new Error(
      "GEMINI_IMAGE_BILLING_REQUIRED: Photorealistic AI Try-On uses Gemini Image Generation, which requires enabling billing on your Gemini API key in Google AI Studio. Meanwhile, 2D Studio + Neural Cutout works completely free!"
    );
  }

  throw new Error(
    (lastError as Error)?.message ||
      "AI Virtual Try-On could not render the look right now. Please try again shortly."
  );
}
