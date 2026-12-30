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
 *
 * Handles both direct SSR requests (`/security`) and React Router Single Fetch
 * client navigations (`/security.data?_routes=redirect-security`).
 */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  // Strip React Router Single Fetch `.data` suffix if present
  const cleanPath =
    url.pathname.replace(/\.data$/i, "").replace(/\/+$/, "") || "/";

  // Preserve real user query params while stripping React Router internal `_routes`
  const forwardParams = new URLSearchParams(url.searchParams);
  forwardParams.delete("_routes");
  const qs = forwardParams.toString() ? `?${forwardParams.toString()}` : "";

  if (cleanPath.startsWith("/product/") && params.id) {
    const cleanId = params.id.replace(/\.data$/i, "");
    return redirect(`/products/${encodeURIComponent(cleanId)}${qs}`, {
      status: 301,
    });
  }

  const target = STATIC_REDIRECTS[cleanPath.toLowerCase()];
  if (target) {
    return redirect(`${target}${qs}`, { status: 301 });
  }

  return redirect(`/${qs}`, { status: 301 });
}

export default function CanonicalRedirectRoute() {
  return null;
}
