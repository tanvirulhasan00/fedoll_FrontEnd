/**
 * SEO-friendly URL slug helpers for SilkenDrift catalog items & categories.
 */

export function slugifyText(input: string): string {
  return (input || "")
    .toLowerCase()
    .trim()
    .replace(/['’"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function getProductCanonicalSegment(product: {
  id: string;
  slug?: string;
}): string {
  const cleanSlug = (product.slug || "").trim();
  return cleanSlug || product.id;
}

export function getProductHref(product: { id: string; slug?: string }): string {
  return `/products/${encodeURIComponent(getProductCanonicalSegment(product))}`;
}
