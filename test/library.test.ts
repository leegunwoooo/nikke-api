import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { importLibrary } from "../scripts/library-data.js";
import { importTowers } from "../scripts/campaign.js";
import { createApp } from "../src/factory.js";
import { fsStorage } from "../src/storage.js";

test("library data joins maps, tower stages, raid groups and progression to REST and MCP", async t => {
  const dir = await mkdtemp(join(tmpdir(), "nikke-library-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const path of ["map", "catalog", "progression", "stage"]) await mkdir(join(dir, path));
  const save = (path: string, data: unknown) => writeFile(join(dir, path + ".json"), JSON.stringify(data));
  await save("characters", { characters: [], syncedAt: new Date().toISOString() });
  const storage = fsStorage(dir);
  const reads = new Map<string, number>();
  const text = storage.readText.bind(storage);
  storage.readText = file => {
    reads.set(file, (reads.get(file) ?? 0) + 1);
    return text(file);
  };
  const app = await createApp(storage);
  const get = async (path: string, status = 200) => {
    const response = await app.request("/api/" + path);
    assert.equal(response.status, status, path);
    return await response.json() as any;
  };
  await get("maps", 503);
  const map = { id: "test_0", chapter: 0, kind: "campaign", mode: "Normal" };
  await save("maps", [map]);
  await save("map/id.test_0", { ...map, markers: ["relic", "gate", "switch", "stage"].map(layer =>
    ({ layer, pos: [0, 1, -2], pid: layer })) });
  await save("raids", Object.fromEntries(["solo", "union"].map(kind =>
    [kind, { seasons: [{ id: 1, title: kind, bosses: [{ name: kind }] }] }])));
  await save("overload", { types: [{ chance: 10 }], slots: [100], costs: { modify: [] } });
  await save("progression/outpost", { storageHours: 24, levels: [{ level: 1 }, { level: 2 }] });
  await save("catalog/towers", [{ stage_id: 10001, standard_battle_power: 25 }, { stage_id: 10002 }]);
  await save("catalog/monsters", [{ id: 123, MonsterModelId: 5 }]);
  await save("stages", { towers: [{ floors: [{ id: 10001 }] }] });
  await save("stage/id.10001__kind.tower", { kind: "tower", id: 10001, lv: 1, cp: 25,
    battle: { enemies: [{ id: 123, name: "Black Smith", element: ["Fire"] }], targets: [],
      waves: [[{ id: 123, count: 1, from: 0, to: 0 }]], battleTime: 90 },
    reward: { userExp: 1, items: [] } });
  await importLibrary(dir, dir, "test");
  await importTowers(dir, dir);
  assert.equal((await get("maps?chapter=0&mode=normal")).count, 1);
  assert.equal((await get("maps?kind=event")).count, 0);
  assert.equal((await get("maps/test_0")).map.id, map.id);
  for (const key of ["relics", "gates", "switches", "stages"]) {
    const rows = (await get("maps/test_0/" + key + "?fields=pid")).rows;
    assert.deepEqual(rows, [{ pid: key === "switches" ? "switch" : key.slice(0, -1) }]);
  }
  await get("maps/unknown", 404);
  await get("maps?chapter=x", 400);
  assert.equal((await get("towers/10001/enemies")).rows[0].modelId, 5);
  assert.equal((await get("towers/10001/waves")).rows[0].spawns[0].monsterId, 123);
  assert.equal((await get("towers/10001/battle")).battle.battleTime, 90);
  assert.equal((await get("towers/10001/rewards")).rewards.userExp, 1);
  await get("towers/10002/enemies", 503);
  await get("towers/1/enemies", 404);
  assert.equal(reads.get("library/index.json"), 2); // first attempt before import failed
  assert.equal(reads.get("library/map-test_0.json"), 1);
  assert.equal(reads.get("library/tower-100.json"), 1);
  assert.equal(reads.get("catalog/towers.json"), 1);
  assert.equal((await get("raids/seasons?kind=solo")).rows[0].id, "solo-1");
  assert.equal((await get("raids/union-1/bosses")).rows[0].name, "union");
  await get("raids/1/bosses", 404);
  assert.equal((await get("overload/options")).rows[0].chance, 10);
  assert.deepEqual((await get("overload/costs")).costs.modify, []);
  assert.equal((await get("outpost/levels?level=2")).rows[0].level, 2);
  await get("outpost/levels?level=0", 400);
  const rpc = await app.request("/mcp", {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "api_get", arguments: { path: "/api/maps/test_0/relics" } } }),
  });
  const result = JSON.parse((await rpc.text()).split("data: ")[1]).result;
  assert.deepEqual(JSON.parse(result.content[0].text), await get("maps/test_0/relics"));
  await save("maps", [{ id: "../outside" }]);
  await assert.rejects(importLibrary(dir, dir, "test"), /Invalid map ID/);
});
