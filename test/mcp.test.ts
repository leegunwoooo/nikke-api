import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";

process.env.NIKKE_DATA_DIR = path.join(import.meta.dirname, "fixtures/dist");
const { default: app } = await import("../src/app.js");
const { fitJson, resetUserRateLimit } = await import("../src/mcp.js");
const { resetBlaSession } = await import("../src/blabla.js");
const { resetTargetAreaMemo } = await import("../src/factory.js");

// stateless 2025-era Streamable HTTP: every call is a standalone POST and the
// JSON-RPC reply comes back as a single SSE message
const rpc = async (method: string, params: unknown = {}) => {
  const res = await app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  assert.equal(res.status, 200);
  const data = (await res.text()).split("\n").find((l) => l.startsWith("data: "));
  return JSON.parse(data!.slice(6));
};
const tool = async (name: string, args: Record<string, unknown> = {}) => {
  const { result } = await rpc("tools/call", { name, arguments: args });
  let json: any;
  try {
    json = JSON.parse(result.content[0].text);
  } catch { /* schema errors are plain text */ }
  return { ...result, json };
};

// the fixture player lives on area 83 — other areas answer "not here",
// like the real upstream does for a foreign openid
const basicInfoStub = (init?: any) => {
  const area = init?.body ? JSON.parse(init.body).nikke_area_id : 0;
  return Response.json(
    area === 83
      ? { code: 0, data: { basic_info: { nickname: "t", lv: 1, character_count: 1 } } }
      : { code: 1303001, data: {} },
  );
};

test("mcp initialize + tools/list", async () => {
  const init = await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  });
  assert.equal(init.result.serverInfo.name, "nikke-api");
  assert.match(init.result.instructions, /Korean only/);
  const tools = (await rpc("tools/list")).result.tools;
  const names = tools.map((t: any) => t.name);
  for (const n of ["search_nikkes", "get_nikke", "get_scene", "list_events", "api_get", "get_user_nikkes"]) {
    assert.ok(names.includes(n), n);
  }
  // the roster sweep is bounded (~7 upstream calls) and edge-cached, so
  // it's exposed as a live tool like the other get_user_* tools
  assert.ok(names.includes("get_user_roster"));
  assert.ok(names.includes("get_stage_lineups"));
  assert.ok(names.includes("get_redeem_codes"));
  const search = tools.find((t: any) => t.name === "search_nikkes");
  assert.deepEqual(search.inputSchema.properties.element.enum, ["Fire", "Water", "Wind", "Electronic", "Iron"]);
});

test("mcp tools wrap the REST routes", async () => {
  const list = await tool("search_nikkes", { element: "Fire" });
  assert.equal(list.json.characters[0].name, "라피"); // lang defaults to ko
  assert.equal(list.json.characters[0].costumes, undefined); // list is trimmed
  assert.equal((await tool("list_events", { q: "first" })).json.count, 2); // FIRST AFFECTION + its bonus episode
  assert.ok((await tool("api_get", { path: "/api/meta/filters" })).json.classes.length > 0);
});

test("get_nikke trims by default and include adds to it", async () => {
  const base = (await tool("get_nikke", { nameOrId: "1" })).json;
  assert.ok(base.details.skills);
  assert.equal(base.costumes, undefined);
  const more = (await tool("get_nikke", { nameOrId: "1", include: ["costumes"] })).json;
  assert.ok(more.costumes.length > 0);
  assert.equal(more.name, "라피"); // include adds, it doesn't replace the defaults
});

test("get_nikke leaves skillCosts out by default and include adds it", async () => {
  const base = (await tool("get_nikke", { nameOrId: "1" })).json;
  assert.equal(base.details.skillCosts, undefined);
  const { skillCosts } = (await tool("get_nikke", { nameOrId: "1", include: ["skillCosts"] })).json.details;
  assert.deepEqual(skillCosts.skill1.map((s: { level: number }) => s.level), [2, 3, 4, 5, 6, 7, 8, 9, 10]);
  // every material a level uses is named in the shared materials map
  for (const s of [...skillCosts.skill1, ...skillCosts.skill2, ...skillCosts.burst])
    for (const c of s.costs) assert.equal(typeof skillCosts.materials[c.id]?.name, "string", String(c.id)); // localized to lang
});

test("burst assets are available through the dedicated tool, include, spine and api_get", async () => {
  const burst = await tool("get_nikke_burst", { nameOrId: "라피" });
  assert.equal(burst.json.name, "라피");
  assert.equal(burst.json.burstCutscene.id, "catalog-c010_00_skillcut");
  assert.equal(new URL(burst.json.burstCutscene.viewerUrl).pathname, "/burst-viewer");
  assert.deepEqual(burst.json.burstCutscene.playback.layers, [{ role: "main", animation: "skillcut_1" }]);
  assert.ok(burst.json.costumes.every((c: any) => c.burstCutscene?.id === burst.json.burstCutscene.id));
  const included = await tool("get_nikke", { nameOrId: "1", include: ["burstCutscene"] });
  assert.deepEqual(included.json.burstCutscene, burst.json.burstCutscene);
  assert.equal((await tool("get_nikke", { nameOrId: "1" })).json.burstCutscene, undefined);
  assert.equal((await tool("get_nikke_burst", { nameOrId: "1", lang: "en" })).json.name, "Rapi");
  assert.equal((await tool("get_nikke_burst", { nameOrId: "anch" })).json.count, 2);
  assert.equal((await tool("get_nikke_burst", { nameOrId: "missing" })).isError, true);
  const raw = (await tool("api_get", { path: "/api/nikkes/1/burst" })).json.burstCutscene;
  assert.deepEqual((await tool("get_nikke_spine", { nameOrId: "1" })).json.burstCutscene, raw);
  assert.deepEqual((await tool("api_get", { path: "/api/nikkes/1/burst?lang=ko" })).json.burstCutscene, burst.json.burstCutscene);
});

test("spine gif surfaces through api_get as a redirect, not binary", async () => {
  const spine = (await tool("api_get", { path: "/api/nikkes/1/spine" })).json;
  assert.equal(spine.spine.stand.gif.url, "https://cdn.jsdelivr.net/gh/leegunwoooo/nikke-api-media@deadbeef/spine-gif/10_0.gif");
  const r = await tool("api_get", { path: "/api/nikkes/1/spine.gif?skin=1" });
  assert.notEqual(r.isError, true);
  assert.equal(r.json.redirect, "https://cdn.jsdelivr.net/gh/leegunwoooo/nikke-api-media@deadbeef/spine-gif/10_1.gif");
  assert.equal((await tool("api_get", { path: "/api/nikkes/1/spine.gif?skin=9" })).isError, true);
});

test("get_scene returns speaker/text lines unless media is asked for", async () => {
  const lean = (await tool("get_scene", { groupId: "d_main_01_01" })).json;
  assert.deepEqual(lean.lines[0], { speaker: "라피", text: "..." });
  const full = (await tool("get_scene", { groupId: "d_main_01_01", includeMedia: true })).json;
  assert.equal(full.lines[0].speakerName, "라피");
});

test("get_scene drops SubScenario markers unless media is asked for", async () => {
  const lean = (await tool("get_scene", { groupId: "event_firstaffection_01" })).json;
  assert.deepEqual(
    lean.lines.map((l: any) => l.text),
    ["비 오는 밤.", "지휘관님, 우산 가져왔어요!"],
  );
  const full = (await tool("get_scene", { groupId: "event_firstaffection_01", includeMedia: true })).json;
  assert.equal(full.lines.length, 3);
  assert.equal(full.lines[1].window, "SubScenario");
  assert.equal(full.lines[1].text, null);
});

test("favorite stories are reachable by category, nikke and line search", async () => {
  const list = (await tool("search_scenes", { category: "favorite" })).json;
  assert.equal(list.scenes[0].groupId, "d_favorite_test");
  assert.equal(list.scenes[0].sourceVideo, "https://youtu.be/test");
  assert.equal((await tool("search_scenes", { nikke: "테스트 니케", family: false })).json.count, 1);
  const hit = (await tool("search_lines", { q: "애장품 대사" })).json;
  assert.equal(hit.lines[0].groupId, "d_favorite_test");
  assert.equal(hit.lines[0].scene.category, "favorite");
  assert.equal((await tool("search_lines", { q: "애장품 대사", category: "favorite" })).json.count, 1);
});

test("get_nikke resolves an exact name over partial matches, in any language", async () => {
  const anchor = (await tool("get_nikke", { nameOrId: "앵커" })).json;
  assert.equal(anchor.id, 2);
  assert.deepEqual(anchor.alsoMatched, [{ id: 3, name: "앵커: 이노센트 메이드" }]);
  // an English name with the default lang=ko needs the unflattened list
  assert.equal((await tool("get_nikke", { nameOrId: "Anchor" })).json.id, 2);
  assert.equal((await tool("get_nikke", { nameOrId: " 앵 커 " })).json.id, 2);
  // a name that only partially matches still returns the candidate list
  const amb = (await tool("get_nikke", { nameOrId: "앵" })).json;
  assert.equal(amb.count, 2);
  assert.equal(amb.characters.length, 2);
});

test("get_nikke links the favorite story scene", async () => {
  const n = (await tool("get_nikke", { nameOrId: "1" })).json;
  assert.equal(n.details.favoriteStory.sceneGroupId, "d_favorite_test");
});

test("library collections are events, with branches marked in the script", async () => {
  const list = (await tool("list_events", { q: "ARK RANGER" })).json;
  assert.deepEqual(list.events[0], {
    id: "lib_ark_ranger",
    title: "ARK RANGER",
    episodes: 1,
    totalLines: 3,
    source: "library",
    libraryCategory: "event_stories",
  });
  const s = (await tool("read_event", { id: "lib_ark_ranger" })).json;
  assert.deepEqual(s.episodes[0].lines, ["감독: 라이브러리 대사", "[선택지 1.1] 고른 말", "[1.1] 감독: 분기 대사"]);
});

test("search hits on library scenes name their collection", async () => {
  const hit = (await tool("search_lines", { q: "라이브러리 대사" })).json.lines[0];
  assert.deepEqual([hit.scene.collection, hit.scene.event.id], ["ARK RANGER", "lib_ark_ranger"]);
});

test("get_scene keeps branch markers on library scenes", async () => {
  const s = (await tool("get_scene", { groupId: "lib_test_00" })).json;
  assert.deepEqual(s.next, [{ groupId: "lib_test_01" }]);
  assert.deepEqual(s.lines[1], { text: "고른 말", window: "Choice", branch: "1.1" });
  assert.deepEqual(s.lines[2], { speaker: "감독", text: "분기 대사", branch: "1.1" });
});

test("favorite stories sit optional at the end of the route, after every chapter", async () => {
  const route = (await tool("story_route", {})).json;
  const last = route.entries.at(-1);
  assert.equal(last.kind, "favorite");
  assert.equal(last.firstScene, "d_favorite_test");
  assert.equal(last.required, false);
  assert.equal(last.step, route.entries.length - 1);
  assert.ok(route.entries.findLastIndex((e: any) => e.kind === "main") < route.entries.length - 1);
  assert.deepEqual((await tool("next_story", { after: last.title })).json.next, []);
  assert.ok((await tool("next_story", { chapter: 50, requiredOnly: true })).json.next.every((e: any) => e.kind !== "favorite"));
});

test("get_scene keeps which options were choices and which was taken", async () => {
  const { lines } = (await tool("get_scene", { groupId: "d_favorite_test" })).json;
  assert.deepEqual(lines[0], { speaker: "테스트 니케", text: "애장품 대사" });
  assert.deepEqual(lines[1], { text: "고른 항목", window: "Choice", chosen: true });
  assert.deepEqual(lines[2], { text: "안 고른 항목", window: "Choice" });
});

test("filters reject values outside the enum", async () => {
  assert.equal((await tool("search_nikkes", { element: "불" })).isError, true);
});

test("api_get checks the normalized path, not the raw string", async () => {
  for (const p of ["/api/stages/%2e%2e/nikkes", "/api/stages/%2E%2E/user/not-an-id", "/api/meta/.%2e/user", "/api/stages\\%2e%2e\\user"]) {
    const r = await tool("api_get", { path: p });
    assert.equal(r.isError, true, p);
    assert.match(r.json.error, /path not allowed/, p);
  }
  // the query string is kept and a normal path still works
  assert.equal((await tool("api_get", { path: "/api/stages?chapter=1&limit=1" })).json.stages.length, 1);
});

test("api_get stays inside its allowlist", async () => {
  for (const p of ["/api/user/roster?blablaid=x", "/api/../etc", "/api/nikkes"]) {
    assert.equal((await tool("api_get", { path: p })).isError, true, p);
  }
  assert.equal((await tool("api_get", { path: "/openapi.json" })).isError, true); // schema: must start with /api/
});

test("api_get reaches tables and pages them", async () => {
  const r = await tool("api_get", { path: "/api/tables/stage_list.json?limit=3" });
  assert.notEqual(r.isError, true);
  const j = r.json as { count: number; offset: number; rows: { id: number }[] };
  assert.equal(j.rows.length, 3);
  assert.equal(j.count, 4);
  const r2 = await tool("api_get", { path: "/api/tables/stage_list.json?offset=3&limit=3" });
  assert.equal((r2.json as typeof j).rows.length, 1);
  const r3 = await tool("api_get", { path: "/api/tables/stage_list.json?limit=1&fields=id" });
  assert.deepEqual((r3.json as typeof j).rows, [{ id: 6000001 }]);
});

test("mcp errors surface as isError", async () => {
  assert.equal((await tool("get_nikke", { nameOrId: "nope-nope" })).isError, true);
});

test("fitJson cuts the largest array and keeps valid JSON", () => {
  const body = JSON.stringify({ count: 500, offset: 40, scenes: Array.from({ length: 500 }, (_, i) => ({ i, pad: "x".repeat(200) })) });
  const out = fitJson(body, 10_000);
  assert.ok(out.text.length <= 10_000);
  const j = JSON.parse(out.text);
  assert.equal(j.truncated.field, "scenes");
  assert.equal(j.scenes.length, j.truncated.returned);
  assert.equal(j.truncated.nextOffset, 40 + j.truncated.returned);
  assert.equal(j.truncated.returned + j.truncated.omitted, 500);

  const flat = fitJson(JSON.stringify({ blob: "y".repeat(20_000) }), 10_000);
  assert.equal(flat.isError, true);
  assert.match(JSON.parse(flat.text).error, /too large/);
});

test("search + fetch follow ChatGPT's connector contract", async () => {
  const { results } = (await tool("search", { query: "라피" })).json;
  const hit = results.find((r: any) => r.id === "nikke:1");
  assert.equal(hit.title, "라피");
  assert.equal(hit.url, "https://nikke-api.pages.dev/api/nikkes/1");
  const doc = (await tool("fetch", { id: "nikke:1" })).json;
  assert.equal(doc.id, "nikke:1");
  assert.equal(doc.title, "라피");
  assert.ok(JSON.parse(doc.text).details.skills);
  assert.equal((await tool("fetch", { id: "scene:d_main_01_01" })).json.title, "d_main_01_01");
  assert.equal((await tool("fetch", { id: "bogus" })).isError, true);
});

test("a self-hosted API publishes its configured HTTPS address", async () => {
  const { createApp } = await import("../src/factory.js");
  const { fsStorage } = await import("../src/storage.js");
  const storage = fsStorage(path.join(import.meta.dirname, "fixtures/dist"));
  await assert.rejects(createApp(storage, { publicOrigin: "http://api.example" }), /HTTPS origin/);
  const hosted = await createApp(storage, { publicOrigin: "https://api.example:8443/" });
  const guide = await hosted.request("/mcp");
  assert.match(await guide.text(), /https:\/\/api\.example:8443\/mcp/);
});

test("JSON results also carry structuredContent", async () => {
  const { result } = await rpc("tools/call", { name: "list_events", arguments: { q: "first" } });
  assert.equal(result.structuredContent.count, 2);
});

test("resources: filters, nikke template, id completion", async () => {
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assert.ok(init.result.serverInfo.icons[0].src.startsWith("data:image/svg+xml"));
  const list = (await rpc("resources/list")).result.resources.map((r: any) => r.uri);
  assert.ok(list.includes("nikke://filters"));
  const templates = (await rpc("resources/templates/list")).result.resourceTemplates.map((t: any) => t.uriTemplate);
  assert.ok(templates.includes("nikke://nikke/{id}"));
  const filters = JSON.parse((await rpc("resources/read", { uri: "nikke://filters" })).result.contents[0].text);
  assert.ok(filters.classes.length > 0);
  const nikke = JSON.parse((await rpc("resources/read", { uri: "nikke://nikke/1" })).result.contents[0].text);
  assert.equal(nikke.name, "라피");
  const done = await rpc("completion/complete", {
    ref: { type: "ref/resource", uri: "nikke://nikke/{id}" },
    argument: { name: "id", value: "라피" },
  });
  assert.deepEqual(done.result.completion.values, ["1"]);
});

test("search/fetch declare an outputSchema", async () => {
  const tools = (await rpc("tools/list")).result.tools;
  for (const n of ["search", "fetch"]) {
    assert.equal(tools.find((t: any) => t.name === n).outputSchema.type, "object", n);
  }
});

// 2026-07-28 clients skip initialize and put the protocol envelope on every
// request; the same factory has to answer them
test("mcp serves the 2026-07-28 envelope path", async () => {
  const modern = async (method: string, params: Record<string, unknown> = {}, name?: string) => {
    const res = await app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": method,
        ...(name && { "mcp-name": name }),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: {
          ...params,
          _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} },
        },
      }),
    });
    assert.equal(res.status, 200);
    return (await res.json()).result;
  };
  const discover = await modern("server/discover");
  assert.ok(discover.supportedVersions.includes("2026-07-28"));
  assert.match(discover.instructions, /Korean only/);
  assert.ok((await modern("tools/list")).tools.some((t: any) => t.name === "get_nikke"));
  const found = await modern("tools/call", { name: "search", arguments: { query: "라피" } }, "search");
  assert.equal(found.structuredContent.results[0].id, "nikke:1");
  const filters = await modern("resources/read", { uri: "nikke://filters" }, "nikke://filters");
  assert.ok(JSON.parse(filters.contents[0].text).classes.length > 0);
});

test("mcp GET from an MCP client is 405 in stateless mode", async () => {
  assert.equal((await app.request("/mcp", { headers: { accept: "text/event-stream" } })).status, 405);
});

test("plain GET /mcp uses the canonical public URL", async () => {
  const res = await app.request("http://api.example/mcp", { headers: { "x-forwarded-proto": "https" } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type")!, /text\/markdown/);
  assert.equal(res.headers.get("cache-control"), "no-store"); // the edge must not cache it
  const t = await res.text();
  assert.match(t, /MCP 서버 URL: https:\/\/nikke-api\.pages\.dev\/mcp/);
  assert.match(t, /claude mcp add --transport http nikke https:\/\/nikke-api\.pages\.dev\/mcp/);
  assert.match(t, /- search_nikkes: /); // tool list comes from the server itself
  assert.match(t, /- get_user_roster: /);
});

test("llms.txt indexes the MCP guide and API docs", async () => {
  const res = await app.request("http://api.example/llms.txt");
  assert.equal(res.status, 200);
  const t = await res.text();
  assert.match(t, /^# nikke-api\n\n> /);
  assert.match(t, /\[MCP 연결 안내\]\(https:\/\/nikke-api\.pages\.dev\/mcp\)/);
  assert.match(t, /openapi\.json/);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("etag"), null);
});

// keep last: the burst guard is process-wide state
test("get_user_nikke resolves an exact name without a second lookup", async () => {
  resetUserRateLimit();
  resetBlaSession();
  resetTargetAreaMemo();
  const orig = globalThis.fetch;
  const env = { ...process.env };
  process.env.BLA_OPEN_ID ??= "test-openid";
  process.env.BLA_TOKEN ??= "test-token";
  const lookups: string[] = [];
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (url.endsWith("/api/user/Login"))
      return new Response(JSON.stringify({ code: 0 }), { headers: { "set-cookie": "game_token=t; Path=/" } });
    if (url.includes("GetUserGamePlayerInfo")) return Response.json({ code: 0, data: { area_id: 83 } });
    if (url.includes("GetUserProfileBasicInfo")) return basicInfoStub(init);
    if (url.includes("GetUserCharacters")) {
      lookups.push("characters");
      return Response.json({ code: 0, data: { characters: [{ name_code: 3003, lv: 100 }, { name_code: 5016, lv: 200 }] } });
    }
    if (url.includes("GetUserCharacterDetails")) {
      lookups.push("details");
      return Response.json({ code: 0, data: { character_details: [], state_effects: [] } });
    }
    return Response.json({ code: -1, msg: "unmocked" });
  }) as typeof fetch;
  try {
    const hit = (await tool("get_user_nikke", { blablaid: "12345", nameOrId: "앵커" })).json;
    assert.equal(hit.character.id, 2);
    assert.deepEqual(hit.alsoMatched, [{ id: 3, name: "앵커: 이노센트 메이드" }]);
    assert.deepEqual(lookups, ["characters", "details"]);
    assert.equal((await tool("get_user_nikke", { blablaid: "12345", nameOrId: "앵" })).json.count, 2);
  } finally {
    globalThis.fetch = orig;
    process.env = env;
    resetUserRateLimit();
  }
});

test("get_user_nikke_builds passes the names through and needs a blablaid", async () => {
  resetUserRateLimit();
  resetBlaSession();
  resetTargetAreaMemo();
  const orig = globalThis.fetch;
  const env = { ...process.env };
  process.env.BLA_OPEN_ID ??= "test-openid";
  process.env.BLA_TOKEN ??= "test-token";
  const asked: number[][] = [];
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (url.endsWith("/api/user/Login"))
      return new Response(JSON.stringify({ code: 0 }), { headers: { "set-cookie": "game_token=t; Path=/" } });
    if (url.includes("GetUserGamePlayerInfo")) return Response.json({ code: 0, data: { area_id: 83 } });
    if (url.includes("GetUserProfileBasicInfo")) return basicInfoStub(init);
    if (url.includes("GetUserCharacters"))
      return Response.json({ code: 0, data: { characters: [{ name_code: 3001, lv: 50 }, { name_code: 3003, lv: 100 }] } });
    if (url.includes("GetUserCharacterDetails")) {
      asked.push(JSON.parse(init.body).name_codes);
      return Response.json({ code: 0, data: { character_details: [], state_effects: [] } });
    }
    return Response.json({ code: -1, msg: "unmocked" });
  }) as typeof fetch;
  try {
    const r = (await tool("get_user_nikke_builds", { blablaid: "12345", nikkes: ["라피", "앵커", "없음"] })).json;
    assert.deepEqual(r.nikkes.map((n: any) => n.character.id), [1, 2]);
    assert.deepEqual(r.notFound, ["없음"]);
    assert.deepEqual(asked, [[3001, 3003]]);
    assert.match((await tool("get_user_nikke_builds", { nikkes: ["라피"] })).json.error, /share link/);
    const slim = (await tool("get_user_nikke_builds", { blablaid: "12345", nikkes: ["라피"], fields: "character.name" })).json;
    assert.deepEqual(slim.nikkes, [{ character: { name: "라피" } }]);
    asked.length = 0;
    const every = (await tool("get_user_nikke_builds", { blablaid: "12345", fields: "character.name" })).json;
    assert.deepEqual(every.nikkes.map((n: any) => n.character.name), ["라피", "앵커"]);
    assert.deepEqual(asked, [[3001, 3003]]);
  } finally {
    globalThis.fetch = orig;
    process.env = env;
    resetUserRateLimit();
  }
});

test("search_favorites finds a character's 애장품 without opening each one", async () => {
  const r = (await tool("search_favorites", { nikke: "라피" })).json;
  assert.deepEqual(r.favorites.map((f: any) => [f.id, f.character.name]), [[100, "라피"]]);
  const { result } = await rpc("tools/list");
  assert.match(result.tools.find((x: any) => x.name === "search_favorites").description, /애장품/);
});

test("get_user_nikke_builds says how to continue when a page isn't the whole answer", async () => {
  resetUserRateLimit();
  resetBlaSession();
  resetTargetAreaMemo();
  const orig = globalThis.fetch;
  const env = { ...process.env };
  process.env.BLA_OPEN_ID ??= "test-openid";
  process.env.BLA_TOKEN ??= "test-token";
  const owned = Array.from({ length: 60 }, (_, i) => ({ name_code: 9000 + i, lv: 1, combat: i }));
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (url.endsWith("/api/user/Login"))
      return new Response(JSON.stringify({ code: 0 }), { headers: { "set-cookie": "game_token=t; Path=/" } });
    if (url.includes("GetUserGamePlayerInfo")) return Response.json({ code: 0, data: { area_id: 83 } });
    if (url.includes("GetUserProfileBasicInfo")) return basicInfoStub(init);
    if (url.includes("GetUserCharacters")) return Response.json({ code: 0, data: { characters: owned } });
    if (url.includes("GetUserCharacterDetails")) return Response.json({ code: 0, data: { character_details: [], state_effects: [] } });
    return Response.json({ code: -1, msg: "unmocked" });
  }) as typeof fetch;
  try {
    const first = (await tool("get_user_nikke_builds", { blablaid: "12345" })).json;
    assert.equal(first.count, 60);
    assert.equal(first.nikkes.length, 50);
    assert.equal(first.truncated.nextOffset, 50);
    assert.equal(first.truncated.omitted, 10);
    const rest = (await tool("get_user_nikke_builds", { blablaid: "12345", offset: 50 })).json;
    assert.equal(rest.nikkes.length, 10);
    assert.equal(rest.truncated, undefined);
  } finally {
    globalThis.fetch = orig;
    process.env = env;
    resetUserRateLimit();
  }
});

test("get_user_nikkes says what it returns", async () => {
  const { result } = await rpc("tools/list");
  const t = result.tools.find((x: any) => x.name === "get_user_nikkes");
  assert.match(t.description, /combat power/);
  assert.match(t.description, /sorted by combat power/);
});

test("live user tools are rate limited per instance", async () => {
  let limited;
  for (let i = 0; i < 31; i++) limited = await tool("get_user_profile", { blablaid: "x" });
  assert.match(limited!.json.error, /rate limited/);
});

test("이격 versions are linked to their original", async () => {
  const anchor = (await tool("search_nikkes", { q: "이노센트" })).json;
  assert.deepEqual(anchor.characters.map((c: any) => c.id), [2, 3]); // original + variant
  assert.deepEqual((await tool("search_nikkes", { q: "이노센트", family: false })).json.characters.map((c: any) => c.id), [3]);
  const detail = (await tool("get_nikke", { nameOrId: "3" })).json;
  assert.equal(detail.family.base, "앵커");
  assert.deepEqual(detail.family.members.map((m: any) => m.id), [2, 3]);
  // affection scenes of the variant are found from the original's name
  assert.equal((await tool("search_scenes", { nikke: "앵커" })).json.count, 1);
});

test("read_event pages over the 20,000-char cap and reaches every episode", async () => {
  // event_firstaffection_02 alone is ~19.8k chars — both episodes together
  // pass the page cap, so the first page must hand back a nextOffset
  const p1 = (await tool("read_event", { id: "event_firstaffection" })).json;
  assert.equal(p1.count, 2);
  assert.deepEqual(p1.episodes.map((e: any) => e.groupId), ["event_firstaffection_01"]);
  assert.deepEqual(p1.episodes[0].lines, ["비 오는 밤.", "앵커: 지휘관님, 우산 가져왔어요!"]);
  assert.equal(p1.truncated.field, "episodes");
  assert.equal(p1.truncated.nextOffset, 1);
  const p2 = (await tool("read_event", { id: "event_firstaffection", offset: p1.truncated.nextOffset })).json;
  assert.equal(p2.offset, 1);
  assert.deepEqual(p2.episodes.map((e: any) => e.groupId), ["event_firstaffection_02"]);
  assert.equal(p2.episodes[0].lines.length, 2); // a long 라피 line + "끝."
  assert.equal(p2.truncated, undefined);
  assert.equal((await tool("read_event", { id: "nope" })).isError, true);
});

test("search_lines finds dialogue and labels its event", async () => {
  const hit = (await tool("search_lines", { q: "우산!" })).json; // punctuation ignored
  assert.equal(hit.count, 1);
  assert.equal(hit.lines[0].speaker, "앵커");
  const compact = (await tool("search_lines", { q: "우산!", speaker: "앵커", compact: true })).json;
  const { scene, ...line } = hit.lines[0];
  assert.deepEqual(compact, { ...hit, lines: [line] });
  assert.deepEqual(hit.lines[0].scene.event, { id: "event_firstaffection", title: "FIRST AFFECTION" });
  // speaker by a variant's name reaches the original's lines
  assert.equal((await tool("search_lines", { speaker: "앵커: 이노센트 메이드" })).json.count, 1);
  assert.equal((await tool("search_lines", { speaker: "앵커: 이노센트 메이드", family: false })).json.count, 0);
  assert.equal((await tool("search_lines", {})).isError, true);
});

test("nikke_appearances rolls scenes up per event", async () => {
  const ap = (await tool("nikke_appearances", { nameOrId: "Anchor: Innocent Maid" })).json;
  assert.equal(ap.family.base, "앵커");
  const lean = (await tool("nikke_appearances", { nameOrId: "Anchor: Innocent Maid", includeEvents: false })).json;
  const { events, ...page } = ap;
  assert.deepEqual(lean, page);
  assert.deepEqual(ap.events, [{ id: "event_firstaffection", title: "FIRST AFFECTION", scenes: 1, lines: 1 }]);
  assert.equal((await tool("nikke_appearances", { nameOrId: "라피", category: "main" })).json.scenes[0].groupId, "d_main_01_01");
});

test("compare_nikkes prefers an exact name and flags ambiguity", async () => {
  const cmp = (await tool("compare_nikkes", { nikkes: ["앵커", "라피"] })).json;
  assert.deepEqual(cmp.nikkes.map((n: any) => n.id), [2, 1]); // 앵커 also matches its 이격
  const amb = (await tool("compare_nikkes", { nikkes: ["앵", "라피"] })).json;
  assert.equal(amb.nikkes[0].ambiguous.length, 2);
});

test("story_route resolves the curated order against the data", async () => {
  const r = (await tool("story_route")).json;
  assert.equal(r.entries[0].key, "chapter:0");
  assert.equal(r.entries[0].firstScene, "d_main_01_01"); // Chapter 0 by the scene's chapter field
  const lk = r.entries.find((e: any) => e.title === "LAST KINGDOM");
  assert.equal(lk.key, "event_lastkingdom1");
  assert.equal(lk.inData, false); // fixtures have no Last Kingdom scenes
  assert.match(lk.note, /스크립트가 없음/);
  const fa = r.entries.find((e: any) => e.title === "FIRST AFFECTION");
  assert.deepEqual([fa.inData, fa.required, fa.importance, fa.episodes], [true, false, "low", 3]); // + bonus episode
  assert.ok(!r.unplaced.some((e: any) => e.id === "event_firstaffection")); // placed now
  assert.ok(r.unplaced.some((e: any) => e.id === "event_claymore"));
  // a bonus episode event joins its parent's entry instead of "unplaced"
  assert.ok(!r.unplaced.some((e: any) => e.id === "event_firstaffection_b01"));
  assert.deepEqual(fa.ids, ["event_firstaffection", "event_firstaffection_b01"]);
  assert.ok(r.sources.S.url.startsWith("https://ssissun.github.io/"));
  // a guide entry the game data lacks resolves to the archive by title
  const ark = r.entries.find((e: any) => e.title === "ARK RANGER");
  assert.deepEqual([ark.inData, ark.firstScene, ark.episodes, ark.ids], [true, "lib_test_00", 1, ["lib_ark_ranger"]]);
  assert.ok(!r.unplaced.some((e: any) => e.id === "lib_ark_ranger"));
  assert.doesNotMatch(ark.note ?? "", /스크립트가 없음/);
});

test("next_story walks the route from a chapter or an entry", async () => {
  const n = (await tool("next_story", { chapter: 26, limit: 3 })).json;
  assert.deepEqual(n.next.map((e: any) => e.title), ["NEW YEAR, NEW SWORD", "SECOND AFFECTION", "FIRST AFFECTION"]);
  assert.deepEqual(n.missed, []); // nothing reported as read
  const req = (await tool("next_story", { chapter: 26, limit: 3, requiredOnly: true })).json;
  assert.deepEqual(req.next.map((e: any) => e.title), ["NEW YEAR, NEW SWORD", "SECOND AFFECTION", "LAST KINGDOM"]);
  // titles, event ids and chapter numbers all name an entry
  const after = (await tool("next_story", { after: "last kingdom", done: ["event_dirtybackyard"], limit: 1 })).json;
  assert.equal(after.next[0].title, "BOOM'S DAY");
  // FIRST AFFECTION is optional, so it's never "missed"; the fixtures hold no
  // required story before chapter 30
  assert.deepEqual((await tool("next_story", { chapter: 30, done: ["x"] })).json.missed, []);
  assert.equal((await tool("next_story", {})).isError, true);
  assert.equal((await tool("next_story", { after: "nope" })).isError, true);
});

const boundRpc = async (method: string, params: unknown = {}, blablaid?: string) => {
  const res = await app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
      "x-registered-blablaid": "unused",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }, blablaid ? { boundBlablaid: blablaid } : undefined);
  const data = (await res.text()).split("\n").find((l) => l.startsWith("data: "));
  return JSON.parse(data!.slice(6));
};

test("get_user_* without a link asks for one (unbound)", async () => {
  resetUserRateLimit();
  const { result } = await boundRpc("tools/call", { name: "get_user_profile", arguments: {} });
  assert.match(result.content[0].text, /share link is required|mcp\/register/);
});

test("trusted MCP context binds the profile (no link arg needed)", async () => {
  resetUserRateLimit();
  // reaches the upstream lookup instead of the missing-link error —
  // no creds in test env, so it fails at the upstream stage, which proves
  // the bound id flowed through
  const { result } = await boundRpc("tools/call", { name: "get_user_profile", arguments: {} }, "some-blablaid");
  assert.ok(!/share link is required/.test(result.content[0].text));
});

test("get_stage_lineups hits the rank-list route and trims the payload", async () => {
  resetUserRateLimit();
  resetBlaSession();
  resetTargetAreaMemo();
  const orig = globalThis.fetch;
  const env = { ...process.env };
  process.env.BLA_OPEN_ID ??= "test-openid";
  process.env.BLA_TOKEN ??= "test-token";
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (url.endsWith("/api/user/Login"))
      return new Response(JSON.stringify({ code: 0 }), { headers: { "set-cookie": "game_token=t; Path=/" } });
    if (url.includes("GetUserGamePlayerInfo")) return Response.json({ code: 0, data: { area_id: 83 } });
    if (url.includes("GetUserProfileBasicInfo")) return basicInfoStub(init);
    if (url.includes("GetMainQuestClearRankList"))
      return Response.json({
        code: 0,
        data: {
          list: [
            {
              rank: 1,
              nickname: "n1",
              area_id: 83,
              cleared_at: "1700000000",
              total_combat: 8000,
              squad: [{ slot: 1, tid: 1, lv: 200, combat: 8000 }],
            },
          ],
        },
      });
    return Response.json({ code: -1, msg: "unmocked" });
  }) as typeof fetch;
  try {
    const d = (await tool("get_stage_lineups", { stageId: 6000001 })).json;
    assert.equal(d.count, 1);
    assert.equal(d.lineups[0].squad[0].name, "라피"); // resolved from the tid
    assert.equal(d.lineups[0].squad[0].character, undefined); // shape() trims it
  } finally {
    globalThis.fetch = orig;
    process.env = env;
    resetUserRateLimit();
  }
});

test("get_redeem_codes wraps /api/codes without a session", async () => {
  resetUserRateLimit();
  const orig = globalThis.fetch;
  globalThis.fetch = (async (input: any) => {
    const url = String(input?.url ?? input);
    if (url.includes("GetCdkRedemption"))
      return Response.json({
        code: 0,
        data: {
          cdk_redemption_list: [
            { cdk: "TESTCODE", intl_game_id: "GLOBAL,HMT", status: 0, valid_time_start: "1", valid_time_end: "9999999999", display_time: "9999999999" },
          ],
        },
      });
    return Response.json({ code: -1, msg: "unmocked" });
  }) as typeof fetch;
  try {
    const d = (await tool("get_redeem_codes", {})).json;
    assert.equal(d.count, 1);
    assert.equal(d.codes[0].code, "TESTCODE");
    assert.equal(d.codes[0].active, true);
  } finally {
    globalThis.fetch = orig;
    resetUserRateLimit();
  }
});

test("get_scene pages raw markers and search_lines finds co-speakers", async () => {
  const groupId = "event_firstaffection_01";
  const page = (await tool("get_scene", { groupId, includeMedia: true, offset: 1, limit: 1 })).json;
  assert.equal(page.lines[0].window, "SubScenario");
  assert.equal(page.nextOffset, 2);
  const context = (await tool("get_scene", { groupId, around: 2, radius: 0 })).json;
  assert.equal(context.lines[0].speaker, "앵커");
  const hits = (await tool("search_lines", { speaker: "앵커", withSpeaker: "Narration", exactSpeaker: true })).json;
  assert.equal(hits.lines[0].line, 2);
});

test("voice samples preserve source positions and respect spoiler caps", async () => {
  const data = (await tool("get_character_voice", { speaker: "라피", maxChapter: 0 })).json;
  assert.equal(data.matchedLines, 1);
  assert.deepEqual(data.samples.map((q: any) => [q.groupId, q.line]), [["d_main_01_01", 0]]);
  const anchor = (await tool("get_character_voice", { speaker: "앵커" })).json;
  assert.ok(anchor.addresses.some((a: any) => a.text === "지휘관님"));
});

test("get_data_changes pages additions from the latest snapshot", async () => {
  const diff = (await tool("get_data_changes", { offset: 1, limit: 1 })).json;
  assert.equal(diff.count, 2);
  assert.equal(diff.changes[0].groupId, "d_main_01_01");
});

test("chapter cap excludes side stories from discovery and reading", async () => {
  const scenes = (await tool("search_scenes", { maxChapter: 0 })).json;
  assert.deepEqual(scenes.scenes.map((s: any) => s.groupId), ["d_main_01_01"]);
  const blocked = await tool("get_scene", { groupId: "event_firstaffection_01", maxChapter: 0 });
  assert.equal(blocked.isError, true);
  const appearances = (await tool("nikke_appearances", { nameOrId: "라피", maxChapter: 0 })).json;
  assert.equal(appearances.count, 1);
});

test("a truncated lean scene resumes at the raw row after hidden markers", () => {
  const lines = ["a".repeat(350), "b".repeat(350)];
  const page = JSON.parse(fitJson(JSON.stringify({ lines, count: 10, offset: 7 }), 650, [0, 2]).text);
  assert.equal(page.lines.length, 1);
  assert.equal(page.nextOffset, 9);
  assert.equal(page.truncated.nextOffset, 9);
});

test("actor search, detail and reverse lookup keep audio separate from display language", async () => {
  const actors = (await tool("search_voice_actors", { q: "石川", voiceLang: "ja" })).json;
  const actor = (await tool("get_voice_actor", { id: actors.voiceActors[0].id })).json;
  assert.equal(actor.name.en, "Yui Ishikawa");
  const found = (await tool("search_nikkes", { cv: "이시카와", voiceLang: "ja", lang: "ko" })).json;
  assert.deepEqual(found.characters.map((n: any) => n.name), ["라피"]);
  assert.equal((await app.request("/api/nikkes?voiceLang=nope")).status, 400);
});

test("recruitments keep published percentages and corrected end dates", async () => {
  const result = (await tool("search_recruitments", { q: "이브", year: 2025, rerun: false })).json;
  const slim = (await tool("search_recruitments", { q: "이브", year: 2025, rerun: false, fields: "nikkeId,name" })).json;
  assert.deepEqual(slim, { ...result, recruitments: result.recruitments.map(({ nikkeId, name }: any) => ({ nikkeId, name })) });
  const eve = result.recruitments.find((r: any) => r.name === "이브");
  assert.equal(eve.end, "2025-07-10T04:59:59+09:00");
  assert.match(eve.correction, /6280133$/);
  const reruns = (await tool("search_recruitments", { year: 2023, rerun: true, kind: "limited" })).json;
  assert.equal(reruns.recruitments.filter((r: any) => r.rate === 0.5).length, 4);
  assert.equal((await app.request("/api/recruitments?year=23")).status, 400);
});

test("api_get can't reach the live lineups route around the shared-account guard", async () => {
  const orig = globalThis.fetch;
  let upstream = 0;
  globalThis.fetch = (async () => (upstream++, Response.json({ code: -1, msg: "unmocked" }))) as typeof fetch;
  try {
    for (const p of ["/api/stages/6000001/lineups", "/api/stages/0-1/lineups?sort=high", "/api/stages/6000001/%6cineups"]) {
      const r = await tool("api_get", { path: p });
      assert.equal(r.isError, true, p);
      assert.match(r.json.error, /path not allowed/, p);
    }
    assert.equal(upstream, 0);
  } finally {
    globalThis.fetch = orig;
  }
  assert.equal((await tool("api_get", { path: "/api/stages/6000001" })).json.id, 6000001);
});

test("next_story takes read titles that contain a comma", async () => {
  const titles = async (done: string[]) =>
    (await tool("next_story", { chapter: 26, limit: 2, done })).json.next.map((e: any) => e.title);
  assert.deepEqual(await titles([]), ["NEW YEAR, NEW SWORD", "SECOND AFFECTION"]);
  assert.deepEqual(await titles(["NEW YEAR, NEW SWORD"]), ["SECOND AFFECTION", "FIRST AFFECTION"]);
  assert.deepEqual(await titles(["event_newyearnewsword", "SECOND AFFECTION"]), ["FIRST AFFECTION", "킬로 호감도 스토리"]);
  assert.deepEqual(await titles(["NEW YEAR, NEW SWORD, SECOND AFFECTION"]), ["FIRST AFFECTION", "킬로 호감도 스토리"]);
});

// run fn against a logged-in lookup account whose upstream answers come from `reply`
const withUpstream = async (reply: (url: string, body: any) => unknown, fn: () => Promise<void>) => {
  resetUserRateLimit();
  resetBlaSession();
  resetTargetAreaMemo();
  const orig = globalThis.fetch;
  const env = { ...process.env };
  process.env.BLA_OPEN_ID ??= "test-openid";
  process.env.BLA_TOKEN ??= "test-token";
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (url.endsWith("/api/user/Login"))
      return new Response(JSON.stringify({ code: 0 }), { headers: { "set-cookie": "game_token=t; Path=/" } });
    if (url.includes("GetUserGamePlayerInfo")) return Response.json({ code: 0, data: { area_id: 83 } });
    if (url.includes("GetUserProfileBasicInfo")) return basicInfoStub(init);
    return Response.json(reply(url, init?.body ? JSON.parse(init.body) : {}) ?? { code: -1, msg: "unmocked" });
  }) as typeof fetch;
  try {
    await fn();
  } finally {
    globalThis.fetch = orig;
    process.env = env;
    resetUserRateLimit();
  }
};

test("get_user_nikkes reaches every owned nikke past the size cap", async () => {
  const characters = Array.from({ length: 1000 }, (_, i) => ({ name_code: 9000 + i, lv: 1, combat: i }));
  await withUpstream((url) => (url.includes("GetUserCharacters") ? { code: 0, data: { characters } } : undefined), async () => {
    const seen: number[] = [];
    let offset: number | undefined = 0;
    for (let page = 0; offset !== undefined && page < 5; page++) {
      const r: any = (await tool("get_user_nikkes", { blablaid: "12345", offset })).json;
      assert.equal(r.count, 1000);
      seen.push(...r.nikkes.map((n: any) => n.character.nameCode));
      offset = r.truncated?.nextOffset;
    }
    assert.deepEqual(seen, characters.map((c) => c.name_code).reverse()); // strongest first, none twice
  });
});

test("truncated offers nextOffset only for responses that can be paged", () => {
  const rows = Array.from({ length: 50 }, (_, i) => ({ i, pad: "x".repeat(100) }));
  // a list of name candidates or compared characters takes no offset
  const fixed = JSON.parse(fitJson(JSON.stringify({ count: 50, characters: rows }), 2_000).text);
  assert.ok(fixed.truncated.omitted > 0);
  assert.equal(fixed.truncated.nextOffset, undefined);
  assert.doesNotMatch(fixed.truncated.hint, /offset/);
  const paged = JSON.parse(fitJson(JSON.stringify({ count: 50, offset: 0, characters: rows }), 2_000).text);
  assert.equal(paged.truncated.nextOffset, paged.truncated.returned);
});

// an app over the fixtures with some files replaced (null = the read fails)
const appWith = async (files: Record<string, unknown>) => {
  const { createApp } = await import("../src/factory.js");
  const { fsStorage } = await import("../src/storage.js");
  const base = fsStorage(path.join(import.meta.dirname, "fixtures/dist"));
  const readText = async (rel: string) => {
    if (!(rel in files)) return base.readText(rel);
    if (files[rel] === null) throw new Error("HTTP 503");
    return JSON.stringify(files[rel]);
  };
  const hosted = await createApp({ ...base, readText, readJson: async <T>(rel: string) => JSON.parse(await readText(rel)) as T });
  return async (method: string, params: unknown) => {
    const res = await hosted.request("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return JSON.parse((await res.text()).split("\n").find((l) => l.startsWith("data: "))!.slice(6));
  };
};

test("compare_nikkes fits two characters with statsPerLevel", async () => {
  // the largest real detail with statsPerLevel is ~32,400 characters
  const detail = { skills: [], statsPerLevel: { attack: "9".repeat(31_800) } };
  const call = await appWith({ "details/1.json": detail, "details/2.json": detail });
  const { result } = await call("tools/call", { name: "compare_nikkes", arguments: { nikkes: ["1", "2"], include: ["statsPerLevel"] } });
  const j = JSON.parse(result.content[0].text);
  assert.deepEqual(j.nikkes.map((n: any) => n.id), [1, 2]);
  assert.equal(j.truncated, undefined);
});

test("api_get reads tables that are objects, not lists", async () => {
  const table = { R: [100101], SSR: [200101] };
  const call = await appWith({ "tables/favorite_rare_map.json": table });
  const get = async (p: string) => (await call("tools/call", { name: "api_get", arguments: { path: p } })).result;
  const r = await get("/api/tables/favorite_rare_map.json");
  assert.notEqual(r.isError, true);
  assert.deepEqual(JSON.parse(r.content[0].text), table);
  // paging asked for by the caller is still an error, and so is a missing table
  assert.equal((await get("/api/tables/favorite_rare_map.json?limit=5")).isError, true);
  assert.equal((await get("/api/tables/nope.json")).isError, true);
});

test("reading a resource that fails is an error, not a document", async () => {
  const missing = await rpc("resources/read", { uri: "nikke://nikke/999999" });
  assert.equal(missing.result, undefined);
  assert.equal(missing.error.code, -32602);
  assert.match(missing.error.message, /not found/i);
  const call = await appWith({ "costume_map.json": null });
  assert.ok((await call("resources/read", { uri: "nikke://filters" })).error);
});

test("get_stage_lineups still identifies a character missing from the data", async () => {
  const squad = [{ slot: 1, tid: 1, lv: 200, combat: 8000 }, { slot: 2, tid: 999901, lv: 1, combat: 5 }];
  await withUpstream((url) => (url.includes("GetMainQuestClearRankList") ? { code: 0, data: { list: [{ rank: 1, squad }] } } : undefined), async () => {
    const d = (await tool("get_stage_lineups", { stageId: 6000001 })).json;
    assert.deepEqual(d.lineups[0].squad, [
      { slot: 1, name: "라피", level: 200, combat: 8000 },
      { slot: 2, id: 999901, level: 1, combat: 5 },
    ]);
  });
});

test("search doesn't report a failed lookup as no results", async () => {
  const call = await appWith({ "scenes.json": null });
  const search = async (query: string) => (await call("tools/call", { name: "search", arguments: { query } })).result;
  const failed = await search("d_main_01_01"); // only the scene index could match this
  assert.equal(failed.isError, true);
  assert.match(failed.content[0].text, /retry/);
  // hits from the lists that did load are still worth returning
  assert.equal((await search("라피")).structuredContent.results[0].id, "nikke:1");
  // a query nothing matches is a normal empty result
  assert.deepEqual((await tool("search", { query: "없는검색어" })).json, { results: [] });
});

test("get_nikke include reaches every section of the REST detail", async () => {
  const include = (await rpc("tools/list")).result.tools.find((t: any) => t.name === "get_nikke").inputSchema.properties.include.items.enum;
  const icons = { grade: "g.webp" }, skillIcons = { skill1: "s.webp" };
  const { characters, ...rest } = await (await app.request("/api/nikkes")).json() as any;
  const call = await appWith({ "characters.json": { ...rest, syncedAt: "t", characters: [{ ...characters[0], icons, skillIcons }] } });
  const { result } = await call("tools/call", { name: "get_nikke", arguments: { nameOrId: "1", include } });
  const j = JSON.parse(result.content[0].text);
  assert.deepEqual([j.icons, j.skillIcons], [icons, skillIcons]);
});

test("search_lines keeps raw neighbors in compact mode and never jumps markers", async () => {
  const args = { q: "우산", compact: true, context: 2 };
  const hit = (await tool("search_lines", args)).json.lines[0];
  assert.equal(hit.scene, undefined);
  assert.deepEqual(hit.before.map((r: any) => r.line), [0, 1]);
  assert.deepEqual(hit.after, []);
  for (const filter of [{ previousSpeaker: "Narration" }, { nextSpeaker: "앵커" }])
    assert.equal((await tool("search_lines", { ...args, ...filter })).json.count, 0);
});

test("appearance offsets count scenes even when event totals are larger", () => {
  const events = [{ title: "a".repeat(1200) }];
  const scenes = Array.from({ length: 8 }, (_, i) => ({ groupId: i, name: "b".repeat(100) }));
  const out = JSON.parse(fitJson(JSON.stringify({ offset: 7, count: 24, events, scenes }), 1900).text);
  assert.deepEqual(out.events, events);
  assert.equal(out.truncated.field, "scenes");
  assert.ok(out.scenes.length > 0 && out.scenes.length < scenes.length);
  assert.equal(out.truncated.nextOffset, 7 + out.scenes.length);
  const oversized = fitJson(JSON.stringify({ offset: 24, count: 24, events, scenes: [] }), 800);
  assert.equal(oversized.isError, true);
  assert.match(oversized.text, /includeEvents=false/);
});

test("MCP list tools forward sort, order and fields", async () => {
  for (const [name, key, field] of [
    ["search_nikkes", "characters", "id"], ["list_events", "events", "totalLines"],
    ["search_scenes", "scenes", "groupId"], ["search_favorites", "favorites", "id"],
  ]) {
    const rows = (await tool(name, { fields: field, sort: field, order: "desc" })).json[key];
    assert.ok(rows.length, name);
    rows.forEach((row: any, i: number) => {
      assert.deepEqual(Object.keys(row), [field]);
      if (i) assert.ok(rows[i - 1][field] >= row[field], name);
    });
  }
  const changes = (await tool("get_data_changes", { fields: "kind" })).json;
  assert.deepEqual(changes.changes, [{ kind: "character" }, { kind: "scene" }]);
});
