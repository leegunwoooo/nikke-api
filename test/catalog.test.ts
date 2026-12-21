import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { buildCatalog, restoreEffects, saveCatalogHistory } from "../scripts/catalog.js";
import { catalogRoutes } from "../src/catalog.js";
import { createApp } from "../src/factory.js";
import { fsStorage } from "../src/storage.js";

test("catalog routes, references, checksums, migrations and historical queries", async t => {
  const dir = await mkdtemp(join(tmpdir(), "nikke-catalog-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const save = (name: string, value: unknown) => writeFile(join(dir, name + ".json"), JSON.stringify(value));
  const skill = { id: 7, group_id: 70, skill_cooltime: 4000, after_use_function_id_list: [45], description_localkey: "private" };
  await save("roledata_10_ko", {
    id: 1, is_visible: true, critical_ratio: 1500, ulti_skill_detail: skill,
    shot_detail: { id: 41, is_targeting: false, box_width: 0, prefer_target_arena: "None" },
    squad_detail: { id: 1 }, piece_detail: { id: 33, item_type: "Piece" },
    skill1_cost_detail: [{ costs: [{ id: 2, item_rare: "R" }] }],
    element_details: [{ id: 8, weak_element_id: 9 }],
  });
  await save("favorite_98_ko", {
    favoriteitem_skill_group_data: [{ info: skill, skill_change_slot: 2 }], collection_skill_group_data: [{ id: 9 }],
  });
  await save("CharacterLevelTable", { records: [{ level: 1, gold: 600 }] });
  await save("RecycleResearchStatTable", { records: [{ id: 1001 }] });
  await save("character_face_list_ko", [{ animation_name: "idle" }]);
  await save("character_id_map", [
    { id: 1, resource_id: 10, name_code: 5, grade: 0 },
    { id: 2, resource_id: 10, name_code: 5, grade: 1 },
    { id: 3, resource_id: 10, name_code: 6, grade: 0 },
  ]);
  await save("scene_characeter_list_v2", [{ id: "rapi", resource_id: 10 }, { id: "unseen", resource_id: 10 }]);
  const characters = [{ id: 1, resourceId: 10, name: { ko: "라피" }, costumes: [] }];
  const roots: string[] = [];
  for (const [i, power] of [1, 1, 2, 3].entries()) {
    const root = join(dir, String(i));
    const syncedAt = new Date(Date.UTC(2026, 0, i + 1)).toISOString();
    await mkdir(root);
    await save("tower_list", [{ tower_type: "elysion", floor: 1, standard_battle_power: power }]);
    await save(i + "/characters", { characters, syncedAt });
    await save(i + "/favorites", [{ id: 98, character: { id: 1 } }]);
    if (!i) {
      const old = await createApp(fsStorage(root));
      assert.equal((await old.request("/api/skills")).status, 503);
    }
    const info = new Map(Array.from({ length: 10 }, (_, k) => [
      7 + k, { Id: 7 + k, GroupId: 70, SkillLevel: k + 1, NextLevelId: k === 9 ? 0 : k + 8 },
    ] as const));
    await buildCatalog(dir, root, characters, new Set(["rapi"]), syncedAt, async () => {
      if (i === 1) throw new Error("offline");
      return {
        info, active: new Map(),
        state: new Map([...info.keys()].map(id => [id, {
          UseFunctionIdList: [0], HurtFunctionIdList: [], Functions: [{ Function: 45 }, { Function: 0 }],
        }])),
        effects: new Map([
          [45, { Id: 45, ConnectedFunction: [46], FunctionType: 1, Buff: 0, NameLocalkey: "private" }],
          [46, { Id: 46, ConnectedFunction: [45, 99], FunctionType: 2, Buff: 1 }],
        ]),
      };
    }, roots.at(-1));
    await saveCatalogHistory(roots.at(-1) ?? join(dir, "missing"), root);
    roots.push(root);
  }
  const reused = await restoreEffects(roots[0], [{ id: 7, group_id: 70, references: [{ characterId: 99 }] }]);
  assert.deepEqual(reused[0][0].references, [{ characterId: 99 }]);
  await assert.rejects(restoreEffects(roots[0], [{ id: 7, group_id: 71 }]), /No reusable/);
  await writeFile(join(roots[0], "catalog/effects-1.json"), "[]");
  await assert.rejects(restoreEffects(roots[0], []), /checksum mismatch/);
  const root = roots.at(-1)!;
  const app = await createApp(fsStorage(root));
  const get = async (path: string) => {
    const res = await app.request(path);
    assert.equal(res.status, 200, path);
    return await res.json() as any;
  };
  const spec = await get("/openapi.json");
  for (const { path } of catalogRoutes) {
    assert.ok(spec.paths[path.replace(":id", "{id}")], path);
    await get(path.replace(":id", path.includes("skills") ? "7" : path.includes("shots") ? "41" : "1"));
  }
  const effect = await get("/api/skills/7/effects?level=10");
  assert.equal(effect.levelSkillId, 16);
  assert.deepEqual(effect.triggers.Functions, [45]);
  assert.deepEqual(effect.missing, [99]);
  assert.deepEqual(effect.functions.map((f: { Id: number }) => f.Id), [45, 46]);
  assert.equal(effect.functions[0].NameLocalkey, undefined);
  assert.equal((await get("/api/effects?functionId=46&buff=1")).count, 1);
  assert.equal((await get("/api/effects?functionId=46&buff=0")).count, 0);
  assert.equal((await app.request("/api/skills/9/effects")).status, 404);
  assert.equal((await app.request("/api/effects?level=11")).status, 400);
  assert.equal((await app.request("/api/effects?level=../")).status, 400);
  const rpc = await app.request("/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "api_get", arguments: { path: "/api/skills/7?fields=id" } } }),
  });
  const message = JSON.parse((await rpc.text()).split("data: ")[1]);
  assert.deepEqual(JSON.parse(message.result.content[0].text), { id: 7 });
  const manifest = await get("/api/meta/manifest");
  assert.deepEqual(manifest.history, ["20260103000000000", "20260101000000000"]);
  for (const [i, id] of [manifest.snapshot, ...manifest.history].entries()) {
    const result = await get("/api/towers?snapshot=" + id);
    assert.equal(result.rows[0].standard_battle_power, 3 - i);
  }
  assert.equal(manifest.files.skills.sha256, createHash("sha256").update(await readFile(join(root, "catalog/skills.json"))).digest("hex"));
  assert.equal((await get("/api/skills/7/references")).count, 2);
  assert.equal((await get("/api/skills?favoriteId=98&limit=1")).rows.length, 1);
  assert.equal((await get("/api/skills/7")).skill_cooltime, 4000);
  assert.equal((await get("/api/skills/7/references")).rows[1].skill_change_slot, 2);
  assert.equal((await get("/api/skills?functionId=45")).count, 1);
  assert.equal((await get("/api/skills?functionId=44")).count, 0);
  assert.equal((await get("/api/meta/sources?snapshot=" + manifest.history[1])).syncedAt, "2026-01-01T00:00:00.000Z");
  assert.equal((await get("/api/skills/7")).description_localkey, undefined);
  assert.equal((await get("/api/shots/41")).is_targeting, false);
  assert.equal((await get("/api/shots/41")).box_width, 0);
  assert.deepEqual((await get("/api/ids?variantId=2")).rows[0].scene_ids, ["rapi"]);
  assert.equal((await get("/api/nikkes/1/variants")).count, 2);
  assert.equal((await get("/api/speakers?speaker=unseen")).count, 0);
  assert.equal((await get("/api/towers?floor=2")).count, 0);
  assert.equal((await get("/api/level-costs?level=1")).rows[0].gold, 600);
  for (const path of ["skills/x", "shots/0", "ids?variantId=-1", "towers?floor=1.5", "skills?limit=0", "meta/schema?snapshot=../x"])
    assert.equal((await app.request("/api/" + path)).status, 400, path);
  for (const path of ["skills/500", "nikkes/55/variants", "shots?snapshot=20250101000000000"])
    assert.equal((await app.request("/api/" + path)).status, 404, path);
});
