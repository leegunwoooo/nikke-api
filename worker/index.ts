import { SORT_KEYS, validSort } from "../src/list-query.js";
import { bounded as withDeadline } from "../src/read-cache.js";
import { catalogRoutes } from "../src/catalog.js";
import { getPath } from "hono/utils/url";
// Public GETs can be cached at the edge. User data always goes to the app
// so BlablaLink decides access for each request.
// ANALYTICS records one point per request (path group + HIT/MISS/PASS +
// country + ASN — coarse traffic attribution, no IPs).

import { createApp } from "../src/factory.js";
import { GUIDE_PATH, LINEUP_PATH, LIVE_PATH, matchesETag, USER_PATH } from "../src/cache.js";
import { decodeOpenid, type BlaCreds } from "../src/blabla.js";
import { publicOrigin } from "../src/public-origin.js";
import { httpStorage } from "../src/storage.js";

const LIVE_TTL = 300;
// expired live-path bodies still beat an error — the shadow copy under
// "<key>#stale" answers when the shared upstream account rate-limits or 5xxs
const STALE_TTL = 7 * 86400;
const AREA_KV_TTL = 30 * 86400;

const CREDS_KEY = "bla:creds";

// CF cache API isn't in the DOM types — one typed handle for the default store
const edgeCache = (caches as unknown as {
  default: { match(k: Request): Promise<Response | undefined>; put(k: Request, r: Response): Promise<void> };
}).default;

interface Env {
  ADMIN_TOKEN?: string;
  DIST_HOST?: string;
  PUBLIC_ORIGIN?: string;
  RATE_LIMIT_SERVICE?: { fetch(request: Request): Promise<Response> };
  ANALYTICS: {
    writeDataPoint(p: { blobs: string[]; doubles: number[]; indexes: string[] }): void;
  };
  RATE_LIMITER?: { limit(opts: { key: string }): Promise<{ success: boolean }> };
  AREA_KV?: { get(k: string): Promise<string | null>; put(k: string, v: string, o?: object): Promise<void> };
}

// content hash of this bundle, injected by scripts/emit-pages-worker.ts.
// Undefined when the worker runs unbundled — caching then ignores it.
const BUILD_ID = typeof __BUILD_ID__ === "undefined" ? undefined : __BUILD_ID__;

// the whole API app runs here — built once per isolate, data reads go to
// the Pages data host. Re-check the bundle version every few minutes so a
// data refresh reaches long-lived isolates without a redeploy.
type App = Awaited<ReturnType<typeof createApp>>;
const DATA_HOST = "https://nikke-api-data.pages.dev";
const REVALIDATE_MS = 300_000;
// a build that never settles (fetch hanging on the data host) would leave every
// request in this isolate waiting forever — bound it and evict on timeout
const BUILD_TIMEOUT_MS = 30_000;
let appPromise: Promise<App> | undefined;
let appBuiltAt = 0;
let dataStamp = "";
const bounded = <T>(p: Promise<T>) => withDeadline(p, "app build timeout", BUILD_TIMEOUT_MS);
// the stamp is two fields — read the tiny _stamp.json instead of downloading
// and parsing the ~800KB characters.json on every cold isolate + revalidation.
// Data deploys from before the file existed 404: fall back to characters.json.
const stampOf = (host: string) =>
  fetch(`${host}/_stamp.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`_stamp.json ${r.status}`);
      return r.json() as Promise<{ syncedAt?: string; version?: string }>;
    })
    .then((j) => `${j.syncedAt}|${j.version}`)
    .catch(() =>
      fetch(`${host}/characters.json`)
        .then((r) => r.json() as Promise<{ syncedAt?: string; version?: string }>)
        .then((j) => `${j.syncedAt}|${j.version}`)
        .catch(() => null),
    );
// the stamp namespaces edge-cache keys — without it a cold isolate can serve
// a pre-deploy cached body for up to the TTL. Learned once per isolate (shared
// in-flight promise, failures retry next request); after that it's free.
let stampPromise: Promise<string | null> | undefined;
const dataVersionOf = (env: Env): Promise<string | null> => {
  if (dataStamp) return Promise.resolve(dataStamp);
  const host = env.DIST_HOST ?? DATA_HOST;
  return (stampPromise ??= stampOf(host).then((s) => {
    stampPromise = undefined;
    if (s !== null) dataStamp = s;
    return s;
  }));
};
function parseStamp(value: string) {
  const [syncedAt, version] = value.split("|");
  return syncedAt && version && syncedAt !== "undefined" && version !== "undefined"
    ? { syncedAt, version } : undefined;
}

// revalidation runs in the background — requests never wait on the stamp
// fetch, and a data refresh still reaches long-lived isolates within
// REVALIDATE_MS + one request
let revalidating: Promise<void> | undefined;
const getApp = async (env: Env, ctx?: ExecutionContext): Promise<App> => {
  const host = env.DIST_HOST ?? DATA_HOST;
  const now = Date.now();
  if (appPromise && now - appBuiltAt < REVALIDATE_MS) return appPromise;
  if (appPromise) {
    // warm isolate past the revalidation window — serve the current app
    // and refresh the stamp (and the app, if it changed) in the background
    const current = appPromise;
    const check = revalidating ??= withDeadline(stampOf(host), "stamp timeout").then(async (stamp) => {
      if (appPromise !== current) return;
      appBuiltAt = Date.now();
      if (stamp !== null && stamp !== dataStamp) {
        const rebuilt = bounded(createApp(httpStorage(host), {
          stamp: parseStamp(stamp), verifyBeforeSwap: true,
          buildId: BUILD_ID, publicOrigin: env.PUBLIC_ORIGIN,
        }));
        // keep the rebuild inside waitUntil — ending the request earlier
        // would let the isolate die mid-rebuild and leave a pending appPromise.
        // A failed rebuild must not drop the working app: swap only on success
        // and retry on the next revalidation window (appBuiltAt was just reset).
        await rebuilt.then(
          () => {
            if (appPromise !== current) return;
            appPromise = rebuilt;
            dataStamp = stamp;
          },
          () => {},
        );
      }
    }).finally(() => { revalidating = undefined; });
    if (ctx) ctx.waitUntil(check);
    else check.catch(() => {});
    return appPromise;
  }
  // cold isolate — build now; learn the current stamp in the background so
  // revalidation has a baseline without a second request-path fetch
  appBuiltAt = now;
  const stamp = parseStamp(dataStamp);
  const built = bounded(createApp(httpStorage(host), {
    stamp, buildId: BUILD_ID, publicOrigin: env.PUBLIC_ORIGIN,
    onStampMismatch() {
      // An old in-flight reader must never evict a newer generation.
      if (appPromise !== built) return;
      appPromise = undefined;
      dataStamp = "";
    },
  }));
  appPromise = built;
  // a failed (or hung) build must not stay cached — a rejected appPromise
  // would 500 every request in this isolate until it's evicted; retry on the
  // next one
  built.catch(() => {
    if (appPromise === built) appPromise = undefined;
  });
  const learn = dataVersionOf(env).catch(() => {});
  if (ctx) ctx.waitUntil(learn);
  return appPromise;
};

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

// canonical creds — accepts the raw __ss_storage_ls_cache_login_meta__ JSON
// (game_* keys) or our own field names
const credsOf = (raw: any) => {
  if (!raw || typeof raw !== "object") return null;
  const c = {
    open_id: String(raw.game_openid ?? raw.open_id ?? ""),
    token: String(raw.game_token ?? raw.token ?? ""),
    uid: String(raw.game_uid ?? raw.uid ?? ""),
    channel_id: Number(raw.game_channelid ?? raw.channel_id ?? 6),
    expires: String(raw.game_expire_time ?? raw.expires ?? ""),
  };
  return c.open_id && c.token ? c : null;
};

// prove the creds work by running the same login the origin does
const validateCreds = async (c: NonNullable<ReturnType<typeof credsOf>>) => {
  const res = await fetch("https://api.blablalink.com/api/user/Login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      game_openid: c.open_id,
      game_channelid: c.channel_id,
      game_token: c.token,
      game_id: "29080",
      game_expire_time: c.expires,
      game_uid: c.uid,
    }),
  });
  const j = (await res.json().catch(() => ({}))) as { code?: number; msg?: string };
  return { ok: j.code === 0, msg: j.msg };
};

// constant-time compare — a plain !== on the admin token leaks its prefix
// through response timing to anyone who can hammer the endpoint
const safeEqual = (a: string, b: string) => {
  const ab = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  let d = ab.length ^ bb.length;
  for (let i = 0; i < ab.length; i++) d |= ab[i] ^ (bb[i] ?? 0);
  return d === 0;
};

// POST /admin/token {creds} — validate upstream, then KV. GET = masked status.
const adminToken = async (request: Request, env: Env) => {
  // limit before auth — every POST spends a BlablaLink login, and an unlimited
  // endpoint is a free oracle for guessing the admin token
  const denied = await throttled(env, request, "admin", true);
  if (denied) return denied;
  if (!env.ADMIN_TOKEN || !safeEqual(request.headers.get("x-admin-token") ?? "", env.ADMIN_TOKEN))
    return json({ error: "unauthorized" }, 401);
  if (!env.AREA_KV) return json({ error: "KV not configured" }, 500);
  if (request.method === "GET") {
    const raw = await env.AREA_KV.get(CREDS_KEY);
    let c: ReturnType<typeof credsOf> = null;
    if (raw) {
      // a corrupted KV value must read as "not configured", not a 500
      try {
        c = credsOf(JSON.parse(raw));
      } catch {
        c = null;
      }
    }
    return json({ configured: !!c, open_id: c?.open_id ?? null, expires: c?.expires ?? null });
  }
  const c = credsOf(await request.json().catch(() => null));
  if (!c) return json({ error: "credentials must include game_openid and game_token" }, 400);
  const v = await validateCreds(c);
  if (!v.ok) return json({ error: `upstream login failed — credentials expired or invalid${v.msg ? `: ${v.msg}` : ""}` }, 400);
  await env.AREA_KV.put(CREDS_KEY, JSON.stringify(c));
  credsMemo = { v: c, at: Date.now() };
  return json({ ok: true, open_id: c.open_id, expires: c.expires });
};

// POST /mcp/register {url|blablaid} — verify the profile is reachable through
// the origin, then issue a personal connector key stored in KV
const REGISTER_MAX_BYTES = 4096;
const REGISTER_MAX_INPUT = 1024;

const registrationInput = async (request: Request): Promise<unknown> => {
  const length = request.headers.get("content-length");
  if (length && Number(length) > REGISTER_MAX_BYTES) {
    await request.body?.cancel();
    return json({ error: "request body too large" }, 413);
  }
  if (!request.body) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(REGISTER_MAX_BYTES);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > bytes.length) {
        await reader.cancel();
        return json({ error: "request body too large" }, 413);
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
};

const registerUser = async (request: Request, env: Env, ctx?: ExecutionContext) => {
  const denied = await throttled(env, request, "register", true);
  if (denied) return denied;
  if (!env.AREA_KV) return json({ error: "KV not configured" }, 500);
  const body = await registrationInput(request);
  if (body instanceof Response) return body;
  const { url, blablaid } = (body ?? {}) as { url?: unknown; blablaid?: unknown };
  if ([url, blablaid].some((value) => typeof value === "string" && value.length > REGISTER_MAX_INPUT))
    return json({ error: "registration input too long" }, 400);
  const raw = url ?? blablaid;
  const openid = typeof raw === "string" ? decodeOpenid(raw)?.intlOpenId : undefined;
  if (!openid) return json({ error: "a BlablaLink share URL or openid is required" }, 400);

  const origin = publicOrigin(env.PUBLIC_ORIGIN);
  const app = await getApp(env, ctx);
  const blaCreds = await getCreds(env);
  const probe = await app.fetch(
    new Request("https://internal/api/user/" + openid + "?fields=intlOpenId"),
    { blaCreds },
  );
  if (!probe.ok) return json({ error: "profile lookup failed (" + probe.status + ")" }, 502);
  const key = "u_" + crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  const stored = JSON.stringify({ openid, created: new Date().toISOString() });
  await env.AREA_KV.put("user:" + key, stored);
  keyMemo.set(key, { v: stored, at: Date.now() });
  return json({ key, url: origin + "/mcp/u/" + key });
};

const userTargetOf = (url: URL) => {
  // the path segment wins when it decodes ("/api/user/<blablaid>"), but
  // literal route names ("nikke", "roster"…) must fall through to the
  // query params instead of shadowing them
  const seg = url.pathname.match(/^\/api\/user\/([^/?]+)/)?.[1];
  for (const raw of [
    seg,
    url.searchParams.get("blablaid"),
    url.searchParams.get("openid"),
    url.searchParams.get("url"),
  ]) {
    const id = raw ? decodeOpenid(raw)?.intlOpenId : null;
    if (id) return id;
  }
  return null;
};

// KV reads are the scarcest free-tier quota after requests (100k/day) and
// all three values below change rarely — creds only on manual admin reseed,
// connector keys never, area ids only once per profile. Isolate-memory
// memoization turns repeat reads free; worst-case staleness is TTL seconds.
const CREDS_MEMO_MS = 60_000;
const KEY_MEMO_MS = 3600_000;
const AREA_MEMO_MS = 3600_000;
let credsMemo: { v: BlaCreds | undefined; at: number } | undefined;
const keyMemo = new Map<string, { v: string; at: number }>();
const areaMemo = new Map<string, { v: string; at: number }>();

// isolate memos outlive a single request by design — tests need them cleared
// to exercise a different KV state in the same process. The learned data stamp
// must reset too, or only the first test in a process ever exercises stampOf.
export const resetWorkerMemos = () => {
  appPromise = undefined;
  appBuiltAt = 0;
  credsMemo = undefined;
  keyMemo.clear();
  areaMemo.clear();
  dataStamp = "";
  stampPromise = undefined;
};

const getCreds = async (env: Env) => {
  const previous = credsMemo;
  const now = Date.now();
  if (previous && now - previous.at < CREDS_MEMO_MS) return previous.v;
  const raw = await env.AREA_KV?.get(CREDS_KEY);
  // A KV read that started before a credential refresh cannot replace it.
  if (credsMemo !== previous && credsMemo) return credsMemo.v;
  let v: BlaCreds | undefined;
  try {
    v = raw ? credsOf(JSON.parse(raw)) ?? undefined : undefined;
  } catch { /* corrupted values count as unconfigured */ }
  credsMemo = { v, at: now };
  return v;
};

// misses aren't memoized — a newly registered key must work on any isolate
// immediately, while known keys are immutable and safe to remember
const getConnector = async (env: Env, key: string) => {
  const m = keyMemo.get(key);
  const now = Date.now();
  if (m && now - m.at < KEY_MEMO_MS) return m.v;
  const v = await env.AREA_KV?.get(`user:${key}`);
  if (v != null) keyMemo.set(key, { v, at: now });
  return v ?? null;
};

const getArea = async (env: Env, openid: string) => {
  const m = areaMemo.get(openid);
  const now = Date.now();
  if (m && now - m.at < AREA_MEMO_MS) return m.v;
  const v = await env.AREA_KV?.get(openid);
  if (v != null) areaMemo.set(openid, { v, at: now });
  return v ?? null;
};

// A development fallback for requests that don't touch KV.
const windows = new Map<string, number[]>();
const inMemoryLimited = (key: string, limit = 60) => {
  const now = Date.now();
  // bound memory under IP-scan bursts — sweep dead windows only when large
  if (windows.size > 5000)
    for (const [k, ts] of windows) if (now - ts[ts.length - 1] > 60_000) windows.delete(k);
  const w = (windows.get(key) ?? []).filter((t) => now - t < 60_000);
  if (w.length >= limit) return true;
  w.push(now);
  windows.set(key, w);
  return false;
};

// Limit origin-bound requests. Pages delegates to a Worker service because
// Pages Functions cannot bind a native rate limiter directly.
const throttled = async (env: Env, request: Request, group = "", shared = false) => {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const key = group ? group + ":" + ip : ip;
  let allowed: boolean;
  try {
    if (env.RATE_LIMITER) {
      allowed = (await env.RATE_LIMITER.limit({ key })).success;
    } else if (env.RATE_LIMIT_SERVICE) {
      const result = await env.RATE_LIMIT_SERVICE.fetch(new Request("https://internal/limit", {
        method: "POST",
        body: key,
      }));
      if (result.status !== 204 && result.status !== 429) {
        console.error("Rate limiter unavailable: unexpected service status", result.status);
        return json({ error: "rate limiter unavailable" }, 503);
      }
      allowed = result.status === 204;
    } else if (shared && env.AREA_KV) {
      console.error("Rate limiter unavailable: service binding not configured");
      return json({ error: "rate limiter unavailable" }, 503);
    } else {
      allowed = !inMemoryLimited(key, group === "admin" ? 10 : 60);
    }
  } catch {
    console.error("Rate limiter unavailable: limiter request failed");
    return json({ error: "rate limiter unavailable" }, 503);
  }
  if (allowed) return null;
  const response = json({ error: "rate limited — retry shortly" }, 429);
  response.headers.set("Retry-After", "60");
  return response;
};

// only documented params may reach the origin or fork the cache key — junk
// params (?x=1, ?x=2…) each mint a unique key and turn every request into a
// paid origin MISS. Keep in sync with c.req.query() params in src/factory.ts
const ALLOWED_PARAMS = new Set([
  "snapshot", ...catalogRoutes.flatMap(route => route.filters),
  "q", "page", "limit", "offset", "fields", "lang", "family", "category", "nikke", "speaker",
  "chapter", "after", "mode", "element", "class", "burst", "corporation", "weapon", "rarity",
  "grade", "rare", "groupId", "rank", "slot", "resourceId", "orphans", "collection", "id",
  "name", "skin", "anim", "done", "required", "sort", "order", "type", "all", "blablaid", "openid",
  "url", "area", "exact", "names", "path", "around", "radius", "maxChapter", "exactSpeaker", "withSpeaker", "previousSpeaker", "nextSpeaker", "context", "from", "to", "voiceLang", "cv", "year", "kind", "rerun",
]);

// dedupe concurrent misses on the same key — a cold-cache burst (deploy,
// burst-asset storm) otherwise pays one origin trip per concurrent request
const inflight = new Map<string, Promise<Response>>();

// group by route family — /api/user/<openid>/nikke -> /api/user
const pathGroup = (pathname: string) => pathname.split("/").slice(0, 3).join("/") || "/";

const outgoing = (
  res: Response,
  edge: "HIT" | "MISS" | "PASS" | "STALE",
  noStore: boolean,
  ifNoneMatch: string | null,
) => {
  const etag = res.headers.get("etag");
  if (!noStore && res.status === 200 && etag && matchesETag(ifNoneMatch, etag)) {
    const headers = new Headers({ etag, "x-edge-cache": edge });
    const control = res.headers.get("cache-control");
    if (control) headers.set("cache-control", control);
    return new Response(null, { status: 304, headers });
  }
  const out = new Response(res.body, res);
  out.headers.set("x-edge-cache", edge);
  if (noStore) out.headers.set("Cache-Control", "no-store");
  return out;
};

const router = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);

    const group = pathGroup(url.pathname);
    // Request.cf isn't in the DOM types — country/ASN only, never the IP
    const cf = (request as { cf?: { country?: string; asn?: number } }).cf;
    const track = (edge: string) =>
      env.ANALYTICS?.writeDataPoint({
        blobs: [group, edge, cf?.country ?? "", String(cf?.asn ?? "")],
        doubles: [1],
        indexes: [group],
      });

    if (url.pathname === "/admin/token") {
      if (request.method === "GET" || request.method === "POST") return adminToken(request, env);
      return json({ error: "method not allowed" }, 405);
    }
    if (url.pathname === "/mcp/register") {
      if (request.method !== "POST") return json({ error: "method not allowed" }, 405);
      return registerUser(request, env, ctx);
    }

    // /mcp/u/<key> — bound connector: resolve the key, inject the profile,
    // rewrite to plain /mcp. MCP is stateless POST; skip the GET cache path.
    const um = url.pathname.match(/^\/mcp\/u\/([A-Za-z0-9_-]+)$/);
    if (um) {
      const denied = await throttled(env, request, "u", true);
      if (denied) return denied;
      const raw = await getConnector(env, um[1]);
      if (!raw) return json({ error: "unknown connector key" }, 404);
      let openid: string;
      try {
        const stored = JSON.parse(raw) as { openid?: unknown };
        if (typeof stored.openid !== "string" || !/^\d+$/.test(stored.openid)) throw new Error("bad");
        openid = stored.openid;
      } catch {
        // a corrupted KV value would otherwise 500 (or NaN the lookup) until
        // the memo entry expires — drop it and answer a clean error
        keyMemo.delete(um[1]);
        return json({ error: "connector key unreadable — register again" }, 500);
      }
      url.pathname = "/mcp";
      const blaCreds = await getCreds(env);
      const app = await getApp(env, ctx);
      const res = await app.fetch(new Request(url.toString(), request), { blaCreds, boundBlablaid: openid });
      track("PASS");
      return new Response(res.body, res);
    }

    const routePath = getPath(request);
    const userPath = USER_PATH(routePath);
    const publicLive = LIVE_PATH(routePath);
    const bypassCache = userPath || GUIDE_PATH(routePath);
    const target = userPath ? userTargetOf(url) : null;
    const isGet = request.method === "GET" || request.method === "HEAD";
    let key: Request | undefined;
    let staleReq: Request | undefined; // serve-stale shadow key, live paths only
    let settle: ((res: Response) => void) | undefined;
    let callerArea = false; // ?area= came from the request, not the remembered value

    // GET: serve from edge cache BEFORE touching the app or KV — a hit
    // shouldn't spend an app init (characters.json read) or creds lookup.
    // ?refresh bypasses the cache — keep it admin-only so anonymous callers
    // can't burn function invocations + data fetches on repeat
    const refresh =
      url.searchParams.has("refresh") &&
      !!env.ADMIN_TOKEN &&
      request.headers.get("x-admin-token") === env.ADMIN_TOKEN;
    if (isGet) {
      url.searchParams.delete("refresh");
      for (const p of [...url.searchParams.keys()]) if (!ALLOWED_PARAMS.has(p)) url.searchParams.delete(p);
      // Ignored sort hints must not create additional edge cache entries.
      if (Object.hasOwn(SORT_KEYS, routePath) && !validSort(routePath,
        url.searchParams.get("sort") ?? undefined, url.searchParams.get("order") ?? undefined)) {
        url.searchParams.delete("sort");
        url.searchParams.delete("order");
      }
      callerArea = url.searchParams.has("area");
      url.searchParams.sort(); // param order shouldn't split the cache
      // fields order shouldn't either — ?fields=a,b and ?fields=b,a are the
      // same response, so canonicalize before they fork the cache key
      const f = url.searchParams.getAll("fields");
      if (f.length) {
        const v = [...new Set(f.flatMap((s) => s.split(",").map((x) => x.trim())).filter(Boolean))]
          .sort()
          .join(",");
        url.searchParams.delete("fields");
        if (v) url.searchParams.set("fields", v);
      }
    }
    const inm = request.headers.get("if-none-match");
    if (isGet && !bypassCache) {
      // version-scope the cache key — a data or code deploy must not let this
      // isolate keep serving pre-deploy bodies for the rest of their TTL.
      // /burst-assets/<revision>/… is already pinned to the ArtHub revision
      // and relays upstream bytes unchanged, so a deploy must not throw away
      // those (up to 64 MB) entries and re-fetch them from the source CDN
      const pinned = url.pathname.startsWith("/burst-assets/");
      const dv = pinned ? null : await dataVersionOf(env);
      const v = pinned ? "" : [dv, BUILD_ID].filter(Boolean).join("|");
      const keyUrl = new URL(url);
      if (v) keyUrl.searchParams.set("__v", v);
      key = new Request(keyUrl.toString());
      // query marker, not a fragment — Request URLs may drop "#" parts
      if (publicLive) {
        const su = new URL(key.url);
        su.searchParams.set("__stale", "1");
        staleReq = new Request(su.toString());
      }
      if (!refresh) {
        const hit = await edgeCache.match(key);
        if (hit) {
          track("HIT");
          return outgoing(hit, "HIT", publicLive, inm);
        }
        // followers share the leader's origin fetch rather than each paying
        // for one — the shared response behaves like a hit for them
        const pending = inflight.get(key.url);
        if (pending) {
          try {
            track("HIT");
            return outgoing((await pending).clone(), "HIT", publicLive, inm);
          } catch {
            return json({ error: "origin unavailable" }, 502);
          }
        }
      }
    }

    // cache miss/pass — rate-limit before paying for creds (a KV read) or the
    // app build; a rejected request must not spend either
    const needsCreds = userPath || LINEUP_PATH.test(routePath) || routePath === "/mcp";
    const denied = await throttled(env, request, "", needsCreds);
    if (denied) return denied;

    // A remembered area saves an upstream lookup. Roster requests sweep all
    // areas unless the caller explicitly selected one.
    if (isGet && target && !callerArea && !/^\/api\/user\/(?:[^/]+\/)?roster$/.test(url.pathname)) {
      const area = await getArea(env, target);
      if (area) url.searchParams.set("area", area);
    }
    const blaCreds = needsCreds && !(isGet && routePath === "/mcp") ? await getCreds(env) : undefined;
    const app = await getApp(env, ctx);
    const generation = appPromise;

    if (!isGet) {
      const res = await app.fetch(request, { blaCreds });
      track("PASS");
      const out = new Response(res.body, res);
      out.headers.set("Cache-Control", "no-store");
      return out;
    }

    // register as the coalescing leader only now — throttle, creds and the
    // app build all sit before this point, so no early exit can leave a
    // promise followers would await forever and wedge the key for the
    // isolate. Everything after this is inside the fetch try/catch below.
    if (!refresh && key) {
      const pending = inflight.get(key.url);
      if (pending) {
        try {
          track("HIT");
          return outgoing((await pending).clone(), "HIT", publicLive, inm);
        } catch {
          return json({ error: "origin unavailable" }, 502);
        }
      }
      inflight.set(key.url, new Promise<Response>((resolve) => (settle = resolve)));
    }

    // Cache and share the full response before evaluating each client's condition.
    const oh = new Headers(request.headers);
    oh.set("if-none-match", "");
    let res: Response;
    try {
      res = await app.fetch(new Request(url.toString(), { headers: oh, method: "GET" }), { blaCreds });
    } catch {
      const stale = staleReq ? await edgeCache.match(staleReq).catch(() => undefined) : undefined;
      res = stale ?? json({ error: "origin unavailable" }, 502);
      settle?.(res.clone());
      if (settle && key) inflight.delete(key.url);
      const edge = stale ? "STALE" : bypassCache ? "PASS" : "MISS";
      track(edge);
      return outgoing(res, edge, publicLive || bypassCache, inm);
    }
    // live paths sit on a shared upstream account — when it rate-limits or
    // 5xxs, answer the last good copy rather than the error
    if (publicLive && !res.ok && staleReq) {
      const stale = await edgeCache.match(staleReq).catch(() => undefined);
      if (stale) {
        settle?.(stale.clone());
        if (settle && key) inflight.delete(key.url);
        track("STALE");
        return outgoing(stale, "STALE", publicLive, inm);
      }
    }
    if (key && generation === appPromise && res.ok && (publicLive || !res.headers.get("cache-control")?.includes("no-store"))) {
      const stored = new Response(res.clone().body, res);
      if (publicLive) stored.headers.set("Cache-Control", "public, max-age=" + LIVE_TTL + ", s-maxage=" + LIVE_TTL);
      // a clone for coalesced followers — `stored` itself is consumed by put
      const shared = stored.clone();
      ctx.waitUntil(edgeCache.put(key, stored));
      // serve-stale shadow: the Cache API drops entries past TTL, so the
      // fallback copy lives under a separate key with a long lifetime
      if (staleReq) {
        const shadow = shared.clone();
        shadow.headers.set("Cache-Control", `public, max-age=${STALE_TTL}, s-maxage=${STALE_TTL}`);
        ctx.waitUntil(edgeCache.put(staleReq, shadow));
      }
      settle?.(shared);
    } else settle?.(res.clone());

    if (res.ok && target && env.AREA_KV && !callerArea) {
      const kv = env.AREA_KV;
      const body = res.clone();
      ctx.waitUntil((async () => {
        try {
          const profile = (await body.json()) as { areaId?: number };
          if (typeof profile.areaId !== "number") return;
          const value = String(profile.areaId);
          const memo = areaMemo.get(target);
          if (memo?.v === value && Date.now() - memo.at <= AREA_KV_TTL) return;
          await kv.put(target, value, { expirationTtl: AREA_KV_TTL });
          areaMemo.set(target, { v: value, at: Date.now() });
        } catch { /* remembering an area is best effort */ }
      })());
    }
    if (settle && key) inflight.delete(key.url);
    const edge = bypassCache ? "PASS" : "MISS";
    track(edge);
    return outgoing(res, edge, publicLive || bypassCache, inm);
  },
};


export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    try {
      return await router.fetch(request, env, ctx);
    } catch {
      return json({ error: "internal error" }, 500);
    }
  },
};
