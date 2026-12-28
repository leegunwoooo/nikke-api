import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { createApp } from "../src/factory.js";
import { buildOpenapi } from "../src/openapi.js";
import { fsStorage } from "../src/storage.js";

const app = await createApp(fsStorage(path.join(import.meta.dirname, "fixtures/dist")));
const spec = buildOpenapi("test") as any;
const operations = Object.entries(spec.paths).map(([url, item]: [string, any]) => ({ url, op: item.get }));
const query = (op: any): string[] => op.parameters.filter((p: any) => p.in === "query").map((p: any) => p.name);

test("every operation declares each parameter once", async () => {
  for (const { url, op } of operations) {
    const keys = op.parameters.map((p: any) => `${p.in}:${p.name}`);
    assert.deepEqual(keys, [...new Set(keys)], url);
    assert.ok(query(op).includes("lang"), url);
  }
  assert.equal((await app.request("/api/archives?lang=fr")).status, 400);
});

test("every paged route documents page, limit and offset", async () => {
  for (const url of ["/api/scenes/{groupId}", "/api/changes", "/api/user/{blablaid}/nikke-builds"]) {
    const params = query(spec.paths[url].get);
    for (const name of ["page", "limit", "offset"]) assert.ok(params.includes(name), `${url} ${name}`);
  }
  const page: any = await (await app.request("/api/scenes/d_main_01_01?page=1&limit=1")).json();
  assert.equal(page.lines.length, 1);
});

test("error statuses the routes send are documented", async () => {
  // valid path ids in the fixture, so the error comes from the query or the id itself
  const requests: [string, string, number][] = [
    ["/api/nikkes", "?voiceLang=fr", 400],
    ["/api/scenes", "?maxChapter=x", 400],
    ["/api/scenes/{groupId}", "/api/scenes/d_main_01_01?around=99", 400],
    ["/api/events/{id}", "/api/events/a%20b", 400],
    ["/api/events/{id}/script", "/api/events/a%20b/script", 400],
    ["/api/snapshots/{id}", "/api/snapshots/1", 503],
    ["/api/nikkes/{id}/cv-history", "/api/nikkes/rapi/cv-history", 400],
    ["/api/nikkes/{id}/cv-history", "/api/nikkes/1/cv-history", 503],
    ["/api/voice-actors", "?voiceLang=fr", 400],
    ["/api/nikkes/{id}/appearances", "/api/nikkes/1/appearances?maxChapter=x", 400],
    ["/api/nikkes/{id}/spine.gif", "/api/nikkes/1/spine.gif?anim=a.b", 400],
    ["/api/stages", "?chapter=x", 400],
    ["/api/avatars", "?resourceId=x", 400],
    ["/api/favorites/{id}", "/api/favorites/x", 400],
    ["/api/cubes/{id}", "/api/cubes/x", 400],
    ["/api/archives/{id}", "/api/archives/x", 400],
    ["/api/tables/{file}", "/api/tables/x", 400],
  ];
  for (const { url, op } of operations) {
    if (!query(op).includes("limit") || op.tags.includes("catalog") || op.tags.includes("user") || url.includes("{")) continue;
    const required = op.parameters.filter((p: any) => p.in === "query" && p.required).map((p: any) => `&${p.name}=x`).join("");
    requests.push([url, `?limit=0${url === "/api/lines" ? "&q=x" : required}`, 400]);
  }
  for (const [url, suffix, status] of requests) {
    const request = suffix.startsWith("/") ? suffix : url + suffix;
    const actual = (await app.request(request)).status;
    // the fixture has no snapshot index, which answers before the paging check
    if (url === "/api/snapshots" || url === "/api/patches") assert.equal(actual, 503);
    else assert.equal(actual, status, request);
    assert.ok(spec.paths[url].get.responses[status], `${url} ${status}`);
  }
  for (const status of ["400", "404", "409", "502", "503"])
    for (const url of ["/api/user/{blablaid}/nikke", "/api/user/{blablaid}/nikke-builds", "/api/user/{blablaid}/nikke/{nameOrId}"])
      assert.ok(spec.paths[url].get.responses[status], `${url} ${status}`);
});

// lists properties a response carries that its schema never mentions, and type mismatches
const typeOf = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
function mismatches(schema: any, value: any, at = "$"): string[] {
  const variants = schema.oneOf ?? schema.anyOf;
  if (variants) {
    const results = variants.map((s: any) => mismatches(s, value, at));
    return results.sort((a: string[], b: string[]) => a.length - b.length)[0];
  }
  const type = typeOf(value);
  const allowed = schema.type === undefined ? [] : [schema.type].flat();
  if (allowed.length && !allowed.includes(type) && !(type === "integer" && allowed.includes("number"))) return [`${at}: ${type}`];
  if (type === "array") return value.flatMap((v: unknown, i: number) => mismatches(schema.items ?? {}, v, `${at}[${i}]`));
  if (type !== "object" || !schema.properties) return [];
  return [
    ...(schema.required ?? []).filter((k: string) => !(k in value)).map((k: string) => `${at}.${k}: missing`),
    ...Object.entries(value).flatMap(([k, v]) =>
      schema.properties[k] ? mismatches(schema.properties[k], v, `${at}.${k}`) : [`${at}.${k}: undocumented`]),
  ];
}
const schemaOf = (url: string) => spec.paths[url].get.responses["200"].content["application/json"].schema;

test("burst responses match their documented schema", async () => {
  for (const url of ["/api/nikkes/1/burst", "/api/nikkes/1/burst?lang=en", "/api/nikkes/anch/burst"]) {
    const body = await (await app.request(url)).json();
    assert.deepEqual(mismatches(schemaOf("/api/nikkes/{id}/burst"), body), [], url);
  }
  const [detail] = schemaOf("/api/nikkes/{id}/burst").oneOf;
  const { burstsById } = await import("../src/burst.js");
  for (const burst of burstsById.values()) assert.deepEqual(mismatches(detail.properties.burstCutscene, burst), [], burst.id);
});

test("owned nikke responses match their documented schema", async t => {
  const env = { BLA_OPEN_ID: process.env.BLA_OPEN_ID, BLA_TOKEN: process.env.BLA_TOKEN };
  Object.assign(process.env, { BLA_OPEN_ID: "test-openid", BLA_TOKEN: "test-token" });
  t.after(() => {
    for (const [k, v] of Object.entries(env)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  });
  const costume = (await (await app.request("/api/nikkes/1")).json() as any).costumes[0].id;
  const detail = {
    costume_tid: costume, favorite_item_tid: 100, favorite_item_lv: 1, harmony_cube_tid: 1, arena_harmony_cube_tid: 999,
    head_equip_tid: 3110101, head_equip_option1_id: 7000501, torso_equip_tid: 1, torso_equip_option1_id: 9,
  };
  t.mock.method(globalThis, "fetch", async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (url.endsWith("/api/user/Login")) return new Response('{"code":0}', { headers: { "set-cookie": "game_token=t; Path=/" } });
    if (url.includes("GetUserCharacterDetails")) {
      const { name_codes } = JSON.parse(init.body);
      return Response.json({ code: 0, data: {
        character_details: name_codes.map((name_code: number) => ({ name_code, ...detail })),
        state_effects: [{ id: 9, function_details: [{ function_value: 1050, function_value_type: "Percent" }] }],
      } });
    }
    return Response.json({ code: 0, data: { characters: [3001, 3003, 5016].map(name_code => ({ name_code, lv: 1 })) } });
  });
  for (const lang of ["", "&lang=ko"]) {
    const list = "/api/user/{blablaid}/nikke", one = list + "/{nameOrId}", builds = "/api/user/{blablaid}/nikke-builds";
    const names = encodeURIComponent("라피,앵커,앵,없는이름"), anchor = encodeURIComponent("앵커");
    for (const [template, url] of [
      [list, "/api/user/12345/nikke?area=83"],
      [one, "/api/user/12345/nikke/1?area=83"],
      [one, `/api/user/12345/nikke/${anchor}?area=83`],
      [one, `/api/user/12345/nikke/${anchor}?area=83&exact=1`],
      [builds, `/api/user/12345/nikke-builds?area=83&names=${names}`],
    ]) {
      const res = await app.request(url + lang);
      assert.equal(res.status, 200, url);
      assert.deepEqual(mismatches(schemaOf(template), await res.json()), [], url + lang);
    }
  }
});

test("Postman requests use routes and query parameters the spec documents", () => {
  const { item } = JSON.parse(readFileSync(new URL("../nikke-api.postman_collection.json", import.meta.url), "utf8"));
  const requests: any[] = [];
  const walk = (items: any[]) => items.forEach(i => (i.item ? walk(i.item) : requests.push(i.request)));
  walk(item);
  const routes = operations.map(({ url, op }) => ({ url, op, match: new RegExp("^" + url.replace(/\{\w+\}/g, "[^/]+") + "$"), depth: (url.match(/\{/g) ?? []).length }))
    .sort((a, b) => a.depth - b.depth);
  const used = new Set<string>();
  for (const { url } of requests) {
    const [pathname, search] = String(url.raw ?? url).replace("{{baseUrl}}", "").split("?");
    if (!pathname.startsWith("/api/")) continue;
    const route = routes.find(r => r.match.test(pathname));
    if (!route && /^\/api\/user\/(\{\{blablaid\}\}|nikke\b)/.test(pathname)) continue; // aliases described in API.md
    assert.ok(route, pathname);
    used.add(route.url);
    const keys = [...new URLSearchParams(search).keys(), ...(url.query ?? []).map((q: any) => q.key)];
    for (const key of keys) assert.ok(query(route.op).includes(key), `${pathname} ?${key}`);
  }
  assert.deepEqual(operations.map(o => o.url).filter(url => !used.has(url)), []);
});

test("every sortable list supports the documented page and projection contract", async () => {
  const lists = operations.filter(({ op }) => query(op).includes("order"));
  assert.equal(lists.length, 12);
  for (const { url, op } of lists) {
    for (const name of ["sort", "order", "page", "limit", "offset", "fields"])
      assert.ok(query(op).includes(name), url + " " + name);
    const key = op.parameters.find((p: any) => p.name === "sort").schema.enum[0];
    const result = await app.request(url + "?sort=" + key + "&order=desc&fields=" + key + "&limit=1&page=1");
    assert.equal(result.status, 200, url);
    const data: any = await result.json();
    assert.equal(data.page, 1, url);
    assert.equal(data.totalPages, data.count, url);
    const original = await (await app.request(url)).json();
    for (const bad of ["sort=unknown", "order=desc", "sort=" + key + "&order=bad"]) {
      const response = await app.request(url + "?" + bad);
      assert.equal(response.status, 200, url + bad);
      assert.deepEqual(await response.json(), original, url + bad);
    }
  }
});

test("sort precedes paging and projection without reordering cached lists", async () => {
  const read = async (path: string) => (await (await app.request(path)).json()) as any;
  const path = "/api/nikkes?fields=id,resourceId";
  const initial = await read(path);
  const sorted = [...initial.characters].sort((a, b) => b.id - a.id);
  const page = await read("/api/nikkes?fields=resourceId&sort=id&order=desc&limit=1&page=2&offset=0");
  assert.deepEqual(page.characters, [{ resourceId: sorted[1].resourceId }]);
  assert.equal(page.offset, 1);
  assert.deepEqual(await read(path), initial);
  assert.deepEqual((await read("/api/changes?fields=kind")).changes, [{ kind: "character" }, { kind: "scene" }]);
  assert.deepEqual((await read("/api/lines?q=우산&fields=groupId")).lines, [{ groupId: "event_firstaffection_01" }]);
});

test("numeric sorting is stable and keeps missing values last", async () => {
  const { ordered } = await import("../src/list-query.js");
  const rows = [{}, { id: 10 }, { id: 2, tag: "first" }, { id: 2, tag: "second" }];
  assert.deepEqual(ordered(rows, "id", false), [rows[2], rows[3], rows[1], rows[0]]);
  assert.deepEqual(ordered(rows, "id", true), [rows[1], rows[2], rows[3], rows[0]]);
});
