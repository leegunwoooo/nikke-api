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
      data: { character_details: b.name_codes.map((name_code: number) => ({ name_code, harmony_cube_tid: 1000301 })) },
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
