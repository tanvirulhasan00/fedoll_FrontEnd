import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useNavigation,
  type ShouldRevalidateFunctionArgs,
} from "react-router";

import type { Route } from "./+types/root";
import "./app.css";
import { ThemeProvider } from "next-themes";
import ErrorPage from "./components/main/Utilities/ErrorPage";
import { ReduxProvider } from "~/redux/ReduxProvider";
import { Toaster } from "~/components/ui/sonner";
import StoreSettingsSync from "~/components/main/Utilities/StoreSettingsSync";
import { captureException } from "~/lib/monitoring";
import {
  defaultStoreSettings,
  fetchStoreSettings,
} from "~/firebase";

const DEFAULT_FAVICON = "/favicon.ico";

export async function loader() {
  const settings = await fetchStoreSettings(true);
  return { settings };
}

/**
 * Prevent React Router from re-fetching root store settings on standard page navigations.
 * Settings are cached and persistent; skipping this eliminates the blocking server roundtrip
 * and makes client-side page transitions instantaneous.
 */
export function shouldRevalidate({
  formMethod,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (!formMethod || formMethod === "GET") {
    return false;
  }
  return defaultShouldRevalidate;
}

/**
 * Sleek top-of-viewport loading bar for immediate visual feedback during route changes
 */
function NavigationProgressBar() {
  const navigation = useNavigation();
  const isNavigating = Boolean(navigation.location);

  if (!isNavigating) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 left-0 right-0 z-[9999] pointer-events-none"
    >
      <div className="h-0.5 sm:h-1 w-full bg-gradient-to-r from-orange-500 via-amber-400 to-orange-600 shadow-xs shadow-orange-500/50 animate-pulse" />
    </div>
  );
}

export const links: Route.LinksFunction = () => [
  { rel: "icon", href: DEFAULT_FAVICON, type: "image/x-icon" },
  { rel: "shortcut icon", href: DEFAULT_FAVICON, type: "image/x-icon" },
  { rel: "apple-touch-icon", href: "/favicon.ico" },
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  {
    rel: "preconnect",
    href: "https://fonts.gstatic.com",
    crossOrigin: "anonymous",
  },
  {
    rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Inter:ital,opsz,wght@0,14..32,100..900;1,14..32,100..900&display=swap",
  },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const ga4Id = (import.meta.env.VITE_GA4_MEASUREMENT_ID || "").trim();
  const metaPixelId = (import.meta.env.VITE_META_PIXEL_ID || "").trim();
  const safeGa4Id = /^[A-Za-z0-9_-]+$/.test(ga4Id) ? ga4Id : "";
  const safePixelId = /^[0-9]+$/.test(metaPixelId) ? metaPixelId : "";

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
        {safeGa4Id && (
          <>
            <script
              async
              src={`https://www.googletagmanager.com/gtag/js?id=${safeGa4Id}`}
            />
            <script
              dangerouslySetInnerHTML={{
                __html: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${safeGa4Id}');`,
              }}
            />
          </>
        )}
        {safePixelId && (
          <script
            dangerouslySetInnerHTML={{
              __html: `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${safePixelId}');fbq('track','PageView');`,
            }}
          />
        )}
      </head>
      <body>
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem={false}
          storageKey="silkendrift-theme"
        >
          {children}
        </ThemeProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App({ loaderData }: Route.ComponentProps) {
  return (
    <ReduxProvider>
      <NavigationProgressBar />
      <StoreSettingsSync initialSettings={loaderData?.settings} />
      <Outlet />
      <Toaster position="top-right" richColors />
    </ReduxProvider>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let status: number | undefined;
  let title = "Oops!";
  let message = "An unexpected error occurred.";
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    status = error.status;
    title = error.status === 404 ? "404" : `Error ${error.status}`;
    message =
      error.status === 404
        ? "The requested page could not be found."
        : error.statusText || message;
  } else if (error instanceof Error) {
    captureException(error, { route: "root-error-boundary" });
    if (import.meta.env.DEV) {
      message = error.message;
      stack = error.stack;
    }
  }

  return (
    <ErrorPage status={status} title={title} message={message} stack={stack} />
  );
}
