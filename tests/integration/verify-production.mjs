#!/usr/bin/env node
/**
 * Live Production Server Smoke & Security Verification Suite
 *
 * Boots the built React Router SSR server (`npm run start`) on an isolated local port
 * and runs live assertions against SSR pages, JSON-LD, 301 canonical redirects,
 * guest tracking validation, forged token rejection, and admin auth protection.
 *
 * Usage:
 *   npm run build && npm run test:smoke
 */

import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const PORT = 4321;
const BASE_URL = `http://127.0.0.1:${PORT}`;

function startServer() {
  return spawn("./node_modules/.bin/react-router-serve", ["./build/server/index.js"], {
    env: { ...process.env, PORT: String(PORT), NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function waitForHealth(timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return await res.json();
    } catch {
      // server starting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Server failed to become healthy within timeout.");
}

async function run() {
  const server = startServer();
  let stderr = "";
  server.stderr?.on("data", (chunk) => {
    stderr += chunk.toString();
  });

  let passed = 0;
  const check = async (name, fn) => {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  };

  try {
    const health = await waitForHealth();

    await check("GET /api/health returns 200 ok with integration flags (no secrets)", async () => {
      assert.equal(health.status, "ok");
      assert.equal(health.service, "silkendrift-storefront");
      assert.equal(typeof health.integrations?.firebaseAdmin, "boolean");
      assert.equal(JSON.stringify(health).includes("PRIVATE_KEY"), false);
    });

    await check("GET / renders SSR HTML with ClothingStore JSON-LD", async () => {
      const res = await fetch(`${BASE_URL}/`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("SilkenDrift"), "Homepage HTML should include SilkenDrift");
      assert.ok(html.includes("ClothingStore"), "Homepage HTML should include ClothingStore JSON-LD");
    });

    await check("GET /products renders SSR catalog HTML", async () => {
      const res = await fetch(`${BASE_URL}/products`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("Products &amp; Collections") || html.includes("SilkenDrift"));
    });

    await check("GET /track-order renders Guest Tracking UI without login gate", async () => {
      const res = await fetch(`${BASE_URL}/track-order`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("track-order-code"), "Should expose order code input for guests");
      assert.ok(html.includes("track-order-phone"), "Should expose phone input for guests");
    });

    await check("GET /user-guide renders Customer & Admin/Staff manuals", async () => {
      const res = await fetch(`${BASE_URL}/user-guide`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("Customer Guide") && html.includes("Admin"));
    });

    await check("GET /robots.txt and /sitemap.xml return valid SEO directives", async () => {
      const robots = await (await fetch(`${BASE_URL}/robots.txt`)).text();
      assert.ok(robots.includes("Disallow: /admin"));
      assert.ok(robots.includes("Sitemap:"));

      const sitemapRes = await fetch(`${BASE_URL}/sitemap.xml`);
      assert.equal(sitemapRes.status, 200);
      const xml = await sitemapRes.text();
      assert.ok(xml.includes("<urlset") && xml.includes("/user-guide"));
    });

    await check("Duplicate URL aliases return true HTTP 301 Permanent Redirects", async () => {
      const pairs = [
        ["/contact", "/contact-us"],
        ["/privacy", "/privacy-policy"],
        ["/terms", "/terms-of-service"],
        ["/security", "/security-compliance"],
        ["/returns", "/returns-and-exchanges"],
        ["/product/test-item", "/products/test-item"],
        ["/dashboard", "/admin"],
        ["/help", "/user-guide"],
      ];
      for (const [from, to] of pairs) {
        const res = await fetch(`${BASE_URL}${from}`, { redirect: "manual" });
        assert.equal(res.status, 301, `${from} expected 301, got ${res.status}`);
        assert.equal(res.headers.get("location"), to);
      }

      // Also verify React Router Single Fetch `.data?_routes=...` client navigation redirects cleanly
      const singleFetchRes = await fetch(
        `${BASE_URL}/security.data?_routes=redirect-security`,
        { redirect: "manual" }
      );
      const sfBody = await singleFetchRes.text();
      assert.ok(
        sfBody.includes("/security-compliance") && !sfBody.includes("_routes=redirect-security"),
        `Single Fetch redirect should target /security-compliance cleanly, got: ${sfBody.slice(0, 200)}`
      );
    });

    await check("Privileged & Guest APIs enforce auth, HMAC tokens, and input validation", async () => {
      const staffRes = await fetch(`${BASE_URL}/api/admin/staff`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intent: "updateRole", uid: "x", role: "admin" }),
      });
      assert.ok([401, 403, 503].includes(staffRes.status), `Unexpected staff status: ${staffRes.status}`);

      const mediaRes = await fetch(`${BASE_URL}/api/media/upload`, { method: "POST" });
      assert.ok([401, 403, 503].includes(mediaRes.status), `Unexpected media status: ${mediaRes.status}`);

      const emailRes = await fetch(`${BASE_URL}/api/admin/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intent: "test", to: "test@example.com" }),
      });
      assert.ok([401, 403, 503].includes(emailRes.status), `Unexpected admin email status: ${emailRes.status}`);

      const receiptRes = await fetch(`${BASE_URL}/api/orders/receipt?orderId=abc&rt=forged.sig`);
      assert.equal(receiptRes.status, 403);

      const trackRes = await fetch(`${BASE_URL}/api/orders/track`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderCode: "SD-2026-0001", phone: "12345" }),
      });
      assert.equal(trackRes.status, 400);
    });

    console.log(`\nAll ${passed} production smoke & security checks passed!`);
  } catch (err) {
    if (stderr) {
      console.error("\nServer stderr:\n", stderr);
    }
    throw err;
  } finally {
    server.kill("SIGTERM");
    setTimeout(() => server.kill("SIGKILL"), 500).unref();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\nSmoke suite failed:", err);
    process.exit(1);
  });
