import React, { useEffect } from "react";
import { Provider } from "react-redux";
import { store } from "./store";
import {
  subscribeToAuthChanges,
  getUserProfileFromFirestore,
  inferRoleFromEmail,
  isStaffRole,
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
        // Fetch verified user profile including admin/customer role from Firestore
        try {
          const profile = await getUserProfileFromFirestore(
            firebaseUser.uid,
            firebaseUser.email
          );
          const rawRole = profile?.role;
          const verifiedRole =
            rawRole && isStaffRole(rawRole)
              ? normalizeRole(rawRole)
              : inferRoleFromEmail(firebaseUser.email, rawRole);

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
          const fallbackRole = inferRoleFromEmail(firebaseUser.email, "customer");
          dispatch(
            setUser({
              uid: firebaseUser.uid,
              email: firebaseUser.email,
              displayName: firebaseUser.displayName,
              photoURL: firebaseUser.photoURL,
              role: fallbackRole,
            })
          );
        }

        // Sync and merge user's dynamic wishlist from Cloud Firestore
        dispatch(syncWishlistWithFirestore(firebaseUser.uid));
      } else {
        dispatch(setUser(null));
        // Validate local wishlist against Firestore so deleted products don't linger for guests
        try {
          const rawWishlist =
            typeof window !== "undefined" ? localStorage.getItem("fedoll_wishlist") : null;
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
