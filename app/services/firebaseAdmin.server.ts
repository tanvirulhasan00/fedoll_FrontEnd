import {
  initializeApp,
  getApps,
  getApp,
  cert,
  applicationDefault,
  type App,
} from "firebase-admin/app";
import { getAuth, type Auth, type DecodedIdToken } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { normalizeRole, isStaffRole, type AppRole } from "~/firebase/roles";

let adminAppInstance: App | null = null;
let adminInitError: string | null = null;

function parseServiceAccountFromEnv(): Record<string, string> | null {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      const decoded = rawJson.startsWith("{")
        ? rawJson
        : Buffer.from(rawJson, "base64").toString("utf8");
      return JSON.parse(decoded);
    } catch (err) {
      console.error("[FirebaseAdmin] Failed to parse FIREBASE_SERVICE_ACCOUNT_JSON:", err);
    }
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (projectId && clientEmail && privateKey) {
    return {
      project_id: projectId,
      client_email: clientEmail,
      private_key: privateKey,
    };
  }
  return null;
}

export function getFirebaseAdminApp(): App | null {
  if (adminAppInstance) return adminAppInstance;
  if (getApps().length > 0) {
    adminAppInstance = getApp();
    return adminAppInstance;
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
  const storageBucket =
    process.env.FIREBASE_STORAGE_BUCKET || process.env.VITE_FIREBASE_STORAGE_BUCKET;

  try {
    const sa = parseServiceAccountFromEnv();
    if (sa) {
      adminAppInstance = initializeApp({
        credential: cert(sa as any),
        projectId: sa.project_id || projectId,
        storageBucket,
      });
      return adminAppInstance;
    }

    if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      adminAppInstance = initializeApp({
        credential: applicationDefault(),
        projectId,
        storageBucket,
      });
      return adminAppInstance;
    }

    adminInitError =
      "Firebase Admin credentials not configured. Set FIREBASE_SERVICE_ACCOUNT_JSON, GOOGLE_APPLICATION_CREDENTIALS, or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY.";
    return null;
  } catch (err: unknown) {
    adminInitError = (err as Error)?.message || "Failed to initialize Firebase Admin SDK.";
    console.error("[FirebaseAdmin] Init failed:", adminInitError);
    return null;
  }
}

export function isAdminSdkConfigured(): boolean {
  return getFirebaseAdminApp() !== null;
}

export function getAdminInitError(): string | null {
  getFirebaseAdminApp();
  return adminInitError;
}

export function getAdminAuth(): Auth {
  const app = getFirebaseAdminApp();
  if (!app) {
    throw new Error(
      adminInitError || "Firebase Admin SDK is not configured on the server."
    );
  }
  return getAuth(app);
}

export function getAdminDb(): Firestore {
  const app = getFirebaseAdminApp();
  if (!app) {
    throw new Error(
      adminInitError || "Firebase Admin SDK is not configured on the server."
    );
  }
  return getFirestore(app);
}

export interface VerifiedServerUser {
  uid: string;
  email: string;
  role: AppRole;
  token: DecodedIdToken;
}

/**
 * Extracts and cryptographically verifies the Firebase ID token from
 * `Authorization: Bearer <token>` on incoming API requests.
 * Resolves authoritative role from Firebase Auth custom claims first,
 * falling back to Firestore `users/{uid}.role` (never email string heuristics).
 */
export async function verifyRequestAuth(
  request: Request,
  options?: {
    required?: boolean;
    requireStaff?: boolean;
    requireAdmin?: boolean;
  }
): Promise<VerifiedServerUser | null> {
  const authHeader = request.headers.get("authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();

  if (!idToken) {
    if (options?.required || options?.requireStaff || options?.requireAdmin) {
      throw Response.json(
        { error: "Authentication required. Please sign in and retry." },
        { status: 401 }
      );
    }
    return null;
  }

  if (!isAdminSdkConfigured()) {
    throw Response.json(
      {
        error:
          "Server authentication verification requires Firebase Admin credentials in server environment.",
      },
      { status: 503 }
    );
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await getAdminAuth().verifyIdToken(idToken, true);
  } catch (err) {
    throw Response.json(
      { error: "Invalid or expired authentication session. Please sign in again." },
      { status: 401 }
    );
  }

  // Authoritative role resolution: custom claim first, then server-read Firestore users/{uid}
  let role: AppRole = normalizeRole(
    (decoded as Record<string, unknown>).role as string | undefined
  );

  if (role === "customer") {
    try {
      const snap = await getAdminDb().collection("users").doc(decoded.uid).get();
      if (snap.exists) {
        const dbRole = normalizeRole(snap.data()?.role as string | undefined);
        if (dbRole !== "customer") {
          role = dbRole;
        }
      }
    } catch (err) {
      console.warn("[verifyRequestAuth] Could not read user doc:", err);
    }
  }

  if (options?.requireAdmin && role !== "admin") {
    throw Response.json(
      { error: "Administrator privileges required for this action." },
      { status: 403 }
    );
  }

  if (options?.requireStaff && !isStaffRole(role)) {
    throw Response.json(
      { error: "Staff privileges (Admin, Manager, or Salesman) required for this action." },
      { status: 403 }
    );
  }

  return {
    uid: decoded.uid,
    email: decoded.email || "",
    role,
    token: decoded,
  };
}

/**
 * Simple in-memory sliding-window rate limiter per IP + endpoint bucket.
 * Protects AI, checkout, and payment endpoints from quota abuse and brute-force attacks.
 */
const rateLimitBuckets = new Map<string, number[]>();

export function enforceRateLimit(
  request: Request,
  bucket: string,
  maxRequests: number,
  windowMs: number
): void {
  const forwarded = request.headers.get("x-forwarded-for") || "";
  const ip =
    forwarded.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "local";

  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const cutoff = now - windowMs;

  const existing = (rateLimitBuckets.get(key) || []).filter((ts) => ts > cutoff);
  if (existing.length >= maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((existing[0] + windowMs - now) / 1000));
    throw Response.json(
      {
        error: `Too many requests. Please wait ${retryAfterSec}s before trying again.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfterSec) },
      }
    );
  }

  existing.push(now);
  rateLimitBuckets.set(key, existing);

  // Periodic lightweight cleanup to keep map bounded
  if (rateLimitBuckets.size > 2000) {
    for (const [k, list] of rateLimitBuckets.entries()) {
      if (list.length === 0 || list[list.length - 1] < cutoff) {
        rateLimitBuckets.delete(k);
      }
    }
  }
}

/**
 * Distributed sliding-window rate limiter supporting Upstash Redis REST API
 * (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`) for multi-instance production
 * deployments, falling back transparently to the local in-memory limiter when unconfigured.
 */
export async function enforceDistributedRateLimit(
  request: Request,
  bucket: string,
  maxRequests: number,
  windowMs: number
): Promise<void> {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (!redisUrl || !redisToken) {
    enforceRateLimit(request, bucket, maxRequests, windowMs);
    return;
  }

  const forwarded = request.headers.get("x-forwarded-for") || "";
  const ip =
    forwarded.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "local";
  const key = `sd:rl:${bucket}:${ip}`;
  const ttlSec = Math.max(1, Math.ceil(windowMs / 1000));

  try {
    const res = await fetch(`${redisUrl.replace(/\/+$/, "")}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redisToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", key],
        ["EXPIRE", key, ttlSec, "NX"],
      ]),
    });

    if (!res.ok) {
      enforceRateLimit(request, bucket, maxRequests, windowMs);
      return;
    }

    const data = (await res.json()) as { result?: number }[];
    const count = Number(data?.[0]?.result || 0);
    if (count > maxRequests) {
      throw Response.json(
        {
          error: `Too many requests. Please wait ${ttlSec}s before trying again.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(ttlSec) },
        }
      );
    }
  } catch (err) {
    if (err instanceof Response) throw err;
    enforceRateLimit(request, bucket, maxRequests, windowMs);
  }
}
