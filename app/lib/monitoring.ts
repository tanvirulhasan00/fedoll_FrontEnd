/**
 * Lightweight Zero-Dependency Sentry Error Monitoring (Client & Server)
 *
 * Uses Sentry's standard Envelope ingest API directly when `VITE_SENTRY_DSN`
 * (client) or `SENTRY_DSN` (server) is set, avoiding ~100KB of browser SDK bloat.
 * Safely no-ops when no DSN is configured.
 */

interface ParsedDsn {
  publicKey: string;
  host: string;
  projectId: string;
  protocol: string;
}

function parseSentryDsn(raw?: string): ParsedDsn | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    const projectId = u.pathname.replace(/^\/+/, "").split("/")[0];
    if (!u.username || !projectId) return null;
    return {
      publicKey: u.username,
      host: u.host,
      projectId,
      protocol: u.protocol,
    };
  } catch {
    return null;
  }
}

function getActiveDsn(): string {
  if (typeof window !== "undefined") {
    return (import.meta.env.VITE_SENTRY_DSN || "").trim();
  }
  return (process.env.SENTRY_DSN || process.env.VITE_SENTRY_DSN || "").trim();
}

function randomHex(len: number): string {
  let out = "";
  for (let i = 0; i < len; i++) {
    out += Math.floor(Math.random() * 16).toString(16);
  }
  return out;
}

export async function captureException(
  error: unknown,
  context?: {
    route?: string;
    tags?: Record<string, string>;
    extra?: Record<string, unknown>;
  }
): Promise<void> {
  const dsnStr = getActiveDsn();
  const parsed = parseSentryDsn(dsnStr);
  if (!parsed) return;

  const errObj =
    error instanceof Error
      ? error
      : new Error(typeof error === "string" ? error : "Unknown runtime exception");

  const eventId = randomHex(32);
  const nowIso = new Date().toISOString();

  const envelopeHeader = JSON.stringify({
    event_id: eventId,
    sent_at: nowIso,
    dsn: dsnStr,
  });

  const itemHeader = JSON.stringify({ type: "event" });
  const itemPayload = JSON.stringify({
    event_id: eventId,
    timestamp: nowIso,
    platform: "javascript",
    level: "error",
    environment:
      typeof window !== "undefined"
        ? import.meta.env.MODE
        : process.env.NODE_ENV || "production",
    tags: {
      service: "silkendrift-storefront",
      runtime: typeof window !== "undefined" ? "browser" : "node",
      ...(context?.route ? { route: context.route } : {}),
      ...(context?.tags || {}),
    },
    extra: {
      stack: errObj.stack,
      ...(context?.extra || {}),
    },
    exception: {
      values: [
        {
          type: errObj.name || "Error",
          value: errObj.message || "Unhandled error",
        },
      ],
    },
    request:
      typeof window !== "undefined"
        ? { url: window.location.href, headers: { "User-Agent": navigator.userAgent } }
        : undefined,
  });

  const endpoint = `${parsed.protocol}//${parsed.host}/api/${parsed.projectId}/envelope/?sentry_key=${encodeURIComponent(
    parsed.publicKey
  )}&sentry_version=7`;

  try {
    await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-sentry-envelope" },
      body: `${envelopeHeader}\n${itemHeader}\n${itemPayload}`,
      keepalive: true,
    });
  } catch {
    // Monitoring must never break the application
  }
}
