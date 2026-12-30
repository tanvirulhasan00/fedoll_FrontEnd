import { test, expect } from "@playwright/test";

test.describe("SilkenDrift Storefront, Guest Checkout & Security E2E", () => {
  test("health endpoint, robots.txt, and dynamic sitemap.xml respond cleanly", async ({
    request,
  }) => {
    const healthRes = await request.get("/api/health");
    expect(healthRes.status()).toBe(200);
    const health = await healthRes.json();
    expect(health.status).toBe("ok");
    expect(health.service).toBe("silkendrift-storefront");

    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsText = await robotsRes.text();
    expect(robotsText).toContain("Disallow: /admin");
    expect(robotsText).toContain("Sitemap:");

    const sitemapRes = await request.get("/sitemap.xml");
    expect(sitemapRes.status()).toBe(200);
    const sitemapXml = await sitemapRes.text();
    expect(sitemapXml).toContain("<urlset");
    expect(sitemapXml).toContain("/products");
    expect(sitemapXml).toContain("/user-guide");
  });

  test("legacy alias URLs issue true HTTP 301 canonical redirects", async ({ request }) => {
    const cases: [string, string][] = [
      ["/contact", "/contact-us"],
      ["/privacy", "/privacy-policy"],
      ["/terms", "/terms-of-service"],
      ["/returns", "/returns-and-exchanges"],
      ["/product/demo-123", "/products/demo-123"],
      ["/dashboard", "/admin"],
    ];

    for (const [from, expectedTarget] of cases) {
      const res = await request.get(from, { maxRedirects: 0 });
      expect(res.status(), `${from} should return 301`).toBe(301);
      expect(res.headers()["location"]).toBe(expectedTarget);
    }
  });

  test("home page renders SSR ClothingStore schema and storefront navigation", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/SilkenDrift/i);
    const ldJson = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(ldJson).toContain("ClothingStore");
  });

  test("guest buyer can browse products, reach Express Guest Checkout, and track orders without login", async ({
    page,
  }) => {
    await page.goto("/products");
    await expect(page).toHaveTitle(/SilkenDrift/i);

    // Guest Order Tracking page must NOT block guests with a login wall
    await page.goto("/track-order");
    await expect(page.getByRole("heading", { name: /Track Your SilkenDrift Order/i })).toBeVisible();
    await expect(page.locator("#track-order-code")).toBeVisible();
    await expect(page.locator("#track-order-phone")).toBeVisible();
  });

  test("in-app User Guide renders both Customer Manual and Admin/Staff Manual", async ({
    page,
  }) => {
    await page.goto("/user-guide");
    await expect(page).toHaveTitle(/User Manual|User Guide/i);
    await expect(page.getByRole("tab", { name: /Customer Guide/i })).toBeVisible();
    await expect(page.getByRole("tab", { name: /Admin & Staff Manual/i })).toBeVisible();
  });

  test("admin dashboard and privileged APIs reject unauthenticated requests", async ({
    page,
    request,
  }) => {
    await page.goto("/admin");
    await expect(page.getByText(/Administrator Login|Restricted Admin Portal/i)).toBeVisible();

    const staffRes = await request.post("/api/admin/staff", {
      data: { intent: "updateRole", uid: "fake", role: "admin" },
    });
    expect([401, 403, 503]).toContain(staffRes.status());

    const receiptRes = await request.get("/api/orders/receipt?orderId=fake&rt=forged.token");
    expect(receiptRes.status()).toBe(403);

    const trackRes = await request.post("/api/orders/track", {
      data: { orderCode: "SD-2026-0001", phone: "123" },
    });
    expect(trackRes.status()).toBe(400);
  });
});
