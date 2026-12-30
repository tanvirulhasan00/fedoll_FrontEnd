import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  updatePassword,
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  updateProfile,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  type User,
  type NextOrObserver,
} from "firebase/auth";
import {
  doc,
  setDoc,
  getDoc,
  getDocs,
  collection,
  serverTimestamp,
  type DocumentData,
} from "firebase/firestore";
import { auth, db } from "./firebase.config";
import { type AppRole, normalizeRole, isStaffRole } from "./roles";
import { getAuthHeaders } from "~/lib/authHeaders";

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: "select_account",
});

export interface FirestoreUserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: AppRole | string;
  phoneNumber?: string;
  deliveryAddress?: {
    street?: string;
    city?: string;
    subDistrict?: string;
    district?: string;
    postalCode?: string;
  };
  passwordUpdatedAt?: string | unknown;
  createdAt?: string | unknown;
  lastLoginAt?: string | unknown;
}

/**
 * Reads the cryptographically signed `role` custom claim from the active Firebase ID token.
 */
export const getVerifiedClaimRole = async (
  user?: User | null,
  forceRefresh = false
): Promise<AppRole> => {
  const target = user || auth.currentUser;
  if (!target) return "customer";
  try {
    const tokenResult = await target.getIdTokenResult(forceRefresh);
    return normalizeRole(tokenResult?.claims?.role as string | undefined);
  } catch {
    return "customer";
  }
};

/**
 * Sync signed-in user profile to Cloud Firestore `users/{uid}`.
 * SECURITY: New profiles always default to `"customer"`; client callers can NEVER elevate `role`.
 */
export const syncUserToFirestore = async (
  user: User,
  additionalData?: Partial<FirestoreUserProfile>
): Promise<FirestoreUserProfile> => {
  const targetEmail = (user.email || additionalData?.email || "").trim().toLowerCase();
  const claimRole = await getVerifiedClaimRole(user);

  const fallbackProfile: FirestoreUserProfile = {
    uid: user.uid,
    email: targetEmail,
    displayName: user.displayName || targetEmail.split("@")[0] || "Customer",
    photoURL: user.photoURL || "",
    role: claimRole,
    phoneNumber: additionalData?.phoneNumber || "",
    deliveryAddress: additionalData?.deliveryAddress || {},
  };

  try {
    const userRef = doc(db, "users", user.uid);
    const snap = await getDoc(userRef);

    if (snap.exists()) {
      const existing = snap.data() as DocumentData;
      const dbRole = normalizeRole(existing.role as string | undefined);
      const effectiveRole: AppRole = isStaffRole(claimRole) ? claimRole : dbRole;

      const safeUpdate = {
        uid: user.uid,
        email: targetEmail || existing.email || "",
        displayName:
          user.displayName || existing.displayName || fallbackProfile.displayName,
        photoURL: user.photoURL || existing.photoURL || "",
        phoneNumber: existing.phoneNumber || additionalData?.phoneNumber || "",
        deliveryAddress:
          existing.deliveryAddress || additionalData?.deliveryAddress || {},
        lastLoginAt: serverTimestamp(),
      };

      // Do NOT write `role` from client update — rules forbid client role mutation
      await setDoc(userRef, safeUpdate, { merge: true });

      return {
        ...safeUpdate,
        role: effectiveRole,
      };
    }

    const newCustomerDoc = {
      uid: user.uid,
      email: targetEmail,
      displayName: fallbackProfile.displayName,
      photoURL: fallbackProfile.photoURL,
      role: "customer" as AppRole,
      phoneNumber: additionalData?.phoneNumber || "",
      deliveryAddress: additionalData?.deliveryAddress || {},
      createdAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
    };

    await setDoc(userRef, newCustomerDoc, { merge: true });

    return {
      ...fallbackProfile,
      role: isStaffRole(claimRole) ? claimRole : "customer",
    };
  } catch (err) {
    console.warn("Could not sync user to Firestore:", err);
    return fallbackProfile;
  }
};

/**
 * Fetch a user profile from Firestore by UID, resolving authoritative role from
 * Firebase Auth custom claims first, then the server-controlled Firestore `users/{uid}.role`.
 */
export const getUserProfileFromFirestore = async (
  uid: string,
  fallbackEmail?: string | null
): Promise<FirestoreUserProfile | null> => {
  const claimRole =
    auth.currentUser && auth.currentUser.uid === uid
      ? await getVerifiedClaimRole(auth.currentUser)
      : "customer";

  try {
    const userRef = doc(db, "users", uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data();
      const dbRole = normalizeRole(data.role as string | undefined);
      const effectiveRole: AppRole = isStaffRole(claimRole) ? claimRole : dbRole;

      return {
        uid,
        email: data.email || fallbackEmail || "",
        displayName: data.displayName || "",
        photoURL: data.photoURL || "",
        role: effectiveRole,
        phoneNumber: data.phoneNumber || "",
        deliveryAddress: data.deliveryAddress || {},
      };
    }

    if (fallbackEmail) {
      return {
        uid,
        email: fallbackEmail,
        displayName: fallbackEmail.split("@")[0] || "Customer",
        photoURL: "",
        role: claimRole,
        phoneNumber: "",
        deliveryAddress: {},
      };
    }

    return null;
  } catch (error) {
    console.warn("Failed to fetch user profile from Firestore:", error);
    if (fallbackEmail) {
      return {
        uid,
        email: fallbackEmail,
        displayName: fallbackEmail.split("@")[0] || "Customer",
        photoURL: "",
        role: claimRole,
        phoneNumber: "",
        deliveryAddress: {},
      };
    }
    return null;
  }
};

/**
 * Update non-privileged customer profile fields in Firestore (never touches `role`).
 */
export const updateUserProfileInFirestore = async (
  uid: string,
  updates: Partial<FirestoreUserProfile>
): Promise<boolean> => {
  try {
    const { role: _ignoredRole, ...safeUpdates } = updates;
    const userRef = doc(db, "users", uid);
    await setDoc(
      userRef,
      {
        ...safeUpdates,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return true;
  } catch (error) {
    console.error("Error updating user profile in Firestore:", error);
    throw error;
  }
};

export const signInWithGoogle = async (rememberMe: boolean = true) => {
  if (typeof window !== "undefined") {
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
    } catch (pErr) {
      console.warn("Could not set Google auth persistence:", pErr);
    }
  }
  const result = await signInWithPopup(auth, googleProvider);
  let profile: FirestoreUserProfile | null = null;
  if (result.user) {
    profile = await syncUserToFirestore(result.user);
  }
  return { ...result, profile };
};

export const registerWithEmail = async (
  email: string,
  password: string,
  displayName?: string
) => {
  const result = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName && result.user) {
    await updateProfile(result.user, { displayName });
  }
  let profile: FirestoreUserProfile | null = null;
  if (result.user) {
    profile = await syncUserToFirestore(result.user);
  }
  return { ...result, profile };
};

export const loginWithEmail = async (
  email: string,
  password: string,
  rememberMe: boolean = true
) => {
  if (typeof window !== "undefined") {
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
    } catch (pErr) {
      console.warn("Could not set email auth persistence:", pErr);
    }
  }
  const result = await signInWithEmailAndPassword(auth, email, password);
  let profile: FirestoreUserProfile | null = null;
  if (result.user) {
    profile = await syncUserToFirestore(result.user);
  }
  return { ...result, profile };
};

export const resetPassword = (email: string) => {
  return sendPasswordResetEmail(auth, email);
};

export const logout = () => {
  return signOut(auth);
};

export const subscribeToAuthChanges = (callback: NextOrObserver<User>) => {
  return onAuthStateChanged(auth, callback);
};

export const formatAuthError = (error: unknown): string => {
  if (!error || typeof error !== "object") {
    return "An unknown error occurred.";
  }

  const err = error as { code?: string; message?: string };
  switch (err.code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Invalid email or password. Please try again.";
    case "auth/email-already-in-use":
      return "An account with this email address already exists.";
    case "auth/weak-password":
      return "Password is too weak. Please use at least 6 characters.";
    case "auth/invalid-email":
      return "Please provide a valid email address.";
    case "auth/popup-closed-by-user":
      return "Sign-in popup was closed before completion.";
    case "auth/popup-blocked":
      return "Sign-in popup was blocked by your browser. Please allow popups.";
    case "auth/network-request-failed":
      return "Network error. Please check your internet connection.";
    case "auth/too-many-requests":
      return "Too many failed attempts. Please try again later.";
    default:
      return err.message || "Authentication failed. Please try again.";
  }
};

export {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  updateProfile,
  onAuthStateChanged,
};

/**
 * Staff: Fetch registered users from Firestore (strictly excludes any password fields).
 */
export const fetchAllCustomersFromFirestore = async (): Promise<
  FirestoreUserProfile[]
> => {
  try {
    const colRef = collection(db, "users");
    const snap = await getDocs(colRef);
    if (!snap.empty) {
      return snap.docs.map((d) => {
        const data = d.data();
        return {
          uid: d.id,
          email: data.email || "",
          displayName: data.displayName || "Customer",
          photoURL: data.photoURL || "",
          role: normalizeRole(data.role as string | undefined),
          phoneNumber: data.phoneNumber || "",
          deliveryAddress: data.deliveryAddress || {},
          createdAt: data.createdAt,
          lastLoginAt: data.lastLoginAt,
        };
      });
    }
  } catch (err) {
    console.warn("Could not fetch customers from Firestore:", err);
  }
  return [];
};

async function callAdminStaffApi(payload: Record<string, unknown>) {
  const headers = await getAuthHeaders();
  const res = await fetch("/api/admin/staff", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data?.error) {
    throw new Error(data?.error || "Administrator action failed.");
  }
  return data;
}

/**
 * Admin: Update customer or staff role via server-verified Firebase Admin Custom Claims.
 */
export const updateCustomerRoleInFirestore = async (
  uid: string,
  role: AppRole | string
): Promise<boolean> => {
  await callAdminStaffApi({ intent: "updateRole", uid, role });
  return true;
};

/**
 * Admin: Delete user account via Firebase Admin SDK (removes both Auth user & Firestore profile).
 */
export const deleteCustomerInFirestore = async (uid: string): Promise<boolean> => {
  await callAdminStaffApi({ intent: "deleteUser", uid });
  return true;
};

export const deleteUserInFirestore = deleteCustomerInFirestore;
export const updateUserAccountInFirestore = updateUserProfileInFirestore;

/**
 * Change currently authenticated user's password in live Firebase Auth.
 */
export const changeCurrentUserPassword = async (
  newPassword: string
): Promise<boolean> => {
  if (!auth.currentUser) {
    throw new Error("No authenticated user is currently signed in.");
  }
  await updatePassword(auth.currentUser, newPassword);
  try {
    await updateUserProfileInFirestore(auth.currentUser.uid, {
      passwordUpdatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn("Could not record password timestamp in Firestore:", err);
  }
  return true;
};

/**
 * Admin: Update a user's live Firebase Auth password securely server-side
 * and/or send an official Firebase password reset email. NEVER writes plaintext passwords to Firestore.
 */
export const adminSetUserPasswordOrReset = async (
  targetUid: string,
  targetEmail: string,
  newPassword?: string,
  sendEmail: boolean = false
): Promise<{ emailSent: boolean; passwordSaved: boolean }> => {
  let emailSent = false;
  let passwordSaved = false;

  if (newPassword && newPassword.trim().length >= 6) {
    await callAdminStaffApi({
      intent: "setPassword",
      uid: targetUid,
      newPassword: newPassword.trim(),
    });
    passwordSaved = true;
  }

  if (sendEmail && targetEmail) {
    await sendPasswordResetEmail(auth, targetEmail);
    emailSent = true;
  }

  return { emailSent, passwordSaved };
};

/**
 * Admin: Create a new staff account securely server-side via Firebase Admin SDK
 * with cryptographically signed Custom Claims and zero plaintext password storage.
 */
export const adminCreateStaffAccount = async (params: {
  email: string;
  password: string;
  displayName: string;
  role: "manager" | "salesman" | "admin";
  phoneNumber?: string;
  deliveryAddress?: {
    street?: string;
    city?: string;
    subDistrict?: string;
    district?: string;
    postalCode?: string;
  };
}): Promise<FirestoreUserProfile> => {
  const res = await callAdminStaffApi({
    intent: "createStaff",
    ...params,
  });
  return res.profile as FirestoreUserProfile;
};
