#!/usr/bin/env node
/**
 * Dev / Staging Firestore Seed Script for SilkenDrift
 *
 * Intentionally seeds baseline categories, sample garments (with slugs & COGS),
 * shipping defaults, and starter coupons via Firebase Admin SDK.
 *
 * Usage:
 *   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json node scripts/seed-dev.mjs
 *
 * Safety:
 *   - Uses `merge: true` so it will NOT wipe existing production documents.
 *   - Refuses to run when NODE_ENV === "production" unless `--force` is passed.
 */

import { initializeApp, cert, applicationDefault, getApps } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

if (process.env.NODE_ENV === "production" && !process.argv.includes("--force")) {
  console.error("Refusing to seed when NODE_ENV=production. Pass --force to override.");
  process.exit(1);
}

function initAdmin() {
  if (getApps().length > 0) return;
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    const parsed = JSON.parse(
      rawJson.startsWith("{") ? rawJson : Buffer.from(rawJson, "base64").toString("utf8")
    );
    initializeApp({ credential: cert(parsed) });
    return;
  }
  if (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    initializeApp({
      credential: cert({
        projectId: process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
      }),
    });
    return;
  }
  initializeApp({ credential: applicationDefault() });
}

const SAMPLE_CATEGORIES = [
  { id: "cat-denim", name: "Denim", slug: "denim", tagline: "Shuttle-loom selvedge denim", order: 1 },
  { id: "cat-hoodies", name: "Hoodies & Fleece", slug: "hoodies-fleece", tagline: "420GSM combed fleece", order: 2 },
  { id: "cat-shirts", name: "Shirts & Tops", slug: "shirts-tops", tagline: "Breathable everyday tailoring", order: 3 },
  { id: "cat-trousers", name: "Trousers & Bottoms", slug: "trousers-bottoms", tagline: "Relaxed & tailored fits", order: 4 },
];

const SAMPLE_PRODUCTS = [
  {
    id: "prod-selvedge-chore-jacket",
    slug: "14oz-selvedge-denim-chore-jacket",
    name: "14oz Selvedge Denim Chore Jacket",
    categoryId: "cat-denim",
    category: "Denim",
    price: 3200,
    costPrice: 1450,
    originalPrice: 3800,
    badge: "Trending",
    sku: "SD-DN-001",
    stockCount: 25,
    inStock: true,
    isFeatured: true,
    rating: 4.8,
    reviewCount: 0,
    sizes: ["S", "M", "L", "XL"],
    colors: [{ name: "Deep Indigo", hex: "#1e3a8a" }],
    images: [
      "https://images.unsplash.com/photo-1582552938357-32b906df40cb?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Crafted from 14oz shuttle-loom raw cotton selvedge denim with triple-needle reinforced seams and brass hardware.",
  },
  {
    id: "prod-heavyweight-fleece-hoodie",
    slug: "420gsm-heavyweight-boxy-hoodie",
    name: "420GSM Heavyweight Boxy Hoodie",
    categoryId: "cat-hoodies",
    category: "Hoodies & Fleece",
    price: 2450,
    costPrice: 1050,
    originalPrice: 2900,
    badge: "Best Seller",
    sku: "SD-HD-002",
    stockCount: 40,
    inStock: true,
    isFeatured: true,
    rating: 4.9,
    reviewCount: 0,
    sizes: ["S", "M", "L", "XL"],
    colors: [{ name: "Charcoal", hex: "#1f2937" }],
    images: [
      "https://images.unsplash.com/photo-1556821840-3a63f95609a7?auto=format&fit=crop&w=800&q=80",
    ],
    description:
      "Export-grade 420GSM brushed French terry cotton hoodie with drop shoulders and double-lined structured hood.",
  },
];

const SAMPLE_COUPONS = [
  {
    id: "coupon-welcome10",
    code: "WELCOME10",
    description: "10% off your first SilkenDrift order",
    discountType: "percentage",
    discountPercent: 10,
    minOrderAmount: 1000,
    active: true,
    usedCount: 0,
  },
  {
    id: "coupon-freedelivery",
    code: "FREEDELIVERY",
    description: "Free standard courier delivery across Bangladesh on orders ৳2,000+",
    discountType: "free_shipping",
    minOrderAmount: 2000,
    active: true,
    usedCount: 0,
  },
];

async function run() {
  initAdmin();
  const db = getFirestore();

  const batch = db.batch();

  for (const cat of SAMPLE_CATEGORIES) {
    batch.set(
      db.collection("product_categories").doc(cat.id),
      { ...cat, updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
  }

  for (const prod of SAMPLE_PRODUCTS) {
    batch.set(
      db.collection("products").doc(prod.id),
      { ...prod, updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
  }

  for (const coupon of SAMPLE_COUPONS) {
    batch.set(
      db.collection("coupons").doc(coupon.id),
      { ...coupon, updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
  }

  batch.set(
    db.collection("store_settings").doc("shipping"),
    {
      standardInsideDhaka: 70,
      standardOutsideDhaka: 130,
      freeShippingThreshold: 5000,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  await batch.commit();
  console.log(
    `Seeded ${SAMPLE_CATEGORIES.length} categories, ${SAMPLE_PRODUCTS.length} products, ${SAMPLE_COUPONS.length} coupons, and shipping settings.`
  );
}

run().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
