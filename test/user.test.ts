import assert from "node:assert/strict";
import path from "node:path";
import { afterEach, test } from "node:test";
import { resetBlaSession } from "../src/blabla.js";
import { createApp, resetTargetAreaMemo } from "../src/factory.js";
import { fsStorage, type Storage } from "../src/storage.js";

// /api/user/* and stage lineups against a synthetic upstream. `upstream` maps
// a method name to its answer; the defaults are one played account on 83.
type Body = Record<string, any>;
type Answer = (body: Body) => unknown;
const realFetch = globalThis.fetch;
const files = fsStorage(path.join(import.meta.dirname, "fixtures/dist"));
const creds = { open_id: "lookup", token: "t", uid: "", channel_id: 6, expires: "" };

function stubUpstream(upstream: Record<string, Answer> = {}) {
  const calls: { method: string; body: Body }[] = [];
  const answers: Record<string, Answer> = {
    GetUserGamePlayerInfo: () => ({ code: 0, data: { area_id: "83" } }),
    GetUserProfileBasicInfo: (b) =>
      b.nikke_area_id === 83
        ? { code: 0, data: { basic_info: { nickname: "t", lv: 200, character_count: 3 } } }
        : { code: 1303001, data: {} },
    GetUserProfileOutpostInfo: () => ({ code: 1, data: {} }),
    GetUserCharacters: (b) =>
      b.nikke_area_id === 83
        // 3001 = 라피, 3003 = 앵커, 5016 = 앵커: 이노센트 메이드
        ? { code: 0, data: { characters: [3001, 3003, 5016].map((name_code) => ({ name_code, lv: 10 })) } }
        : { code: 1303001, data: {} },
    GetUserCharacterDetails: (b) => ({
      code: 0,
      data: { character_details: b.name_codes.map((name_code: number) => ({ name_code, harmony_cube_tid: 1 })) },
    }),
    ...upstream,
  };
  globalThis.fetch = (async (input: any, init?: any) => {
    const method = String(input).split("/").pop()!;
    if (method === "Login") return Response.json({ code: 0 }, { headers: { "set-cookie": "game_token=t" } });
    const body = init?.body ? JSON.parse(init.body) : {};
    calls.push({ method, body });
    const answer = answers[method]!(body);
    return answer instanceof Response ? answer : Response.json(answer);
  }) as typeof fetch;
  return calls;
}

afterEach(() => {
  globalThis.fetch = realFetch;
  resetBlaSession();
  resetTargetAreaMemo();
});

const client = async (storage: Storage = files) => {
  const app = await createApp(storage);
  return async (url: string) => {
    const res = await app.request(url, undefined, { blaCreds: creds });
    return { status: res.status, body: (await res.json()) as any };
  };
};

const htmlError = () => new Response("<html>gateway 10.0.0.7</html>", { status: 502 });

test("a missing lookup table fails the user request, not the whole process", async () => {
  stubUpstream();
  const get = await client({
    ...files,
    readText: (rel) => (rel === "equip_option_map.json" ? Promise.reject(new Error("missing")) : files.readText(rel)),
  });
  // node:test reports an unhandled rejection as a failure of this file
  assert.equal((await get("/api/user/not-an-id/nikke")).status, 400);
  for (const p of ["nikke", "nikke/3001", "nikke-builds?names=3001"])
    assert.equal((await get(`/api/user/12345/${p}`)).status, 502, p);
  await new Promise((resolve) => setTimeout(resolve, 20));
});

test("names come back after a lookup table fails to load once", async () => {
  stubUpstream({
    GetUserProfileBasicInfo: () => ({
      code: 0,
      data: { basic_info: { lv: 200, character_count: 3, progress_normal_campaign: 6000001 } },
    }),
    GetUserProfileOutpostInfo: () => ({ code: 0, data: { outpost_info: { recycle_room_researches: [{ tid: 1101, lv: 3 }] } } }),
    GetUserCharacterDetails: () => ({
      code: 0,
      data: { character_details: [{ name_code: 3001, harmony_cube_tid: 1, favorite_item_tid: 100 }] },
    }),
  });
  const recycle = JSON.stringify({ records: [{ id: 1101, recycle_type: "Class", recycle_sub_type: "Attacker" }] });
  for (const broken of ["cubes.json", "favorites.json", "tables/stage_list.json", "tables/RecycleResearchStatTable.json"]) {
    let fail = true;
    const get = await client({
      ...files,
      readText: async (rel) => {
        if (rel === broken && fail) throw new Error("transient");
        return rel.endsWith("RecycleResearchStatTable.json") ? recycle : files.readText(rel);
      },
    });
    await get("/api/user/12345?area=83");
    fail = false;
    const nikke = (await get("/api/user/12345/nikke/3001?area=83")).body;
    const profile = (await get("/api/user/12345?area=83")).body;
    assert.ok(nikke.cube.name, broken);
    assert.ok(nikke.favoriteItem.name, broken);
    assert.ok(profile.profile.campaign.normal.stage, broken);
    assert.equal(profile.outpost.recycleRoom[0].type, "Class", broken);
  }
});

test("an owned-nikke or lineup name of separators only matches no one", async () => {
  stubUpstream({
    GetMainQuestClearRankList: () => ({ code: 0, data: { list: [{ rank: 1, squad: [{ slot: 1, tid: 1 }] }] } }),
  });
  const get = await client();
  for (const q of ["-", "%3A", "%20", "_-"]) {
    assert.equal((await get(`/api/user/12345/nikke/${q}`)).status, 404, q);
    assert.equal((await get(`/api/user/12345/nikke?name=${q}`)).body.count, 0, q);
    assert.equal((await get(`/api/stages/6000001/lineups?nikke=${q}`)).body.count, 0, q);
  }
  const builds = (await get("/api/user/12345/nikke-builds?names=-")).body;
  assert.deepEqual([builds.notFound, builds.ambiguous], [["-"], undefined]);
  // no name at all is still no filter
  assert.equal((await get("/api/user/12345/nikke?name=")).body.count, 3);
  assert.equal((await get("/api/stages/6000001/lineups?nikke=")).body.count, 1);
});

test("lineup failures answer the public error text, not a boolean or an exception message", async () => {
  const get = await client();
  const lineups = () => get("/api/stages/6000001/lineups");
  stubUpstream({ GetUserGamePlayerInfo: () => ({ code: 500, data: {} }) });
  assert.deepEqual(await lineups(), { status: 502, body: { error: "upstream lookup failed", code: 500 } });
  for (const method of ["GetUserGamePlayerInfo", "GetMainQuestClearRankList"]) {
    stubUpstream({ [method]: htmlError });
    assert.deepEqual(await lineups(), { status: 502, body: { error: "upstream lookup failed" } }, method);
  }
});

test("/api/codes answers 502 when the upstream reply is unusable", async () => {
  const get = await client();
  for (const answer of [htmlError, () => null, () => { throw new Error("offline"); }]) {
    stubUpstream({ GetCdkRedemption: answer });
    assert.deepEqual(await get("/api/codes"), { status: 502, body: { error: "upstream lookup failed" } });
  }
});

test("a profile icon with no known character keeps its iconId and claims no nameCode", async () => {
  const get = await client();
  // 99999 points at a character missing from characters.json, 12345678 is not in the avatar map
  for (const icon_id of [99999, 12345678]) {
    stubUpstream({ GetUserProfileBasicInfo: () => ({ code: 0, data: { basic_info: { lv: 2, icon_id } } }) });
    assert.deepEqual((await get("/api/user/12345?area=83")).body.profile.icon, { iconId: icon_id });
  }
});

test("an account that owns nothing has an empty roster, not an upstream failure", async () => {
  const get = await client();
  const owned = (codes: Record<number, number>) =>
    stubUpstream({ GetUserCharacters: (b) => ({ code: codes[b.nikke_area_id] ?? 1303001, data: { characters: [] } }) });
  const empty = { status: 200, body: { intlOpenId: "12345", areas: [] } };
  owned({ 84: 0 });
  assert.deepEqual(await get("/api/user/12345/roster"), empty);
  assert.deepEqual(await get("/api/user/12345/roster?area=84"), empty);
  // another server that failed could be the one with the characters
  owned({ 84: 0, 82: 500 });
  assert.deepEqual(await get("/api/user/12345/roster"), {
    status: 502, body: { error: "upstream lookup failed", code: 500 },
  });
  owned({});
  assert.equal((await get("/api/user/12345/roster")).status, 502);
});

test("an empty same-id account is not served while the played account's server is failing", async () => {
  const get = await client();
  let down = true;
  stubUpstream({
    GetUserProfileBasicInfo: (b) =>
      b.nikke_area_id === 83 && down
        ? { code: 500, data: {} }
        : b.nikke_area_id === 83
          ? { code: 0, data: { basic_info: { nickname: "real", lv: 200, character_count: 50 } } }
          : b.nikke_area_id === 85
            ? { code: 0, data: { basic_info: { nickname: "empty", lv: 1, character_count: 0 } } }
            : { code: 1303001, data: {} },
  });
  assert.deepEqual(await get("/api/user/12345"), { status: 502, body: { error: "upstream lookup failed", code: 500 } });
  down = false; // nothing wrong was remembered
  assert.equal((await get("/api/user/12345")).body.profile.nickname, "real");
});

test("one server's unusable reply does not fail a lookup another server answers", async () => {
  const get = await client();
  const on85 = (ok: unknown): Answer => (b) =>
    b.nikke_area_id === 85 ? htmlError() : b.nikke_area_id === 83 ? ok : { code: 1303001, data: {} };
  stubUpstream({
    GetUserProfileBasicInfo: on85({ code: 0, data: { basic_info: { lv: 200, character_count: 3 } } }),
    GetUserCharacters: on85({ code: 0, data: { characters: [{ name_code: 3001 }] } }),
  });
  assert.equal((await get("/api/user/12345")).body.areaId, 83);
  assert.deepEqual((await get("/api/user/12345/roster")).body.areas.map((a: any) => a.area), [83]);
  // nothing usable anywhere is still a 502
  stubUpstream({ GetUserProfileBasicInfo: htmlError, GetUserCharacters: htmlError });
  for (const p of ["67890", "67890/roster"])
    assert.deepEqual(await get(`/api/user/${p}`), { status: 502, body: { error: "upstream lookup failed" } }, p);
});

test("a malformed ?area= is a 400, not silently ignored", async () => {
  const calls = stubUpstream();
  const get = await client();
  for (const area of ["KR", "83x", "-1", "81.5"]) {
    for (const p of ["user/12345", "user/12345/nikke", "user/12345/nikke/3001", "user/12345/nikke-builds", "stages/6000001/lineups"])
      assert.deepEqual(
        await get(`/api/${p}?area=${area}&names=3001`),
        { status: 400, body: { error: "unsupported area" } },
        `${p} ${area}`,
      );
  }
  assert.equal(calls.length, 0);
  assert.equal((await get("/api/user/12345?area=")).body.areaId, 83); // empty still auto-detects
});
