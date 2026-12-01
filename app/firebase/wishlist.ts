import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  serverTimestamp,
  type DocumentData,
} from "firebase/firestore";
import { db } from "./firebase.config";

/**
 * Fetch wishlist product IDs for a given user from Cloud Firestore
 */
export const fetchUserWishlistFromFirestore = async (
  userId: string
): Promise<string[]> => {
  if (!userId) return [];
  try {
    // 1. Try from users/{userId}
    const userRef = doc(db, "users", userId);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data() as DocumentData;
      if (Array.isArray(data.wishlist)) {
        return data.wishlist;
      }
    }

    // 2. Fallback to dedicated wishlists collection wishlists/{userId}
    const wishlistRef = doc(db, "wishlists", userId);
    const wSnap = await getDoc(wishlistRef);
    if (wSnap.exists()) {
      const wData = wSnap.data() as DocumentData;
      if (Array.isArray(wData.productIds)) {
        return wData.productIds;
      }
    }
  } catch (err) {
    console.warn("Could not fetch user wishlist from Firestore:", err);
  }
  return [];
};

/**
 * Save user wishlist product IDs array to Cloud Firestore
 */
export const saveUserWishlistToFirestore = async (
  userId: string,
  wishlistIds: string[]
): Promise<void> => {
  if (!userId) return;
  try {
    const userRef = doc(db, "users", userId);
    await setDoc(
      userRef,
      {
        wishlist: wishlistIds,
        wishlistUpdatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    // Also sync to wishlists/{userId} collection for redundancy & query efficiency
    const wishlistRef = doc(db, "wishlists", userId);
    await setDoc(
      wishlistRef,
      {
        userId,
        productIds: wishlistIds,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn("Could not save wishlist to Firestore:", err);
  }
};

/**
 * Toggle a product ID in user's wishlist in Cloud Firestore
 */
export const toggleProductInWishlistFirestore = async (
  userId: string,
  productId: string
): Promise<string[]> => {
  if (!userId || !productId) return [];
  const current = await fetchUserWishlistFromFirestore(userId);
  let updated: string[];
  if (current.includes(productId)) {
    updated = current.filter((id) => id !== productId);
  } else {
    updated = [...current, productId];
  }
  await saveUserWishlistToFirestore(userId, updated);
  return updated;
};

/**
 * Verifies wishlist product IDs directly against Cloud Firestore `products` collection.
 * Returns only IDs that still exist (plus any IDs that couldn't be verified due to offline error),
 * along with the confirmed deleted/missing `removedIds`.
 */
export const filterExistingWishlistProductIds = async (
  wishlistIds: string[]
): Promise<{ validIds: string[]; removedIds: string[] }> => {
  const uniqueIds = Array.from(
    new Set((wishlistIds || []).map((id) => String(id).trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) {
    return { validIds: [], removedIds: [] };
  }

  const results = await Promise.all(
    uniqueIds.map(async (id) => {
      try {
        const snap = await getDoc(doc(db, "products", id));
        return { id, exists: snap.exists(), verified: true };
      } catch {
        // Network/offline error: do not discard user's saved item
        return { id, exists: true, verified: false };
      }
    })
  );

  const validIds: string[] = [];
  const removedIds: string[] = [];

  for (const res of results) {
    if (res.verified && !res.exists) {
      removedIds.push(res.id);
    } else {
      validIds.push(res.id);
    }
  }

  return { validIds, removedIds };
};

/**
 * Admin cleanup: Removes deleted product IDs from Firestore `wishlists` and `users` documents.
 */
export const removeProductIdsFromAllWishlists = async (
  deletedProductIds: string[]
): Promise<void> => {
  const cleanIds = Array.from(
    new Set((deletedProductIds || []).map((id) => String(id).trim()).filter(Boolean))
  );
  if (cleanIds.length === 0) return;

  const deletedSet = new Set(cleanIds);

  // 1. Clean dedicated `wishlists` collection
  try {
    const wishSnap = await getDocs(collection(db, "wishlists"));
    const tasks: Promise<void>[] = [];
    wishSnap.forEach((docSnap) => {
      const data = docSnap.data() as DocumentData;
      if (Array.isArray(data.productIds)) {
        const filtered = data.productIds.filter(
          (id: unknown) => !deletedSet.has(String(id).trim())
        );
        if (filtered.length !== data.productIds.length) {
          tasks.push(
            updateDoc(docSnap.ref, {
              productIds: filtered,
              updatedAt: serverTimestamp(),
            }).catch(() => {})
          );
        }
      }
    });
    if (tasks.length > 0) await Promise.all(tasks);
  } catch (err) {
    console.warn("Could not batch-clean wishlists collection:", err);
  }

  // 2. Clean `users` collection `wishlist` arrays
  try {
    const usersSnap = await getDocs(collection(db, "users"));
    const tasks: Promise<void>[] = [];
    usersSnap.forEach((docSnap) => {
      const data = docSnap.data() as DocumentData;
      if (Array.isArray(data.wishlist)) {
        const filtered = data.wishlist.filter(
          (id: unknown) => !deletedSet.has(String(id).trim())
        );
        if (filtered.length !== data.wishlist.length) {
          tasks.push(
            updateDoc(docSnap.ref, {
              wishlist: filtered,
              wishlistUpdatedAt: serverTimestamp(),
            }).catch(() => {})
          );
        }
      }
    });
    if (tasks.length > 0) await Promise.all(tasks);
  } catch (err) {
    console.warn("Could not batch-clean users wishlist arrays:", err);
  }
};
