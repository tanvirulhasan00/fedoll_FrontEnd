/**
 * One-time CLI bootstrap script to grant a verified Firebase Auth Custom Claim
 * ("admin", "manager", "salesman", or "customer") and sync `users/{uid}.role` in Firestore.
 *
 * Usage:
 *   node scripts/set-admin-claim.mjs owner@silkendrift.com admin
 *
 * Requires GOOGLE_APPLICATION_CREDENTIALS or FIREBASE_SERVICE_ACCOUNT_JSON
 * (or FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) in environment / .env.
 */
import fs from "node:fs";
import path from "node:path";
import { initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

// Load .env if present
const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}

const [, , emailArg, roleArg = "admin"] = process.argv;
const allowedRoles = ["admin", "manager", "salesman", "customer"];

if (!emailArg || !allowedRoles.includes(roleArg)) {
  console.error(
    `Usage: node scripts/set-admin-claim.mjs <user-email> <${allowedRoles.join("|")}>`
  );
  process.exit(1);
}

let credential;
if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON.trim();
  const parsed = JSON.parse(
    raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8")
  );
  credential = cert(parsed);
} else if (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
  credential = cert({
    projectId: process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
  });
} else {
  credential = applicationDefault();
}

const app = initializeApp({
  credential,
  projectId: process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID,
});

const auth = getAuth(app);
const db = getFirestore(app);

const user = await auth.getUserByEmail(emailArg.trim());
await auth.setCustomUserClaims(user.uid, { role: roleArg });
await db.collection("users").doc(user.uid).set(
  {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName || user.email?.split("@")[0] || "Staff",
    role: roleArg,
    updatedAt: FieldValue.serverTimestamp(),
    // Scrub any legacy plaintext password fields
    assignedPassword: FieldValue.delete(),
    temporaryPassword: FieldValue.delete(),
  },
  { merge: true }
);

console.log(
  `Successfully set custom claim & Firestore role "${roleArg}" for ${user.email} (uid=${user.uid}).`
);
console.log("The user should sign out and sign back in to refresh their ID token claims.");
