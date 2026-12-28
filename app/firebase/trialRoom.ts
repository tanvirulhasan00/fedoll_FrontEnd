import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  getDocs,
  serverTimestamp,
  type DocumentData,
} from "firebase/firestore";
import { db } from "./firebase.config";
import {
  type ProductItem,
  type TryOnCategory,
} from "./products";

export type AvatarType = "male" | "female" | "child";

export const ALL_TRYON_CATEGORIES: TryOnCategory[] = [
  "clothing",
  "bottoms",
  "shoes",
  "cap",
  "glasses",
];

export interface SelectedLookItem {
  product: ProductItem;
  category: TryOnCategory;
  selectedColor?: string;
  selectedSize?: string;
  price: number;
  image: string;
  customOverlayUrl?: string;
}

export type SelectedLookItemsMap = {
  clothing?: SelectedLookItem;
  bottoms?: SelectedLookItem;
  shoes?: SelectedLookItem;
  glasses?: SelectedLookItem;
  cap?: SelectedLookItem;
};

export interface SavedLook {
  id: string;
  name: string;
  avatarType: AvatarType;
  items: SelectedLookItemsMap;
  totalPrice: number;
  createdAt: string;
  userId?: string;
}

const LOCAL_STORAGE_SAVED_LOOKS_KEY = "fedoll_saved_looks_v2";

/**
 * Strip bulky runtime data URLs before persisting looks to localStorage / Firestore.
 */
function sanitizeLookForStorage(look: SavedLook): SavedLook {
  const cleanItems: SelectedLookItemsMap = {};
  for (const cat of ALL_TRYON_CATEGORIES) {
    const item = look.items?.[cat];
    if (!item) continue;
    cleanItems[cat] = {
      ...item,
      // Never store massive transient runtime base64 overrides in saved look payloads
      customOverlayUrl:
        item.customOverlayUrl && !item.customOverlayUrl.startsWith("data:")
          ? item.customOverlayUrl
          : undefined,
    };
  }
  return { ...look, items: cleanItems };
}

export const getLocalSavedLooks = (): SavedLook[] => {
  if (typeof window === "undefined") return [];
  try {
    const raw =
      localStorage.getItem(LOCAL_STORAGE_SAVED_LOOKS_KEY) ||
      localStorage.getItem("fedoll_saved_looks_v1");
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn("Could not read local saved looks:", err);
    return [];
  }
};

export const saveLocalLook = (look: SavedLook): void => {
  if (typeof window === "undefined") return;
  try {
    const sanitized = sanitizeLookForStorage(look);
    const current = getLocalSavedLooks();
    const updated = [sanitized, ...current.filter((item) => item.id !== sanitized.id)].slice(0, 25);
    localStorage.setItem(LOCAL_STORAGE_SAVED_LOOKS_KEY, JSON.stringify(updated));
  } catch (err) {
    console.warn("Could not save look locally:", err);
  }
};

export const removeLocalLook = (lookId: string): void => {
  if (typeof window === "undefined") return;
  try {
    const current = getLocalSavedLooks();
    const updated = current.filter((item) => item.id !== lookId);
    localStorage.setItem(LOCAL_STORAGE_SAVED_LOOKS_KEY, JSON.stringify(updated));
  } catch (err) {
    console.warn("Could not remove look locally:", err);
  }
};

export const fetchUserSavedLooksFromFirestore = async (
  userId: string
): Promise<SavedLook[]> => {
  if (!userId) return getLocalSavedLooks();

  try {
    const userLooksRef = collection(db, "users", userId, "saved_looks");
    const snap = await getDocs(userLooksRef);

    if (!snap.empty) {
      const looks: SavedLook[] = [];
      snap.docs.forEach((docSnap) => {
        const data = docSnap.data() as DocumentData;
        looks.push({
          id: docSnap.id,
          name: data.name || "My Custom Look",
          avatarType: data.avatarType || "male",
          items: data.items || {},
          totalPrice: data.totalPrice || 0,
          createdAt: data.createdAt || new Date().toISOString(),
          userId,
        });
      });
      return looks.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    }

    const userDocRef = doc(db, "users", userId);
    const userDocSnap = await getDoc(userDocRef);
    if (userDocSnap.exists()) {
      const userData = userDocSnap.data() as DocumentData;
      if (Array.isArray(userData.savedLooks) && userData.savedLooks.length > 0) {
        return userData.savedLooks;
      }
    }
  } catch (err) {
    console.warn("Could not fetch user saved looks from Firestore:", err);
  }

  return getLocalSavedLooks();
};

export const saveUserLookToFirestore = async (
  userId: string,
  look: SavedLook
): Promise<void> => {
  const sanitized = sanitizeLookForStorage(look);
  saveLocalLook(sanitized);

  if (!userId) return;

  try {
    const lookDocRef = doc(db, "users", userId, "saved_looks", sanitized.id);
    await setDoc(
      lookDocRef,
      {
        ...sanitized,
        userId,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn("Failed saving look to Cloud Firestore:", err);
  }
};

export const deleteUserLookFromFirestore = async (
  userId: string,
  lookId: string
): Promise<void> => {
  removeLocalLook(lookId);
  if (!userId) return;

  try {
    const lookDocRef = doc(db, "users", userId, "saved_looks", lookId);
    await deleteDoc(lookDocRef);
  } catch (err) {
    console.warn("Failed deleting look from Cloud Firestore:", err);
  }
};

/**
 * Resolves the prepared 2D transparent overlay URL for an equipped item.
 * Only returns authentic prepared transparent overlays (no misleading unrelated SVGs),
 * so items without a prepared 2D cutout cleanly guide users to Photorealistic AI Try-On.
 */
export const resolveEffectiveOverlay = (
  item:
    | (Partial<SelectedLookItem> & { product: ProductItem; category?: TryOnCategory })
    | undefined,
  _avatar: AvatarType
): { overlayUrl: string; hasCustomOverlay: boolean; isSmartFallback: boolean } => {
  if (!item || !item.product) {
    return { overlayUrl: "", hasCustomOverlay: false, isSmartFallback: false };
  }

  if (item.customOverlayUrl && item.customOverlayUrl.trim()) {
    return {
      overlayUrl: item.customOverlayUrl.trim(),
      hasCustomOverlay: true,
      isSmartFallback: false,
    };
  }

  if (item.product.tryOnOverlay && item.product.tryOnOverlay.trim()) {
    return {
      overlayUrl: item.product.tryOnOverlay.trim(),
      hasCustomOverlay: true,
      isSmartFallback: false,
    };
  }

  return { overlayUrl: "", hasCustomOverlay: false, isSmartFallback: false };
};
