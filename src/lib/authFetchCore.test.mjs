// Refresh-on-401 wrapper used by every authenticated backend call (lib/authFetchCore.ts).
// Run:  npm test      (Node's built-in test runner; no extra packages)

import assert from "node:assert/strict";
import { test } from "node:test";

import { createAuthFetch } from "./authFetchCore.ts";

const REFRESH = "https://api.test/refresh";

/**
 * A fake backend. `routes[url]` is a list of statuses returned in order (the
 * last one repeats). Every call is recorded in `calls`.
 */
function fakeBackend(routes, { refreshDelayMs = 0 } = {}) {
  const calls = [];
  const seen = {};
  const fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url ?? String(input);
    calls.push({ url, init });
    const list = routes[url];
    if (!list) throw new Error(`unexpected request ${url}`);
    const i = seen[url] ?? 0;
    seen[url] = i + 1;
    const status = list[Math.min(i, list.length - 1)];
    if (url === REFRESH && refreshDelayMs) await new Promise((r) => setTimeout(r, refreshDelayMs));
    if (status === "network") throw new TypeError("Failed to fetch");
    return new Response(status === 204 ? null : JSON.stringify({ status }), { status });
  };
  const count = (url) => calls.filter((c) => c.url === url).length;
  return { fetch, calls, count };
}

function setup(routes, opts) {
  const backend = fakeBackend(routes, opts);
  let failures = 0;
  const authFetch = createAuthFetch({
    fetch: backend.fetch,
    refreshUrl: REFRESH,
    onAuthFailure: () => failures++,
  });
  return { authFetch, backend, failures: () => failures };
}

test("a normal response is passed through, with credentials, and no refresh", async () => {
  const { authFetch, backend, failures } = setup({ "/a": [200] });
  const res = await authFetch("/a", { method: "PUT", headers: { X: "1" } });
  assert.equal(res.status, 200);
  assert.equal(backend.count(REFRESH), 0);
  assert.equal(backend.calls[0].init.credentials, "include");
  assert.equal(backend.calls[0].init.method, "PUT");
  assert.deepEqual(backend.calls[0].init.headers, { X: "1" });
  assert.equal(failures(), 0);
});

test("errors other than 401 are returned untouched (no refresh)", async () => {
  for (const status of [400, 403, 404, 409, 500]) {
    const { authFetch, backend } = setup({ "/a": [status] });
    assert.equal((await authFetch("/a")).status, status);
    assert.equal(backend.count(REFRESH), 0, String(status));
  }
});

test("401 -> refresh once -> retry once, returning the retried response", async () => {
  const { authFetch, backend, failures } = setup({ "/a": [401, 200], [REFRESH]: [200] });
  const res = await authFetch("/a");
  assert.equal(res.status, 200);
  assert.equal(backend.count("/a"), 2);
  assert.equal(backend.count(REFRESH), 1);
  const refreshCall = backend.calls.find((c) => c.url === REFRESH);
  assert.equal(refreshCall.init.method, "POST");
  assert.equal(refreshCall.init.credentials, "include");
  assert.equal(failures(), 0);
});

test("the retry is not retried again (a second 401 is returned, no loop)", async () => {
  const { authFetch, backend } = setup({ "/a": [401, 401], [REFRESH]: [200] });
  const res = await authFetch("/a");
  assert.equal(res.status, 401);
  assert.equal(backend.count("/a"), 2);
  assert.equal(backend.count(REFRESH), 1);
});

test("refused refresh: original 401 returned, no retry, login redirect requested", async () => {
  const { authFetch, backend, failures } = setup({ "/a": [401], [REFRESH]: [401] });
  const res = await authFetch("/a");
  assert.equal(res.status, 401);
  assert.equal(backend.count("/a"), 1);
  assert.equal(failures(), 1);
});

test("network error during refresh: 401 returned, no redirect", async () => {
  const { authFetch, failures } = setup({ "/a": [401], [REFRESH]: ["network"] });
  assert.equal((await authFetch("/a")).status, 401);
  assert.equal(failures(), 0);
});

test("network errors on the request itself are thrown like fetch", async () => {
  const { authFetch } = setup({ "/a": ["network"] });
  await assert.rejects(authFetch("/a"), TypeError);
});

test("concurrent 401s share ONE refresh call, then each request is retried", async () => {
  const { authFetch, backend } = setup(
    { "/a": [401, 200], "/b": [401, 201], "/c": [401, 202], [REFRESH]: [200] },
    { refreshDelayMs: 20 },
  );
  const [a, b, c] = await Promise.all([authFetch("/a"), authFetch("/b"), authFetch("/c")]);
  assert.deepEqual([a.status, b.status, c.status], [200, 201, 202]);
  assert.equal(backend.count(REFRESH), 1);
});

test("concurrent 401s with a refused refresh: one redirect, not one per request", async () => {
  const { authFetch, backend, failures } = setup(
    { "/a": [401], "/b": [401], [REFRESH]: [401] },
    { refreshDelayMs: 20 },
  );
  await Promise.all([authFetch("/a"), authFetch("/b")]);
  assert.equal(backend.count(REFRESH), 1);
  assert.equal(failures(), 1);
});

test("a later expiry triggers a new refresh (the finished one isn't reused)", async () => {
  const { authFetch, backend } = setup({ "/a": [401, 200, 401, 200], [REFRESH]: [200] });
  assert.equal((await authFetch("/a")).status, 200);
  assert.equal((await authFetch("/a")).status, 200);
  assert.equal(backend.count(REFRESH), 2);
});

test("refreshSession() can be called directly and is de-duplicated too", async () => {
  const { authFetch, backend } = setup({ [REFRESH]: [200] }, { refreshDelayMs: 10 });
  const results = await Promise.all([authFetch.refreshSession(), authFetch.refreshSession()]);
  assert.deepEqual(results, [true, true]);
  assert.equal(backend.count(REFRESH), 1);
});

test("a Request object can be retried (its body is cloned, not consumed)", async () => {
  const bodies = [];
  let n = 0;
  const authFetch = createAuthFetch({
    refreshUrl: REFRESH,
    fetch: async (input) => {
      if (input === REFRESH) return new Response(null, { status: 200 });
      bodies.push(await input.text());
      return new Response(null, { status: n++ === 0 ? 401 : 204 });
    },
  });
  const res = await authFetch(new Request("https://api.test/a", { method: "POST", body: "payload" }));
  assert.equal(res.status, 204);
  assert.deepEqual(bodies, ["payload", "payload"]);
});
