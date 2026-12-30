import React from "react";
import type { Route } from "./+types/main_routes";
import { loadCatalogForSsr } from "~/services/catalog.server";
import Home from "./home";

export async function loader() {
  const { products, categories } = await loadCatalogForSsr(60);
  return {
    initialProducts: products,
    initialCategories: categories,
  };
}

export function meta({}: Route.MetaArgs) {
  return [
    { title: "SilkenDrift Bangladesh | Contemporary Apparel, Footwear & Virtual Trial Room" },
    {
      name: "description",
      content:
        "Shop handcrafted export-quality hoodies, shirts, selvedge denim, trousers, and footwear at SilkenDrift Bangladesh. Nationwide Cash on Delivery, bKash Checkout, and 7-day size exchange.",
    },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: "SilkenDrift" },
    {
      property: "og:title",
      content: "SilkenDrift Bangladesh | Contemporary Apparel & Express Delivery",
    },
    {
      property: "og:description",
      content:
        "Premium contemporary menswear, womenswear, and essentials delivered across all 64 districts of Bangladesh.",
    },
    { name: "twitter:card", content: "summary_large_image" },
  ];
}

const ORGANIZATION_LD_JSON = {
  "@context": "https://schema.org",
  "@type": "ClothingStore",
  name: "SilkenDrift Bangladesh",
  url: "https://silkendrift.com",
  logo: "https://silkendrift.com/silken-drift-logo.png",
  address: {
    "@type": "PostalAddress",
    addressLocality: "Dhaka",
    addressCountry: "BD",
  },
  priceRange: "৳৳",
};

const MainRoutes = ({ loaderData }: Route.ComponentProps) => {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(ORGANIZATION_LD_JSON) }}
      />
      <Home
        initialProducts={loaderData?.initialProducts}
        initialCategories={loaderData?.initialCategories}
      />
    </>
  );
};

export default MainRoutes;
