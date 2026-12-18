// authFetch(): `fetch` for authenticated calls to the backend API.
//
// Drop-in replacement for `fetch(url, init)` on any BACKEND request that needs
// the login cookies. It always sends credentials, and when the 30-minute
// access token has expired (401) it refreshes the session once (shared by all
// requests that hit the 401 at the same time) and retries. If the session
// can't be refreshed it sends the user to the login page. See authFetchCore.ts.
//
// Not for: the local GoPro agent (localhost URLs), the public pages (login,
// account request, forgot password / username, reset password, agent
// downloads), or <img>/<video> src URLs.

import { BASE_URL, withBasePath } from "@/config/api";
import { createAuthFetch } from "./authFetchCore";

let redirecting = false;

function goToLogin(): void {
  if (typeof window === "undefined" || redirecting) return;
  redirecting = true;
  // Same as logging out: drop the marker cookie proxy.ts looks at.
  document.cookie = "has_session=; path=/; max-age=0; SameSite=Lax";
  window.location.assign(withBasePath("/"));
}

export const authFetch = createAuthFetch({
  // Wrapped so the global is looked up at call time (and keeps its `this`).
  fetch: (input, init) => fetch(input, init),
  refreshUrl: `${BASE_URL}/refresh`,
  onAuthFailure: goToLogin,
});

/** Shared POST /refresh (joins one already in flight). True on success. */
export const refreshSession = authFetch.refreshSession;
