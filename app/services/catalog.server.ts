import { getAdminDb, isAdminSdkConfigured } from "./firebaseAdmin.server";
import {
  fetchCategoriesFromFirestore,
  fetchProductByIdFromFirestore,
  fetchProductsFromFirestore,
  type ProductCategoryItem,
  type ProductItem,
} from "~/firebase/products";
import { slugifyText } from "~/lib/slugs";

function serializeTimestamps<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === "object") {
    const obj = value as Record<string, any>;
    if (typeof obj.toDate === "function") {
      return obj.toDate().toISOString() as unknown as T;
    }
    if (Array.isArray(value)) {
      return value.map((item) => serializeTimestamps(item)) as unknown as T;
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = serializeTimestamps(v);
    }
    return out as T;
  }
  return value;
}

/**
 * Server-side product lookup supporting BOTH Firestore Document IDs and SEO slugs
 * (`/products/prod-selvedge-jeans` OR `/products/classic-straight-fit-selvedge-jeans`).
 */
export async function loadProductForSsr(idOrSlug: string): Promise<ProductItem | null> {
  const clean = (idOrSlug || "").trim();
  if (!clean) return null;

  if (isAdminSdkConfigured()) {
    try {
      const db = getAdminDb();
      const byId = await db.collection("products").doc(clean).get();
      if (byId.exists) {
        return serializeTimestamps({
          id: byId.id,
          ...(byId.data() as Record<string, any>),
        }) as ProductItem;
      }

      const bySlug = await db
        .collection("products")
        .where("slug", "==", clean.toLowerCase())
        .limit(1)
        .get();
      if (!bySlug.empty) {
        const d = bySlug.docs[0];
        return serializeTimestamps({
          id: d.id,
          ...(d.data() as Record<string, any>),
        }) as ProductItem;
      }
    } catch (err) {
      console.warn("[catalog.server] Admin product fetch failed, falling back:", err);
    }
  }

  try {
    const direct = await fetchProductByIdFromFirestore(clean);
    if (direct) return serializeTimestamps(direct);

    const all = await fetchProductsFromFirestore();
    const targetSlug = clean.toLowerCase();
    const matched = all.find(
      (p) =>
        p.id === clean ||
        (p.slug && p.slug.toLowerCase() === targetSlug) ||
        slugifyText(p.name) === targetSlug
    );
    return matched ? serializeTimestamps(matched) : null;
  } catch {
    return null;
  }
}

/**
 * Server-side catalog loader for SSR on `/` (Home) and `/products`.
 * Eliminates empty loading skeletons on initial page render and boosts Google indexing.
 */
export async function loadCatalogForSsr(limitProducts = 120): Promise<{
  products: ProductItem[];
  categories: ProductCategoryItem[];
}> {
  if (isAdminSdkConfigured()) {
    try {
      const db = getAdminDb();
      const [prodSnap, catSnap] = await Promise.all([
        db.collection("products").limit(limitProducts).get(),
        db.collection("product_categories").limit(100).get(),
      ]);

      const products = prodSnap.docs.map((d) =>
        serializeTimestamps({ id: d.id, ...(d.data() as Record<string, any>) })
      ) as ProductItem[];

      const categories = catSnap.docs.map((d) =>
        serializeTimestamps({ id: d.id, ...(d.data() as Record<string, any>) })
      ) as ProductCategoryItem[];

      if (products.length > 0 || categories.length > 0) {
        return { products, categories };
      }
    } catch (err) {
      console.warn("[catalog.server] Admin catalog fetch failed, falling back:", err);
    }
  }

  try {
    const [products, categories] = await Promise.all([
      fetchProductsFromFirestore(),
      fetchCategoriesFromFirestore(),
    ]);
    return {
      products: serializeTimestamps(products.slice(0, limitProducts)),
      categories: serializeTimestamps(categories),
    };
  } catch {
    return { products: [], categories: [] };
  }
}

export async function loadProductsListForSsr(limitCount = 500): Promise<
  { id: string; slug?: string; updatedAt?: string }[]
> {
  if (isAdminSdkConfigured()) {
    try {
      const snap = await getAdminDb().collection("products").limit(limitCount).get();
      return snap.docs.map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          slug: typeof data.slug === "string" && data.slug.trim() ? data.slug.trim() : undefined,
          updatedAt:
            typeof data.updatedAt === "string"
              ? data.updatedAt
              : data.updatedAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
        };
      });
    } catch (err) {
      console.warn("[catalog.server] Admin sitemap products fetch failed:", err);
    }
  }

  try {
    const items = await fetchProductsFromFirestore();
    return items.slice(0, limitCount).map((p) => ({
      id: p.id,
      slug: p.slug,
      updatedAt: new Date().toISOString(),
    }));
  } catch {
    return [];
  }
}
