import type { ActionFunctionArgs } from "react-router";
import { FieldValue } from "firebase-admin/firestore";
import {
  getAdminAuth,
  getAdminDb,
  verifyRequestAuth,
  enforceRateLimit,
} from "~/services/firebaseAdmin.server";
import { normalizeRole, type AppRole } from "~/firebase/roles";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405 });
  }

  try {
    enforceRateLimit(request, "admin-staff", 30, 60_000);
    const caller = await verifyRequestAuth(request, { requireAdmin: true });
    if (!caller) {
      return Response.json({ error: "Administrator access required." }, { status: 403 });
    }

    const body = await request.json();
    const intent = String(body?.intent || "");
    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();

    if (intent === "createStaff") {
      const email = String(body?.email || "").trim().toLowerCase();
      const password = String(body?.password || "").trim();
      const displayName = String(body?.displayName || "").trim();
      const role = normalizeRole(body?.role) as AppRole;
      const phoneNumber = String(body?.phoneNumber || "").trim();
      const deliveryAddress = body?.deliveryAddress || {};

      if (!email || password.length < 6 || !displayName) {
        return Response.json(
          { error: "Valid email, display name, and password (min 6 chars) are required." },
          { status: 400 }
        );
      }

      const created = await adminAuth.createUser({
        email,
        password,
        displayName,
      });

      // Set cryptographically signed Custom Claim on Firebase Auth token
      await adminAuth.setCustomUserClaims(created.uid, { role });

      // Persist clean profile in Firestore (NEVER storing plaintext passwords!)
      const profile = {
        uid: created.uid,
        email,
        displayName,
        photoURL: "",
        role,
        phoneNumber,
        deliveryAddress,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        lastLoginAt: FieldValue.serverTimestamp(),
      };
      await adminDb.collection("users").doc(created.uid).set(profile, { merge: true });

      return Response.json({
        success: true,
        profile: {
          uid: created.uid,
          email,
          displayName,
          photoURL: "",
          role,
          phoneNumber,
          deliveryAddress,
        },
      });
    }

    if (intent === "updateRole") {
      const targetUid = String(body?.uid || "").trim();
      const newRole = normalizeRole(body?.role);

      if (!targetUid) {
        return Response.json({ error: "Target user UID is required." }, { status: 400 });
      }
      if (targetUid === caller.uid) {
        return Response.json(
          { error: "You cannot alter your own administrator role." },
          { status: 400 }
        );
      }

      await adminAuth.setCustomUserClaims(targetUid, { role: newRole });
      await adminDb.collection("users").doc(targetUid).set(
        {
          role: newRole,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return Response.json({ success: true, uid: targetUid, role: newRole });
    }

    if (intent === "setPassword") {
      const targetUid = String(body?.uid || "").trim();
      const newPassword = String(body?.newPassword || "").trim();

      if (!targetUid || newPassword.length < 6) {
        return Response.json(
          { error: "Target UID and new password (min 6 chars) are required." },
          { status: 400 }
        );
      }

      await adminAuth.updateUser(targetUid, { password: newPassword });
      await adminDb.collection("users").doc(targetUid).set(
        {
          passwordUpdatedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          // Actively scrub any legacy plaintext password fields if present
          assignedPassword: FieldValue.delete(),
          temporaryPassword: FieldValue.delete(),
        },
        { merge: true }
      );

      return Response.json({ success: true });
    }

    if (intent === "deleteUser") {
      const targetUid = String(body?.uid || "").trim();
      if (!targetUid) {
        return Response.json({ error: "Target UID is required." }, { status: 400 });
      }
      if (targetUid === caller.uid) {
        return Response.json(
          { error: "You cannot delete your own active account." },
          { status: 400 }
        );
      }

      try {
        await adminAuth.deleteUser(targetUid);
      } catch (err: any) {
        // Proceed deleting Firestore doc if Auth record was already absent
        if (err?.code !== "auth/user-not-found") {
          throw err;
        }
      }
      await adminDb.collection("users").doc(targetUid).delete();
      return Response.json({ success: true });
    }

    return Response.json({ error: `Unsupported intent "${intent}".` }, { status: 400 });
  } catch (err: unknown) {
    if (err instanceof Response) return err;
    const error = err as Error;
    console.error("[api.admin.staff] Error:", error);
    return Response.json(
      { error: error?.message || "Staff administration operation failed." },
      { status: 500 }
    );
  }
}
