import {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  serverTimestamp,
  type DocumentData,
} from "firebase/firestore";
import { db } from "./firebase.config";

export interface StoreGeneralSettings {
  storeName: string;
  tagline: string;
  contactEmail: string;
  contactPhone: string;
  headquartersAddress: string;
  currency: string;
  currencySymbol: string;
  vatRatePercent: number;
  announcementNotice: string;
  announcementActive: boolean;
  orderPrefix: string;
  supportHours: string;
  trialRoomEnabled?: boolean;
  logoLightUrl?: string;
  logoDarkUrl?: string;
  logoUrl?: string;
  faviconUrl?: string;
}

export const defaultStoreSettings: StoreGeneralSettings = {
  storeName: "SilkenDrift",
  tagline: "Everyday High-Grade Export Quality Apparel",
  contactEmail: "support@silkendrift.com",
  contactPhone: "+880 1712-345678",
  headquartersAddress: "Sector 3, Uttara Model Town, Dhaka 1230, Bangladesh",
  currency: "BDT",
  currencySymbol: "৳",
  vatRatePercent: 0,
  announcementNotice: "Flash Winter Drop: Use voucher FREEDELIVERY for free delivery on orders over ৳2,000!",
  announcementActive: true,
  orderPrefix: "FED-",
  supportHours: "10:00 AM - 10:00 PM (Sat - Thu)",
  trialRoomEnabled: true,
  logoLightUrl: "/silken-drift-logo-light.png",
  logoDarkUrl: "/silken-drift-logo-dark.png",
  logoUrl: "/silken-drift-logo.png",
  faviconUrl: "/favicon.ico",
};

import { sanitizeForFirestore } from "./firestore";

const LOCAL_STORAGE_STORE_KEY = "fedoll_store_general_settings_v1";
let memoryCachedSettings: StoreGeneralSettings | null = null;
let lastFetchTime = 0;
const CACHE_TTL_MS = 2000; // 2 seconds short cache to prevent stale server state on localhost

function sanitizeBrandAssetUrl(url?: string, defaultPath: string = ""): string {
  if (!url || typeof url !== "string") return defaultPath;
  const trimmed = url.trim();
  if (
    trimmed.includes("drive.google.com") ||
    trimmed.includes("googleusercontent.com") ||
    trimmed === ""
  ) {
    return defaultPath;
  }
  return trimmed;
}

export const fetchStoreSettings = async (
  forceFresh = false
): Promise<StoreGeneralSettings> => {
  const now = Date.now();
  if (!forceFresh && memoryCachedSettings && now - lastFetchTime < CACHE_TTL_MS) {
    return memoryCachedSettings;
  }

  try {
    const docRef = doc(db, "store_settings", "general");
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const data = snap.data() as Partial<StoreGeneralSettings>;
      const merged: StoreGeneralSettings = {
        ...defaultStoreSettings,
        ...data,
        trialRoomEnabled: typeof data.trialRoomEnabled === "boolean" ? data.trialRoomEnabled : true,
        logoLightUrl: sanitizeBrandAssetUrl(data.logoLightUrl, "/silken-drift-logo-light.png"),
        logoDarkUrl: sanitizeBrandAssetUrl(data.logoDarkUrl, "/silken-drift-logo-dark.png"),
        logoUrl: sanitizeBrandAssetUrl(data.logoUrl, "/silken-drift-logo.png"),
        faviconUrl: sanitizeBrandAssetUrl(data.faviconUrl, "/favicon.ico"),
      };

      // Automatically migrate legacy Google Drive URLs in Firestore to public assets
      if (
        data.logoLightUrl?.includes("google") ||
        data.logoDarkUrl?.includes("google") ||
        data.faviconUrl?.includes("google")
      ) {
        setDoc(
          docRef,
          sanitizeForFirestore({
            logoLightUrl: merged.logoLightUrl,
            logoDarkUrl: merged.logoDarkUrl,
            logoUrl: merged.logoUrl,
            faviconUrl: merged.faviconUrl,
            updatedAt: serverTimestamp(),
          }),
          { merge: true }
        ).catch((e) => console.warn("Could not update sanitized store settings in Firestore:", e));
      }

      memoryCachedSettings = merged;
      lastFetchTime = Date.now();
      return merged;
    }

    // Auto-seed default store settings to Firestore
    await setDoc(
      docRef,
      sanitizeForFirestore({ ...defaultStoreSettings, updatedAt: serverTimestamp() }),
      { merge: true }
    );
    memoryCachedSettings = defaultStoreSettings;
    lastFetchTime = Date.now();
    return defaultStoreSettings;
  } catch (err) {
    console.warn("Could not fetch store settings from Firestore:", err);
  }

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const merged: StoreGeneralSettings = {
          ...defaultStoreSettings,
          ...parsed,
          trialRoomEnabled: typeof parsed.trialRoomEnabled === "boolean" ? parsed.trialRoomEnabled : true,
          logoLightUrl: sanitizeBrandAssetUrl(parsed.logoLightUrl, "/silken-drift-logo-light.png"),
          logoDarkUrl: sanitizeBrandAssetUrl(parsed.logoDarkUrl, "/silken-drift-logo-dark.png"),
          logoUrl: sanitizeBrandAssetUrl(parsed.logoUrl, "/silken-drift-logo.png"),
          faviconUrl: sanitizeBrandAssetUrl(parsed.faviconUrl, "/favicon.ico"),
        };
        memoryCachedSettings = merged;
        lastFetchTime = Date.now();
        return merged;
      }
    } catch {}
  }

  memoryCachedSettings = defaultStoreSettings;
  lastFetchTime = Date.now();
  return defaultStoreSettings;
};

export const saveStoreSettings = async (
  settings: StoreGeneralSettings
): Promise<StoreGeneralSettings> => {
  memoryCachedSettings = settings;
  lastFetchTime = Date.now();

  try {
    const docRef = doc(db, "store_settings", "general");
    await setDoc(
      docRef,
      sanitizeForFirestore({
        ...settings,
        updatedAt: serverTimestamp(),
      }),
      { merge: true }
    );
  } catch (err) {
    console.error("Could not save store settings to Firestore:", err);
  }

  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(LOCAL_STORAGE_STORE_KEY, JSON.stringify(settings));
    } catch {}
  }

  return settings;
};

/**
 * Real-time listener for store settings across all open client tabs.
 * Fires instantly whenever any setting (such as trialRoomEnabled) changes in Firestore.
 */
export const subscribeToStoreSettings = (
  callback: (settings: StoreGeneralSettings) => void
): (() => void) => {
  if (typeof window === "undefined") {
    return () => {};
  }

  const docRef = doc(db, "store_settings", "general");
  const unsubscribe = onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Partial<StoreGeneralSettings>;
        const merged: StoreGeneralSettings = {
          ...defaultStoreSettings,
          ...data,
          trialRoomEnabled:
            typeof data.trialRoomEnabled === "boolean" ? data.trialRoomEnabled : true,
          logoLightUrl: sanitizeBrandAssetUrl(data.logoLightUrl, "/silken-drift-logo-light.png"),
          logoDarkUrl: sanitizeBrandAssetUrl(data.logoDarkUrl, "/silken-drift-logo-dark.png"),
          logoUrl: sanitizeBrandAssetUrl(data.logoUrl, "/silken-drift-logo.png"),
          faviconUrl: sanitizeBrandAssetUrl(data.faviconUrl, "/favicon.ico"),
        };

        memoryCachedSettings = merged;
        lastFetchTime = Date.now();

        try {
          localStorage.setItem(LOCAL_STORAGE_STORE_KEY, JSON.stringify(merged));
        } catch {}

        callback(merged);
      }
    },
    (err) => {
      console.warn("Real-time store settings subscription warning:", err);
    }
  );

  return unsubscribe;
};

