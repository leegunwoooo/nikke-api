import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";

// worker/index.ts grabs caches.default at import time — stub it first
const edge = new Map<string, Response>();
(globalThis as any).caches = {
  default: {
    match: async (k: Request) => edge.get(k.url)?.clone(),
    put: async (k: Request, r: Response) => void edge.set(k.url, r.clone()),
  },
};
const { default: worker, resetWorkerMemos } = await import("../worker/index.js");
const { resetBlaSession } = await import("../src/blabla.js");

const DIST = path.join(import.meta.dirname, "fixtures/dist");
const DIST_HOST = "https://dist.test";
const CREDS = JSON.stringify({ open_id: "test-openid", token: "test-token", uid: "", channel_id: 6, expires: "" });

// DIST_HOST reads come from the fixtures, BlablaLink is scripted per area.
// areaCalls records which servers GetUserCharacters was asked for.
// the fixture player lives on 83 — other areas answer "not here", like the
// real upstream does for a foreign openid. Tests that exercise ?area= or a
// KV-remembered non-83 area override this.
const defaultBasicInfo = (a: number) =>
  a === 83 ? { nickname: "t", lv: 1, character_count: 1 } : null;

function stubFetch(
  perArea: (area: number) => { code: number; characters?: unknown[]; msg?: string } = () => ({ code: 0 }),
  opts: { missing?: string[]; basicInfo?: (area: number) => Record<string, unknown> | null } = {},
) {
  const orig = globalThis.fetch;
  resetBlaSession();
  const areaCalls: number[] = [];
  const paths: string[] = [];
  const distPaths: string[] = [];
  const lineupCalls: number[] = [];
  let cdkCalls = 0;
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (url.startsWith(DIST_HOST)) {
      const rel = url.slice(DIST_HOST.length + 1);
      distPaths.push(rel);
      if (opts.missing?.includes(rel)) return new Response("not found", { status: 404 });
      return readFile(path.join(DIST, rel)).then(
        (b) => new Response(b),
        () => new Response("not found", { status: 404 }),
      );
    }
    paths.push(url);
    const body = init?.body ? JSON.parse(init.body) : {};
    if (url.endsWith("/api/user/Login"))
      return new Response(JSON.stringify({ code: 0 }), { headers: { "set-cookie": "game_token=t; Path=/" } });
    if (url.includes("GetUserGamePlayerInfo")) return Response.json({ code: 0, data: { area_id: 83 } });
    if (url.includes("GetUserProfileBasicInfo")) {
      const bi = (opts.basicInfo ?? defaultBasicInfo)(body.nikke_area_id);
      return Response.json(bi ? { code: 0, data: { basic_info: bi } } : { code: 1303001, data: {} });
    }
    if (url.includes("GetUserCharacters")) {
      areaCalls.push(body.nikke_area_id);
      const r = perArea(body.nikke_area_id);
      return Response.json({ code: r.code, msg: r.msg ?? "", data: { characters: r.characters } });
    }
    if (url.includes("GetUserCharacterDetails"))
      return Response.json({ code: 0, data: { character_details: [], state_effects: [] } });
    if (url.includes("GetUserProfileOutpostInfo")) return Response.json({ code: 0, data: { outpost_info: null } });
    if (url.includes("GetMainQuestClearRankList")) {
      lineupCalls.push(body.stage_id);
      return Response.json({ code: 0, data: { list: [] } });
    }
    if (url.includes("GetCdkRedemption")) {
      cdkCalls++;
      return Response.json({ code: 0, data: { cdk_redemption_list: [] } });
    }
    return Response.json({ code: -1, msg: "unmocked" });
  }) as typeof fetch;
  return {
    areaCalls,
    paths,
    distPaths,
    lineupCalls,
    get cdkCalls() {
      return cdkCalls;
    },
    restore: () => {
      globalThis.fetch = orig;
    },
  };
}

function envOf(seed: Record<string, string> = {}) {
  const kv = new Map<string, string>([["bla:creds", CREDS], ...Object.entries(seed)]);
  return {
    kv,
    env: {
      DIST_HOST,
      RATE_LIMITER: { limit: async () => ({ success: true }) },
      AREA_KV: {
        get: async (k: string) => kv.get(k) ?? null,
        put: async (k: string, v: string) => void kv.set(k, v),
      },
    } as any,
  };
}

// runs one request and waits for its waitUntil work (edge put, KV write)
async function send(env: any, pathAndQuery: string, headers: Record<string, string> = {}, init?: RequestInit) {
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p) } as any;
  const res: Response = await worker.fetch(
    new Request(`https://api.test${pathAndQuery}`, { headers, ...init }),
    env,
    ctx,
  );
  await Promise.all(pending);
  return res;
}

test("cold docs use the stamp and concurrent character requests share one read", async () => {
  const stub = stubFetch();
  try {
    const { env } = envOf();
    assert.equal((await send(env, "/openapi.json")).status, 200);
    assert.deepEqual(stub.distPaths, ["_stamp.json"]);
    const responses = await Promise.all(["라피", "앵커"].map(q => send(env, "/api/nikkes?q=" + q)));
    assert.deepEqual(responses.map(r => r.status), [200, 200]);
    assert.equal(stub.distPaths.filter(p => p === "characters.json").length, 1);
  } finally {
    stub.restore();
  }
});

const ALL_AREAS = [83, 81, 84, 82, 85];
const has = (stub: { paths: string[] }, method: string) => stub.paths.some((u) => u.includes(method));

// every test uses its own id — the worker memoizes areas per isolate. Ids are
// 19 digits like real ones: a short id fails atob and takes another code path.
test("roster sweeps every server after a profile lookup remembered the area", async () => {
  const id = "1000000000000000001";
  const stub = stubFetch((a) => ({ code: 0, characters: [{ name_code: a }] }));
  try {
    const { env, kv } = envOf();
    const profile = await send(env, `/api/user/${id}`);
    assert.equal(profile.status, 200);
    assert.equal(kv.get(id), "83"); // the area really was remembered

    const res = await send(env, `/api/user/${id}/roster`);
    assert.equal(res.status, 200);
    assert.deepEqual(stub.areaCalls, ALL_AREAS);
    assert.deepEqual(((await res.json()) as any).areas.map((a: any) => a.area), ALL_AREAS);
  } finally {
    stub.restore();
  }
});

test("roster ignores a remembered area of 0 instead of answering 400", async () => {
  const id = "1000000000000000002";
  const stub = stubFetch((a) => (a === 81 ? { code: 0, characters: [{ name_code: 1 }] } : { code: 0 }));
  try {
    const { env } = envOf({ [id]: "0" });
    const res = await send(env, `/api/user/${id}/roster`);
    assert.equal(res.status, 200);
    assert.deepEqual(((await res.json()) as any).areas.map((a: any) => a.area), [81]);
    assert.deepEqual(stub.areaCalls, ALL_AREAS);
  } finally {
    stub.restore();
  }
});

test("roster keeps a caller's own ?area=", async () => {
  const id = "1000000000000000003";
  const stub = stubFetch((a) => ({ code: 0, characters: [{ name_code: a }] }));
  try {
    const { env } = envOf({ [id]: "83" });
    const res = await send(env, `/api/user/${id}/roster?area=81`);
    assert.equal(res.status, 200);
    assert.deepEqual(stub.areaCalls, [81]);
  } finally {
    stub.restore();
  }
});

test("legacy /api/user/roster?blablaid= also sweeps every server", async () => {
  const id = "1000000000000000004";
  const stub = stubFetch((a) => ({ code: 0, characters: [{ name_code: a }] }));
  try {
    const { env } = envOf({ [id]: "83" });
    const res = await send(env, `/api/user/roster?blablaid=${id}`);
    assert.equal(res.status, 200);
    assert.deepEqual(stub.areaCalls, ALL_AREAS);
  } finally {
    stub.restore();
  }
});

test("profile, nikke and nikke-builds still use the remembered area", async () => {
  const id = "1000000000000000005";
  const stub = stubFetch((a) => ({ code: 0, characters: [{ name_code: 3003, lv: a }] }), {
    // the KV-remembered area answers directly — the probe never runs
    basicInfo: () => ({ nickname: "t", lv: 1, character_count: 1 }),
  });
  try {
    const { env } = envOf({ [id]: "81" });
    const profile = await send(env, `/api/user/${id}`);
    assert.equal(((await profile.json()) as any).areaId, 81);
    for (const p of ["/nikke", "/nikke-builds?names=%EC%95%B5%EC%BB%A4"]) {
      stub.areaCalls.length = 0;
      const res = await send(env, `/api/user/${id}${p}`);
      assert.equal(res.status, 200, p);
      assert.deepEqual(stub.areaCalls, [81], p);
    }
    assert.equal(has(stub, "GetUserGamePlayerInfo"), false); // the call the area saves
  } finally {
    stub.restore();
  }
});

test("a rate-limited empty server still returns the account's roster", async () => {
  const id = "1000000000000000006";
  const stub = stubFetch((a) =>
    a === 84 ? { code: 212000, msg: "too frequently" } : a === 83 ? { code: 0, characters: [{ name_code: 1 }] } : { code: 0 },
  );
  try {
    const { env } = envOf();
    const res = await send(env, `/api/user/${id}/roster`);
    assert.equal(res.status, 200);
    assert.deepEqual(((await res.json()) as any).areas.map((a: any) => a.area), [83]);
  } finally {
    stub.restore();
  }
});

test("a caller's ?area= is never remembered", async () => {
  const id = "1000000000000000007";
  const stub = stubFetch(undefined, {
    // 84/81 answer explicit ?area= calls with an empty same-id account —
    // unpopulated, so the auto-detect probe still lands on the played 83
    basicInfo: (a) =>
      a === 83
        ? { nickname: "t", lv: 1, character_count: 1 }
        : a === 81 || a === 84
          ? { nickname: "e", lv: 1, character_count: 0 }
          : null,
  });
  try {
    const { env, kv } = envOf();
    const first = await send(env, `/api/user/${id}?area=84`);
    assert.equal(((await first.json()) as any).areaId, 84);
    assert.equal(kv.get(id), undefined);

    // the server's own answer is remembered, and a later ?area= can't move it
    await (await send(env, `/api/user/${id}`)).text();
    assert.equal(kv.get(id), "83");
    await (await send(env, `/api/user/${id}?area=81`)).text();
    assert.equal(kv.get(id), "83");
    const next = await send(env, `/api/user/${id}`);
    assert.equal(((await next.json()) as any).areaId, 83);
  } finally {
    stub.restore();
  }
});

test("corrupted creds in KV never 500 a request", async () => {
  const id = "1000000000000000008";
  const stub = stubFetch();
  try {
    for (const raw of ["not json", JSON.stringify({ open_id: "missing-token" })]) {
      resetWorkerMemos();
      const { env } = envOf({ "bla:creds": raw });
      const res = await send(env, `/api/user/${id}`);
      assert.equal(res.status, 503, `${raw} -> ${res.status}`);
      assert.match(((await res.json()) as any).error ?? "", /\w+/);
    }
  } finally {
    stub.restore();
    resetWorkerMemos();
  }
});

test("a corrupted connector value answers a clean error, not a parse crash", async () => {
  resetWorkerMemos();
  const { env } = envOf({ "user:u_corrupt": '{"openid":' });
  for (let i = 0; i < 2; i++) {
    const res = await send(env, "/mcp/u/u_corrupt");
    assert.equal(res.status, 500);
    assert.match(((await res.json()) as any).error, /unreadable/);
  }
  resetWorkerMemos();
});

test("/mcp/u rate limit keys on the caller IP, not the URL key", async () => {
  resetWorkerMemos();
  const keys: string[] = [];
  const { env } = envOf({ "user:u_aaaa": JSON.stringify({ openid: "1000000000000000009" }) });
  env.RATE_LIMITER = {
    limit: async ({ key }: { key: string }) => (keys.push(key), { success: true }),
  };
  await send(env, "/mcp/u/u_aaaa", { "cf-connecting-ip": "203.0.113.7" });
  await send(env, "/mcp/u/u_bbbb", { "cf-connecting-ip": "203.0.113.7" });
  await send(env, "/mcp/u/u_cccc");
  assert.deepEqual(keys, ["u:203.0.113.7", "u:203.0.113.7", "u:unknown"]);
  resetWorkerMemos();
});

// an unreadable manifest is not "no tables" — a 200 with [] would be edge
// cached for a day
test("/api/tables answers a non-cacheable 503 when the manifest read fails", async () => {
  resetWorkerMemos();
  const stub = stubFetch();
  const inner = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (url.endsWith("/_manifest.json")) return new Response("bad", { status: 500 });
    return inner(input, init);
  }) as typeof fetch;
  try {
    const { env } = envOf();
    const res = await send(env, "/api/tables");
    assert.equal(res.status, 503);
    assert.equal(res.headers.get("cache-control"), null);
  } finally {
    stub.restore();
  }
});

test("stage lineups get creds injected and a short edge cache", async () => {
  const stub = stubFetch();
  try {
    const { env } = envOf();
    const first = await send(env, "/api/stages/6000001/lineups");
    assert.equal(first.status, 200);
    // KV creds -> app -> upstream rank list; the app resolved the account area
    assert.equal(stub.lineupCalls.length, 1);
    assert.deepEqual(stub.lineupCalls, [6000001]);

    // repeat GET absorbs at the edge instead of re-hitting BlablaLink
    const second = await send(env, "/api/stages/6000001/lineups");
    assert.equal(second.status, 200);
    assert.equal(stub.lineupCalls.length, 1);
    assert.equal(second.headers.get("x-edge-cache"), "HIT");

    // a "0-1" style name path is a live path too — creds must be injected
    const named = await send(env, "/api/stages/0-1/lineups");
    assert.equal(named.status, 200);
    assert.equal(stub.lineupCalls.length, 2);
  } finally {
    stub.restore();
  }
});

test("/api/codes takes the short edge cache without spending creds", async () => {
  const stub = stubFetch();
  try {
    const { env } = envOf();
    const first = await send(env, "/api/codes");
    assert.equal(first.status, 200);
    assert.equal(stub.cdkCalls, 1);

    const second = await send(env, "/api/codes");
    assert.equal(second.status, 200);
    assert.equal(second.headers.get("x-edge-cache"), "HIT");
    assert.equal(stub.cdkCalls, 1);

    // public feed — no session login, so no creds/KV spend at all
    assert.ok(!stub.paths.some((u) => u.endsWith("/api/user/Login")));
  } finally {
    stub.restore();
  }
});

test("version stamp reads _stamp.json instead of the full characters.json", async () => {
  const stub = stubFetch();
  try {
    resetWorkerMemos();
    const { env } = envOf();
    const res = await send(env, "/api/nikkes");
    assert.equal(res.status, 200);
    const stampAt = stub.distPaths.indexOf("_stamp.json");
    assert.ok(stampAt >= 0, "expected a _stamp.json fetch, got " + JSON.stringify(stub.distPaths));
  } finally {
    stub.restore();
  }
});

test("version stamp falls back to characters.json when _stamp.json is missing", async () => {
  const stub = stubFetch(() => ({ code: 0 }), { missing: ["_stamp.json"] });
  try {
    resetWorkerMemos();
    const { env } = envOf();
    const res = await send(env, "/api/nikkes");
    assert.equal(res.status, 200);
    assert.ok(stub.distPaths.includes("characters.json"));
  } finally {
    stub.restore();
  }
});

test("catalog filters survive the edge and use distinct cache keys", async () => {
  const stub = stubFetch();
  try {
    resetWorkerMemos();
    edge.clear();
    const { env } = envOf();
    const read = async (path: string) => {
      const res = await send(env, "/api/skills?" + path);
      assert.equal(res.status, 200);
      return (await res.json() as { count: number }).count;
    };
    assert.equal(await read("functionId=45"), 1);
    assert.equal(await read("functionId=46"), 0);
    assert.equal(await read("characterId=1"), 1);
    assert.equal((await send(env, "/api/skills?snapshot=bad")).status, 400);
  } finally {
    stub.restore();
  }
});

test("conditional GET on a miss stores the full response for later hits", async () => {
  const stub = stubFetch();
  try {
    resetWorkerMemos();
    edge.clear();
    const { env } = envOf();
    const path = "/api/nikkes/1";
    const first = await send(env, path);
    const etag = first.headers.get("etag");
    assert.ok(etag);
    edge.clear();
    for (const state of ["MISS", "HIT"]) {
      const res = await send(env, path, { "If-None-Match": `"old", ${etag}` });
      assert.equal(res.status, 304);
      assert.equal(res.headers.get("x-edge-cache"), state);
      assert.equal(res.headers.get("etag"), etag);
      assert.equal(await res.text(), "");
    }
    const full = await send(env, path);
    assert.equal(full.headers.get("x-edge-cache"), "HIT");
    assert.equal(await full.text(), await first.text());
  } finally {
    stub.restore();
  }
});

// junk query params must not mint unique cache keys — ?x=1 and ?x=2 are the
// same resource, so the second request has to be a HIT
test("unknown query params are stripped before cache keying", async () => {
  const stub = stubFetch();
  try {
    resetWorkerMemos();
    edge.clear();
    const { env } = envOf();
    const first = await send(env, "/api/codes?junk=1");
    assert.equal(first.status, 200);
    assert.equal(stub.cdkCalls, 1);

    const second = await send(env, "/api/codes?junk=2&another=3");
    assert.equal(second.status, 200);
    assert.equal(second.headers.get("x-edge-cache"), "HIT");
    assert.equal(stub.cdkCalls, 1); // no second upstream trip
  } finally {
    stub.restore();
  }
});

// concurrent misses on the same key share one origin fetch
test("concurrent misses coalesce into a single origin fetch", async () => {
  const stub = stubFetch();
  try {
    resetWorkerMemos();
    const { env } = envOf();
    edge.clear();
    const [a, b] = await Promise.all([send(env, "/api/codes"), send(env, "/api/codes")]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(stub.cdkCalls, 1); // follower shared the leader's fetch
    assert.equal(b.headers.get("x-edge-cache"), "HIT");
  } finally {
    stub.restore();
  }
});

test("profile and roster ignore legacy cache entries after a privacy change", async () => {
  resetWorkerMemos();
  const path = "/api/user/1000000000000000010";
  let isPublic = true;
  const stub = stubFetch(() => isPublic
    ? { code: 0, characters: [{ name_code: 1 }] }
    : { code: 1301002 });
  const inner = globalThis.fetch;
  globalThis.fetch = (async (input, init) => {
    if (!isPublic && String(input).includes("GetUserProfileBasicInfo"))
      return Response.json({ code: 1301002, msg: "private profile" });
    return inner(input, init);
  }) as typeof fetch;
  const cache = (globalThis as any).caches.default;
  const match = cache.match;
  const matched: string[] = [];
  cache.match = async (key: Request) => {
    matched.push(key.url);
    return Response.json({ legacy: true });
  };
  try {
    const { env } = envOf();
    for (const route of [path, path + "/roster"]) {
      const res = await send(env, route);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("cache-control"), "no-store");
      assert.equal(res.headers.get("etag"), null);
      assert.equal(res.headers.get("x-edge-cache"), "PASS");
    }
    isPublic = false;
    const profile = await send(env, path);
    assert.equal(profile.status, 502);
    assert.deepEqual(await profile.json(), { error: "upstream lookup failed", code: 1301002 });
    const roster = await send(env, path + "/roster");
    assert.equal(roster.status, 404);
    assert.deepEqual(await roster.json(), { error: "nikke list is private", reason: "private" });
    assert.deepEqual(matched, []);
  } finally {
    cache.match = match;
    stub.restore();
  }
});

test("public feeds still serve stale data after an upstream failure", async () => {
  resetWorkerMemos();
  edge.clear();
  const stub = stubFetch();
  const inner = globalThis.fetch;
  try {
    const { env } = envOf();
    assert.equal((await send(env, "/api/codes")).status, 200);
    for (const k of edge.keys()) if (!k.includes("__stale")) edge.delete(k);
    globalThis.fetch = (async (input, init) => {
      if (String(input).includes("GetCdkRedemption")) return Response.json({ code: 1 });
      return inner(input, init);
    }) as typeof fetch;
    const res = await send(env, "/api/codes");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-edge-cache"), "STALE");
  } finally {
    stub.restore();
  }
});

// "?blablaid=" is not a path segment — literal route names under /api/user/
// used to shadow it, so param-form lookups never got the remembered area
test("param-form user routes still get the remembered area", async () => {
  const id = "1000000000000000011";
  const stub = stubFetch((a) => ({ code: 0, characters: [{ name_code: 3003, lv: a }] }));
  try {
    const { env } = envOf({ [id]: "81" });
    const res = await send(env, `/api/user/nikke?blablaid=${id}`);
    assert.equal(res.status, 200);
    assert.deepEqual(stub.areaCalls, [81]);
    assert.equal(has(stub, "GetUserGamePlayerInfo"), false); // the call the area saves
  } finally {
    stub.restore();
  }
});

// a leader that exits before app.fetch (here: rate limit) must not leave an
// inflight promise followers await forever — the key would wedge for the
// isolate's lifetime
test("a rate-limited miss does not wedge the cache key", async () => {
  let allow = false;
  const stub = stubFetch();
  try {
    const { env } = envOf();
    env.RATE_LIMITER = { limit: async () => ({ success: allow }) };
    const q = `zz${Date.now()}`;
    const first = await send(env, `/api/nikkes?q=${q}`);
    assert.equal(first.status, 429);

    allow = true;
    const second = await Promise.race([
      send(env, `/api/nikkes?q=${q}`),
      new Promise((_, rej) => setTimeout(() => rej(new Error("request wedged on a dead inflight")), 5000)),
    ]);
    assert.equal((second as Response).status, 200);
  } finally {
    stub.restore();
  }
});

// creds/app-build exits sit before inflight registration — a KV failure on
// a session path must not leave a promise followers await forever either
// (same wedge class as the rate-limit case, different exit)
test("a creds lookup failure does not wedge the cache key", async () => {
  const id = "1000000000000000012";
  const stub = stubFetch();
  try {
    resetWorkerMemos(); // credsMemo would otherwise skip the KV read
    const { env } = envOf();
    const realGet = env.AREA_KV.get;
    let failCreds = true;
    env.AREA_KV.get = async (k: string) => {
      if (failCreds && k === "bla:creds") throw new Error("kv down");
      return realGet(k);
    };

    const failure = await send(env, "/api/user/" + id);
    assert.equal(failure.status, 500);
    assert.deepEqual(await failure.json(), { error: "internal error" });

    failCreds = false;
    const res = await Promise.race([
      send(env, `/api/user/${id}`),
      new Promise((_, rej) => setTimeout(() => rej(new Error("request wedged on a dead inflight")), 5000)),
    ]);
    assert.equal((res as Response).status, 200);
  } finally {
    stub.restore();
  }
});

const { default: limitService } = await import("../worker/rate-limit/index.js");

test("Pages limiter blocks KV reads and registration body parsing across instances", async () => {
  resetWorkerMemos();
  const seen = new Set<string>();
  const service = {
    fetch: (request: Request) => limitService.fetch(request, {
      RATE_LIMITER: {
        limit: async ({ key }) => {
          const success = !seen.has(key);
          seen.add(key);
          return { success };
        },
      },
    }),
  };
  let reads = 0;
  const first = envOf().env;
  const second = envOf().env;
  for (const env of [first, second]) {
    delete env.RATE_LIMITER;
    env.RATE_LIMIT_SERVICE = service;
    env.AREA_KV.get = async () => (++reads, null);
  }
  const ip = { "cf-connecting-ip": "203.0.113.25" };
  assert.equal((await send(first, "/mcp/u/u_missing", ip)).status, 404);
  assert.equal(reads, 1);
  assert.equal((await send(second, "/mcp/u/u_missing", ip)).status, 429);
  assert.equal((await send(first, "/mcp/register", ip, { method: "POST", body: "{}" })).status, 400);
  const request = new Request("https://api.test/mcp/register", {
    method: "POST", headers: ip, body: JSON.stringify({ blablaid: "12345" }),
  });
  const denied = await worker.fetch(request, second, { waitUntil() {}, passThroughOnException() {} });
  assert.equal(denied.status, 429);
  assert.equal(request.bodyUsed, false);
  seen.add(ip["cf-connecting-ip"]);
  assert.equal((await send(second, "/api/user/12345", ip)).status, 429);
  assert.equal(reads, 1);

  delete second.RATE_LIMIT_SERVICE;
  assert.equal((await send(second, "/api/user/12345", ip)).status, 503);
  assert.equal(reads, 1);
});

test("fail-closed rate-limit logging omits request identifiers", async () => {
  const { env } = envOf();
  delete env.RATE_LIMITER;
  const logs: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => logs.push(args);
  try {
    const ip = "203.0.113.249";
    const id = "1000000000000000199";
    const res = await send(env, `/api/user/${id}`, { "cf-connecting-ip": ip });
    assert.equal(res.status, 503);
    const output = JSON.stringify(logs);
    assert.match(output, /service binding not configured/);
    assert.equal(output.includes(ip), false);
    assert.equal(output.includes(id), false);
  } finally {
    console.error = original;
  }
});

test("registration caps actual body bytes and input length before any lookup", async () => {
  const { env } = envOf();
  let reads = 0;
  env.AREA_KV.get = async () => (++reads, null);
  const post = (body: string, headers = {}) => send(env, "/mcp/register", headers, { method: "POST", body });
  assert.equal((await post("{}", { "content-length": "4097" })).status, 413);
  assert.equal((await post(JSON.stringify({ url: "x".repeat(4096) }))).status, 413);
  assert.equal((await post(JSON.stringify({ url: "x".repeat(1025) }))).status, 400);
  assert.equal((await post(JSON.stringify({ url: "12345", blablaid: "x".repeat(1025) }))).status, 400);
  assert.equal(reads, 0);
});

test("registration accepts IDs and share links and issues a working connector on the public origin", async () => {
  resetWorkerMemos();
  const stub = stubFetch();
  try {
    const { env } = envOf();
    const target = "1000000000000000042";
    const base64 = btoa("29080-" + target);
    for (const input of [
      { blablaid: target },
      { blablaid: base64 },
      { url: "https://www.blablalink.com/user?openid=" + encodeURIComponent(base64) },
    ]) {
      const response = await send(env, "/mcp/register", {
        "content-type": "application/json", "x-forwarded-host": "proxy.example",
      }, { method: "POST", body: JSON.stringify(input) });
      assert.equal(response.status, 200);
      const registration = await response.json() as { url: string; key: string };
      assert.equal(registration.url, "https://nikke-api.pages.dev/mcp/u/" + registration.key);
      const connector = await send(env, new URL(registration.url).pathname, {
        "content-type": "application/json", accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
      }, {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: {
          name: "get_user_profile", arguments: {},
        } }),
      });
      assert.equal(connector.status, 200);
      const data = (await connector.text()).split("\n").find((line) => line.startsWith("data: "));
      assert.equal(JSON.parse(data!.slice(6)).result.structuredContent.intlOpenId, target);
    }
  } finally {
    stub.restore();
  }
});

test("edge guide responses skip old cache entries and use the configured public origin", async () => {
  const stub = stubFetch();
  const cache = (globalThis as any).caches.default;
  const match = cache.match;
  let matches = 0;
  cache.match = async () => (++matches, new Response("legacy"));
  try {
    const { env } = envOf();
    for (const route of ["/llms.txt", "/mcp"]) {
      const response = await send(env, route, { "x-forwarded-host": "proxy.example" });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.match(await response.text(), /https:\/\/nikke-api\.pages\.dev/);
    }
    assert.equal(matches, 0);
  } finally {
    cache.match = match;
    stub.restore();
  }
});

test("concurrent misses in one revalidation window share a stamp check", async t => {
  const stub = stubFetch();
  t.after(stub.restore);
  resetWorkerMemos();
  edge.clear();
  const { env } = envOf();
  await send(env, "/api/nikkes?limit=1");
  stub.distPaths.length = 0;
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 301_000);
  const responses = await Promise.all([2, 3, 4].map(limit => send(env, "/api/nikkes?limit=" + limit)));
  assert.ok(responses.every(r => r.status === 200));
  assert.equal(stub.distPaths.filter(file => file === "_stamp.json").length, 1);
});

test("opposite list orders retain separate edge entries", async () => {
  const stub = stubFetch();
  try {
    edge.clear();
    const { env } = envOf();
    const first = async (order: string) => {
      const res = await send(env, "/api/nikkes?sort=id&limit=1&fields=id&order=" + order);
      return (await res.json() as any).characters[0].id;
    };
    const low = await first("asc");
    assert.ok(await first("desc") > low);
    assert.equal(await first("asc"), low);
  } finally {
    stub.restore();
  }
});

test("a stale cold stamp serves character data uncached and recovers on the next request", async t => {
  const stub = stubFetch();
  t.after(stub.restore);
  resetWorkerMemos();
  edge.clear();
  const fetchDist = globalThis.fetch;
  let skew = true;
  globalThis.fetch = async (input, init) => {
    if (skew && String(input).endsWith("/_stamp.json"))
      return Response.json({ version: "old", syncedAt: "2025-12-01T00:00:00Z" });
    return fetchDist(input, init);
  };
  const { env } = envOf();
  const url = "/api/nikkes?fields=id&limit=2";
  const first = await send(env, url);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "no-store");
  assert.equal(first.headers.get("etag"), null);
  assert.equal(edge.size, 0);
  skew = false;
  const second = await send(env, url);
  assert.equal(second.status, 200);
  assert.deepEqual(await first.json(), await second.json());
  assert.equal(second.headers.get("x-edge-cache"), "MISS");
  assert.equal((await send(env, url)).headers.get("x-edge-cache"), "HIT");
  assert.equal((await send(env, "/api/stages?limit=1")).status, 200);
  assert.equal(stub.distPaths.filter(p => p === "_stamp.json").length, 1);
  assert.equal(stub.distPaths.filter(p => p === "characters.json").length, 2);
});

test("background refresh keeps the current generation when the new stamp arrives first", async t => {
  const stub = stubFetch();
  t.after(stub.restore);
  resetWorkerMemos();
  edge.clear();
  const { env } = envOf();
  const url = "/api/nikkes?limit=1";
  await send(env, url);
  const fetchDist = globalThis.fetch;
  globalThis.fetch = async (input, init) => String(input).endsWith("/_stamp.json")
    ? Response.json({ syncedAt: "2027-01-01T00:00:00Z", version: "next" })
    : fetchDist(input, init);
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 301_000);
  assert.equal((await send(env, "/api/stages?limit=1")).status, 200);
  assert.equal((await send(env, url)).headers.get("x-edge-cache"), "HIT");
  assert.equal(stub.distPaths.filter(p => p === "characters.json").length, 2);
});

test("ignored sorting hints share the default edge entry without masking paging errors", async t => {
  const stub = stubFetch();
  t.after(stub.restore);
  edge.clear();
  resetWorkerMemos();
  const { env } = envOf();
  const path = "/api/nikkes?limit=2&fields=id";
  const original = await (await send(env, path)).json();
  for (const hint of ["sort=invalid", "order=desc", "sort=id&order=invalid"]) {
    const res = await send(env, path + "&" + hint);
    assert.equal(res.headers.get("x-edge-cache"), "HIT");
    assert.deepEqual(await res.json(), original);
  }
  assert.equal((await send(env, "/api/nikkes?order=desc&limit=0")).status, 400);
});
