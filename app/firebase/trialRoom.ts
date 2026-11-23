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
  inferTryOnCategory,
} from "./products";

export type AvatarType = "male" | "female" | "child";

export interface SelectedLookItem {
  product: ProductItem;
  category: TryOnCategory;
  selectedColor?: string;
  selectedSize?: string;
  price: number;
  image: string;
  customOverlayUrl?: string;
}

export interface SavedLook {
  id: string;
  name: string;
  avatarType: AvatarType;
  items: {
    clothing?: SelectedLookItem;
    shoes?: SelectedLookItem;
    glasses?: SelectedLookItem;
    cap?: SelectedLookItem;
  };
  totalPrice: number;
  createdAt: string;
  userId?: string;
}

const LOCAL_STORAGE_SAVED_LOOKS_KEY = "fedoll_saved_looks_v1";

/**
 * Retrieve saved looks from browser localStorage (for guest users or offline fallback)
 */
export const getLocalSavedLooks = (): SavedLook[] => {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_SAVED_LOOKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn("Could not read local saved looks:", err);
    return [];
  }
};

/**
 * Persist saved look to browser localStorage
 */
export const saveLocalLook = (look: SavedLook): void => {
  if (typeof window === "undefined") return;
  try {
    const current = getLocalSavedLooks();
    const updated = [look, ...current.filter((item) => item.id !== look.id)];
    localStorage.setItem(LOCAL_STORAGE_SAVED_LOOKS_KEY, JSON.stringify(updated));
  } catch (err) {
    console.warn("Could not save look locally:", err);
  }
};

/**
 * Remove saved look from browser localStorage
 */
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

/**
 * Fetch saved looks for an authenticated user from Cloud Firestore
 */
export const fetchUserSavedLooksFromFirestore = async (
  userId: string
): Promise<SavedLook[]> => {
  if (!userId) return getLocalSavedLooks();

  try {
    // 1. Check user's subcollection users/{userId}/saved_looks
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

    // 2. Fallback to check user document field users/{userId}.savedLooks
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

/**
 * Save look for authenticated user to Cloud Firestore
 */
export const saveUserLookToFirestore = async (
  userId: string,
  look: SavedLook
): Promise<void> => {
  // Always update local cache for instant UI feedback
  saveLocalLook(look);

  if (!userId) return;

  try {
    const lookDocRef = doc(db, "users", userId, "saved_looks", look.id);
    await setDoc(
      lookDocRef,
      {
        ...look,
        userId,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn("Failed saving look to Cloud Firestore:", err);
  }
};

/**
 * Delete look for authenticated user from Cloud Firestore
 */
export const deleteUserLookFromFirestore = async (
  userId: string,
  lookId: string
): Promise<void> => {
  // Always update local cache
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
 * Resolves the effective overlay URL for an equipped item on a specific model.
 * If the product has a dedicated tryOnOverlay, it is used directly.
 * If not, it intelligently falls back to a matching 2D silhouette overlay (hoodie, jacket, shirt, tee, sneakers, glasses, cap)
 * so that any product in the catalog can be previewed immediately!
 */
export const resolveEffectiveOverlay = (
  item:
    | (Partial<SelectedLookItem> & { product: ProductItem; category?: TryOnCategory })
    | undefined,
  avatar: AvatarType
): { overlayUrl: string; hasCustomOverlay: boolean; isSmartFallback: boolean } => {
  if (!item || !item.product) {
    return { overlayUrl: "", hasCustomOverlay: false, isSmartFallback: false };
  }

  // 1. If product has an explicit transparent PNG / SVG overlay attached
  if (item.product.tryOnOverlay && item.product.tryOnOverlay.trim()) {
    return {
      overlayUrl: item.product.tryOnOverlay.trim(),
      hasCustomOverlay: true,
      isSmartFallback: false,
    };
  }

  // 2. Intelligent Auto-Resolution based on category and product keywords
  const cat = item.category || inferTryOnCategory(item.product);
  const text = `${item.product.name} ${item.product.category || ""} ${item.product.categoryPath || ""}`.toLowerCase();

  if (cat === "clothing") {
    if (avatar === "child") {
      return {
        overlayUrl: "/trial-room/overlays/tee-child.svg",
        hasCustomOverlay: false,
        isSmartFallback: true,
      };
    }

    const colorText = (item.selectedColor || "").toLowerCase();
    const isLightColor =
      colorText.includes("grey") ||
      colorText.includes("white") ||
      colorText.includes("ash") ||
      colorText.includes("silver");
    const isBlackColor =
      colorText.includes("black") ||
      colorText.includes("dark") ||
      colorText.includes("noir");
    const isBeigeColor =
      colorText.includes("beige") ||
      colorText.includes("cream") ||
      colorText.includes("sand") ||
      colorText.includes("tan");

    if (text.includes("hoodie") || text.includes("sweatshirt") || text.includes("fleece")) {
      if (text.includes("ghoul") || text.includes("anime") || isBeigeColor || text.includes("cream")) {
        return {
          overlayUrl: "/trial-room/overlays/hoodie-anime-beige.svg",
          hasCustomOverlay: false,
          isSmartFallback: true,
        };
      }
      if (isBlackColor || text.includes("black")) {
        return {
          overlayUrl: "/trial-room/overlays/hoodie-black.svg",
          hasCustomOverlay: false,
          isSmartFallback: true,
        };
      }
      return {
        overlayUrl: isLightColor
          ? "/trial-room/overlays/hoodie-grey.svg"
          : "/trial-room/overlays/hoodie-navy.svg",
        hasCustomOverlay: false,
        isSmartFallback: true,
      };
    }

    if (
      text.includes("jacket") ||
      text.includes("denim") ||
      text.includes("coat") ||
      text.includes("outerwear") ||
      text.includes("blazer")
    ) {
      return {
        overlayUrl: "/trial-room/overlays/jacket-denim.svg",
        hasCustomOverlay: false,
        isSmartFallback: true,
      };
    }

    if (
      text.includes("shirt") ||
      text.includes("oxford") ||
      text.includes("button") ||
      text.includes("flannel")
    ) {
      return {
        overlayUrl: "/trial-room/overlays/shirt-white.svg",
        hasCustomOverlay: false,
        isSmartFallback: true,
      };
    }

    // Default top / apparel
    return {
      overlayUrl: isLightColor
        ? "/trial-room/overlays/hoodie-grey.svg"
        : "/trial-room/overlays/hoodie-navy.svg",
      hasCustomOverlay: false,
      isSmartFallback: true,
    };
  }

  if (cat === "shoes") {
    if (avatar === "child") {
      return {
        overlayUrl: "/trial-room/overlays/shoes-child.svg",
        hasCustomOverlay: false,
        isSmartFallback: true,
      };
    }
    if (
      text.includes("oxford") ||
      text.includes("leather") ||
      text.includes("formal") ||
      text.includes("brogue") ||
      text.includes("boot")
    ) {
      return {
        overlayUrl: "/trial-room/overlays/shoes-leather.svg",
        hasCustomOverlay: false,
        isSmartFallback: true,
      };
    }
    return {
      overlayUrl: "/trial-room/overlays/sneakers-white.svg",
      hasCustomOverlay: false,
      isSmartFallback: true,
    };
  }

  if (cat === "glasses") {
    if (
      text.includes("round") ||
      text.includes("spectacle") ||
      text.includes("retro") ||
      text.includes("acetate")
    ) {
      return {
        overlayUrl: "/trial-room/overlays/glasses-round.svg",
        hasCustomOverlay: false,
        isSmartFallback: true,
      };
    }
    return {
      overlayUrl: "/trial-room/overlays/glasses-aviator.svg",
      hasCustomOverlay: false,
      isSmartFallback: true,
    };
  }

  if (cat === "cap") {
    if (
      text.includes("beanie") ||
      text.includes("wool") ||
      text.includes("winter") ||
      text.includes("knit")
    ) {
      return {
        overlayUrl: "/trial-room/overlays/cap-beanie.svg",
        hasCustomOverlay: false,
        isSmartFallback: true,
      };
    }
    return {
      overlayUrl: "/trial-room/overlays/cap-baseball.svg",
      hasCustomOverlay: false,
      isSmartFallback: true,
    };
  }

  return { overlayUrl: "", hasCustomOverlay: false, isSmartFallback: false };
};
