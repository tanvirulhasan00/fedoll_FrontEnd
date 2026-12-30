import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/main_routes.tsx"),
  route("blogs", "routes/blogs.tsx"),
  route("blogs/:id", "routes/blog-detail.tsx"),
  route("about-us", "routes/about-us.tsx"),
  route("contact-us", "routes/contact-us.tsx"),
  route("products", "routes/products.tsx"),
  route("products/:id", "routes/product-detail.tsx"),
  route("trial-room", "routes/trial-room.tsx"),
  route("profile", "routes/profile.tsx"),
  route("checkout", "routes/checkout.tsx"),
  route("track-order", "routes/track-order.tsx"),
  route("privacy-policy", "routes/privacy-policy.tsx"),
  route("terms-of-service", "routes/terms-of-service.tsx"),
  route("security-compliance", "routes/security-compliance.tsx"),
  route("size-guide", "routes/size-guide.tsx"),
  route("returns-and-exchanges", "routes/returns-and-exchanges.tsx"),
  route("user-guide", "routes/user-guide.tsx"),

  // True HTTP 301 canonical redirects for legacy / duplicate URL aliases
  route("product/:id", "routes/redirect.canonical.ts", { id: "redirect-product" }),
  route("contact", "routes/redirect.canonical.ts", { id: "redirect-contact" }),
  route("privacy", "routes/redirect.canonical.ts", { id: "redirect-privacy" }),
  route("terms", "routes/redirect.canonical.ts", { id: "redirect-terms" }),
  route("security", "routes/redirect.canonical.ts", { id: "redirect-security" }),
  route("size-guide-and-fit-advice", "routes/redirect.canonical.ts", { id: "redirect-size-guide" }),
  route("fit-advice", "routes/redirect.canonical.ts", { id: "redirect-fit-advice" }),
  route("returns", "routes/redirect.canonical.ts", { id: "redirect-returns" }),
  route("exchanges", "routes/redirect.canonical.ts", { id: "redirect-exchanges" }),
  route("return-policy", "routes/redirect.canonical.ts", { id: "redirect-return-policy" }),
  route("order/checkout", "routes/redirect.canonical.ts", { id: "redirect-checkout" }),
  route("dashboard", "routes/redirect.canonical.ts", { id: "redirect-dashboard" }),
  route("help", "routes/redirect.canonical.ts", { id: "redirect-help" }),
  route("manual", "routes/redirect.canonical.ts", { id: "redirect-manual" }),

  // Admin portal
  route("admin", "routes/admin.tsx"),
  route("admin/products/new", "routes/admin-product-form.tsx"),
  route("admin/products/add", "routes/admin-product-form.tsx", { id: "admin-product-add-alias" }),
  route("admin/products/:id/edit", "routes/admin-product-form.tsx", { id: "admin-product-edit" }),
  route("admin/products/edit/:id", "routes/admin-product-form.tsx", { id: "admin-product-edit-alias" }),

  // Crawl & Health
  route("sitemap.xml", "routes/sitemap[.]xml.ts"),
  route("api/health", "routes/api.health.ts"),

  // Server APIs
  route("api/admin/staff", "routes/api.admin.staff.ts"),
  route("api/media/upload", "routes/api.media.upload.ts"),
  route("api/checkout", "routes/api.checkout.ts"),
  route("api/orders/track", "routes/api.orders.track.ts"),
  route("api/orders/receipt", "routes/api.orders.receipt.ts"),
  route("api/coupons/validate", "routes/api.coupons.validate.ts"),
  route("api/ai/create-overlay", "routes/api.ai.create-overlay.ts"),
  route("api/ai/virtual-try-on", "routes/api.ai.virtual-try-on.ts"),
  route("api/bkash/create-payment", "routes/api.bkash.create-payment.ts"),
  route("api/bkash/callback", "routes/api.bkash.callback.ts"),
  route("api/bkash/test-connection", "routes/api.bkash.test-connection.ts"),
  route("api/courier/book", "routes/api.courier.book.ts"),
  route("api/courier/fraud-check", "routes/api.courier.fraud-check.ts"),
  route("api/webhooks/courier", "routes/api.webhooks.courier.ts"),
] satisfies RouteConfig;
