import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
const require = createRequire(
  new URL("../apps/api/package.json", import.meta.url),
);
const { Pool } = require("pg");
const pool = new Pool({ connectionString: process.env.E2E_DATABASE_URL });
const base = process.env.E2E_API_URL;
const web = process.env.E2E_WEB_URL;
let count = 0;
function check(name, value) {
  assert.ok(value, name);
  count++;
  console.log(`✓ ${name}`);
}
async function request(path, options = {}, token) {
  return fetch(base + "/api/" + path, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
}
const password = "correct horse battery staple";
try {
  const short = await request("auth/register", {
    method: "POST",
    body: JSON.stringify({ email: "short@example.com", password: "short" }),
  });
  check("short passwords are rejected", short.status === 400);
  const register = await request("auth/register", {
    method: "POST",
    body: JSON.stringify({ email: "Alice@example.com", password }),
  });
  const alice = await register.json();
  check(
    "registration creates an account and session",
    register.status === 201 &&
      alice.user.email === "alice@example.com" &&
      !!alice.token,
  );
  const {
    rows: [stored],
  } = await pool.query("SELECT password_hash FROM users WHERE id = $1", [
    alice.user.id,
  ]);
  check(
    "passwords are salted hashes and never returned",
    !stored.password_hash.includes(password) &&
      !JSON.stringify(alice).includes("password"),
  );
  const duplicate = await request("auth/register", {
    method: "POST",
    body: JSON.stringify({ email: "alice@example.com", password }),
  });
  check(
    "case-insensitive duplicate registration is rejected",
    duplicate.status === 409,
  );
  const wrong = await request("auth/login", {
    method: "POST",
    body: JSON.stringify({
      email: "alice@example.com",
      password: "wrong password",
    }),
  });
  check("incorrect passwords are rejected", wrong.status === 401);
  const login = await request("auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "ALICE@example.com", password }),
  });
  check("sign-in normalizes email", login.status === 200);
  const me = await request("auth/me", {}, alice.token);
  check(
    "session resolves the signed-in account",
    (await me.json()).id === alice.user.id,
  );
  const bobRes = await request("auth/register", {
    method: "POST",
    body: JSON.stringify({ email: "bob@example.com", password }),
  });
  const bob = await bobRes.json();
  const accepted = await request(
    "scrape",
    {
      method: "POST",
      body: JSON.stringify({ url: "https://example.com/private" }),
    },
    alice.token,
  );
  const job = await accepted.json();
  check("user can submit a scrape", accepted.status === 202);
  for (const path of [
    `scrape/${job.id}`,
    `scrape/${job.id}/content`,
    `scrape/${job.id}/retry`,
  ]) {
    const res = await request(
      path,
      path.endsWith("/retry") ? { method: "POST" } : {},
      bob.token,
    );
    check(`another account cannot access ${path}`, res.status === 404);
  }
  const bobJobs = await (await request("scrape", {}, bob.token)).json();
  check("history excludes other users and legacy jobs", bobJobs.length === 0);
  let ready;
  for (let i = 0; i < 30; i++) {
    ready = await (await request(`scrape/${job.id}`, {}, alice.token)).json();
    if (ready.status === "completed") break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  check("owned scrape completes", ready.status === "completed");
  const content = await request(`scrape/${job.id}/content`, {}, alice.token);
  check(
    "owner can read saved Markdown",
    content.status === 200 &&
      typeof (await content.json()).markdown === "string",
  );
  const manifest = (await pool.query("SELECT documents FROM jobs WHERE id = $1", [job.id])).rows[0].documents;
  check("owned scrapes publish a page manifest", manifest.length === 1 && manifest[0].key === `documents/${alice.user.id}/${job.id}/1.md`);
  const { SearchService } = require("./dist/search/search.service");
  const { SearchClient } = require("./dist/search/search.client");
  const originalSearch = SearchClient.prototype.search;
  SearchClient.prototype.search = async () => [
    { id: 'owned', score: .9, text: 'Owned passage', item: { key: manifest[0].key } },
    { id: 'foreign', score: .8, text: 'Foreign secret', item: { key: 'documents/other/job/1.md' } },
  ];
  try {
    const search = new SearchService({ get: () => 'test' }, { pool });
    const result = await search.search('content', alice.user.id);
    check("real PostgreSQL ownership validation excludes foreign search chunks", result.results.length === 1 && result.results[0].jobId === job.id);
    check("another account cannot retrieve owned search chunks", (await search.search('content', bob.user.id)).results.length === 0);
    await pool.query("UPDATE jobs SET status = 'failed' WHERE id = $1", [job.id]);
    check("failed jobs are excluded even if their objects were indexed", (await search.search('content', alice.user.id)).results.length === 0);
    await pool.query("UPDATE jobs SET status = 'completed' WHERE id = $1", [job.id]);
  } finally { SearchClient.prototype.search = originalSearch; }
  check("search rejects operator keys without a user identity", (await request('search', { method: 'POST', body: JSON.stringify({ query: 'content' }) }, 'e2e-test-key')).status === 401);
  check("search rejects blank queries", (await request('search', { method: 'POST', body: JSON.stringify({ query: '   ' }) }, alice.token)).status === 400);
  const retryComplete = await request(
    `scrape/${job.id}/retry`,
    { method: "POST" },
    alice.token,
  );
  check("completed jobs cannot be retried", retryComplete.status === 409);
  await pool.query(
    "UPDATE jobs SET status = 'failed', error = 'test failure' WHERE id = $1",
    [job.id],
  );
  const retry = await request(
    `scrape/${job.id}/retry`,
    { method: "POST" },
    alice.token,
  );
  const retried = await retry.json();
  check(
    "retry creates a distinct owned job with the same URL",
    retry.status === 202 && retried.id !== job.id && retried.url === job.url,
  );
  const old = await (await request(`scrape/${job.id}`, {}, alice.token)).json();
  check("retry preserves the failed attempt", old.status === "failed");
  const firstPage = await (
    await request("scrape?limit=1&offset=0", {}, alice.token)
  ).json();
  const secondPage = await (
    await request("scrape?limit=1&offset=1", {}, alice.token)
  ).json();
  check(
    "paginated history reaches older scrapes",
    firstPage.length === 1 &&
      secondPage.length === 1 &&
      firstPage[0].id !== secondPage[0].id,
  );
  check(
    "invalid pagination is rejected",
    (await request("scrape?limit=1000", {}, alice.token)).status === 400,
  );
  const expiresHash = createHash("sha256").update(bob.token).digest("hex");
  await pool.query(
    "UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1",
    [expiresHash],
  );
  check(
    "expired sessions are rejected",
    (await request("auth/me", {}, bob.token)).status === 401,
  );
  await request("auth/logout", { method: "POST" }, alice.token);
  check(
    "sign-out revokes the session",
    (await request("auth/me", {}, alice.token)).status === 401,
  );

  check(
    "frontend has a public landing page",
    (await fetch(web)).status === 200,
  );
  check(
    "private pages redirect to sign-in",
    (await fetch(web + "/dashboard", { redirect: "manual" })).headers.get(
      "location",
    ) === "/login",
  );
  const webLogin = await fetch(web + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: web },
    body: JSON.stringify({ email: "alice@example.com", password }),
  });
  if (!webLogin.ok)
    console.error(
      "Frontend sign-in failed:",
      webLogin.status,
      await webLogin.clone().text(),
    );
  const cookie = webLogin.headers.get("set-cookie");
  const webUser = await webLogin.json();
  check(
    "frontend sign-in sets an HttpOnly SameSite cookie and hides the token",
    webLogin.status === 200 &&
      /HttpOnly/i.test(cookie) &&
      /SameSite=lax/i.test(cookie) &&
      !webUser.token,
  );
  const sessionCookie = cookie.split(";")[0];
  const signedInPage = await fetch(web + "/dashboard", {
    headers: { Cookie: sessionCookie },
  });
  check(
    "session cookie opens the dashboard",
    signedInPage.status === 200 &&
      (await signedInPage.text()).includes("alice@example.com"),
  );
  const searchUnavailable = await fetch(web + '/api/search', {
    method: 'POST', headers: { Cookie: sessionCookie, Origin: web, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'pricing' }),
  });
  check("dashboard search reports missing configuration clearly", searchUnavailable.status === 503 && (await searchUnavailable.json()).message.includes('not configured'));
  check("search enforces cookie origin protection", (await fetch(web + '/api/search', {
    method: 'POST', headers: { Cookie: sessionCookie, Origin: 'https://evil.example', 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'pricing' }),
  })).status === 403);
  const csrf = await fetch(web + "/api/scrape", {
    method: "POST",
    headers: {
      Cookie: sessionCookie,
      Origin: "https://evil.example",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ url: "https://example.com" }),
  });
  check("cross-origin cookie mutations are rejected", csrf.status === 403);
  const malformedOrigin = await fetch(web + "/api/scrape", {
    method: "POST",
    headers: { Cookie: sessionCookie, Origin: "null" },
  });
  check(
    "malformed origins are rejected safely",
    malformedOrigin.status === 403,
  );
  const loginCsrf = await fetch(web + "/api/auth/login", {
    method: "POST",
    headers: {
      Origin: "https://evil.example",
      Authorization: "Bearer ignored",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email: "alice@example.com", password }),
  });
  check(
    "sign-in always checks origin even with an authorization header",
    loginCsrf.status === 403,
  );
  const webHistory = await fetch(web + "/api/scrape", {
    headers: { Cookie: sessionCookie },
  });
  check(
    "frontend cookie accesses private history",
    webHistory.status === 200 &&
      (await webHistory.json()).some((row) => row.id === job.id),
  );
  for (let i = 0; i < 30; i++) {
    const result = await (
      await fetch(web + `/api/scrape/${retried.id}`, {
        headers: { Cookie: sessionCookie },
      })
    ).json();
    if (result.status === "completed") break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const download = await fetch(
    web + `/api/scrape/${retried.id}/content?download=1`,
    { headers: { Cookie: sessionCookie } },
  );
  check(
    "Markdown downloads have an attachment filename and safe content type",
    download.status === 200 &&
      download.headers
        .get("content-disposition")
        .includes(`scrape-${retried.id}.md`) &&
      download.headers.get("content-type").includes("text/markdown"),
  );
  const webLogout = await fetch(web + "/api/auth/logout", {
    method: "POST",
    headers: { Cookie: sessionCookie, Origin: web },
  });
  check(
    "frontend sign-out clears and revokes the cookie",
    webLogout.status === 204 &&
      /Max-Age=0/.test(webLogout.headers.get("set-cookie")) &&
      (
        await fetch(web + "/api/auth/me", {
          headers: { Cookie: sessionCookie },
        })
      ).status === 401,
  );
  await pool.query(
    "INSERT INTO auth_rate_limits(key, attempts, resets_at) VALUES ($1, 20, now() + interval '1 minute') ON CONFLICT(key) DO UPDATE SET attempts = 20, resets_at = EXCLUDED.resets_at",
    [createHash("sha256").update("127.0.0.1").digest("hex")],
  );
  check(
    "authentication attempts are rate limited across replicas",
    (
      await request("auth/login", {
        method: "POST",
        body: JSON.stringify({ email: "alice@example.com", password }),
      })
    ).status === 429,
  );
  console.log(`Authentication & frontend: ${count} checks passed`);
} finally {
  await pool.end();
}
