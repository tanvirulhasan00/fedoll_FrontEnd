import { auth } from "~/firebase/firebase.config";

/**
 * Returns HTTP headers with the current Firebase user's verified ID token
 * (`Authorization: Bearer <token>`) when signed in.
 */
export async function getAuthHeaders(
  extraHeaders?: Record<string, string>,
  forceRefresh = false
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(extraHeaders || {}),
  };

  try {
    const currentUser = auth.currentUser;
    if (currentUser) {
      const idToken = await currentUser.getIdToken(forceRefresh);
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
    }
  } catch (err) {
    console.warn("[getAuthHeaders] Could not fetch Firebase ID token:", err);
  }

  return headers;
}
