# Virtual Trial Room & AI Fitting Studio — Architecture & Asset Guide

This document describes the redesigned **Hybrid Virtual Trial Room** in the SilkenDrift / Fedoll eCommerce platform, combining **Instant 2D Photorealistic Studio Layering** with **Gemini Native Photorealistic AI Virtual Try-On**.

---

## 1. Two-Tier Fitting Architecture

Inspired by modern fashion e-commerce leaders (**Looklet**, **Veesual**, **Google Shopping Virtual Try-On / Doppl**, and **Walmart / Zeekit**), the Trial Room operates in two seamless modes:

1. **Instant 2D Studio Mode (Zero Latency)**:
   - Uses high-resolution photorealistic transparent PNG studio models (`public/trial-room/avatars/male.png`, `female.png`, `child.png` — `600×1200`, 1:2 aspect ratio) photographed in a standardized neutral standing A-pose wearing minimal fitted studio basewear.
   - Layers compact tightly-cropped transparent garment cutouts across **5 wardrobe slots** using per-model anatomical landmarks (`MODEL_ANATOMICAL_ANCHORS`) with direct drag-to-adjust and scale controls.
   - Supports **3 studio backdrops** (`Daylight Studio`, `Warm Atelier`, `Dark Runway`), camera zoom presets (`Full`, `Head`, `Top`, `Legs`, `Feet`), `Tuck Top` layering toggle, and instant PNG snapshot export.

2. **Photorealistic AI Try-On Mode (`POST /api/ai/virtual-try-on`)**:
   - Powered by Gemini native multimodal image generation (`gemini-3.1-flash-image` with automatic fallback to `gemini-2.5-flash-image` / `gemini-3.1-flash-image-preview`).
   - Dresses either the selected photorealistic studio model (`male`, `female`, `child`) **or the customer's own uploaded photo ("Try On Me")** in ALL currently equipped real product photos (Tops + Bottoms + Shoes + Caps + Glasses) with natural fabric folds, sleeve draping, shadows, fit style (`slim` / `regular` / `relaxed`), and tucking preference.
   - Session-cached in memory per `(subject + backdrop + fit + outfit)` key, with a one-click **Compare Before** toggle and PNG download.

---

## 2. Five-Slot Layering & Stacking Order

| Layer Order | Slot (`tryOnCategory`) | Default Z-Index | Notes |
| :--- | :--- | :---: | :--- |
| **Layer 1** | Base Studio Model | `10` | `public/trial-room/avatars/{male,female,child}.png` (`600×1200` transparent PNG) |
| **Layer 2** | **Bottoms** (`bottoms`) | `20` | Pants, jeans, chinos, trousers, joggers, shorts, skirts |
| **Layer 3** | **Tops / Clothing** (`clothing`) | `25` (`18` when tucked) | T-shirts, shirts, hoodies, sweaters, jackets, coats, dresses |
| **Layer 4** | **Shoes** (`shoes`) | `30` | Sneakers, oxfords, loafers, boots, sandals |
| **Layer 5** | **Cap / Hat** (`cap`) | `40` | Baseball caps, beanies, headwear |
| **Layer 6** | **Glasses** (`glasses`) | `50` | Sunglasses, spectacles, eyewear |

---

## 3. Admin AI Overlay & Ghost-Mannequin Studio (`POST /api/ai/create-overlay`)

Located in `/admin/products/:id/edit` via **Create 2D Overlay with AI** (`AdminAiOverlayModal.tsx`), offering three practical engines:

1. **Neural AI Cutout (Default • Free)**: Combines **Gemini 3.5 Flash Vision** (`garmentBox` + slot/avatar detection) with **`@imgly/background-removal`** (ISNet ONNX neural matting running directly in the browser via WebGPU/WASM — zero extra API billing, works on patterned walls, shadows, and complex backgrounds).
2. **Gemini AI Ghost-Mannequin Re-Pose** (requires Google AI Studio billing enabled on `GEMINI_API_KEY`; auto-falls back to Neural AI Cutout on Free Tier): Transforms angled/model-worn/hanger photos into a symmetrical straight front-facing ghost-mannequin garment on a flat chroma-key green/magenta backdrop, then runs surgical HSV alpha matting + color despill (`extractChromaKeyCutout`).
3. **Instant White-Studio Cutout**: Sub-second extraction for already-transparent PNGs or pure `#FFFFFF` studio packshots.

All modes output a compact tightly-cropped transparent WebP/PNG (`<= 560px`, `~25–80 KB`), include an interactive **Brush Touch-Up** canvas (Eraser, Restore, Brush Size, Undo), upload cleanly to Firebase Storage (`trial-room-overlays/`) when configured, and save universal `tryOnScale` + `tryOnOffset` (`{ x, y }`) so one cutout adapts accurately across Male, Female, and Child models.

---

## 4. Product Data Structure (Backward-Compatible)

```typescript
export type TryOnCategory = "clothing" | "bottoms" | "shoes" | "glasses" | "cap";
export type TryOnAvatarGender = "male" | "female" | "child";

export interface ProductItem {
  // ...existing product fields
  tryOnEnabled?: boolean;
  tryOnCategory?: TryOnCategory;
  tryOnCompatibleAvatars?: TryOnAvatarGender[];
  tryOnOverlay?: string;            // Compact transparent WebP/PNG cutout (or legacy 400x800 SVG)
  tryOnPosition?: { x: number; y: number };
  tryOnOffset?: { x: number; y: number }; // Fine-tuned % offset from anatomical anchor
  tryOnScale?: number;
  tryOnZIndex?: number;
}
```

---

## 5. Calibrated Photorealistic Model Landmarks (`400×800` Reference Units)

Measured directly from `public/trial-room/avatars/{male,female,child}.png`:

- **Male**: Crown `y=44`, Eyes `y=95`, Collar `y=158`, Waist `y=412`, Ankles `y=712`, Soles `y=774`
- **Female**: Crown `y=49`, Eyes `y=101`, Collar `y=168`, Waist `y=398`, Ankles `y=714`, Soles `y=774`
- **Child**: Crown `y=76`, Eyes `y=139`, Collar `y=208`, Waist `y=438`, Ankles `y=714`, Soles `y=774`

---

## 6. Environment Requirements

- `GEMINI_API_KEY` in `.env` (server-side; powers both `/api/ai/create-overlay` and `/api/ai/virtual-try-on`).
- Optional Firebase Storage bucket (`VITE_FIREBASE_STORAGE_BUCKET`) for hosting admin-generated transparent cutouts as lightweight CDN URLs.
