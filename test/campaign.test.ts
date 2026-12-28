import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importCampaign, modelDisplay, monsterNameKo } from "../scripts/campaign.js";
import { createApp } from "../src/factory.js";
import { fsStorage } from "../src/storage.js";

test("campaign joins, partial releases, paging and MCP", async t => {
  const dir = await mkdtemp(join(tmpdir(), "nikke-stage-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const name of ["catalog", "tables", "stage"]) await mkdir(join(dir, name));
  const save = (key: string, value: unknown) => writeFile(join(dir, key + ".json"), JSON.stringify(value));
  await save("characters", { characters: [], syncedAt: new Date().toISOString() });
  await save("catalog/monsters", [{ id: 9, MonsterModelId: 2 }, { id: 10, MonsterModelId: 2 }]);
  await save("monsters", [{ id: 2, name: "Goddess Of Victory", icon: "si_xbg006_anmi" }]);
  const local = [1, 2].map(id => ({ id, chapter_id: 2, chapter_mod: "Normal",
    name_localkey: { name: "1-" + id + " STAGE" }, standard_battle_power: 50 }));
  await save("tables/stage_list", local);
  await save("stages", { chapters: [{ modes: { Normal: [{ id: 1 }] } }] });
  const stage = { id: 1, mode: "Normal", cp: 49, reward: null, battle: {
    battleTime: 90, targets: [], enemies: [{ id: 9, name: "Exceed Hanged Man H.S.T.A.", grade: "Master", element: ["Fire"] }],
    waves: [[{ id: 9, count: 2, from: 0, to: 4 }], [{ id: 9, count: 1, from: 7, to: 7 }]],
  } };
  await save("stage/id.1__kind.campaign", stage);
  const app = await createApp(fsStorage(dir));
  const get = async (path: string, status = 200) => {
    const response = await app.request("/api/" + path);
    assert.equal(response.status, status, path);
    return await response.json() as any;
  };
  await get("monster-models?limit=0", 400);
  await get("stages/1/battle", 503);
  await importCampaign(dir, join(dir, "tables"), dir, "test");
  assert.equal((await get("stages/1-1/battle")).powerMismatch, true);
  assert.equal((await get("stages/1/rewards")).rewards, null);
  assert.equal((await get("stages/1/enemies")).rows[0].modelId, 2);
  const enemy = (await get("stages/1/enemies")).rows[0];
  assert.equal(enemy.nameKo, "익시드 행드맨 H.S.T.A.");
  assert.equal(enemy.imageUrl, null);
  assert.deepEqual(enemy.ko, { grade: "마스터", element: ["작열"] });
  assert.equal(monsterNameKo("Unknown Internal Name"), null);
  const model = (await get("monster-models/2")).model;
  assert.equal(model.nameKo, "승리의 여신");
  assert.equal(model.imageUrl, "https://raw.githubusercontent.com/coolguydlm123/nikke-library/test/img/icons-monster/si_xbg006_anmi.webp");
  const waves = await get("stages/1/waves?limit=1&offset=1");
  assert.equal(waves.count, 2);
  assert.deepEqual(waves.rows, [{ wave: 2, spawns: [{ monsterId: 9, count: 1, from: 7, to: 7 }] }]);
  await get("stages/1/waves?limit=-1", 400);
  await get("stages/2/waves", 503);
  await get("stages/3/waves", 404);
  assert.equal((await get("monsters/9/stages")).count, 1);
  assert.equal((await get("monsters/10/stages")).count, 0);
  await get("monsters/11/stages", 404);
  assert.equal((await get("monster-models")).count, 1);
  assert.deepEqual((await get("monster-models/2")).model.monsterIds, [9, 10]);
  const rpc = await app.request("/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "api_get", arguments: { path: "/api/stages/1-1/waves?limit=1&offset=1" } } }),
  });
  const msg = JSON.parse((await rpc.text()).split("data: ")[1]);
  assert.deepEqual(JSON.parse(msg.result.content[0].text), waves);
  await save("stage/id.1__kind.campaign", { ...stage, id: 999 });
  await assert.rejects(importCampaign(dir, join(dir, "tables"), dir, "test"), /Invalid campaign/);
});

test("numeric appearance names and Providence artwork preserve source identity", () => {
  const numeric = modelDisplay({ id: 152013, name: "bbg003_ce002" }, [], "rev");
  assert.equal(numeric.name, "9810811510911663");
  assert.equal(numeric.nameKo, numeric.name);
  const primary = { id: 452002, name: "Providence", icon: "si_xbg002_zeus" };
  const variant = { id: 452092, name: "Providence", icon: null };
  const fallback = modelDisplay(variant, [primary], "rev");
  assert.equal(fallback.imageFallback, true);
  assert.equal(fallback.imageUrl, modelDisplay(primary, [], "rev").imageUrl);
  const direct = modelDisplay({ ...variant, icon: "dedicated" }, [primary], "rev");
  assert.equal(direct.imageFallback, false);
  assert.ok(direct.imageUrl?.endsWith("/dedicated.webp"));
  assert.equal(modelDisplay(variant, [], "rev").imageFallback, false);
  assert.equal(modelDisplay({ ...variant, id: 1 }, [primary], "rev").imageUrl, null);
});
