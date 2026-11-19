/**
 * Utility functions to support running Shipsy standalone or behind reverse proxies
 * and Home Assistant Ingress (e.g. /api/ingress/shipsy/ or /api/hassio_ingress/<token>/).
 */

/**
 * Returns the base subpath if Shipsy is served under a reverse proxy or Ingress prefix,
 * or empty string if served directly at root.
 */
export function getBasePath(): string {
  if (typeof window === "undefined") return "";

  // Check if a meta tag or window global was explicitly injected
  const meta = document.querySelector('meta[name="ingress-path"]')?.getAttribute("content");
  if (meta) {
    return meta.replace(/\/+$/, "");
  }

  const path = window.location.pathname;
  // If the path contains /settings, strip it and trailing slashes
  return path
    .replace(/\/settings\/?$/, "")
    .replace(/(index\.html)?\/*$/, "")
    .replace(/\/+$/, "");
}

/**
 * Prepends the ingress base path to an API endpoint.
 * Strictly idempotent: if the endpoint already starts with the base path
 * or an ingress prefix, it will not be duplicated.
 * e.g. apiUrl("/api/live") -> "/api/ingress/shipsy/api/live" (under Ingress)
 * or "/api/live" (standalone)
 */
export function apiUrl(endpoint: string): string {
  if (!endpoint) return "";
  if (
    endpoint.startsWith("http://") ||
    endpoint.startsWith("https://") ||
    endpoint.startsWith("data:") ||
    endpoint.startsWith("blob:")
  ) {
    return endpoint;
  }

  const base = getBasePath();
  if (!base) {
    return endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  }

  // If endpoint already starts with the base path, do not prepend again
  if (endpoint === base || endpoint.startsWith(`${base}/`)) {
    return endpoint;
  }

  // Extra safety: if endpoint already starts with any ingress path prefix
  if (/^\/api\/(?:hassio_)?ingress\/[^/]+/.test(endpoint)) {
    return endpoint;
  }

  const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  return `${base}${cleanEndpoint}`;
}

/**
 * Resolves a vessel photo URL ensuring it is correctly prefixed with the Ingress
 * base path if it is a local /api/photos/... endpoint, while leaving external/data URLs untouched.
 * Strictly idempotent: calling multiple times on the same URL will never duplicate the base prefix.
 */
export function resolvePhotoUrl(url?: string | null): string {
  if (!url) return "";
  if (
    url.startsWith("http://") ||
    url.startsWith("https://") ||
    url.startsWith("data:") ||
    url.startsWith("blob:")
  ) {
    return url;
  }
  return apiUrl(url);
}

/**
 * Returns the WebSocket URL dynamically resolving to the current host and ingress subpath.
 */
export function wsUrl(endpoint: string = "/ws/live"): string {
  if (typeof window === "undefined") return "";
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const base = getBasePath();
  const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const targetPath =
    base && (cleanEndpoint === base || cleanEndpoint.startsWith(`${base}/`))
      ? cleanEndpoint
      : `${base}${cleanEndpoint}`;
  return `${protocol}//${window.location.host}${targetPath}`;
}

const ADMIN_TOKEN_KEY = "shipsy_admin_token";

export function getAdminToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(ADMIN_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setAdminToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    const clean = token.trim();
    if (clean) {
      window.sessionStorage.setItem(ADMIN_TOKEN_KEY, clean);
    } else {
      window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearAdminToken(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export async function adminFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  options?: { suppressAuthPrompt?: boolean }
): Promise<Response> {
  const token = getAdminToken();
  const headers = new Headers(init?.headers || {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(input, { ...init, headers });
  if (res.status === 401 && !options?.suppressAuthPrompt && typeof window !== "undefined") {
    clearAdminToken();
    window.dispatchEvent(new CustomEvent("shipsy_admin_auth_required"));
  }
  return res;
}
