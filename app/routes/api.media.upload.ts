import crypto from "node:crypto";
import type { ActionFunctionArgs } from "react-router";
import { getStorage } from "firebase-admin/storage";
import {
  enforceDistributedRateLimit,
  getFirebaseAdminApp,
  verifyRequestAuth,
} from "~/services/firebaseAdmin.server";

const ALLOWED_MIME = new Set([
  "image/webp",
  "image/png",
  "image/jpeg",
  "image/avif",
]);
const ALLOWED_FOLDERS = new Set(["products", "overlays", "banners"]);
const MAX_BYTES = 8 * 1024 * 1024; // 8 MB

/**
 * POST /api/media/upload
 * Staff-only authenticated media upload endpoint.
 * Uploads validated WebP/PNG/JPEG/AVIF images directly to Firebase Storage Bucket
 * (or Cloudflare R2 via optional `CLOUDFLARE_R2_UPLOAD_ENDPOINT`), returning a permanent CDN URL.
 */
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    await enforceDistributedRateLimit(request, "media-upload", 40, 5 * 60_000);
    await verifyRequestAuth(request, { required: true, requireStaff: true });

    const formData = await request.formData();
    const file = formData.get("file");
    const folderRaw = String(formData.get("folder") || "products").toLowerCase();
    const folder = ALLOWED_FOLDERS.has(folderRaw) ? folderRaw : "products";

    if (!(file instanceof File)) {
      return Response.json({ error: "Missing image file." }, { status: 400 });
    }
    if (!ALLOWED_MIME.has(file.type)) {
      return Response.json(
        { error: "Unsupported image format. Allowed: WebP, PNG, JPEG, AVIF." },
        { status: 400 }
      );
    }
    if (file.size <= 0 || file.size > MAX_BYTES) {
      return Response.json(
        { error: "Image must be between 1 byte and 8 MB." },
        { status: 400 }
      );
    }

    const ext = file.type.split("/")[1] || "webp";
    const safeName = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}.${ext}`;
    const objectKey = `${folder}/${safeName}`;
    const buffer = Buffer.from(await file.arrayBuffer());

    // Path A: Optional Cloudflare R2 Worker upload proxy
    const r2Endpoint = process.env.CLOUDFLARE_R2_UPLOAD_ENDPOINT?.trim();
    const r2Token = process.env.CLOUDFLARE_R2_UPLOAD_TOKEN?.trim();
    const r2PublicBase = process.env.CLOUDFLARE_R2_PUBLIC_URL?.trim()?.replace(/\/+$/, "");

    if (r2Endpoint && r2Token && r2PublicBase) {
      const putRes = await fetch(`${r2Endpoint.replace(/\/+$/, "")}/${objectKey}`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${r2Token}`,
          "Content-Type": file.type,
        },
        body: buffer,
      });
      if (!putRes.ok) {
        throw new Error(`Cloudflare R2 upload failed (${putRes.status}).`);
      }
      return Response.json({
        success: true,
        provider: "cloudflare-r2",
        url: `${r2PublicBase}/${objectKey}`,
        key: objectKey,
        bytes: buffer.length,
        contentType: file.type,
      });
    }

    // Path B: Firebase Admin Storage Bucket
    const app = getFirebaseAdminApp();
    if (!app) {
      return Response.json(
        { error: "Server media storage is not configured (Firebase Admin or R2 missing)." },
        { status: 503 }
      );
    }

    const bucketName =
      process.env.FIREBASE_STORAGE_BUCKET || process.env.VITE_FIREBASE_STORAGE_BUCKET;
    if (!bucketName) {
      return Response.json(
        { error: "FIREBASE_STORAGE_BUCKET is not configured." },
        { status: 503 }
      );
    }

    const bucket = getStorage(app).bucket(bucketName);
    const token = crypto.randomUUID();
    const gcsFile = bucket.file(objectKey);

    await gcsFile.save(buffer, {
      resumable: false,
      metadata: {
        contentType: file.type,
        cacheControl: "public, max-age=31536000, immutable",
        metadata: {
          firebaseStorageDownloadTokens: token,
        },
      },
    });

    const downloadUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(
      bucketName
    )}/o/${encodeURIComponent(objectKey)}?alt=media&token=${token}`;

    return Response.json({
      success: true,
      provider: "firebase-storage",
      url: downloadUrl,
      key: objectKey,
      bytes: buffer.length,
      contentType: file.type,
    });
  } catch (err: unknown) {
    if (err instanceof Response) return err;
    console.error("[api.media.upload] Error:", err);
    return Response.json(
      { error: (err as Error)?.message || "Image upload failed." },
      { status: 500 }
    );
  }
}
