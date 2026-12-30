import React, { useEffect } from "react";
import { Provider } from "react-redux";
import { store } from "./store";
import {
  subscribeToAuthChanges,
  getUserProfileFromFirestore,
  normalizeRole,
  filterExistingWishlistProductIds,
} from "~/firebase";
import { setUser } from "./features/auth/authSlice";
import { setWishlist, syncWishlistWithFirestore } from "./features/homeSlice";
import { useAppDispatch } from "./hooks/hook";

function AuthSync({ children }: { children: React.ReactNode }) {
  const dispatch = useAppDispatch();

  useEffect(() => {
    const unsubscribe = subscribeToAuthChanges(async (firebaseUser) => {
      if (firebaseUser) {
        try {
          const profile = await getUserProfileFromFirestore(
            firebaseUser.uid,
            firebaseUser.email
          );
          const verifiedRole = normalizeRole(profile?.role);

          dispatch(
            setUser({
              uid: firebaseUser.uid,
              email: firebaseUser.email,
              displayName: profile?.displayName || firebaseUser.displayName,
              photoURL: profile?.photoURL || firebaseUser.photoURL,
              role: verifiedRole,
              phoneNumber: profile?.phoneNumber || null,
              deliveryAddress: profile?.deliveryAddress || null,
            })
          );
        } catch (err) {
          console.warn("Could not load user profile from Firestore:", err);
          dispatch(
            setUser({
              uid: firebaseUser.uid,
              email: firebaseUser.email,
              displayName: firebaseUser.displayName,
              photoURL: firebaseUser.photoURL,
              role: "customer",
            })
          );
        }

        dispatch(syncWishlistWithFirestore(firebaseUser.uid));
      } else {
        dispatch(setUser(null));
        try {
          const rawWishlist =
            typeof window !== "undefined"
              ? localStorage.getItem("silkendrift_wishlist") || localStorage.getItem("fedoll_wishlist")
              : null;
          if (rawWishlist) {
            const parsed = JSON.parse(rawWishlist);
            if (Array.isArray(parsed) && parsed.length > 0) {
              const { validIds, removedIds } = await filterExistingWishlistProductIds(parsed);
              if (removedIds.length > 0) {
                dispatch(setWishlist(validIds));
              }
            }
          }
        } catch {}
      }
    });

    return () => {
      unsubscribe();
    };
  }, [dispatch]);

  return <>{children}</>;
}

export function ReduxProvider({ children }: { children: React.ReactNode }) {
  return (
    <Provider store={store}>
      <AuthSync>{children}</AuthSync>
    </Provider>
  );
}

export default ReduxProvider;
