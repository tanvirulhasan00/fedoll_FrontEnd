import type { LoaderFunctionArgs } from "react-router";
import { loadProductsListForSsr } from "~/services/catalog.server";

const STATIC_PATHS = [
  { path: "/", priority: "1.0", changefreq: "daily" },
  { path: "/products", priority: "0.9", changefreq: "daily" },
  { path: "/trial-room", priority: "0.8", changefreq: "weekly" },
  { path: "/track-order", priority: "0.7", changefreq: "monthly" },
  { path: "/user-guide", priority: "0.6", changefreq: "monthly" },
  { path: "/size-guide", priority: "0.6", changefreq: "monthly" },
  { path: "/returns-and-exchanges", priority: "0.6", changefreq: "monthly" },
  { path: "/about-us", priority: "0.5", changefreq: "monthly" },
  { path: "/contact-us", priority: "0.5", changefreq: "monthly" },
  { path: "/privacy-policy", priority: "0.3", changefreq: "yearly" },
  { path: "/terms-of-service", priority: "0.3", changefreq: "yearly" },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const origin =
    process.env.SITE_URL?.replace(/\/+$/, "") || new URL(request.url).origin;
  const products = await loadProductsListForSsr(500);
  const today = new Date().toISOString().split("T")[0];

  const staticEntries = STATIC_PATHS.map(
    (u) => `  <url>
    <loc>${origin}${u.path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
  );

  const productEntries = products.map((p) => {
    const segment = p.slug || p.id;
    return `  <url>
    <loc>${origin}/products/${encodeURIComponent(segment)}</loc>
    <lastmod>${(p.updatedAt || today).split("T")[0]}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>`;
  });

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...staticEntries, ...productEntries].join("\n")}
</urlset>`;

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
    },
  });
}
