import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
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
    await save("tower_list", [{ tower_type: "elysion", floor: 1, stage_id: 42, standard_battle_power: power }]);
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
          [45, { Id: 45, ConnectedFunction: [0, 46, 46], FunctionType: 1, Buff: 0, NameLocalkey: "private" }],
          [46, { Id: 46, ConnectedFunction: [45, 99], FunctionType: 2, Buff: 1 }],
        ]),
      };
    }, async () => {
      if (i === 1) throw new Error("offline");
      return {
        arena: [{ id: 1, ArenaType: 2 }],
        "arena-rewards": [{ id: 1001, MinRank: 1001, MaxRank: 0 }],
        "infra-core": [{ id: 1, Grade: 0 }],
        consumables: [{ id: 100, ItemSubType: 15 }, { id: 101, ItemSubType: 5 }],
        "boost-buffs": [{ id: 2, GroupId: 101, ConditionId: 1 }],
        monsters: [{ id: 1, SkillData: [{ SkillId: 7 }], MonsterModelId: 2, StatenhanceId: 3 }],
        "monster-skills": [{ id: 7 }, { id: 8 }],
        "monster-parts": [{ id: 1, MonsterModelId: 2 }, { id: 2, MonsterModelId: 3 }],
        "monster-stats": [{ id: 4, GroupId: 3, Lv: 2 }, { id: 5, GroupId: 2, Lv: 2 }],
        covers: [{ id: 1, Lv: 1 }],
        "favorite-probabilities": [{ id: 98, references: [{ GreatSuccessRate: 0, NeedItemId: 7 }] }],
        "favorite-exp": [{ id: 98, references: [{ Level: 0, NeedExp: 1000 }] }],
        "equip-exp": [{ id: 1, Level: 0, Exp: 540 }],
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
    if (path === "/api/catalog/changes" || path === "/api/catalog/history") continue;
    if (path === "/api/effect-nikkes") continue;
    await get(path.replace(":id", path.includes("favorites") ? "98" : path.includes("monsters") ? "1" : path.includes("skills") ? "7" : path.includes("shots") ? "41" : "1"));
  }
  assert.equal((await get("/api/arena?ArenaType=2")).count, 1);
  assert.equal((await get("/api/arena/rewards?MaxRank=0")).rows[0].MinRank, 1001);
  assert.equal((await get("/api/infra-core?Grade=0")).count, 1);
  assert.equal((await get("/api/consumables?ItemSubType=15")).count, 1);
  assert.equal((await get("/api/boost-buffs?GroupId=101&ConditionId=2")).count, 0);
  assert.equal((await app.request("/api/boost-buffs?GroupId=-1")).status, 400);
  assert.deepEqual((await get("/api/monsters/1/skills")).rows, [{ id: 7 }]);
  assert.equal((await get("/api/monsters/1/parts")).count, 1);
  assert.equal((await get("/api/monsters/1/stats?Lv=2&snapshot=20260101000000000")).count, 1);
  assert.equal((await app.request("/api/monsters/2/stats")).status, 404);
  assert.equal((await app.request("/api/covers?Lv=-1")).status, 400);
  assert.equal((await get("/api/favorites/98/exp?Level=0")).rows[0].NeedExp, 1000);
  assert.equal((await get("/api/favorites/98/probabilities?NeedItemId=7")).rows[0].GreatSuccessRate, 0);
  assert.equal((await get("/api/equips/exp?Level=0")).rows[0].Exp, 540);
  assert.equal((await get("/api/references/7?target=monster-skills.id")).count, 1);
  assert.equal((await get("/api/meta/effect-enums")).FunctionType[0].label, "공격력");
  assert.deepEqual((await get("/api/meta/coverage")).missingEffects[0].missingFunctionIds, [99]);
  const chain = await get("/api/skills/7/chain?level=10&snapshot=20260101000000000");
  assert.equal(chain.levelSkillId, 16);
  assert.deepEqual(chain.roots.Functions, [45]);
  assert.deepEqual(chain.edges, [{ from: 45, to: 46 }, { from: 46, to: 45 }, { from: 46, to: 99 }]);
  assert.deepEqual(chain.missing, [99]);
  assert.equal((await app.request("/api/skills/7/chain?level=0")).status, 400);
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
  const hits = await get("/api/effect-nikkes?effects=공격력,2&level=10");
  assert.equal(hits.count, 1);
  assert.equal(hits.rows[0].name.ko, "라피");
  assert.ok(hits.rows[0].matches.some((m: { favoriteId?: number }) => m.favoriteId === 98));
  assert.equal((await get("/api/effect-nikkes?effects=1,2&buff=1")).count, 0);
  for (const q of ["", "?effects=1,", "?effects=unknown", "?effects=1&level=11", "?effects=1&buff=x"])
    assert.equal((await app.request("/api/effect-nikkes" + q)).status, 400);
  const rpc = await app.request("/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "api_get", arguments: { path: "/api/skills/7?fields=id" } } }),
  });
  const message = JSON.parse((await rpc.text()).split("data: ")[1]);
  assert.deepEqual(JSON.parse(message.result.content[0].text), { id: 7 });
  {
    const rpc = await app.request("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call",
        params: { name: "api_get", arguments: { path: "/api/effect-nikkes?effects=1,2&level=10" } } }),
    });
    const message = JSON.parse((await rpc.text()).split("data: ")[1]);
    assert.deepEqual(JSON.parse(message.result.content[0].text), hits);
  }
  const manifest = await get("/api/meta/manifest");
  assert.deepEqual(manifest.history, ["20260103000000000", "20260101000000000"]);
  for (const [i, id] of [manifest.snapshot, ...manifest.history].entries()) {
    const result = await get("/api/towers?snapshot=" + id);
    assert.equal(result.rows[0].standard_battle_power, 3 - i);
  }
  const blobs = join(root, "catalog/snapshots/files");
  const files = await readdir(blobs);
  assert.equal(files.length, 2);
  for (const id of manifest.history) {
    const old = await get("/api/meta/manifest?snapshot=" + id);
    assert.equal(old.snapshot, id);
    assert.ok(files.includes(old.files.towers.sha256 + ".json"));
    assert.deepEqual(await get("/api/skills/7/effects?snapshot=" + id), await get("/api/skills/7/effects"));
  }
  const past = manifest.history[1];
  const changes = "/api/catalog/changes?table=towers";
  const history = "/api/catalog/history?table=towers&key=42&field=/standard_battle_power";
  const delta = await get(changes + "&from=" + past);
  assert.equal(delta.initial, false);
  assert.equal(delta.snapshot, manifest.snapshot);
  assert.equal(delta.rows[0].op, "update");
  assert.equal(delta.rows[0].key, "42");
  assert.deepEqual(delta.rows[0].fields, ["/standard_battle_power"]);
  assert.equal(delta.rows[0].row.standard_battle_power, 3);
  assert.equal((await get(changes + "&snapshot=" + past)).rows[0].op, "add");
  assert.equal((await get(changes + "&from=" + manifest.snapshot)).count, 0);
  assert.equal((await get(changes + "&key=unknown")).count, 0);
  assert.deepEqual((await get(history)).rows.map((r: { value: number }) => r.value), [3, 2, 1]);
  assert.equal((await get(history + "&page=2&limit=1")).rows[0].value, 2);
  assert.equal((await get(history.replace("42", "999"))).rows[0].status, "no-row");
  assert.equal((await get(history.replace("standard_battle_power", "constructor"))).rows[0].status, "no-field");
  assert.equal((await app.request(history + "&limit=11")).status, 400);
  assert.equal((await app.request(changes + "&from=bad")).status, 400);
  assert.equal((await app.request(changes + "&from=" + manifest.snapshot + "&snapshot=" + past)).status, 404);
  assert.equal((await app.request("/api/catalog/changes?table=../characters")).status, 400);
  assert.equal((await app.request("/api/catalog/history?table=skills&key=1")).status, 400);
  const old = await get("/api/meta/manifest?snapshot=" + past);
  await writeFile(join(blobs, old.files.towers.sha256 + ".json"), "[]");
  assert.equal((await app.request("/api/towers?snapshot=" + past)).status, 503);
  assert.equal((await app.request(changes + "&from=" + past)).status, 503);
  assert.equal((await app.request(history)).status, 503);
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

test("legacy catalog directories migrate and a rollback reuses current bytes", async t => {
  const dir = await mkdtemp(join(tmpdir(), "nikke-legacy-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const a = "20260101000000000", b = "20260102000000000", c = "20260103000000000";
  const before = join(dir, "before"), after = join(dir, "after");
  const legacy = join(before, "catalog/snapshots", a);
  const digest = (body: string) => createHash("sha256").update(body).digest("hex");
  async function write(root: string, snapshot: string, history: string[], body: string) {
    await mkdir(join(root, "meta"), { recursive: true });
    await writeFile(join(root, "towers.json"), body);
    await writeFile(join(root, "meta/manifest.json"), JSON.stringify({
      snapshot, history, files: { towers: { sha256: digest(body) } },
    }));
  }
  await write(legacy, a, [], "[1]");
  await write(join(before, "catalog"), b, [a], "[2]");
  await write(join(after, "catalog"), c, [], "[1]");
  await saveCatalogHistory(before, after);
  const history = join(after, "catalog/snapshots");
  assert.deepEqual(await readdir(join(history, "files")), [digest("[2]") + ".json"]);
  assert.deepEqual(await readdir(join(history, a)), ["meta"]);
  const read = async (id: string) => JSON.parse(await readFile(join(history, id, "meta/manifest.json"), "utf8"));
  assert.equal((await read(a)).files.towers.sha256, digest("[1]"));
  assert.equal((await read(b)).files.towers.sha256, digest("[2]"));
  const later = join(dir, "later");
  await write(join(later, "catalog"), "20260104000000000", [], "[3]");
  await saveCatalogHistory(before, later);
  assert.equal((await readdir(join(later, "catalog/snapshots/files"))).length, 2);
});
