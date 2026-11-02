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
    .replace(/(index\.html)?\/*$/, "");
}

/**
 * Prepends the ingress base path to an API endpoint.
 * e.g. apiUrl("/api/live") -> "/api/ingress/shipsy/api/live" (under Ingress)
 * or "/api/live" (standalone)
 */
export function apiUrl(endpoint: string): string {
  const base = getBasePath();
  const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  return `${base}${cleanEndpoint}`;
}

/**
 * Resolves a vessel photo URL ensuring it is correctly prefixed with the Ingress
 * base path if it is a local /api/photos/... endpoint, while leaving external/data URLs untouched.
 */
export function resolvePhotoUrl(url?: string | null): string {
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:")) {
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
  return `${protocol}//${window.location.host}${base}${cleanEndpoint}`;
}
