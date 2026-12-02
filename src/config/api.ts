// Backend API base URL, e.g. "/isl/api" (same origin, behind the proxy) or
// "http://localhost:8000" in local dev. Baked into the bundle at build time.
export const BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000"
).replace(/\/$/, "");

// Sub-path the app is served under, e.g. "/isl" (same value as `basePath`
// in next.config.ts). <Link>, router.push() and NextResponse redirects
// built from request.nextUrl add it automatically; only raw browser
// navigation (window.location, window.open, plain <a href>) needs
// withBasePath().
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");

export function withBasePath(path: string): string {
  return `${BASE_PATH}${path}`;
}
