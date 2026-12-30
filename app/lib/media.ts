import { getAuthHeaders } from "./authHeaders";

/**
 * Production Media Pipeline Utilities (WebP Compression + CDN Resizing + Authenticated Upload)
 *
 * - Converts uploaded JPEGs/PNGs to compact WebP right in the browser (~80-150 KB vs 4 MB raw).
 * - Supports optional `VITE_IMAGE_CDN_BASE_URL` (Cloudflare Image Resizing, ImageKit, or Cloudinary)
 *   for automatic responsive `srcSet` resizing without changing stored canonical image URLs.
 */

export interface ImageTransformOptions {
  width?: number;
  quality?: number;
  format?: "auto" | "webp" | "avif";
}

export function getOptimizedImageUrl(
  src: string,
  options: ImageTransformOptions = {}
): string {
  if (!src || src.startsWith("data:") || src.startsWith("blob:") || src.startsWith("/")) {
    return src;
  }

  const cdnBase = (import.meta.env.VITE_IMAGE_CDN_BASE_URL || "").trim().replace(/\/+$/, "");
  if (!cdnBase) return src;

  const w = options.width || 800;
  const q = options.quality || 82;
  const f = options.format || "auto";

  // Supports Cloudflare Image Resizing style (`/cdn-cgi/image`) or generic proxy prefix
  if (cdnBase.includes("/cdn-cgi/image")) {
    return `${cdnBase}/width=${w},quality=${q},format=${f}/${src}`;
  }
  return `${cdnBase}?url=${encodeURIComponent(src)}&w=${w}&q=${q}&f=${f}`;
}

export function buildResponsiveSrcSet(
  src: string,
  widths: number[] = [400, 800, 1200]
): string | undefined {
  const cdnBase = (import.meta.env.VITE_IMAGE_CDN_BASE_URL || "").trim();
  if (!cdnBase || !src || src.startsWith("data:") || src.startsWith("/")) {
    return undefined;
  }
  return widths
    .map((w) => `${getOptimizedImageUrl(src, { width: w })} ${w}w`)
    .join(", ");
}

/**
 * Compresses & resizes any browser File into an optimized WebP Blob (or JPEG fallback).
 */
export async function convertImageToWebP(
  file: File,
  opts: { maxWidth?: number; quality?: number } = {}
): Promise<File> {
  if (typeof window === "undefined") return file;
  const maxWidth = opts.maxWidth ?? 1400;
  const quality = opts.quality ?? 0.84;

  try {
    const bitmap = await createImageBitmap(file);
    let { width, height } = bitmap;
    if (width > maxWidth || height > maxWidth) {
      if (width >= height) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      } else {
        width = Math.round((width * maxWidth) / height);
        height = maxWidth;
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }

    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", quality)
    );
    if (!blob) return file;

    const baseName = file.name.replace(/\.[^.]+$/, "") || "garment";
    return new File([blob], `${baseName}.webp`, { type: "image/webp" });
  } catch {
    return file;
  }
}

/**
 * Staff helper: compresses image to WebP and uploads to `/api/media/upload`
 * (Firebase Admin Storage Bucket or Cloudflare R2 upload endpoint).
 */
export async function uploadOptimizedMedia(
  file: File,
  folder: "products" | "overlays" | "banners" = "products"
): Promise<{ url: string; bytes: number; contentType: string }> {
  const optimized = await convertImageToWebP(file);
  const headers = await getAuthHeaders();
  // Let browser set multipart boundary automatically
  delete headers["Content-Type"];

  const form = new FormData();
  form.append("file", optimized);
  form.append("folder", folder);

  const res = await fetch("/api/media/upload", {
    method: "POST",
    headers,
    body: form,
  });

  const data = await res.json();
  if (!res.ok || !data?.url) {
    throw new Error(data?.error || "Media upload failed.");
  }

  return {
    url: data.url,
    bytes: data.bytes || optimized.size,
    contentType: data.contentType || optimized.type,
  };
}
