# SilkenDrift Bangladesh — Administrator & Staff Operations Manual

This manual covers setup, security, role permissions, and daily operations for **Administrators (Store Owners)**, **Operations Managers**, and **Sales Representatives**.

---

## 1. Staff Roles & Permission Matrix

Privileges are enforced server-side via **Firebase Auth Custom Claims** and **`firestore.rules`** (never via client-only checks or email prefixes).

| Capability / Admin Section | Administrator (`admin`) | Operations Manager (`manager`) | Sales Representative (`salesman`) |
| :--- | :---: | :---: | :---: |
| **Overview** (KPIs, P&L / COGS, CSV Export) | Full | Full | View |
| **Orders & Returns** (Fulfillment, Steadfast/Pathao Booking, COD Risk) | Full | Full | Full (cannot modify paid bKash fields) |
| **Catalog & Stock** (Products, Categories, Stock Ledger) | Create / Edit / Delete | Create / Edit / Restock | Read / Lookup Stock |
| **Customers** (Shopper Directory) | View / Manage | View | View |
| **Marketing** (Coupons & Campaign Banners) | Full | Full | No Access |
| **Reviews & Inbox** (Moderation, Replies, Inquiries) | Full | Full | Reply & Moderate |
| **Payments & Couriers** (bKash Settings, Payment Ledger, Shipping) | Full (bKash config = Admin only) | Shipping & Ledger View | No Access |
| **Settings & Staff** (Store Profile, Trial Room Toggle, Staff Roles) | Full (cannot self-delete) | Own + Salesman profile only | Own profile only |

---

## 2. First-Time Store Owner Launch Checklist

Complete these 4 steps once before opening to live traffic:

### Step A — Configure Server Environment Variables
Copy `.env.example` to `.env` (or configure secrets in Cloud Run / Railway / Render / VPS):
- **Firebase Client (`VITE_FIREBASE_*`)**: Public web app credentials.
- **Firebase Admin SDK (Server-only)**: Provide `FIREBASE_SERVICE_ACCOUNT_JSON` (raw or base64 JSON), OR `GOOGLE_APPLICATION_CREDENTIALS`, OR `FIREBASE_PROJECT_ID` + `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`.
- **bKash Tokenized Checkout**: `BKASH_ENABLED`, `BKASH_SANDBOX` (`true` for sandbox, `false` for live), `BKASH_APP_KEY`, `BKASH_APP_SECRET`, `BKASH_USERNAME`, `BKASH_PASSWORD`, `BKASH_BASE_URL`.
- **Bangladesh Couriers**: `STEADFAST_API_KEY` + `STEADFAST_SECRET_KEY`, and/or `PATHAO_CLIENT_ID` + `PATHAO_CLIENT_SECRET` + `PATHAO_USERNAME` + `PATHAO_PASSWORD` + `PATHAO_STORE_ID`, plus `COURIER_WEBHOOK_SECRET`.
- **Security & Scaling (Recommended)**: `SITE_URL`, `ORDER_RECEIPT_SECRET`, `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`.
- **Notifications & Analytics (Optional)**: `RESEND_API_KEY`, `BD_SMS_API_URL` + `BD_SMS_API_KEY`, `ADMIN_TELEGRAM_BOT_TOKEN` + `ADMIN_TELEGRAM_CHAT_ID`, `VITE_GA4_MEASUREMENT_ID`, `VITE_META_PIXEL_ID` + `META_CAPI_ACCESS_TOKEN`, `SENTRY_DSN` / `VITE_SENTRY_DSN`.

### Step B — Grant Your Owner Account the `admin` Custom Claim
1. First register your owner account normally on the storefront (or create it in Firebase Console -> Authentication).
2. Run the bootstrap script from the project root:
   ```bash
   node scripts/set-admin-claim.mjs owner@silkendrift.com admin
   ```
3. Sign out and sign back in (or click **Refresh Staff Claims** on `/admin`) so your Firebase ID token picks up the signed `admin` claim.

### Step C — Deploy Firestore & Storage Security Rules
```bash
firebase deploy --only firestore:rules --dry-run
firebase deploy --only firestore:rules,storage
```

### Step D — Optional Dev Seed & Health Check Verification
- To seed starter categories, sample products, and starter coupons into a **non-production** project:
  ```bash
  npm run seed:dev
  ```
- Verify live deployment readiness at `GET /api/health` (returns boolean integration readiness flags with zero secret values) and run the automated smoke test:
  ```bash
  npm run build && npm run test:smoke
  ```

---

## 3. Daily Operations Guide (All 8 Admin Sections)

Access the dashboard at **`/admin`**. Every tab is lazy-loaded on demand for fast performance.

### 3.1 Overview (`?tab=overview`)
- **KPIs**: Monitor Gross Revenue, Pending/In-Prep Orders, Catalog Size & Low-Stock Alerts, and Registered Customers.
- **Profit & Loss (COGS & Fees)**: Automatically calculates Estimated COGS (from each product's private `Unit Cost / COGS` field), bKash gateway fees (~1.5%), Cancelled order totals, and **Estimated Net Profit & Net Margin %**.
- **Export Orders CSV**: Click **Export Orders CSV** in the top banner to download a formula-safe spreadsheet for accounting or VAT filing.

### 3.2 Orders & Returns (`?tab=orders`)
Contains two sub-tabs: **Orders & Couriers** and **Returns & Exchanges**.

**Daily Fulfillment Workflow:**
1. Filter by `Placed` or `Cancel Requests`, and open an order by clicking **Manage**.
2. **For Cash on Delivery (COD) Orders**: Click **Check COD Risk** to inspect the buyer's delivery history and risk level (`LOW`, `MEDIUM`, `HIGH`, `NEW`). For high-risk repeat returners, call the buyer to confirm before shipping.
3. **Advance Status**: Move order `Placed` → `Confirmed` → `Processing` as garments are quality-checked and packed.
4. **Book Real Courier (1 Click)**:
   - Click **Book Steadfast** (Packzy API) OR **Book Pathao** (Hermes API).
   - The server dispatches parcel details, stores the real **Consignment / Tracking ID**, transitions the order to `Shipped`, and triggers SMS/Email dispatch notifications automatically.
   - Configure your Steadfast / Pathao merchant portal webhook URL to:
     ```
     https://yourdomain.com/api/webhooks/courier?token=<COURIER_WEBHOOK_SECRET>
     ```
     so `Delivered` and `Returned` updates sync back into SilkenDrift automatically!
5. **Print Labels & Invoices**: Print the **Packaging Sticker** (for the parcel bag) or **Customer Invoice** directly from the order modal.
6. **Cancellation & Return Requests**: Review pending cancellation requests (available only before `Shipped`) or switch to the **Returns & Exchanges** sub-tab to approve exchanges, assign reverse pickups, or record refunds.

### 3.3 Catalog & Stock (`?tab=catalog`)
Contains three sub-tabs: **Products**, **Categories**, and **Inventory & Stock**.

- **Adding / Editing a Product (`/admin/products/new`)**:
  1. Fill Title, Category, Material, Fit, Description, Selling Price (৳), Optional Original Price (৳), **Unit Cost / COGS (৳)** (private, powers Net Profit), and optional **SEO URL Slug** (auto-generated from title if blank).
  2. Upload images (optimized WebP via `/api/media/upload` or CDN URLs) and configure Color Swatches × Sizes in the **Variant Matrix** with per-variant stock counts.
  3. **2D Virtual Trial Room Setup**:
     - Toggle **Enable in Trial Room**, select slot (`Top/Outerwear`, `Bottoms`, `Footwear`, `Headwear`, `Eyewear`), and compatible avatars (`Male`, `Female`, `Child`).
     - Click **AI Overlay Studio** to remove backgrounds cleanly using either **Free Neural Background Removal** (on-device ISNet + Brush Touch-Up) or **AI Ghost-Mannequin Generation** (requires `GEMINI_API_KEY` with billing enabled).
- **Inventory & Stock Ledger (`sub=inventory`)**:
  - View live variant availability, low-stock alerts (`≤ 5 pcs`), and click **Restock** to record an immutable audited stock intake entry in `stock_movements`.

### 3.4 Customers (`?tab=customers`)
- Search retail shoppers by name, email, or phone number, inspect delivery addresses, and view customer history.

### 3.5 Marketing (`?tab=marketing`)
- **Promo Codes & Coupons (`sub=coupons`)**: Create percentage (`WELCOME10`), fixed-amount, shipping-discount, or free-shipping (`FREEDELIVERY`) vouchers with minimum order thresholds, expiry dates, and usage limits. All coupons are verified strictly server-side during checkout.
- **Campaign Banners (`sub=banners`)**: Publish homepage hero slides and promotional spotlight banners.

### 3.6 Reviews & Inbox (`?tab=reviews`)
- **Customer Reviews (`sub=reviews`)**: Publish/hide submitted product reviews and post official SilkenDrift atelier responses.
- **Customer Inquiries (`sub=messages`)**: Read and resolve messages submitted through `/contact-us`.

### 3.7 Payments & Couriers (`?tab=finance`)
- **Payments & bKash (`sub=payments`)**:
  - Inspect verified bKash `TrxID` receipts and COD settlement records in the **Transactions Ledger**.
  - **Admin-Only Gateway Settings**: Toggle bKash / COD availability, switch between **Sandbox** and **Live Production**, update credentials (saved exclusively to server-private `store_settings/payment`, never exposed to browsers), and run **Test Connection**.
- **Shipping & Couriers (`sub=shipping`)**:
  - Manage courier providers, Inside Dhaka fee, Outside Dhaka fee, and Free Shipping Threshold (used live by `POST /api/checkout`).

### 3.8 Settings & Staff (`?tab=settings`)
- **Store Settings (`sub=store`)**: Update store name, tagline, support phone/email, headquarters address, currency/order prefix, announcement ribbon, and instantly toggle the **2D Virtual Trial Room ON/OFF** for shoppers.
- **Staff & Roles (`sub=staff`)**:
  - **Administrator Only**: Create new Manager / Salesman / Admin accounts, promote/demote roles (updates Firebase Auth Custom Claims immediately via `POST /api/admin/staff`), set new passwords directly via Firebase Admin Auth (zero plaintext passwords stored in Firestore), or permanently delete former staff accounts.

---

## 4. Security & Troubleshooting Playbook

| Scenario | Recommended Action |
| :--- | :--- |
| **Staff member left the company** | Go to **Settings & Staff → Staff & Roles**, demote role to `customer` or delete the account. Firebase Custom Claims revoke API & Firestore write access immediately on token refresh. |
| **bKash customer says money was deducted, order shows pending** | Check **Payments & Couriers → Transactions Ledger** and bKash Merchant Portal using the `orderNumber` or `paymentID`. Do not manually edit `paymentStatus` without confirming settlement in bKash Portal. |
| **Customer cancelled bKash popup** | `/api/bkash/callback` automatically marks payment cancelled and atomically restores reserved variant stock (`stockDeducted` idempotency flag prevents double restoration). |
| **Steadfast / Pathao booking fails** | Verify `STEADFAST_API_KEY`/`SECRET_KEY` or `PATHAO_*` env vars via `GET /api/health` (`steadfastConfigured: true` / `pathaoConfigured: true`) and confirm the recipient address has a valid 11-digit BD phone number. |
| **Pre-deploy verification** | Always run `npm run typecheck && npm run build && npm run test:smoke` before deploying a new release. |
