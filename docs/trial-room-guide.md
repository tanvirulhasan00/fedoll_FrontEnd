# 2D Virtual Trial Room — Complete Integration & Asset Guide

This document describes the architecture, operation, and asset preparation workflow for the **2D Virtual Trial Room** in the SilkenDrift / Fedoll eCommerce platform.

---

## 1. Overview & Architecture

The 2D Virtual Trial Room allows customers to preview, mix, and match products across four categories (**Clothing**, **Shoes**, **Glasses**, **Caps**) on three distinct 2D mannequin models (**Male**, **Female**, **Child**) before adding individual items or the complete styled look to their shopping cart.

### Key Entry Points:
1. **Main Navigation**: Click **"Trial Room"** in the top navbar or mobile drawer to open the standalone room (`/trial-room`).
2. **Product Detail Page**: Click **"Try in 2D Trial Room"** on any product page (`/product/:id`) to automatically navigate to the room with that product preselected on a compatible model.
3. **Footer**: Quick link under **"Shop > 2D Virtual Trial Room"**.

---

## 2. Layering & Stacking Order

The Trial Room canvas (`TryOnCanvas.tsx`) renders visual layers in strict hierarchical order using CSS absolute positioning and data-driven Z-indexes:

| Layer Order | Element | Default Z-Index | Description |
| :--- | :--- | :---: | :--- |
| **Layer 1** | **Base Avatar Model** | `10` | The standing 2D silhouette or photograph (Male, Female, Child) |
| **Layer 2** | **Clothing / Dress** | `20` | Tops, tees, hoodies, sweaters, jackets, or dresses |
| **Layer 3** | **Shoes / Footwear** | `30` | Sneakers, dress shoes, canvas shoes, boots |
| **Layer 4** | **Cap / Hat** | `40` | Baseball caps, beanies, bucket hats |
| **Layer 5** | **Glasses / Eyewear** | `50` | Sunglasses, aviators, spectacles |

> **Note**: If a product has a custom `tryOnZIndex` specified in its metadata, that value will take precedence.

---

## 3. Product Data Structure (Backward-Compatible)

The following optional fields can be defined on any `ProductItem` in Firestore or the Admin Product Form:

```typescript
export interface ProductItem {
  // Existing product fields...
  id: string;
  name: string;
  price: number;
  images: string[];
  colors: ProductColor[];
  sizes: string[];

  // 2D Virtual Trial Room Fields (Optional)
  tryOnEnabled?: boolean;                                // Whether product appears in the trial room
  tryOnCategory?: "clothing" | "shoes" | "glasses" | "cap"; // Category slot in trial room
  tryOnCompatibleAvatars?: ("male" | "female" | "child")[]; // Which models can wear this item
  tryOnOverlay?: string;                                 // URL or path to transparent PNG / SVG overlay
  tryOnPosition?: { x: number; y: number };              // Custom center anchor in percentages (0-100)
  tryOnScale?: number;                                   // Custom scale multiplier (default: 1.0)
  tryOnZIndex?: number;                                  // Custom layer z-index override
}
```

### Automatic Fallback & Inference:
If a product has not had trial room fields configured yet:
- **Category Inference**: If `tryOnCategory` is omitted, the system checks product titles and categories for keywords like `shoe`/`sneaker` (Shoes), `glass`/`shades` (Glasses), `cap`/`beanie` (Caps), or defaults to `clothing`.
- **Avatar Compatibility**: If `tryOnCompatibleAvatars` is omitted, products with "kid"/"child" are mapped to `child`, "women"/"dress" to `female`, "men" to `male`, and all others to unisex `["male", "female", "child"]`.
- **Missing Overlay Handling**: If a product does not have a `tryOnOverlay` asset, it will display its normal product photo in the catalog picker, and the canvas will display a graceful *"Preview not available yet"* status badge. The item is still fully equipped, its price is calculated, and it can be saved or added to cart.

---

## 4. How to Prepare Production Transparent PNG Overlays

To replace or add new product overlay assets, follow these exact guidelines:

### Standard Reference Canvas
- **Reference Aspect Ratio**: `1 : 2` (Width : Height)
- **Standard Dimensions**: `400px × 800px` (or `800px × 1600px` for 2× Retina)
- **Background**: Fully transparent (`alpha = 0`)
- **Format**: PNG with 8-bit Alpha channel (or SVG for vector garments)

### Landmark Alignments (on 400 × 800 canvas)
Align each garment directly over the mannequin's anatomical landmarks so that it stacks naturally without manual translation:

```
+------------------------------------+ (0, 0)
|                                    |
|          [ CAP / HAT ]             | (Y: 40px – 85px)
|          [ GLASSES ]               | (Y: 85px – 115px)
|                                    |
|          [ CLOTHING / TOP ]        | (Y: 175px – 430px)
|          (Shoulder width ~180px)   |
|                                    |
|                                    |
|                                    |
|          [ SHOES / FEET ]          | (Y: 720px – 775px)
|                                    |
+------------------------------------+ (400, 800)
```

### Steps in Photoshop / Figma / Illustrator:
1. Create a canvas of **800 × 1600 px** (or **400 × 800 px**).
2. Place the base model SVG (`public/trial-room/avatars/male.svg`, `female.svg`, or `child.svg`) as a guide layer.
3. Import your garment photo (taken straight-on / flat-lay on a neutral mannequin).
4. Use **Background Removal** or the **Pen Tool** to isolate the garment with smooth, anti-aliased transparent edges.
5. Scale and align the garment so it matches the mannequin's collar, shoulders, or feet.
6. Hide the guide mannequin layer so **only the isolated garment remains** on the transparent background.
7. Export as:
   - **PNG-24** (with transparency checked) or optimized **SVG**.
   - Recommended file size: `< 150 KB` per overlay for optimal mobile loading.

---

## 5. Attaching Overlays to Products

### Option A: Using the Admin Atelier (`/admin/products/:id/edit`)
1. Log into your Admin account and navigate to **Products > Edit Garment**.
2. Scroll to the **"2D Virtual Trial Room Settings"** card.
3. Check **"Enable in Trial Room"**.
4. Select the category (**Clothing**, **Shoes**, **Glasses**, or **Caps**).
5. Check compatible models (**Male**, **Female**, **Child**).
6. In **"Transparent PNG Overlay Asset URL / Path"**, input your URL (e.g. `/trial-room/overlays/my-new-jacket.png` or a Google Drive / CDN link).
7. Click **Save Garment**. The live storefront and trial room will update immediately without restarting the app!

### Option B: Local Files in `public/trial-room/overlays/`
Place your transparent PNG files in:
```
public/trial-room/overlays/
  ├── my-jacket.png
  ├── my-sneakers.png
  └── my-sunglasses.png
```
Then reference them in the product as `/trial-room/overlays/my-jacket.png`.

---

## 6. How to Replace Base Mannequin Models

To replace the vector mannequin models with studio model photography or 3D renders:
1. Have your photographer take full-length standing shots of Male, Female, and Child models against a white backdrop.
2. Cut out the background so only the model figure remains with soft shadow beneath their feet.
3. Crop and resize to `400 × 800 px` (or `800 × 1600 px`).
4. Save the images to:
   - `public/trial-room/avatars/male.svg` (or `.png`)
   - `public/trial-room/avatars/female.svg` (or `.png`)
   - `public/trial-room/avatars/child.svg` (or `.png`)
5. Update the path in `TryOnCanvas.tsx` if you change file extensions from `.svg` to `.png`.

---

## 7. Production Asset Replacement Checklist

Before launching to live production with your own photoshoot assets:

- [ ] **Male Model Photo / Render**: Transparent PNG, standing neutral pose (`public/trial-room/avatars/male.svg`).
- [ ] **Female Model Photo / Render**: Transparent PNG, standing neutral pose (`public/trial-room/avatars/female.svg`).
- [ ] **Child Model Photo / Render**: Transparent PNG, standing neutral pose (`public/trial-room/avatars/child.svg`).
- [ ] **Garment PNG Overlays**: Isolated transparent PNGs of key jackets, shirts, and hoodies.
- [ ] **Shoe PNG Overlays**: Isolated transparent PNGs of sneakers and formal footwear.
- [ ] **Eyewear PNG Overlays**: Isolated transparent PNGs of sunglasses and spectacles.
- [ ] **Headwear PNG Overlays**: Isolated transparent PNGs of caps and beanies.
- [ ] **Verify in Admin**: Confirm products have `tryOnEnabled: true` and appropriate `tryOnOverlay` URLs.
