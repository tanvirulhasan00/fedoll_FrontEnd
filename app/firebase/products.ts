import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  updateDoc,
  writeBatch,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  type DocumentData,
} from "firebase/firestore";
import { db } from "./firebase.config";
import { sanitizeForFirestore } from "./firestore";
import { removeProductIdsFromAllWishlists } from "./wishlist";


export type ProductCategory =
  | "Outerwear"
  | "Workwear"
  | "Denim"
  | "Knitwear"
  | "Essentials"
  | "Shirts"
  | "Trousers"
  | "Uncategorized"
  | (string & {});

export const DEFAULT_CATEGORY_NAME = "Uncategorized";
export const DEFAULT_CATEGORY_ID = "cat-uncategorized";

export const DEFAULT_CATEGORY_ITEM: ProductCategoryItem = {
  id: DEFAULT_CATEGORY_ID,
  name: DEFAULT_CATEGORY_NAME,
  slug: "uncategorized",
  tagline: "Standard collection for unassigned garments",
  image:
    "https://images.unsplash.com/photo-1558769132-cb1aea458c5e?auto=format&fit=crop&w=800&q=80",
  itemCount: 0,
  parentId: null,
  level: 0,
};

export interface ProductCategoryItem {
  id: string;
  name: string;
  slug: string;
  tagline: string;
  image: string;
  itemCount: number;
  parentId?: string | null;
  level?: number;
  order?: number;
}

export interface ProductColor {
  name: string;
  hex: string;
  images?: string[]; // Variant-wise imagery specific to this color
}

export interface ProductVariant {
  id: string; // Unique variant ID, e.g. "prod-wool-coat-charcoal-m"
  color: string; // Color name, e.g. "Charcoal Grey"
  colorHex?: string; // Hex color code, e.g. "#374151"
  size: string; // Size, e.g. "M"
  sku?: string; // Variant SKU, e.g. "FD-WL-01-GRY-M"
  price?: number; // Optional variant price override
  originalPrice?: number;
  stockCount: number; // Stock count for this specific variant
  inStock: boolean;
  images: string[]; // Variant-wise images
}

export interface ProductItem {
  id: string;
  slug?: string; // SEO-friendly URL slug (e.g. "14oz-selvedge-denim-chore-jacket")
  name: string;
  categoryId?: string; // Unique primary key linking to ProductCategoryItem.id
  category: ProductCategory; // Category display name (e.g. "Men's")
  categoryPath?: string; // Human-readable hierarchical breadcrumb (e.g. "Summer > Men's")
  price: number;
  costPrice?: number; // Unit Cost of Goods Sold (COGS) in BDT for Net Profit analytics
  originalPrice?: number;
  badge?: "New" | "Sale" | "Best Seller" | "Trending" | "Limited";
  rating: number;
  reviewCount: number;
  images: string[];
  description: string;
  details?: string[];
  material?: string;
  fit?: string;
  care?: string;
  sizes: string[];
  colors: ProductColor[];
  variants?: ProductVariant[];
  isFeatured?: boolean;
  isNewArrival?: boolean;
  isBestSeller?: boolean;
  inStock: boolean;
  stockCount?: number;
  sku?: string;
  // 2D Trial Room Metadata (Backward-compatible optional fields)
  tryOnEnabled?: boolean;
  tryOnCategory?: TryOnCategory;
  tryOnCompatibleAvatars?: TryOnAvatarGender[];
  tryOnOverlay?: string;
  tryOnPosition?: TryOnPosition;
  tryOnOffset?: TryOnPosition; // Fine-tuned percentage offset (-20..20) from anatomical anchor
  tryOnScale?: number;
  tryOnZIndex?: number;
}

export type TryOnCategory = "clothing" | "bottoms" | "shoes" | "glasses" | "cap";
export type TryOnAvatarGender = "male" | "female" | "child";

export interface TryOnPosition {
  x: number;
  y: number;
}

/**
 * Resolves the 2D Trial Room layer Z-Index based on product category & overrides:
 * Layer order:
 * 1. Base studio model (10)
 * 2. Bottoms / pants / jeans / chinos (20)
 * 3. Tops / clothing / outerwear / dresses (25 — drapes cleanly over waistband)
 * 4. Shoes / footwear (30)
 * 5. Cap / hat (40)
 * 6. Glasses / eyewear (50)
 */
export const getTryOnLayerZIndex = (
  category: TryOnCategory,
  customZIndex?: number
): number => {
  if (typeof customZIndex === "number" && !isNaN(customZIndex)) {
    return customZIndex;
  }
  switch (category) {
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
};

/**
 * Infers TryOnCategory from product attributes if tryOnCategory is not explicitly set
 */
export const inferTryOnCategory = (product: ProductItem): TryOnCategory => {
  if (product.tryOnCategory) return product.tryOnCategory;

  const text = `${product.name} ${product.category} ${product.categoryPath || ""}`.toLowerCase();
  if (
    /\b(shoes?|sneakers?|boots?|loafers?|sandals?|footwear)\b/.test(text) ||
    (text.includes("oxford") && !text.includes("shirt"))
  ) {
    return "shoes";
  }
  if (/\b(glasses|sunglasses|spectacles|eyewear|shades|aviators?)\b/.test(text)) {
    return "glasses";
  }
  if (/\b(caps?|hats?|beanies?|headwear|snapback|fedora|bucket)\b/.test(text)) {
    return "cap";
  }
  if (/\b(pants?|trousers?|jeans?|chinos?|joggers?|shorts|skirts?|leggings?|bottoms?)\b/.test(text)) {
    return "bottoms";
  }
  return "clothing";
};

/**
 * Infers compatible avatars for a product if tryOnCompatibleAvatars is not explicitly set
 */
export const inferCompatibleAvatars = (
  product: ProductItem
): TryOnAvatarGender[] => {
  if (
    Array.isArray(product.tryOnCompatibleAvatars) &&
    product.tryOnCompatibleAvatars.length > 0
  ) {
    return product.tryOnCompatibleAvatars;
  }

  const text = `${product.name} ${product.category} ${product.categoryPath || ""}`.toLowerCase();
  if (
    text.includes("kid") ||
    text.includes("child") ||
    text.includes("boy") ||
    text.includes("girl") ||
    text.includes("junior")
  ) {
    return ["child"];
  }
  if (
    text.includes("women") ||
    text.includes("woman") ||
    text.includes("ladies") ||
    text.includes("dress")
  ) {
    return ["female"];
  }
  if (text.includes("men") || text.includes("mens") || text.includes("gentlemen")) {
    return ["male"];
  }

  // Accessories and unisex garments default to all models
  return ["male", "female", "child"];
};

/**
 * Checks if a product is compatible with a given avatar gender
 */
export const isProductCompatibleWithAvatar = (
  product: ProductItem,
  avatar: TryOnAvatarGender
): boolean => {
  const compatible = inferCompatibleAvatars(product);
  return compatible.includes(avatar);
};

/**
 * Helper: Resolve variant-wise images for a given product and color selection
 */
export const getVariantImages = (
  product: ProductItem | null | undefined,
  colorName?: string
): string[] => {
  if (!product) return [];
  if (!colorName) return product.images || [];

  const normalized = colorName.trim().toLowerCase();

  // 1. Check if color has dedicated variant images
  const matchedColor = product.colors?.find(
    (c) => c.name.trim().toLowerCase() === normalized
  );
  if (matchedColor?.images && matchedColor.images.length > 0) {
    return matchedColor.images;
  }

  // 2. Check if any variant with this color has images
  const colorVariant = product.variants?.find(
    (v) => v.color.trim().toLowerCase() === normalized && v.images && v.images.length > 0
  );
  if (colorVariant?.images && colorVariant.images.length > 0) {
    return colorVariant.images;
  }

  // 3. Fallback to product general images
  return product.images && product.images.length > 0 ? product.images : [];
};

/**
 * Extracts a Google Drive File ID from various Google Drive and Google Docs share URL formats:
 * - https://drive.google.com/file/d/FILE_ID/view?usp=sharing
 * - https://drive.google.com/file/d/FILE_ID
 * - https://drive.google.com/open?id=FILE_ID
 * - https://drive.google.com/uc?id=FILE_ID or export=view&id=FILE_ID
 * - https://drive.google.com/thumbnail?id=FILE_ID
 * - https://lh3.googleusercontent.com/d/FILE_ID
 */
export function extractGoogleDriveFileId(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();

  // Pattern 1: /d/{id} anywhere in drive.google.com, docs.google.com, etc. (including /file/u/0/d/..., /u/1/file/d/...)
  const dMatch = trimmed.match(/(?:drive|docs)\.google\.com\/.*?\/d\/([a-zA-Z0-9_-]+)/i);
  if (dMatch && dMatch[1]) return dMatch[1];

  // Pattern 1b: standard /file/d/{id} or /d/{id}
  const fileDMatch = trimmed.match(/(?:drive|docs)\.google\.com\/(?:file\/)?d\/([a-zA-Z0-9_-]+)/i);
  if (fileDMatch && fileDMatch[1]) return fileDMatch[1];

  // Pattern 1c: googleusercontent.com/d/{id}
  const lh3Match = trimmed.match(/googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/i);
  if (lh3Match && lh3Match[1]) return lh3Match[1];

  // Pattern 2: id={id} parameter in query string
  if (/(?:drive|docs)\.google\.com/i.test(trimmed)) {
    const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/i);
    if (idParamMatch && idParamMatch[1]) return idParamMatch[1];
  }

  // Pattern 3: thumbnail?id={id}
  const thumbnailMatch = trimmed.match(/thumbnail\?(?:.*&)?id=([a-zA-Z0-9_-]+)/i);
  if (thumbnailMatch && thumbnailMatch[1]) return thumbnailMatch[1];

  // Pattern 4: raw Google Drive file ID (25-50 characters)
  if (/^[a-zA-Z0-9_-]{25,50}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * Converts any Google Drive share URL into a direct, embeddable Google CDN image URL.
 * Uses Google Drive's thumbnail API which is reliable, load-balanced, and avoids 429 throttling.
 * If the URL is not a Google Drive link, returns the original URL untouched.
 */
export function normalizeGoogleDriveImageUrl(
  url: string | null | undefined,
  width = 1200
): string {
  if (!url || typeof url !== "string") return "";
  const trimmed = url.trim();
  const fileId = extractGoogleDriveFileId(trimmed);

  if (fileId) {
    // drive.google.com/thumbnail is Google's most reliable, non-throttled endpoint for public Drive files
    return `https://drive.google.com/thumbnail?id=${fileId}&sz=w${width}`;
  }

  return trimmed;
}

/**
 * Returns alternative fallback URL for Google Drive files if thumbnail endpoint fails (e.g. lh3 CDN)
 */
export function getGoogleDriveThumbnailUrl(url: string | null | undefined, width = 1200): string {
  return normalizeGoogleDriveImageUrl(url, width);
}

export function getGoogleDriveFallbackUrl(url: string | null | undefined): string {
  if (!url || typeof url !== "string") return "";
  const fileId = extractGoogleDriveFileId(url);
  if (fileId) {
    return `https://lh3.googleusercontent.com/d/${fileId}`;
  }
  return url || "";
}

/**
 * Helper: Find variant matching selected color and size
 */
export const getProductVariant = (
  product: ProductItem | null | undefined,
  colorName?: string,
  sizeName?: string
): ProductVariant | undefined => {
  if (!product || !product.variants || product.variants.length === 0) return undefined;
  return product.variants.find((v) => {
    const matchColor = !colorName || v.color.trim().toLowerCase() === colorName.trim().toLowerCase();
    const matchSize = !sizeName || v.size.trim().toLowerCase() === sizeName.trim().toLowerCase();
    return matchColor && matchSize;
  });
};

export const initialProductCategories: ProductCategoryItem[] = [
  {
    id: "cat-winter",
    name: "Winter",
    slug: "winter",
    tagline: "Essential cold-weather layers, outerwear, hoodies & thermal fleece",
    image:
      "https://images.unsplash.com/photo-1544441893-675973e31985?auto=format&fit=crop&w=800&q=80",
    itemCount: 45,
    parentId: null,
    level: 0,
    order: 1,
  },
  {
    id: "cat-winter-mens",
    name: "Mens",
    slug: "winter-mens",
    tagline: "Heavyweight winter essentials, coats, and fleece hoodies tailored for men",
    image:
      "https://images.unsplash.com/photo-1487222477894-8943e31ef7b2?auto=format&fit=crop&w=800&q=80",
    itemCount: 26,
    parentId: "cat-winter",
    level: 1,
    order: 1,
  },
  {
    id: "cat-winter-mens-hoodie",
    name: "Hoodie",
    slug: "winter-mens-hoodie",
    tagline: "420 GSM brushed heavyweight cotton fleece pullover and zip hoodies",
    image:
      "https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&w=800&q=80",
    itemCount: 14,
    parentId: "cat-winter-mens",
    level: 2,
    order: 1,
  },
  {
    id: "cat-outerwear",
    name: "Outerwear",
    slug: "outerwear",
    tagline: "Warm wool topcoats, casual jackets & all-weather trench coats",
    image:
      "https://images.unsplash.com/photo-1544441893-675973e31985?auto=format&fit=crop&w=800&q=80",
    itemCount: 28,
    parentId: null,
    level: 0,
    order: 2,
  },
  {
    id: "cat-workwear",
    name: "Workwear",
    slug: "workwear",
    tagline: "Comfortable stretch blazers and formal tailored trousers",
    image:
      "https://images.unsplash.com/photo-1487222477894-8943e31ef7b2?auto=format&fit=crop&w=800&q=80",
    itemCount: 34,
    parentId: null,
    level: 0,
    order: 3,
  },
  {
    id: "cat-denim",
    name: "Denim",
    slug: "denim",
    tagline: "14oz durable raw selvedge denim jeans and chore jackets",
    image:
      "https://images.unsplash.com/photo-1582552938357-32b906df40cb?auto=format&fit=crop&w=800&q=80",
    itemCount: 19,
    parentId: null,
    level: 0,
    order: 4,
  },
  {
    id: "cat-knitwear",
    name: "Knitwear",
    slug: "knitwear",
    tagline: "Ultra-soft merino wool sweaters and breathable cardigans",
    image:
      "https://images.unsplash.com/photo-1558769132-cb1aea458c5e?auto=format&fit=crop&w=800&q=80",
    itemCount: 22,
    parentId: null,
    level: 0,
    order: 5,
  },
  {
    id: "cat-essentials",
    name: "Essentials",
    slug: "essentials",
    tagline: "Heavyweight 240 GSM organic cotton tees and basic daily wear",
    image:
      "https://images.unsplash.com/photo-1521572267360-ee0c2909d518?auto=format&fit=crop&w=800&q=80",
    itemCount: 16,
    parentId: null,
    level: 0,
    order: 6,
  },
  {
    id: "cat-shirts",
    name: "Shirts",
    slug: "shirts",
    tagline: "Pure cotton Oxford button-downs and casual utility shirts",
    image:
      "https://images.unsplash.com/photo-1602810318383-e386cc2a3ccf?auto=format&fit=crop&w=800&q=80",
    itemCount: 24,
    parentId: null,
    level: 0,
    order: 7,
  },
  {
    id: "cat-trousers",
    name: "Trousers",
    slug: "trousers",
    tagline: "Pleated chinos and everyday relaxed tapered pants",
    image:
      "https://images.unsplash.com/photo-1473966968600-fa801b869a1a?auto=format&fit=crop&w=800&q=80",
    itemCount: 18,
    parentId: null,
    level: 0,
    order: 8,
  },
  DEFAULT_CATEGORY_ITEM,
];

export const initialProductsData: ProductItem[] = [
  {
    id: "prod-winter-hoodie",
    name: "Heavyweight 420 GSM Brushed Fleece Hoodie",
    categoryId: "cat-winter-mens-hoodie",
    category: "Hoodie",
    categoryPath: "Winter > Mens > Hoodie",
    price: 2450,
    originalPrice: 2950,
    badge: "Trending",
    rating: 4.9,
    reviewCount: 98,
    images: [
      "https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1509967419530-da38b4704bc6?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1516762689617-e1cffcef479d?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Ultra-heavy 420 GSM combed organic cotton fleece hoodie featuring double-layer warm hood, front kangaroo pocket, and durable ribbed hems. Crafted specifically for cold winter evenings in Dhaka and northern Bangladesh.",
    details: [
      "420 GSM 100% combed cotton fleece exterior",
      "Plush brushed interior for maximum warmth and softness",
      "Double-layered structured hood with heavy-duty metal aglets",
      "Reinforced bartack stitching at stress points and kangaroo pocket",
    ],
    material: "100% Combed Organic Cotton Fleece",
    fit: "Modern Relaxed Boxy Fit",
    care: "Machine wash cold inside out, tumble dry gentle.",
    sizes: ["M", "L", "XL", "XXL"],
    colors: [
      {
        name: "Vintage Ash Grey",
        hex: "#9ca3af",
        images: [
          "https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&w=800&q=80",
        ],
      },
      {
        name: "Jet Black",
        hex: "#111827",
        images: [
          "https://images.unsplash.com/photo-1509967419530-da38b4704bc6?auto=format&fit=crop&w=800&q=80",
        ],
      },
    ],
    variants: [
      {
        id: "prod-winter-hoodie-grey-m",
        color: "Vintage Ash Grey",
        colorHex: "#9ca3af",
        size: "M",
        sku: "FD-HD-WTR-GRY-M",
        stockCount: 15,
        inStock: true,
        images: ["https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&w=800&q=80"],
      },
      {
        id: "prod-winter-hoodie-grey-l",
        color: "Vintage Ash Grey",
        colorHex: "#9ca3af",
        size: "L",
        sku: "FD-HD-WTR-GRY-L",
        stockCount: 12,
        inStock: true,
        images: ["https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&w=800&q=80"],
      },
      {
        id: "prod-winter-hoodie-blk-m",
        color: "Jet Black",
        colorHex: "#111827",
        size: "M",
        sku: "FD-HD-WTR-BLK-M",
        stockCount: 14,
        inStock: true,
        images: ["https://images.unsplash.com/photo-1509967419530-da38b4704bc6?auto=format&fit=crop&w=800&q=80"],
      },
      {
        id: "prod-winter-hoodie-blk-l",
        color: "Jet Black",
        colorHex: "#111827",
        size: "L",
        sku: "FD-HD-WTR-BLK-L",
        stockCount: 9,
        inStock: true,
        images: ["https://images.unsplash.com/photo-1509967419530-da38b4704bc6?auto=format&fit=crop&w=800&q=80"],
      },
    ],
    isFeatured: true,
    isNewArrival: true,
    isBestSeller: true,
    inStock: true,
    stockCount: 50,
    sku: "FD-HD-WTR-01",
    tryOnEnabled: true,
    tryOnCategory: "clothing",
    tryOnCompatibleAvatars: ["male", "female"],
    tryOnOverlay: "/trial-room/overlays/hoodie-navy.svg",
    tryOnPosition: { x: 50, y: 50 },
    tryOnScale: 1.0,
    tryOnZIndex: 20,
  },
  {
    id: "prod-anime-tokyo-ghoul-hoodie",
    name: "Anime Tokyo Ghoul Hoodies",
    categoryId: "cat-winter-mens-hoodie",
    category: "Hoodie",
    categoryPath: "Winter > Mens > Hoodie",
    price: 2500,
    originalPrice: 3200,
    badge: "Trending",
    rating: 5.0,
    reviewCount: 168,
    images: [
      "https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1509967419530-da38b4704bc6?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Exclusive collector edition Anime Tokyo Ghoul heavyweight oversized streetwear hoodie. Features Ken Kaneki awake eye chest print, kanji sleeve calligraphy, double-layered hood, and soft fleece interior.",
    details: [
      "400 GSM heavyweight brushed fleece cotton",
      "Official Tokyo Ghoul Ken Kaneki graphic artwork on chest",
      "Japanese Kanji sleeve calligraphy detail",
      "Structured double-layer hood with metal drawstrings",
      "Relaxed oversized streetwear aesthetic",
    ],
    colors: [
      {
        name: "Vintage Sand Beige",
        hex: "#EFE7DE",
        images: ["https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&w=800&q=80"],
      },
      {
        name: "Jet Black",
        hex: "#18181B",
        images: ["https://images.unsplash.com/photo-1509967419530-da38b4704bc6?auto=format&fit=crop&w=800&q=80"],
      },
    ],
    sizes: ["S", "M", "L", "XL", "XXL"],
    variants: [
      {
        id: "prod-anime-ghoul-beige-m",
        color: "Vintage Sand Beige",
        colorHex: "#EFE7DE",
        size: "M",
        sku: "FD-AG-BGE-M",
        stockCount: 20,
        inStock: true,
        images: ["https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&w=800&q=80"],
      },
      {
        id: "prod-anime-ghoul-beige-l",
        color: "Vintage Sand Beige",
        colorHex: "#EFE7DE",
        size: "L",
        sku: "FD-AG-BGE-L",
        stockCount: 18,
        inStock: true,
        images: ["https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&w=800&q=80"],
      },
      {
        id: "prod-anime-ghoul-blk-m",
        color: "Jet Black",
        colorHex: "#18181B",
        size: "M",
        sku: "FD-AG-BLK-M",
        stockCount: 15,
        inStock: true,
        images: ["https://images.unsplash.com/photo-1509967419530-da38b4704bc6?auto=format&fit=crop&w=800&q=80"],
      },
    ],
    isFeatured: true,
    isNewArrival: true,
    isBestSeller: true,
    inStock: true,
    stockCount: 53,
    sku: "FD-AG-01",
    tryOnEnabled: true,
    tryOnCategory: "clothing",
    tryOnCompatibleAvatars: ["male", "female"],
    tryOnOverlay: "/trial-room/overlays/hoodie-anime-beige.svg",
    tryOnPosition: { x: 50, y: 50 },
    tryOnScale: 1.0,
    tryOnZIndex: 20,
  },
  {
    id: "prod-wool-coat",
    name: "Double-Layer Wool Long Coat",
    categoryId: "cat-outerwear",
    category: "Outerwear",
    categoryPath: "Outerwear",
    price: 4850,
    originalPrice: 5600,
    badge: "Best Seller",
    rating: 4.9,
    reviewCount: 142,
    images: [
      "https://images.unsplash.com/photo-1544441893-675973e31985?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1516762689617-e1cffcef479d?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Warm, premium quality double-layer wool coat with a relaxed modern silhouette. Crafted with itch-free wool blend lining for superior winter comfort in Dhaka, Sylhet, and Northern Bangladesh.",
    details: [
      "Heavyweight 680 GSM wool blend exterior",
      "Soft breathable satin interior lining",
      "Horn button front closure with notched lapel",
      "Two deep welt side pockets & interior breast pocket",
    ],
    material: "70% Wool, 30% Fine Polyester Lining",
    fit: "Relaxed regular fit (fits easily over thick sweaters)",
    care: "Dry clean only. Hang on wide cedar hanger.",
    sizes: ["S", "M", "L", "XL", "XXL"],
    colors: [
      {
        name: "Charcoal Grey",
        hex: "#374151",
        images: [
          "https://images.unsplash.com/photo-1544441893-675973e31985?auto=format&fit=crop&w=800&q=80",
          "https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&w=800&q=80",
          "https://images.unsplash.com/photo-1516762689617-e1cffcef479d?auto=format&fit=crop&w=800&q=80",
        ],
      },
      {
        name: "Warm Camel",
        hex: "#c29b62",
        images: [
          "https://images.unsplash.com/photo-1578932750294-f5075e85f44a?auto=format&fit=crop&w=800&q=80",
          "https://images.unsplash.com/photo-1509631179647-0177331693ae?auto=format&fit=crop&w=800&q=80",
        ],
      },
      {
        name: "Classic Black",
        hex: "#111827",
        images: [
          "https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=800&q=80",
          "https://images.unsplash.com/photo-1550614000-4895a10e1bfd?auto=format&fit=crop&w=800&q=80",
        ],
      },
    ],
    variants: [
      { id: "var-coat-gry-s", color: "Charcoal Grey", colorHex: "#374151", size: "S", sku: "FD-WL-01-GRY-S", stockCount: 5, inStock: true, images: ["https://images.unsplash.com/photo-1544441893-675973e31985?auto=format&fit=crop&w=800&q=80", "https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&w=800&q=80"] },
      { id: "var-coat-gry-m", color: "Charcoal Grey", colorHex: "#374151", size: "M", sku: "FD-WL-01-GRY-M", stockCount: 8, inStock: true, images: ["https://images.unsplash.com/photo-1544441893-675973e31985?auto=format&fit=crop&w=800&q=80", "https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&w=800&q=80"] },
      { id: "var-coat-gry-l", color: "Charcoal Grey", colorHex: "#374151", size: "L", sku: "FD-WL-01-GRY-L", stockCount: 5, inStock: true, images: ["https://images.unsplash.com/photo-1544441893-675973e31985?auto=format&fit=crop&w=800&q=80", "https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&w=800&q=80"] },
      { id: "var-coat-cml-s", color: "Warm Camel", colorHex: "#c29b62", size: "S", sku: "FD-WL-01-CML-S", stockCount: 4, inStock: true, images: ["https://images.unsplash.com/photo-1578932750294-f5075e85f44a?auto=format&fit=crop&w=800&q=80"] },
      { id: "var-coat-cml-m", color: "Warm Camel", colorHex: "#c29b62", size: "M", sku: "FD-WL-01-CML-M", stockCount: 6, inStock: true, images: ["https://images.unsplash.com/photo-1578932750294-f5075e85f44a?auto=format&fit=crop&w=800&q=80"] },
      { id: "var-coat-cml-l", color: "Warm Camel", colorHex: "#c29b62", size: "L", sku: "FD-WL-01-CML-L", stockCount: 1, inStock: true, images: ["https://images.unsplash.com/photo-1578932750294-f5075e85f44a?auto=format&fit=crop&w=800&q=80"] },
      { id: "var-coat-blk-m", color: "Classic Black", colorHex: "#111827", size: "M", sku: "FD-WL-01-BLK-M", stockCount: 7, inStock: true, images: ["https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=800&q=80"] },
      { id: "var-coat-blk-l", color: "Classic Black", colorHex: "#111827", size: "L", sku: "FD-WL-01-BLK-L", stockCount: 4, inStock: true, images: ["https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=800&q=80"] },
    ],
    isFeatured: true,
    isBestSeller: true,
    inStock: true,
    stockCount: 18,
    sku: "FD-WL-01",
  },
  {
    id: "prod-selvedge-jacket",
    name: "14oz Selvedge Denim Chore Jacket",
    categoryId: "cat-denim",
    category: "Denim",
    categoryPath: "Denim",
    price: 3200,
    originalPrice: 3800,
    badge: "Trending",
    rating: 4.8,
    reviewCount: 88,
    images: [
      "https://images.unsplash.com/photo-1582552938357-32b906df40cb?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1576995853123-5a10305d93c0?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1582552938357-32b906df40cb?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Made with genuine 14oz shuttle-loom selvedge denim woven from 100% natural cotton. Features solid brass custom-embossed buttons, contrast white selvedge ID at the interior placket, and deep utility pockets.",
    details: [
      "14oz shuttle-loom raw redline selvedge denim",
      "Custom anti-rust brass shank buttons",
      "Triple-needle reinforced seam stitching",
      "Square utility chest pocket and double waist pockets",
    ],
    material: "100% Ring-Spun Cotton Denim",
    fit: "Classic boxy workwear chore fit",
    care: "Machine wash cold inside-out, hang dry to preserve indigo fades.",
    sizes: ["S", "M", "L", "XL"],
    colors: [
      {
        name: "Deep Indigo",
        hex: "#1e3a8a",
        images: [
          "https://images.unsplash.com/photo-1582552938357-32b906df40cb?auto=format&fit=crop&w=800&q=80",
          "https://images.unsplash.com/photo-1576995853123-5a10305d93c0?auto=format&fit=crop&w=800&q=80",
        ],
      },
      {
        name: "Washed Black",
        hex: "#1e293b",
        images: [
          "https://images.unsplash.com/photo-1582552938357-32b906df40cb?auto=format&fit=crop&w=800&q=80",
          "https://images.unsplash.com/photo-1523381294911-8d3cead13475?auto=format&fit=crop&w=800&q=80",
        ],
      },
    ],
    variants: [
      { id: "var-dn-ind-s", color: "Deep Indigo", colorHex: "#1e3a8a", size: "S", sku: "FD-DN-02-IND-S", stockCount: 6, inStock: true, images: ["https://images.unsplash.com/photo-1582552938357-32b906df40cb?auto=format&fit=crop&w=800&q=80"] },
      { id: "var-dn-ind-m", color: "Deep Indigo", colorHex: "#1e3a8a", size: "M", sku: "FD-DN-02-IND-M", stockCount: 10, inStock: true, images: ["https://images.unsplash.com/photo-1582552938357-32b906df40cb?auto=format&fit=crop&w=800&q=80"] },
      { id: "var-dn-ind-l", color: "Deep Indigo", colorHex: "#1e3a8a", size: "L", sku: "FD-DN-02-IND-L", stockCount: 5, inStock: true, images: ["https://images.unsplash.com/photo-1582552938357-32b906df40cb?auto=format&fit=crop&w=800&q=80"] },
      { id: "var-dn-blk-m", color: "Washed Black", colorHex: "#1e293b", size: "M", sku: "FD-DN-02-BLK-M", stockCount: 8, inStock: true, images: ["https://images.unsplash.com/photo-1582552938357-32b906df40cb?auto=format&fit=crop&w=800&q=80"] },
      { id: "var-dn-blk-l", color: "Washed Black", colorHex: "#1e293b", size: "L", sku: "FD-DN-02-BLK-L", stockCount: 4, inStock: true, images: ["https://images.unsplash.com/photo-1582552938357-32b906df40cb?auto=format&fit=crop&w=800&q=80"] },
    ],
    isFeatured: true,
    inStock: true,
    stockCount: 25,
    sku: "FD-DN-02",
    tryOnEnabled: true,
    tryOnCategory: "clothing",
    tryOnCompatibleAvatars: ["male", "female"],
    tryOnOverlay: "/trial-room/overlays/jacket-denim.svg",
    tryOnPosition: { x: 50, y: 50 },
    tryOnScale: 1.0,
    tryOnZIndex: 20,
  },
  {
    id: "prod-hybrid-blazer",
    name: "Comfort Stretch Work Blazer",
    categoryId: "cat-workwear",
    category: "Workwear",
    categoryPath: "Workwear",
    price: 3950,
    originalPrice: 4500,
    badge: "New",
    rating: 5.0,
    reviewCount: 64,
    images: [
      "https://images.unsplash.com/photo-1487222477894-8943e31ef7b2?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "A lightweight, unstructured blazer made with 4-way stretch fabric. Looks sharp for corporate presentations in Motijheel and Gulshan, yet flexes naturally for all-day comfort.",
    details: [
      "Unstructured natural shoulders without stiff padding",
      "Breathable moisture-wicking stretch blend",
      "Two-button closure with functional kissing cuff buttons",
      "Dual rear vents for effortless movement while driving",
    ],
    material: "65% Viscose, 30% Polyamide, 5% Spandex",
    fit: "Tailored modern fit with flexible chest drape",
    care: "Gentle cold cycle or dry clean. Low steam iron.",
    sizes: ["38R", "40R", "42R", "44R"],
    colors: [
      {
        name: "Slate Grey",
        hex: "#4b5563",
        images: [
          "https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=800&q=80",
        ],
      },
      {
        name: "Midnight Navy",
        hex: "#0f172a",
        images: [
          "https://images.unsplash.com/photo-1487222477894-8943e31ef7b2?auto=format&fit=crop&w=800&q=80",
        ],
      },
    ],
    variants: [
      { id: "var-blz-gry-38", color: "Slate Grey", colorHex: "#4b5563", size: "38R", sku: "FD-WW-03-GRY-38", stockCount: 4, inStock: true, images: ["https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=800&q=80"] },
      { id: "var-blz-gry-40", color: "Slate Grey", colorHex: "#4b5563", size: "40R", sku: "FD-WW-03-GRY-40", stockCount: 5, inStock: true, images: ["https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=800&q=80"] },
      { id: "var-blz-nvy-38", color: "Midnight Navy", colorHex: "#0f172a", size: "38R", sku: "FD-WW-03-NVY-38", stockCount: 6, inStock: true, images: ["https://images.unsplash.com/photo-1487222477894-8943e31ef7b2?auto=format&fit=crop&w=800&q=80"] },
      { id: "var-blz-nvy-40", color: "Midnight Navy", colorHex: "#0f172a", size: "40R", sku: "FD-WW-03-NVY-40", stockCount: 8, inStock: true, images: ["https://images.unsplash.com/photo-1487222477894-8943e31ef7b2?auto=format&fit=crop&w=800&q=80"] },
    ],
    isFeatured: true,
    isNewArrival: true,
    inStock: true,
    stockCount: 14,
    sku: "FD-WW-03",
  },
  {
    id: "prod-heavyweight-tee",
    name: "240 GSM Heavyweight Cotton T-Shirt",
    categoryId: "cat-essentials",
    category: "Essentials",
    categoryPath: "Essentials",
    price: 850,
    originalPrice: 1100,
    badge: "Sale",
    rating: 4.9,
    reviewCount: 312,
    images: [
      "https://images.unsplash.com/photo-1521572267360-ee0c2909d518?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1583743814966-8936f5b7be1a?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Substantial 240 GSM combed cotton fabric with a reinforced 1x1 ribbed collar that keeps its shape wash after wash. Pre-shrunk and custom-dyed for colorfast richness.",
    details: [
      "240 GSM tightly knit combed cotton jersey",
      "Reinforced twin-needle collar & hem stitching",
      "Pre-shrunk fabric to prevent post-wash shrinkage",
      "Tagless itch-free printed neck label",
    ],
    material: "100% Organic Combed Cotton",
    fit: "Standard boxy streetwear fit",
    care: "Normal machine wash with similar colors. Line dry.",
    sizes: ["XS", "S", "M", "L", "XL", "XXL"],
    colors: [
      { name: "Off-White", hex: "#f4f4f5" },
      { name: "Oat Beige", hex: "#e4d5b7" },
      { name: "Jet Black", hex: "#27272a" },
    ],
    isFeatured: true,
    isBestSeller: true,
    inStock: true,
    stockCount: 80,
    sku: "FD-ES-04",
  },
  {
    id: "prod-stretch-trouser",
    name: "Pleated Tapered Stretch Pants",
    categoryId: "cat-workwear",
    category: "Workwear",
    categoryPath: "Workwear",
    price: 2150,
    originalPrice: 2600,
    badge: "Trending",
    rating: 4.8,
    reviewCount: 96,
    images: [
      "https://images.unsplash.com/photo-1473966968600-fa801b869a1a?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1624378439575-d8705ad7ae80?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Smart formal trousers with single front pleats, hidden elastic waistband gussets, and a clean taper toward the ankle. Perfect for business casual days and smart dinners.",
    details: [
      "Flexible hidden waistband expansion mechanism",
      "Deep front slanted pockets & buttoned back jet pockets",
      "Pre-hemmed clean taper finish",
      "Crease-resistant fabric blend",
    ],
    material: "70% Cotton, 27% Polyester, 3% Elastane",
    fit: "Relaxed through thigh with modern tapered leg",
    care: "Machine wash cold. Warm iron if desired.",
    sizes: ["30", "32", "34", "36", "38"],
    colors: [
      { name: "Warm Stone", hex: "#d6cfc7" },
      { name: "Dark Olive", hex: "#3f4a3c" },
      { name: "Charcoal", hex: "#374151" },
    ],
    isFeatured: true,
    inStock: true,
    stockCount: 30,
    sku: "FD-WW-05",
    tryOnEnabled: true,
    tryOnCategory: "bottoms",
    tryOnCompatibleAvatars: ["male", "female"],
    tryOnScale: 1.0,
    tryOnZIndex: 20,
  },
  {
    id: "prod-tech-trench",
    name: "Water-Resistant All-Weather Trench Coat",
    categoryId: "cat-outerwear",
    category: "Outerwear",
    categoryPath: "Outerwear",
    price: 5200,
    badge: "New",
    rating: 4.9,
    reviewCount: 52,
    images: [
      "https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Tough organic cotton gabardine weave treated with a light eco-friendly DWR water repellent coating. Features a removable storm collar strap, waist tie belt, and solid tortoiseshell buttons.",
    details: [
      "High-density water-resistant cotton gabardine",
      "Detachable throat latch for breezy evenings",
      "Deep storm flap back with button hold",
      "Interior zip stash pocket for wallet and phone",
    ],
    material: "100% Water-Resistant Cotton Gabardine",
    fit: "Tailored overcoat fit with self-tie belt",
    care: "Specialist clean or wipe down with damp cloth.",
    sizes: ["S", "M", "L", "XL"],
    colors: [
      { name: "Khaki Sage", hex: "#8a8b79" },
      { name: "Deep Navy", hex: "#172554" },
    ],
    isFeatured: true,
    isNewArrival: true,
    inStock: true,
    stockCount: 12,
    sku: "FD-OW-06",
  },
  {
    id: "prod-merino-knit",
    name: "Soft Fine Merino Wool Sweater",
    categoryId: "cat-knitwear",
    category: "Knitwear",
    categoryPath: "Knitwear",
    price: 2250,
    originalPrice: 2750,
    badge: "Sale",
    rating: 4.8,
    reviewCount: 74,
    images: [
      "https://images.unsplash.com/photo-1558769132-cb1aea458c5e?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1516762689617-e1cffcef479d?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Ultra-soft, non-scratchy fine merino wool sweater. Light enough to slide under your favorite blazer or chore jacket, yet warm enough for chilly evenings.",
    details: [
      "100% extra-fine Merino wool yarn",
      "Ribbed crew neckline, cuffs, and bottom hem",
      "Thermal self-regulating natural fiber",
      "Natural odor-resistant properties",
    ],
    material: "100% Extra-Fine Merino Wool",
    fit: "True to size slim-regular fit",
    care: "Hand wash cold with wool detergent, lay flat to dry.",
    sizes: ["S", "M", "L", "XL"],
    colors: [
      { name: "Terracotta Brown", hex: "#c2410c" },
      { name: "Midnight Blue", hex: "#0f172a" },
      { name: "Oatmeal", hex: "#f5f5f4" },
    ],
    isFeatured: false,
    inStock: true,
    stockCount: 22,
    sku: "FD-KW-07",
  },
  {
    id: "prod-selvedge-jeans",
    name: "Classic Straight-Fit Selvedge Jeans",
    categoryId: "cat-denim",
    category: "Denim",
    categoryPath: "Denim",
    price: 2650,
    badge: "Best Seller",
    rating: 4.9,
    reviewCount: 178,
    images: [
      "https://images.unsplash.com/photo-1582552938357-32b906df40cb?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1582552938357-32b906df40cb?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Pure unwashed raw denim that molds to your unique body contour over time. Double-stitched with authentic chain-stitched hem and copper rivets at all stress points.",
    details: [
      "13.5oz red-line raw selvedge cotton denim",
      "Button fly with custom solid copper hardware",
      "Chain-stitched waistband and hemline",
      "Embossed genuine leather back patch",
    ],
    material: "100% Shuttle-Loom Cotton",
    fit: "Classic straight-leg cut with medium rise",
    care: "Wear as long as possible before first wash. Cold soak only.",
    sizes: ["30", "31", "32", "33", "34", "36"],
    colors: [
      { name: "Raw Indigo", hex: "#1e3a8a" },
      { name: "Natural Ecru", hex: "#fafaf9" },
    ],
    isFeatured: true,
    isBestSeller: true,
    inStock: true,
    stockCount: 35,
    sku: "FD-DN-08",
    tryOnEnabled: true,
    tryOnCategory: "bottoms",
    tryOnCompatibleAvatars: ["male", "female"],
    tryOnScale: 1.0,
    tryOnZIndex: 20,
  },
  {
    id: "prod-oxford-shirt",
    name: "Pure Cotton Oxford Button-Down Shirt",
    categoryId: "cat-shirts",
    category: "Shirts",
    categoryPath: "Shirts",
    price: 1650,
    originalPrice: 1950,
    badge: "Trending",
    rating: 4.9,
    reviewCount: 110,
    images: [
      "https://images.unsplash.com/photo-1602810318383-e386cc2a3ccf?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1596755094514-f87e34085b2c?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "A staple Oxford cloth button-down shirt woven with two-ply combed cotton. Features a perfect collar roll, mother-of-pearl buttons, and a chest patch pocket.",
    details: [
      "Traditional basketweave Oxford cotton fabric",
      "Button-down collar with subtle back collar button",
      "Box pleat with hanger loop on reverse",
      "Single button rounded cuffs",
    ],
    material: "100% Two-Ply Combed Cotton",
    fit: "Modern regular fit",
    care: "Machine wash warm, tumble dry low, warm iron.",
    sizes: ["S", "M", "L", "XL", "XXL"],
    colors: [
      { name: "Sky Blue", hex: "#bae6fd" },
      { name: "Crisp White", hex: "#ffffff" },
      { name: "Soft Pink", hex: "#fbcfe8" },
    ],
    isFeatured: false,
    inStock: true,
    stockCount: 40,
    sku: "FD-SH-09",
    tryOnEnabled: true,
    tryOnCategory: "clothing",
    tryOnCompatibleAvatars: ["male", "female"],
    tryOnOverlay: "/trial-room/overlays/shirt-white.svg",
    tryOnPosition: { x: 50, y: 50 },
    tryOnScale: 1.0,
    tryOnZIndex: 20,
  },
  {
    id: "prod-casual-chinos",
    name: "Everyday Stretch Cotton Chinos",
    categoryId: "cat-trousers",
    category: "Trousers",
    categoryPath: "Trousers",
    price: 1850,
    badge: "New",
    rating: 4.7,
    reviewCount: 48,
    images: [
      "https://images.unsplash.com/photo-1473966968600-fa801b869a1a?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1624378439575-d8705ad7ae80?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Versatile cotton twill chinos tailored for everyday life in Dhaka. Stretchy enough for active commuting and polished enough for weekend coffee dates.",
    details: [
      "Midweight cotton twill with 3% spandex stretch",
      "YKK zip fly with horn button closure",
      "Coin pocket hidden in right pocket",
      "Garment-dyed for rich vintage color depth",
    ],
    material: "97% Cotton, 3% Spandex",
    fit: "Slim tapered leg",
    care: "Wash inside out in cold water. Tumble dry low.",
    sizes: ["30", "32", "34", "36"],
    colors: [
      { name: "Khaki Tan", hex: "#d4b996" },
      { name: "Deep Navy", hex: "#1e293b" },
      { name: "Olive Green", hex: "#4b5320" },
    ],
    isFeatured: false,
    inStock: true,
    stockCount: 28,
    sku: "FD-TR-10",
    tryOnEnabled: true,
    tryOnCategory: "bottoms",
    tryOnCompatibleAvatars: ["male", "female"],
    tryOnScale: 1.0,
    tryOnZIndex: 20,
  },
  // 2D Trial Room Outfits & Accessories (Ready-to-try items)
  {
    id: "prod-tryon-child-tee",
    name: "Junior Explorer 220 GSM Cotton Graphic Tee",
    categoryId: "cat-uncategorized",
    category: "Essentials",
    categoryPath: "Kids > Essentials",
    price: 950,
    originalPrice: 1200,
    badge: "Trending",
    rating: 4.9,
    reviewCount: 32,
    images: [
      "https://images.unsplash.com/photo-1519238263530-99bdd11df2ea?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1503919545889-aef636e10ad4?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Soft, hypoallergenic 100% combed cotton jersey tee designed for active play and all-day comfort. Features durable double-stitched hems and vibrant, non-toxic eco prints.",
    details: [
      "220 GSM 100% organic cotton jersey",
      "Ribbed crew neck that retains shape after washing",
      "Tagless itch-free back neck label",
      "Pre-shrunk fabric to prevent shrinking",
    ],
    material: "100% Combed Cotton",
    fit: "Regular Kids Fit",
    care: "Machine wash cold, tumble dry low.",
    sizes: ["4-5Y", "6-7Y", "8-9Y", "10-12Y"],
    colors: [
      { name: "Sunset Orange", hex: "#ea580c" },
      { name: "Heather Grey", hex: "#9ca3af" },
    ],
    isFeatured: true,
    inStock: true,
    stockCount: 30,
    sku: "FD-KD-TEE-01",
    tryOnEnabled: true,
    tryOnCategory: "clothing",
    tryOnCompatibleAvatars: ["child"],
    tryOnOverlay: "/trial-room/overlays/tee-child.svg",
    tryOnPosition: { x: 50, y: 50 },
    tryOnScale: 1.0,
    tryOnZIndex: 20,
  },
  {
    id: "prod-tryon-sneakers-white",
    name: "Classic Court Minimalist Leather Sneakers",
    categoryId: "cat-uncategorized",
    category: "Shoes",
    categoryPath: "Footwear > Sneakers",
    price: 3450,
    originalPrice: 3950,
    badge: "Best Seller",
    rating: 4.9,
    reviewCount: 86,
    images: [
      "https://images.unsplash.com/photo-1549298916-b41d501d3772?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1525966222134-fcfa99b8ae77?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Handcrafted low-top sneakers in supple white full-grain leather with a durable vulcanized rubber cupsole. Features memory-foam cushioned insoles for comfortable all-day walking.",
    details: [
      "Supple full-grain calf leather upper",
      "Anti-slip natural rubber cupsole",
      "Removable memory foam insole with arch support",
      "Reinforced waxed cotton flat laces",
    ],
    material: "Full-Grain Leather, Natural Rubber",
    fit: "True to size",
    care: "Wipe with damp cloth and apply neutral leather conditioner.",
    sizes: ["40", "41", "42", "43", "44", "45"],
    colors: [
      { name: "Optic White", hex: "#f8fafc" },
      { name: "Monochrome Black", hex: "#0f172a" },
    ],
    isFeatured: true,
    inStock: true,
    stockCount: 45,
    sku: "FD-SH-SNK-01",
    tryOnEnabled: true,
    tryOnCategory: "shoes",
    tryOnCompatibleAvatars: ["male", "female"],
    tryOnOverlay: "/trial-room/overlays/sneakers-white.svg",
    tryOnPosition: { x: 50, y: 50 },
    tryOnScale: 1.0,
    tryOnZIndex: 30,
  },
  {
    id: "prod-tryon-shoes-oxford",
    name: "Hand-Burnished Heritage Leather Oxfords",
    categoryId: "cat-uncategorized",
    category: "Shoes",
    categoryPath: "Footwear > Formal",
    price: 4650,
    originalPrice: 5200,
    badge: "Trending",
    rating: 4.8,
    reviewCount: 42,
    images: [
      "https://images.unsplash.com/photo-1614252235316-8c857d38b5f4?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1533867617858-e7b97e060509?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Timeless cap-toe Oxford dress shoes crafted from hand-burnished brown leather. Goodyear-welted construction with stacked leather heel, perfect for formal occasions, weddings, and executive meetings.",
    details: [
      "Full-grain crust leather with artisanal burnished finish",
      "Goodyear-welted resoleable construction",
      "Full leather interior lining and sockliner",
      "Chiseled almond toe silhouette",
    ],
    material: "100% Genuine Leather",
    fit: "Classic D-width formal fit",
    care: "Polish with matching cream polish and buff with horsehair brush.",
    sizes: ["40", "41", "42", "43", "44"],
    colors: [
      { name: "Heritage Brown", hex: "#451a03" },
      { name: "Ebony Black", hex: "#171717" },
    ],
    isFeatured: true,
    inStock: true,
    stockCount: 22,
    sku: "FD-SH-OXF-02",
    tryOnEnabled: true,
    tryOnCategory: "shoes",
    tryOnCompatibleAvatars: ["male", "female"],
    tryOnOverlay: "/trial-room/overlays/shoes-leather.svg",
    tryOnPosition: { x: 50, y: 50 },
    tryOnScale: 1.0,
    tryOnZIndex: 30,
  },
  {
    id: "prod-tryon-child-shoes",
    name: "Junior Flexgrip Canvas Low-Top Sneakers",
    categoryId: "cat-uncategorized",
    category: "Shoes",
    categoryPath: "Kids > Footwear",
    price: 1650,
    originalPrice: 1950,
    badge: "New",
    rating: 4.8,
    reviewCount: 27,
    images: [
      "https://images.unsplash.com/photo-1514989940723-e8e51635b782?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Durable, breathable canvas low-tops featuring dual elastic gore slip-on convenience and a high-traction rubber toe guard.",
    details: [
      "Heavyweight washable cotton canvas",
      "Reinforced protective rubber toe bumper",
      "Non-marking rubber tread outsole",
    ],
    material: "Cotton Canvas, Rubber",
    fit: "Comfort Kids Fit",
    care: "Spot clean with gentle soap and water.",
    sizes: ["28", "29", "30", "31", "32", "33"],
    colors: [
      { name: "Ocean Cerulean", hex: "#0284c7" },
      { name: "Crimson Red", hex: "#e11d48" },
    ],
    isFeatured: false,
    inStock: true,
    stockCount: 35,
    sku: "FD-KD-SH-03",
    tryOnEnabled: true,
    tryOnCategory: "shoes",
    tryOnCompatibleAvatars: ["child"],
    tryOnOverlay: "/trial-room/overlays/shoes-child.svg",
    tryOnPosition: { x: 50, y: 50 },
    tryOnScale: 1.0,
    tryOnZIndex: 30,
  },
  {
    id: "prod-tryon-aviator-glasses",
    name: "Gold-Trim Polarized Aviator Sunglasses",
    categoryId: "cat-uncategorized",
    category: "Glasses",
    categoryPath: "Accessories > Eyewear",
    price: 1850,
    originalPrice: 2200,
    badge: "Best Seller",
    rating: 4.9,
    reviewCount: 74,
    images: [
      "https://images.unsplash.com/photo-1511499767150-a48a237f0083?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1572635196237-14b3f281503f?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Iconic teardrop aviator frame crafted from ultra-lightweight electroplated stainless steel with TAC polarized lenses offering 100% UV400 protection.",
    details: [
      "TAC polarized shatter-resistant scratch-proof lenses",
      "UV400 Category 3 sun glare reduction",
      "Adjustable medical-grade silicone nose pads",
      "Includes microfiber pouch and protective hard case",
    ],
    material: "Stainless Steel, TAC Polarized",
    fit: "Universal Medium Fit",
    care: "Clean with included microfiber cloth. Keep in protective case.",
    sizes: ["One Size"],
    colors: [
      { name: "Gold / Smoke Grey", hex: "#d97706" },
      { name: "Matte Black", hex: "#111827" },
    ],
    isFeatured: true,
    inStock: true,
    stockCount: 50,
    sku: "FD-EYE-AV-01",
    tryOnEnabled: true,
    tryOnCategory: "glasses",
    tryOnCompatibleAvatars: ["male", "female"],
    tryOnOverlay: "/trial-room/overlays/glasses-aviator.svg",
    tryOnPosition: { x: 50, y: 50 },
    tryOnScale: 1.0,
    tryOnZIndex: 50,
  },
  {
    id: "prod-tryon-round-glasses",
    name: "Handcrafted Acetate Round Spectacles",
    categoryId: "cat-uncategorized",
    category: "Glasses",
    categoryPath: "Accessories > Eyewear",
    price: 1450,
    badge: "Trending",
    rating: 4.8,
    reviewCount: 51,
    images: [
      "https://images.unsplash.com/photo-1591076482161-42ce6da69f67?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Modern retro round spectacles crafted with premium Italian cellulose acetate and blue-light filtering clear lenses for screen comfort.",
    details: [
      "Custom cellulose acetate with 5-barrel hinges",
      "Blue light filtering zero-power clear lenses",
      "Ergonomic keyhole bridge for all-day comfort",
    ],
    material: "Cellulose Acetate",
    fit: "Universal Fit",
    care: "Wipe with lens cleaner cloth.",
    sizes: ["One Size"],
    colors: [
      { name: "Classic Tortoise", hex: "#1c1917" },
      { name: "Crystal Amber", hex: "#b45309" },
    ],
    isFeatured: false,
    inStock: true,
    stockCount: 40,
    sku: "FD-EYE-RND-02",
    tryOnEnabled: true,
    tryOnCategory: "glasses",
    tryOnCompatibleAvatars: ["male", "female", "child"],
    tryOnOverlay: "/trial-room/overlays/glasses-round.svg",
    tryOnPosition: { x: 50, y: 50 },
    tryOnScale: 1.0,
    tryOnZIndex: 50,
  },
  {
    id: "prod-tryon-baseball-cap",
    name: "Atelier Embroidered Washed Twill Cap",
    categoryId: "cat-uncategorized",
    category: "Caps",
    categoryPath: "Accessories > Headwear",
    price: 850,
    originalPrice: 1100,
    badge: "Trending",
    rating: 4.9,
    reviewCount: 63,
    images: [
      "https://images.unsplash.com/photo-1588850561407-ed78c282e89b?auto=format&fit=crop&w=800&q=80",
      "https://images.unsplash.com/photo-1575428652377-a2d80e2277fc?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "6-panel unstructured dad cap made from 100% garment-washed cotton twill with an embroidered SilkenDrift atelier crest and brass strap clasp.",
    details: [
      "100% heavy garment-washed cotton twill",
      "Pre-curved brim with interior moisture sweatband",
      "Embossed antique brass slider buckle closure",
      "Ventilation eyelets for cooling airflow",
    ],
    material: "100% Washed Cotton Twill",
    fit: "Adjustable 54-62cm",
    care: "Hand wash cold, reshape and air dry.",
    sizes: ["Adjustable"],
    colors: [
      { name: "Washed Navy", hex: "#1e293b" },
      { name: "Heritage Rust", hex: "#ea580c" },
    ],
    isFeatured: true,
    inStock: true,
    stockCount: 60,
    sku: "FD-CAP-TW-01",
    tryOnEnabled: true,
    tryOnCategory: "cap",
    tryOnCompatibleAvatars: ["male", "female", "child"],
    tryOnOverlay: "/trial-room/overlays/cap-baseball.svg",
    tryOnPosition: { x: 50, y: 50 },
    tryOnScale: 1.0,
    tryOnZIndex: 40,
  },
  {
    id: "prod-tryon-wool-beanie",
    name: "Merino Wool Ribbed Winter Beanie",
    categoryId: "cat-uncategorized",
    category: "Caps",
    categoryPath: "Accessories > Headwear",
    price: 950,
    badge: "New",
    rating: 4.8,
    reviewCount: 39,
    images: [
      "https://images.unsplash.com/photo-1576871337632-b9aef4c17ab9?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Chunky ribbed watch cap knitted from 100% extrafine merino wool. Delivers soft, non-itchy warmth with an adjustable fold-over cuff.",
    details: [
      "100% extrafine non-mulesed merino wool",
      "7-gauge ribbed knit with optimal stretch recovery",
      "Fold-up cuff with woven logo label",
    ],
    material: "100% Extrafine Merino Wool",
    fit: "Snug Stretch Fit",
    care: "Hand wash with wool detergent, dry flat.",
    sizes: ["One Size"],
    colors: [
      { name: "Terracotta Orange", hex: "#ea580c" },
      { name: "Charcoal Heather", hex: "#374151" },
    ],
    isFeatured: false,
    inStock: true,
    stockCount: 45,
    sku: "FD-CAP-BN-02",
    tryOnEnabled: true,
    tryOnCategory: "cap",
    tryOnCompatibleAvatars: ["male", "female", "child"],
    tryOnOverlay: "/trial-room/overlays/cap-beanie.svg",
    tryOnPosition: { x: 50, y: 50 },
    tryOnScale: 1.0,
    tryOnZIndex: 40,
  },
];

const PRODUCTS_CACHE_KEY = "fedoll_products_v1";
const HOME_PRODUCTS_CACHE_KEY = "fedoll_home_products";
const WISHLIST_CACHE_KEY = "fedoll_wishlist";

/**
 * Purges deleted or non-existent product IDs from all browser caches and in-memory seed data.
 */
export const removeProductsFromLocalCaches = (ids: string[]) => {
  const cleanIds = ids.map((id) => String(id).trim()).filter(Boolean);
  if (cleanIds.length === 0) return;
  const idSet = new Set(cleanIds);

  if (typeof window !== "undefined") {
    try {
      const updatedCatalog = getLocalProducts().filter(
        (p) => !idSet.has(String(p.id).trim())
      );
      localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(updatedCatalog));
    } catch {}

    try {
      const rawHome = localStorage.getItem(HOME_PRODUCTS_CACHE_KEY);
      if (rawHome) {
        const parsedHome = JSON.parse(rawHome);
        if (Array.isArray(parsedHome)) {
          const filteredHome = parsedHome.filter(
            (p: ProductItem) => !idSet.has(String(p?.id || "").trim())
          );
          localStorage.setItem(HOME_PRODUCTS_CACHE_KEY, JSON.stringify(filteredHome));
        }
      }
    } catch {}

    try {
      const rawWishlist = localStorage.getItem(WISHLIST_CACHE_KEY);
      if (rawWishlist) {
        const parsedWishlist = JSON.parse(rawWishlist);
        if (Array.isArray(parsedWishlist)) {
          const filteredWishlist = parsedWishlist.filter(
            (wId: unknown) => !idSet.has(String(wId).trim())
          );
          localStorage.setItem(WISHLIST_CACHE_KEY, JSON.stringify(filteredWishlist));
        }
      }
    } catch {}
  }

  try {
    for (let i = initialProductsData.length - 1; i >= 0; i--) {
      if (idSet.has(String(initialProductsData[i].id).trim())) {
        initialProductsData.splice(i, 1);
      }
    }
  } catch {}
};

export const getLocalProducts = (): ProductItem[] => {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(PRODUCTS_CACHE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const saveLocalProduct = (product: ProductItem) => {
  if (typeof window === "undefined") return;
  try {
    const current = getLocalProducts();
    const idx = current.findIndex((p) => p.id === product.id);
    let updated: ProductItem[];
    if (idx >= 0) {
      updated = [...current];
      updated[idx] = product;
    } else {
      updated = [product, ...current];
    }
    localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(updated));
  } catch (err) {
    console.warn("Could not cache product to local storage:", err);
  }
};

export const saveAllLocalProducts = (products: ProductItem[]) => {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(products));
    localStorage.setItem(HOME_PRODUCTS_CACHE_KEY, JSON.stringify(products));

    // Also prune stale product IDs from local wishlist when authoritative product list is empty or updated
    const validIdSet = new Set(products.map((p) => String(p.id).trim()));
    const rawWishlist = localStorage.getItem(WISHLIST_CACHE_KEY);
    if (rawWishlist) {
      const parsedWishlist = JSON.parse(rawWishlist);
      if (Array.isArray(parsedWishlist)) {
        const pruned = parsedWishlist.filter((wId: unknown) =>
          validIdSet.has(String(wId).trim())
        );
        if (pruned.length !== parsedWishlist.length) {
          localStorage.setItem(WISHLIST_CACHE_KEY, JSON.stringify(pruned));
        }
      }
    }
  } catch (err) {
    console.warn("Could not cache products to local storage:", err);
  }
};

const CATEGORIES_CACHE_KEY = "fedoll_categories_v1";

export const getLocalCategories = (): ProductCategoryItem[] => {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(CATEGORIES_CACHE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const saveAllLocalCategories = (cats: ProductCategoryItem[]) => {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CATEGORIES_CACHE_KEY, JSON.stringify(cats));
  } catch (err) {
    console.warn("Could not cache categories to local storage:", err);
  }
};

/**
 * Ensure every catalog garment has a concrete variant matrix for variant-level stock management
 */
export const ensureProductHasVariants = (p: ProductItem): ProductItem => {
  if (!p) return p;

  if (p.variants && p.variants.length > 0) {
    const totalFromVars = p.variants.reduce((sum, v) => sum + (Number(v?.stockCount) || 0), 0);
    return {
      ...p,
      stockCount: totalFromVars,
      inStock: totalFromVars > 0,
    };
  }

  const colors = p.colors && p.colors.length > 0 ? p.colors : [{ name: "Default", hex: "#111827" }];
  const sizes = p.sizes && p.sizes.length > 0 ? p.sizes : ["Standard"];
  const totalVariants = Math.max(1, colors.length * sizes.length);
  const totalStock = Number(p.stockCount) || 24;
  const baseStock = Math.max(1, Math.floor(totalStock / totalVariants));
  const remainder = totalStock % totalVariants;

  const variants: ProductVariant[] = [];
  let variantIdx = 0;
  const prodIdStr = String(p.id || "prod");
  const skuPrefix = p.sku || `FD-${prodIdStr.slice(-4).toUpperCase()}`;

  colors.forEach((c: any) => {
    const colorName = typeof c === "string" ? c : c?.name || "Default";
    const colorHex = typeof c === "object" && c?.hex ? c.hex : "#111827";
    const colorImages = typeof c === "object" && Array.isArray(c?.images) && c.images.length > 0 ? c.images : p.images || [];

    sizes.forEach((s: any) => {
      const sizeStr = String(s || "Standard");
      const slugColor = colorName.toLowerCase().replace(/[^a-z0-9]/g, "-");
      const slugSize = sizeStr.toLowerCase().replace(/[^a-z0-9]/g, "-");
      const stock = baseStock + (variantIdx === 0 ? remainder : 0);
      variants.push({
        id: `var-${prodIdStr}-${slugColor}-${slugSize}`,
        color: colorName,
        colorHex,
        size: sizeStr,
        sku: `${skuPrefix}-${slugColor.slice(0, 3).toUpperCase()}-${slugSize.toUpperCase()}`,
        price: p.price,
        stockCount: stock,
        inStock: stock > 0,
        images: colorImages,
      });
      variantIdx++;
    });
  });

  const resolvedStock = variants.reduce((sum, v) => sum + (Number(v.stockCount) || 0), 0);

  return {
    ...p,
    variants,
    stockCount: resolvedStock,
    inStock: resolvedStock > 0,
  };
};

/**
 * Fetch all products from Cloud Firestore or Local Cache with filtering and sorting
 */
export const fetchProductsFromFirestore = async (params?: {
  category?: string;
  searchQuery?: string;
  sortBy?: string;
}): Promise<ProductItem[]> => {
  let items: ProductItem[] = [];
  let fetchedFromFirestore = false;

  try {
    const productsRef = collection(db, "products");
    const snap = await getDocs(productsRef);
    fetchedFromFirestore = true;

    if (!snap.empty) {
      items = snap.docs.map((docSnap) => ({
        id: docSnap.id,
        ...(docSnap.data() as DocumentData),
      })) as ProductItem[];
    }
  } catch (error) {
    console.warn("Firestore products fetch failed:", error);
  }

  // Check local cache
  if (fetchedFromFirestore) {
    // Direct Firestore query succeeded. Its content is the source of truth!
    items = items.map(ensureProductHasVariants);
    saveAllLocalProducts(items);
  } else {
    // Only fall back to local storage if Firestore network call failed (offline)
    const localItems = getLocalProducts();
    if (localItems.length > 0) {
      items = localItems.map(ensureProductHasVariants);
    }
  }

  // Apply category filter if specified
  if (params?.category && params.category !== "All") {
    const catTarget = params.category.trim().toLowerCase();
    items = items.filter(
      (p) =>
        (p.categoryId && p.categoryId.toLowerCase() === catTarget) ||
        (p.category && p.category.toLowerCase() === catTarget)
    );
  }

  // Apply search query filter if specified
  if (params?.searchQuery && params.searchQuery.trim()) {
    const q = params.searchQuery.trim().toLowerCase();
    items = items.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description?.toLowerCase().includes(q) ||
        p.category?.toLowerCase().includes(q) ||
        p.sku?.toLowerCase().includes(q)
    );
  }

  // Apply sorting
  if (params?.sortBy) {
    switch (params.sortBy) {
      case "price-asc":
        items.sort((a, b) => a.price - b.price);
        break;
      case "price-desc":
        items.sort((a, b) => b.price - a.price);
        break;
      case "rating":
        items.sort((a, b) => (b.rating || 5) - (a.rating || 5));
        break;
      case "newest":
        items.sort((a, b) => (b.isNewArrival ? 1 : 0) - (a.isNewArrival ? 1 : 0));
        break;
      case "featured":
      default:
        items.sort((a, b) => (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0));
        break;
    }
  }

  return items;
};

/**
 * Fetch a single product by ID from Cloud Firestore or Local Storage
 */
export const fetchProductByIdFromFirestore = async (
  id: string
): Promise<ProductItem | null> => {
  if (!id) return null;
  const idStr = String(id).trim();
  let firestoreResponded = false;

  // Primary: Live Firestore Read
  try {
    const docRef = doc(db, "products", idStr);
    const snap = await getDoc(docRef);
    firestoreResponded = true;

    if (snap.exists()) {
      const p = ensureProductHasVariants({
        id: snap.id,
        ...(snap.data() as DocumentData),
      } as ProductItem);
      saveLocalProduct(p);
      return p;
    }

    // Firestore confirmed the product does not exist (deleted or invalid ID).
    // Purge stale references instead of falling back to local cache or static seed data.
    removeProductsFromLocalCaches([idStr]);
    return null;
  } catch (err) {
    console.warn(`Could not fetch product ${id} from Firestore:`, err);
  }

  // Offline Fallback ONLY (when Firestore request itself failed)
  if (!firestoreResponded) {
    const local = getLocalProducts().find(
      (p) =>
        String(p.id).trim() === idStr ||
        p.name.trim().toLowerCase() === idStr.toLowerCase()
    );
    if (local) {
      return ensureProductHasVariants(local);
    }
  }

  return null;
};

/**
 * Fetch all product categories from Firestore
 */
export const fetchCategoriesFromFirestore = async (): Promise<ProductCategoryItem[]> => {
  try {
    const snap = await getDocs(collection(db, "product_categories"));
    if (!snap.empty) {
      const list = snap.docs.map((d) => {
        const data = d.data() as DocumentData;
        return {
          id: d.id,
          ...data,
          image: normalizeGoogleDriveImageUrl(data.image || ""),
        } as ProductCategoryItem;
      });

      saveAllLocalCategories(list);
      return list;
    }

    // If Firestore collection is empty, all categories were deleted - keep it empty
    saveAllLocalCategories([]);
    return [];
  } catch (error) {
    console.warn("Failed to fetch categories from Firestore:", error);
    const local = getLocalCategories();
    return local || [];
  }
};

/**
 * Real-time listener for product categories from Cloud Firestore.
 * Automatically notifies subscribers whenever categories are added, updated, or removed in Firestore.
 */
export const subscribeToCategoriesFromFirestore = (
  callback: (categories: ProductCategoryItem[]) => void,
  onError?: (error: Error) => void
): (() => void) => {
  if (typeof window === "undefined") {
    return () => {};
  }

  try {
    const colRef = collection(db, "product_categories");
    const unsubscribe = onSnapshot(
      colRef,
      (snap) => {
        if (!snap.empty) {
          const list = snap.docs.map((d) => {
            const data = d.data() as DocumentData;
            return {
              id: d.id,
              ...data,
              image: normalizeGoogleDriveImageUrl(data.image || ""),
            } as ProductCategoryItem;
          });

          saveAllLocalCategories(list);
          callback(list);
        } else {
          // If Firestore collection is empty, categories are deleted - notify subscribers with empty array
          saveAllLocalCategories([]);
          callback([]);
        }
      },
      (error) => {
        console.warn("Realtime category subscription error:", error);
        if (onError) onError(error);
      }
    );
    return unsubscribe;
  } catch (err) {
    console.warn("Could not set up realtime category subscription:", err);
    return () => {};
  }
};

/**
 * Real-time listener for products from Cloud Firestore.
 * Automatically notifies subscribers whenever products are added, updated, or deleted.
 */
export const subscribeToProductsFromFirestore = (
  callback: (products: ProductItem[]) => void,
  onError?: (error: Error) => void
): (() => void) => {
  if (typeof window === "undefined") {
    return () => {};
  }

  try {
    const colRef = collection(db, "products");
    const unsubscribe = onSnapshot(
      colRef,
      (snap) => {
        if (!snap.empty) {
          const list = snap.docs.map((d) => {
            const data = d.data() as DocumentData;
            return ensureProductHasVariants({
              id: d.id,
              ...data,
            } as ProductItem);
          });
          saveAllLocalProducts(list);
          callback(list);
        } else {
          saveAllLocalProducts([]);
          callback([]);
        }
      },
      (error) => {
        console.warn("Realtime products subscription error:", error);
        if (onError) onError(error);
      }
    );
    return unsubscribe;
  } catch (err) {
    console.warn("Could not set up realtime products subscription:", err);
    return () => {};
  }
};

/**
 * Seed all products and categories into Firebase Firestore
 */
export const seedProductsToFirestore = async (force: boolean = false) => {
  try {
    for (const product of initialProductsData) {
      await setDoc(
        doc(db, "products", product.id),
        sanitizeForFirestore({
          ...product,
          updatedAt: serverTimestamp(),
        }),
        { merge: !force }
      );
    }

    for (const cat of initialProductCategories) {
      await setDoc(
        doc(db, "product_categories", cat.id),
        sanitizeForFirestore({
          ...cat,
          updatedAt: serverTimestamp(),
        }),
        { merge: !force }
      );
    }

    return {
      success: true,
      message: "Products and categories successfully synchronized with Firebase Firestore!",
    };
  } catch (error) {
    console.warn("Error seeding products to Firestore:", error);
    return {
      success: false,
      message: "Could not seed all datasets to Firestore.",
    };
  }
};

/**
 * Admin: Create or update a product
 */
export const saveProductToFirestore = async (
  product: ProductItem
): Promise<ProductItem> => {
  const prepared = ensureProductHasVariants(product);

  const docRef = doc(db, "products", prepared.id);
  await setDoc(
    docRef,
    sanitizeForFirestore({
      ...prepared,
      updatedAt: serverTimestamp(),
    }),
    { merge: true }
  );

  // Update local storage cache
  try {
    saveLocalProduct(prepared);
  } catch (err) {
    console.warn("Could not save product to local cache:", err);
  }

  // Update in-memory dataset
  try {
    const index = initialProductsData.findIndex((p) => p.id === prepared.id);
    if (index >= 0) {
      initialProductsData[index] = prepared;
    } else {
      initialProductsData.unshift(prepared);
    }
  } catch (err) {
    console.warn("Could not mutate in-memory initialProductsData:", err);
  }

  return prepared;
};

/**
 * Admin: Delete a product
 */
export const deleteProductFromFirestore = async (id: string): Promise<boolean> => {
  await deleteDoc(doc(db, "products", id));

  removeProductsFromLocalCaches([id]);
  await removeProductIdsFromAllWishlists([id]);

  return true;
};

/**
 * Admin: Batch delete multiple products
 */
export const deleteMultipleProductsFromFirestore = async (
  ids: string[]
): Promise<boolean> => {
  if (!ids || ids.length === 0) return true;

  // Firestore batches are limited to 500 operations
  const chunkSize = 400;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    chunk.forEach((id) => {
      batch.delete(doc(db, "products", id));
    });
    await batch.commit();
  }

  removeProductsFromLocalCaches(ids);
  await removeProductIdsFromAllWishlists(ids);

  return true;
};

/**
 * Admin: Create or update a product category
 */
export const saveCategoryToFirestore = async (
  category: ProductCategoryItem
): Promise<ProductCategoryItem> => {
  const normalizedCategory: ProductCategoryItem = {
    ...category,
    image: normalizeGoogleDriveImageUrl(category.image),
  };
  const docRef = doc(db, "product_categories", normalizedCategory.id);
  await setDoc(
    docRef,
    sanitizeForFirestore({
      ...normalizedCategory,
      updatedAt: serverTimestamp(),
    }),
    { merge: true }
  );

  try {
    const index = initialProductCategories.findIndex((c) => c.id === normalizedCategory.id);
    if (index >= 0) {
      initialProductCategories[index] = normalizedCategory;
    } else {
      initialProductCategories.push(normalizedCategory);
    }
  } catch (err) {
    console.warn("Could not mutate in-memory initialProductCategories:", err);
  }

  try {
    const local = getLocalCategories();
    const idx = local.findIndex((c) => c.id === normalizedCategory.id);
    let updatedCats: ProductCategoryItem[];
    if (idx >= 0) {
      updatedCats = [...local];
      updatedCats[idx] = normalizedCategory;
    } else {
      updatedCats = [...local, normalizedCategory];
    }
    saveAllLocalCategories(updatedCats);
  } catch {}

  return normalizedCategory;
};

/**
 * Admin: Delete a product category.
 * If any products were assigned to this category, automatically reassign them
 * to the default fallback "Uncategorized" category across Cloud Firestore,
 * in-memory cache, and local storage.
 */
export const deleteCategoryFromFirestore = async (
  id: string,
  categoryName?: string
): Promise<{ success: boolean; reassignedCount: number }> => {
  // Prevent deleting the default fallback category
  if (
    id === DEFAULT_CATEGORY_ID ||
    (categoryName && categoryName.trim().toLowerCase() === DEFAULT_CATEGORY_NAME.toLowerCase())
  ) {
    throw new Error(
      `The default "${DEFAULT_CATEGORY_NAME}" category is required as a fallback and cannot be deleted.`
    );
  }

  const catToDelete = initialProductCategories.find((c) => c.id === id);
  const targetName = (categoryName || catToDelete?.name || "").trim();

  let reassignedCount = 0;

  // 1. Ensure the default category exists in Firestore
  try {
    const defaultDocRef = doc(db, "product_categories", DEFAULT_CATEGORY_ID);
    await setDoc(
      defaultDocRef,
      sanitizeForFirestore({
        ...DEFAULT_CATEGORY_ITEM,
        updatedAt: serverTimestamp(),
      }),
      { merge: true }
    );
  } catch (err) {
    console.warn("Could not ensure default category in Firestore:", err);
  }

  // 2. Query and reassign products assigned to this category ID
  try {
    const q = query(collection(db, "products"), where("categoryId", "==", id));
    const snap = await getDocs(q);

    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.docs.forEach((d) => {
        batch.update(d.ref, {
          category: DEFAULT_CATEGORY_NAME,
          categoryId: DEFAULT_CATEGORY_ID,
          categoryPath: DEFAULT_CATEGORY_NAME,
          updatedAt: serverTimestamp(),
        });
        reassignedCount++;
      });
      await batch.commit();
    }
  } catch (err) {
    console.warn("Product reassignment by categoryId failed:", err);
  }

  // Also check legacy products that lack categoryId and match targetName
  if (targetName) {
    try {
      const allSnap = await getDocs(collection(db, "products"));
      const batch = writeBatch(db);
      let batchCount = 0;
      for (const docSnap of allSnap.docs) {
        const data = docSnap.data();
        if (
          !data.categoryId &&
          data.category &&
          String(data.category).toLowerCase() === targetName.toLowerCase()
        ) {
          batch.update(docSnap.ref, {
            category: DEFAULT_CATEGORY_NAME,
            categoryId: DEFAULT_CATEGORY_ID,
            categoryPath: DEFAULT_CATEGORY_NAME,
            updatedAt: serverTimestamp(),
          });
          batchCount++;
          reassignedCount++;
        }
      }
      if (batchCount > 0) {
        await batch.commit();
      }
    } catch (innerErr) {
      console.warn("Fallback product reassignment failed:", innerErr);
    }

    // 3. Update in-memory initialProductsData
    try {
      initialProductsData.forEach((p) => {
        if (
          p.categoryId === id ||
          (!p.categoryId && p.category && p.category.toLowerCase() === targetName.toLowerCase())
        ) {
          p.category = DEFAULT_CATEGORY_NAME;
          p.categoryId = DEFAULT_CATEGORY_ID;
          p.categoryPath = DEFAULT_CATEGORY_NAME;
        }
      });
    } catch (e) {
      // In-memory array may be frozen in production Redux state
    }

    // 4. Update local storage cached products
    try {
      const localProducts = getLocalProducts().map((p) => {
        if (
          p.categoryId === id ||
          (!p.categoryId && p.category && p.category.toLowerCase() === targetName.toLowerCase())
        ) {
          return {
            ...p,
            category: DEFAULT_CATEGORY_NAME,
            categoryId: DEFAULT_CATEGORY_ID,
            categoryPath: DEFAULT_CATEGORY_NAME,
          };
        }
        return p;
      });
      saveAllLocalProducts(localProducts);
    } catch (e) {
      // Storage error ignored
    }
  }

  // 5. Delete category document from Firestore
  await deleteDoc(doc(db, "product_categories", id));

  // 5b. Reassign any children of this category to its parent (or root null)
  try {
    const childrenSnap = await getDocs(
      query(collection(db, "product_categories"), where("parentId", "==", id))
    );
    if (!childrenSnap.empty) {
      const batch = writeBatch(db);
      const newParentId = catToDelete?.parentId || null;
      childrenSnap.docs.forEach((childDoc) => {
        batch.update(childDoc.ref, {
          parentId: newParentId,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }
  } catch (childErr) {
    console.warn("Could not reassign children of deleted category:", childErr);
  }

  // 6. Update in-memory initialProductCategories
  try {
    const index = initialProductCategories.findIndex((c) => c.id === id);
    if (index >= 0) {
      initialProductCategories.splice(index, 1);
    }
    // Update in-memory children parentId
    const newParentId = catToDelete?.parentId || null;
    initialProductCategories.forEach((c) => {
      if (c.parentId === id) {
        c.parentId = newParentId;
      }
    });
  } catch (err) {
    console.warn("Could not mutate in-memory initialProductCategories on delete:", err);
  }

  try {
    const updatedCats = getLocalCategories().filter((c) => c.id !== id);
    saveAllLocalCategories(updatedCats);
  } catch (err) {
    console.warn("Could not mutate local categories on delete:", err);
  }

  return { success: true, reassignedCount };
};

/**
 * Find a category by ID, slug, or name (checks ID first, then slug, then name)
 */
export const findCategory = (
  identifier: string | null | undefined,
  categories: ProductCategoryItem[]
): ProductCategoryItem | undefined => {
  if (!identifier) return undefined;
  const clean = identifier.trim().toLowerCase();

  // 1. Exact match on ID (highest priority)
  const byId = categories.find((c) => c.id.toLowerCase() === clean);
  if (byId) return byId;

  // 2. Exact match on slug
  const bySlug = categories.find((c) => c.slug?.trim().toLowerCase() === clean);
  if (bySlug) return bySlug;

  // 3. Match on name
  return categories.find((c) => c.name.trim().toLowerCase() === clean);
};

/**
 * Find a category strictly by its unique ID
 */
export const findCategoryById = (
  id: string | null | undefined,
  categories: ProductCategoryItem[]
): ProductCategoryItem | undefined => {
  if (!id) return undefined;
  const clean = id.trim().toLowerCase();
  return categories.find((c) => c.id.toLowerCase() === clean);
};

/**
 * Accurately check whether a product belongs to a category or any of its descendant subcategories.
 * Prioritizes unique categoryId, avoiding collisions between subcategories sharing the same name (e.g. Summer > Men's vs Denim > Men's).
 */
export const isProductInCategory = (
  product: ProductItem | null | undefined,
  targetCategoryOrId: ProductCategoryItem | string | null | undefined,
  allCategories: ProductCategoryItem[]
): boolean => {
  if (!product) return false;
  if (!targetCategoryOrId || targetCategoryOrId === "All" || targetCategoryOrId === "all") {
    return true;
  }

  const target =
    typeof targetCategoryOrId === "string"
      ? findCategory(targetCategoryOrId, allCategories)
      : targetCategoryOrId;

  if (!target) {
    const rawTarget =
      typeof targetCategoryOrId === "string"
        ? targetCategoryOrId.trim().toLowerCase()
        : "";
    return (
      (product.categoryId || "").toLowerCase() === rawTarget ||
      (product.category || "").trim().toLowerCase() === rawTarget
    );
  }

  // Get all descendant IDs of this category (including target itself)
  const descendants = getCategoryDescendants(target.id, allCategories);
  const descendantIds = new Set(descendants.map((c) => c.id.toLowerCase()));
  descendantIds.add(target.id.toLowerCase());

  // 1. Authoritative check: If product has categoryId, match strictly against descendant IDs!
  if (product.categoryId) {
    return descendantIds.has(product.categoryId.toLowerCase());
  }

  // 2. Legacy fallback for old products created before categoryId existed:
  const prodCatName = (product.category || "").trim().toLowerCase();
  if (!prodCatName) return false;

  const descendantNames = new Set(descendants.map((c) => c.name.trim().toLowerCase()));
  descendantNames.add(target.name.trim().toLowerCase());
  return descendantNames.has(prodCatName);
};

/**
 * Get category chain of ancestors from root down to this category.
 * e.g. for "Hoodie", returns [WinterCategory, MensCategory, HoodieCategory]
 */
export const getCategoryAncestors = (
  targetIdOrName: string | null | undefined,
  allCategories: ProductCategoryItem[]
): ProductCategoryItem[] => {
  if (!targetIdOrName) return [];
  const target = findCategory(targetIdOrName, allCategories);
  if (!target) return [];

  const chain: ProductCategoryItem[] = [target];
  const visited = new Set<string>([target.id]);
  let current = target;

  while (current.parentId) {
    const parent = allCategories.find((c) => c.id === current.parentId);
    if (!parent || visited.has(parent.id)) break;
    visited.add(parent.id);
    chain.unshift(parent);
    current = parent;
  }

  return chain;
};

/**
 * Get category descendants (the category itself + all its children, grandchildren, etc.)
 */
export const getCategoryDescendants = (
  targetIdOrName: string | null | undefined,
  allCategories: ProductCategoryItem[]
): ProductCategoryItem[] => {
  if (!targetIdOrName) return [];
  const target = findCategory(targetIdOrName, allCategories);
  if (!target) return [];

  const descendants: ProductCategoryItem[] = [target];
  const queue: string[] = [target.id];
  const visited = new Set<string>([target.id]);

  while (queue.length > 0) {
    const parentId = queue.shift()!;
    const children = allCategories.filter((c) => c.parentId === parentId && !visited.has(c.id));
    for (const child of children) {
      visited.add(child.id);
      descendants.push(child);
      queue.push(child.id);
    }
  }

  return descendants;
};

/**
 * Get all matching lowercase category names for a category and its descendants.
 * e.g. for "Winter" -> ["winter", "mens", "hoodie"]
 */
export const getCategoryDescendantNames = (
  targetIdOrName: string | null | undefined,
  allCategories: ProductCategoryItem[]
): string[] => {
  if (!targetIdOrName || targetIdOrName === "All") {
    return [];
  }
  const descendants = getCategoryDescendants(targetIdOrName, allCategories);
  if (descendants.length === 0) {
    return [targetIdOrName.trim().toLowerCase()];
  }
  return descendants.map((d) => d.name.trim().toLowerCase());
};

/**
 * Get immediate child categories of a given parent category (or root categories if null)
 */
export const getCategoryChildren = (
  parentId: string | null | undefined,
  allCategories: ProductCategoryItem[]
): ProductCategoryItem[] => {
  if (!parentId || parentId === "root") {
    return allCategories.filter((c) => !c.parentId);
  }
  return allCategories.filter((c) => c.parentId === parentId);
};

/**
 * Check if candidateParentId is a descendant of candidateChildId (to prevent cyclical category hierarchies)
 */
export const isCategoryDescendantOf = (
  candidateChildId: string,
  candidateParentId: string,
  allCategories: ProductCategoryItem[]
): boolean => {
  if (candidateChildId === candidateParentId) return true;
  const descendants = getCategoryDescendants(candidateChildId, allCategories);
  return descendants.some((d) => d.id === candidateParentId);
};

export interface FormattedHierarchyItem {
  category: ProductCategoryItem;
  path: string;
  fullPath: string;
  label: string;
  depth: number;
}

/**
 * Formats categories into a sorted hierarchical list with indentation depth, formatted label, and breadcrumb path
 */
export const formatCategoryHierarchy = (
  allCategories: ProductCategoryItem[]
): FormattedHierarchyItem[] => {
  const result: FormattedHierarchyItem[] = [];
  const visited = new Set<string>();

  const traverse = (parentId: string | null, depth: number, parentPath: string) => {
    const children = allCategories.filter((c) => {
      if (parentId === null) {
        return !c.parentId;
      }
      return c.parentId === parentId;
    });

    // Sort by order then name
    children.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));

    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);

      const currentPath = parentPath ? `${parentPath} > ${child.name}` : child.name;
      const label = depth === 0 ? child.name : `${"\u00A0\u00A0".repeat(depth)}↳ ${child.name}`;
      result.push({
        category: child,
        path: currentPath,
        fullPath: currentPath,
        label,
        depth,
      });

      traverse(child.id, depth + 1, currentPath);
    }
  };

  // 1. Traverse from root (parentId = null)
  traverse(null, 0, "");

  // 2. Catch any orphaned categories whose parentId doesn't exist
  for (const cat of allCategories) {
    if (!visited.has(cat.id)) {
      result.push({
        category: cat,
        path: cat.name,
        fullPath: cat.name,
        label: cat.name,
        depth: 0,
      });
    }
  }

  return result;
};



