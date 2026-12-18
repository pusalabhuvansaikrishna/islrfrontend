// The refresh-on-401 logic behind authFetch() (lib/authFetch.ts).
//
// Kept free of imports, `window` and Next.js so it can be unit tested with
// Node's built-in runner (authFetchCore.test.mjs, `npm test`): the caller hands
// in the fetch function, the /refresh URL and what to do when the session is
// gone.
//
// Behaviour of the returned fetch-compatible function:
//   1. sends the request with `credentials: "include"` (the auth cookies);
//   2. on a 401, calls POST /refresh ONCE. Concurrent 401s share one refresh
//      call instead of each sending their own;
//   3. if the refresh worked, retries the original request once and returns
//      that response (even if it is another 401: no loops);
//   4. if the refresh was refused, calls onAuthFailure() (go to the login
//      page) and returns the original 401 response, so the caller's own
//      error handling still runs.
// Any other status is returned untouched; network errors are thrown as usual.

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export type AuthFetchOptions = {
  /** The real fetch (window.fetch in the app, a stub in tests). */
  fetch: FetchLike;
  /** Full URL of the backend's POST /refresh endpoint. */
  refreshUrl: string;
  /** Called once per refused refresh: the session is over (log in again). */
  onAuthFailure?: () => void;
};

export type AuthFetch = FetchLike & {
  /**
   * Runs (or joins) the shared POST /refresh call. Resolves true when new
   * tokens were issued, false when the refresh was refused or failed.
   */
  refreshSession: () => Promise<boolean>;
};

export function createAuthFetch({ fetch: baseFetch, refreshUrl, onAuthFailure }: AuthFetchOptions): AuthFetch {
  let refreshing: Promise<boolean> | null = null;

  function refreshSession(): Promise<boolean> {
    if (!refreshing) {
      const attempt = (async () => {
        try {
          const res = await baseFetch(refreshUrl, { method: "POST", credentials: "include" });
          if (!res.ok && onAuthFailure) onAuthFailure();
          return res.ok;
        } catch {
          // Network trouble: not proof that the session is over, so no redirect.
          return false;
        }
      })();
      refreshing = attempt;
      // Forget the finished attempt so a later 401 refreshes again.
      void attempt.then(() => {
        if (refreshing === attempt) refreshing = null;
      });
    }
    return refreshing;
  }

  const authFetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const withCredentials: RequestInit = { ...init, credentials: "include" };
    // A Request object's body can only be read once: keep a copy for the retry.
    const isRequest = typeof Request !== "undefined" && input instanceof Request;
    const send = (): Promise<Response> =>
      baseFetch(isRequest ? (input as Request).clone() : input, withCredentials);

    const response = await send();
    if (response.status !== 401) return response;

    const refreshed = await refreshSession();
    if (!refreshed) return response;
    return send();
  }) as AuthFetch;

  authFetch.refreshSession = refreshSession;
  return authFetch;
}
