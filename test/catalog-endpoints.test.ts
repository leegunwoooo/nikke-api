import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { createApp } from "../src/factory.js";
import { fsStorage, httpStorage, isMissingFile, type Storage } from "../src/storage.js";

const base = fsStorage(path.join(import.meta.dirname, "fixtures/dist"));
const app = await createApp(base);
const json = async (url: string) => {
  const res = await app.request(url);
  assert.equal(res.status, 200, url);
  return res.json() as Promise<any>;
};

test("/api/meta/filters lists the prologue as stage chapter 0", async () => {
  assert.ok((await json("/api/stages?chapter=0")).count > 0);
  assert.deepEqual((await json("/api/meta/filters")).stageChapters, [0, 1]);
});

test("a search that normalizes to nothing matches no one on any list", async () => {
  for (const blank of ["%20", "-", "_-"]) {
    for (const url of ["costumes?q=", "costumes?nikke=", "equips?q=", "equips/options?q=", "avatars?q=", "favorites?q=",
      "favorites?nikke=", "cubes?q=", "relics?q=", "relics?collection=", "recruitments?q=", "voice-actors?q=", "nikkes?cv=", "archives?type="])
      assert.equal((await json("/api/" + url + blank)).count, 0, url + blank);
    // same rule as /api/nikkes/:id, not a list of every costume
    assert.equal((await app.request("/api/costumes/" + blank)).status, 404, blank);
  }
  // an empty value is still no filter
  for (const url of ["costumes?q=", "favorites?nikke=", "voice-actors?q=", "relics?q="])
    assert.ok((await json("/api/" + url)).count > 0, url);
});

test("paging rejects blank and unrepresentable numbers instead of answering offset: null", async () => {
  for (const [query, error] of [["page=1e308", "invalid page"], ["page=9007199254740993", "invalid page"],
    ["page=9007199254740991&limit=500", "invalid page"], ["offset=1e308", "invalid offset"], ["offset=%20", "invalid offset"]]) {
    for (const route of ["nikkes", "voice-actors", "skills"]) {
      const res = await app.request(`/api/${route}?${query}`);
      assert.equal(res.status, 400, route + query);
      assert.deepEqual(await res.json(), { error }, route + query);
    }
  }
  assert.equal((await json("/api/nikkes?page=99999&limit=500")).offset, 49_999_000);
});

test("?fields keeps a whole list when a path inside it is also asked for", async () => {
  const { costumes } = await json("/api/nikkes/1?fields=costumes");
  assert.equal(costumes.length, 2);
  for (const fields of ["costumes,costumes.0.id", "costumes.0.id,costumes"])
    assert.deepEqual((await json("/api/nikkes/1?fields=" + fields)).costumes, costumes, fields);
  assert.deepEqual(await json("/api/nikkes/1?fields=costumes.0.id"), { costumes: { 0: { id: costumes[0].id } } });
});

test("overlapping ?fields never write into the shared character data", async () => {
  const before = await json("/api/nikkes/1");
  assert.ok(Array.isArray(before.details.attractiveScenarios));
  await json("/api/nikkes/1?fields=details,details.attractiveScenarios.0.sceneGroupId");
  assert.deepEqual(await json("/api/nikkes/1"), before);
});

// fixtures whose reads fail for matching files until `down` is cleared
const flaky = async (pattern: RegExp) => {
  const state = { down: true };
  const readText = async (rel: string) => {
    if (state.down && pattern.test(rel)) throw new Error(`${rel}: HTTP 503`);
    return base.readText(rel);
  };
  const storage: Storage = { ...base, readText, readJson: async <T>(rel: string) => JSON.parse(await readText(rel)) as T };
  return { state, app: await createApp(storage) };
};

test("missing files are told apart from failed reads", async (t) => {
  const gone = await base.readText("nope.json").catch((e) => e);
  assert.equal(isMissingFile(gone), true);
  const orig = globalThis.fetch;
  t.after(() => { globalThis.fetch = orig; });
  for (const [status, missing] of [[404, true], [503, false]] as const) {
    globalThis.fetch = (async () => new Response("", { status })) as typeof fetch;
    assert.equal(isMissingFile(await httpStorage("http://data.test").readText("x.json").catch((e) => e)), missing, String(status));
  }
});

test("a failed archive read is a retryable 503, not a cached empty list", async () => {
  for (const file of [/\/archive_list_ko/, /scene_archive_list_ko/]) {
    const { state, app: a } = await flaky(file);
    for (const url of ["/api/archives", "/api/archives/100"]) {
      const res = await a.request(url);
      assert.equal(res.status, 503, url);
      assert.equal(res.headers.get("cache-control"), null, url);
    }
    state.down = false;
    const list = await a.request("/api/archives");
    assert.deepEqual(await list.json(), await json("/api/archives"));
  }
  // a locale the data never had stays an empty list
  assert.equal((await json("/api/archives?lang=ja")).count, 0);
});

test("a failed detail read is a 503, not a cacheable character without details", async () => {
  const { state, app: a } = await flaky(/^details\//);
  const urls = ["/api/nikkes/1", "/api/nikkes/1?fields=id,details.background", "/api/costumes/10012", "/api/costumes/testcostume"];
  for (const url of urls) {
    const res = await a.request(url);
    assert.equal(res.status, 503, url);
    assert.equal(res.headers.get("cache-control"), null, url);
  }
  // nothing here needs the detail file
  assert.equal((await a.request("/api/nikkes/1?fields=id")).status, 200);
  for (const id of ["10012", "testcostume"]) {
    const url = `/api/costumes/${id}?fields=id,name,images`;
    const res = await a.request(url);
    assert.equal(res.status, 200, url);
    assert.deepEqual(await res.json(), await json(url), url);
  }
  for (const f of ["voices", "burstCutscene"])
    assert.equal((await a.request(`/api/costumes/10012?fields=id,${f}`)).status, 503, f);
  state.down = false;
  for (const url of urls) assert.deepEqual(await (await a.request(url)).json(), await json(url), url);
  // a character the data has no detail file for still answers with its list fields
  assert.equal((await json("/api/nikkes/2")).details, undefined);
});

test("favorites, cubes and tables answer 503 for a failed read and 404 only for missing files", async () => {
  const { state, app: a } = await flaky(/^(favorites\/|cubes\/|tables\/)/);
  const urls = ["/api/favorites/100", "/api/cubes/1", "/api/tables/tower_list.json", "/api/tables/tower_list.json?limit=1"];
  for (const url of urls) assert.equal((await a.request(url)).status, 503, url);
  state.down = false;
  for (const url of urls) assert.equal((await a.request(url)).status, 200, url);
  for (const url of ["/api/favorites/999", "/api/cubes/999", "/api/tables/nope.json"])
    assert.equal((await a.request(url)).status, 404, url);
});

test("a name two characters share offers both instead of silently picking one", async () => {
  // rename the fixture's third character to exactly the second one's name
  const readText = async (rel: string) => {
    const body = await base.readText(rel);
    if (rel !== "characters.json") return body;
    const data = JSON.parse(body);
    data.characters[2].name = { ...data.characters[2].name, en: "Anchor", ja: "ラピ" };
    data.characters[0].name.ja = "ラピ";
    return JSON.stringify(data);
  };
  const a = await createApp({ ...base, readText });
  // a gif url is an image source — it keeps redirecting to the first of them
  for (const route of ["spine.gif", "burst.gif"]) {
    const [byId, byName] = await Promise.all(["1", encodeURIComponent("ラピ")].map((k) => a.request(`/api/nikkes/${k}/${route}`)));
    assert.equal(byName!.status, 302, route);
    assert.equal(byName!.headers.get("location"), byId!.headers.get("location"), route);
  }
  for (const route of ["appearances", "spine", "burst"]) {
    const res = await a.request("/api/nikkes/anchor/" + route);
    assert.equal(res.status, 200, route);
    assert.deepEqual((await res.json() as any).characters.map((n: any) => n.id), [2, 3], route);
  }
  assert.equal(((await (await a.request("/api/nikkes/앵커/spine")).json()) as any).id, 2);
});
