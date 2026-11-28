/**
 * The CurseForge CDN sends no CORS headers, so the browser cannot `fetch()`
 * its files. nginx (see nginx.conf) serves them same-origin under this path.
 */
export const FORGECDN_PROXY_PATH = '/cdn/forgecdn/';

const FORGECDN_HOSTS = ['edge.forgecdn.net', 'mediafilez.forgecdn.net'];

/**
 * Rewrites a CurseForge CDN URL to the same-origin proxy path.
 * Any other URL is returned unchanged.
 */
export function toProxiedUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (
    parsed.protocol !== 'https:' ||
    !FORGECDN_HOSTS.includes(parsed.hostname)
  ) {
    return url;
  }
  return (
    FORGECDN_PROXY_PATH + parsed.pathname.replace(/^\//, '') + parsed.search
  );
}
