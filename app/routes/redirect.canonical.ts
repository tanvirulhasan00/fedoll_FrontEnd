import { redirect, type LoaderFunctionArgs } from "react-router";

const STATIC_REDIRECTS: Record<string, string> = {
  "/contact": "/contact-us",
  "/privacy": "/privacy-policy",
  "/terms": "/terms-of-service",
  "/security": "/security-compliance",
  "/size-guide-and-fit-advice": "/size-guide",
  "/fit-advice": "/size-guide",
  "/returns": "/returns-and-exchanges",
  "/exchanges": "/returns-and-exchanges",
  "/return-policy": "/returns-and-exchanges",
  "/order/checkout": "/checkout",
  "/dashboard": "/admin",
  "/help": "/user-guide",
  "/manual": "/user-guide",
};

/**
 * Issues true HTTP 301 Permanent Redirects for legacy & duplicate URL aliases
 * so search engines index a single canonical URL per page.
 */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const qs = url.search || "";

  if (path.startsWith("/product/") && params.id) {
    return redirect(`/products/${encodeURIComponent(params.id)}${qs}`, {
      status: 301,
    });
  }

  const target = STATIC_REDIRECTS[path.toLowerCase()];
  if (target) {
    return redirect(`${target}${qs}`, { status: 301 });
  }

  return redirect(`/${qs}`, { status: 301 });
}

export default function CanonicalRedirectRoute() {
  return null;
}
