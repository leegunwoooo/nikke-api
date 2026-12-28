import { growthSources, effectDictionary, reverseIndex, type Growth } from "./growth.js";
import { effectLevels, effectSource, type loadEffects } from "./effects.js";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CatalogRow } from "../src/catalog.js";
import type { Nikke } from "../src/types.js";
import { buildCombat } from "./combat.js";
import { buildTables } from "./catalog-tables.js";

const units = {
  seconds: { divisor: 100, fields: [
    "raw.burst_apply_delay", "raw.burst_duration", "skills.skill_cooltime", "skills.skill_cooltime_list[]",
    "shots.reload_time", "shots.rate_of_fire_reset_time", "shots.charge_time", "shots.spot_first_delay", "shots.spot_last_delay",
  ] },
  percent: { divisor: 100, fields: ["raw.critical_ratio", "raw.critical_damage", "shots.damage",
    "shots.full_charge_damage", "shots.core_damage_rate", "skills.skill_value_data[skill_value_type=Percent].skill_value"] },
  gaugePercent: { divisor: 10000, fields: ["shots.burst_energy_pershot", "shots.target_burst_energy_pershot", "shots.full_charge_burst_energy"] },
};
const references = {
  "monsters.SkillData[].SkillId": "monster-skills.id",
  "monsters.MonsterModelId": "monster-parts.MonsterModelId",
  "monsters.StatenhanceId": "monster-stats.GroupId",
  "favorite-probabilities.references[].NeedItemId": "items.id",
  "effects.functions[].Id": "FunctionTable.Id",
  "effects.id": "skills.id", "effects.functions[].ConnectedFunction[]": "effects.functions[].Id",
  "raw.shot_id": "shots.id", "raw.element_id[]": "elements.id", "elements.weak_element_id": "elements.id",
  "raw.skill1_id": "skills.id", "raw.skill2_id": "skills.id", "raw.ulti_skill_id": "skills.id",
  "raw.piece_id": "materials.id", "raw.squad": "squads.squad",
  "skills.references[].characterId": "raw.id", "skills.references[].favoriteId": "/api/favorites/:id",
  "shots.references[].characterId": "raw.id", "variants.characterId": "raw.id",
  "ids.variant_ids[]": "variants.id", "ids.scene_ids[]": "speakers.speaker",
  "ids.characterId": "raw.id", "squads.characterIds[]": "raw.id", "speakers.characterIds[]": "raw.id",
};
const sources = {
  effects: effectSource, growth: effectSource,
  provider: "BlablaLink", rights: "SHIFT UP / Level Infinite", locale: "ko",
  tables: {
    ...growthSources,
    effects: ["SkillInfoTable", "CharacterSkillTable", "StateEffectTable", "FunctionTable"],
    skills: ["roledata", "favorite"], shots: ["roledata"], raw: ["roledata"], materials: ["roledata"],
    squads: ["roledata"], elements: ["roledata"], towers: ["tower_list"],
    "level-costs": ["CharacterLevelTable"], "recycle-research": ["RecycleResearchStatTable"],
    expressions: ["character_face_list_ko"], variants: ["character_id_map"],
    ids: ["character_id_map", "scene_characeter_list_v2", "scenes"],
    speakers: ["scene_characeter_list_v2", "scenes"],
  },
};

const enumKeys = new Set(`slot attack_type counter_type prefer_target prefer_target_condition
  prefer_target_arena prefer_target_condition_arena skill_type skill_value_type duration_type
  weapon_type counter_enermy shot_timing fire_type input_type ShakeType original_rare class
  use_burst_skill change_burst_step skill1_table skill2_table eff_category_type category_type_1
  category_type_2 category_type_3 corporation squad item_type item_sub_type item_rare element
  tower_type type recycle_type recycle_sub_type`.split(/\s+/));

function describe(tables: Record<string, unknown[]>) {
  const types = new Map<string, Set<string>>();
  const enums = new Map<string, Set<string>>();
  function observe(path: string, value: unknown) {
    const set = types.get(path) ?? new Set<string>();
    set.add(Array.isArray(value) ? "array" : value === null ? "null" : typeof value);
    types.set(path, set);
    if (Array.isArray(value)) {
      for (const item of value) observe(path + "[]", item);
    } else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        if (child === undefined) continue;
        const field = path + "." + key;
        observe(field, child);
        if (enumKeys.has(key) && typeof child === "string") {
          const values = enums.get(field) ?? new Set<string>();
          values.add(child);
          enums.set(field, values);
        }
      }
    }
  }
  for (const [name, rows] of Object.entries(tables)) for (const row of rows) observe(name, row);
  const sorted = (data: Map<string, Set<string>>) =>
    Object.fromEntries([...data].map(([key, values]) => [key, [...values].sort()]));
  return { schema: sorted(types), enums: sorted(enums) };
}

type Manifest = {
  snapshot: string;
  syncedAt: string;
  files: Record<string, { sha256: string; count?: number }>;
  history: string[];
};

const save = (root: string, key: string, body: unknown) =>
  writeFile(join(root, key + ".json"), JSON.stringify(body));

async function verifiedFile(root: string, key: string, sha: string) {
  const body = await readFile(join(root, key + ".json"));
  if (createHash("sha256").update(body).digest("hex") !== sha)
    throw new Error("Catalog checksum mismatch: " + key);
  return body;
}

async function priorArchive(previous: string) {
  const root = join(previous, "catalog");
  const files = (await manifest(root))?.files;
  if (!files) throw new Error("Missing prior catalog for effects");
  async function read(key: string) {
    const file = files?.[key];
    if (!file) throw new Error("Missing previous file: " + key);
    return JSON.parse((await verifiedFile(root, key, file.sha256)).toString());
  }
  return read;
}

export async function restoreEffects(previous: string, skills: CatalogRow[]) {
  const read = await priorArchive(previous);
  const { effects } = await read("meta/sources");
  if (JSON.stringify(effects) !== JSON.stringify(effectSource))
    throw new Error("Prior effect source differs from pinned revision");
  const oldSkills: CatalogRow[] = await read("skills");
  const groups = new Map(oldSkills.map(row => [row.id, row.group_id]));
  const current = new Map(skills.map(row => [row.id, row]));
  const levels: CatalogRow[][] = [];
  for (let level = 1; level <= 10; level++) {
    const rows: CatalogRow[] = await read("effects-" + level);
    const kept: CatalogRow[] = [];
    for (const row of rows) {
      if (row.sourceVersion !== effectSource.version || row.level !== level || !groups.has(row.id))
        throw new Error("Inconsistent archived effect record");
      const skill = current.get(row.id);
      if (skill && groups.get(row.id) === skill.group_id)
        kept.push({ ...row, references: skill.references });
    }
    if (!kept.length) throw new Error("No reusable effects for level " + level);
    levels.push(kept);
  }
  return levels;
}

export async function buildCatalog(
  raw: string, out: string, characters: Pick<Nikke, "id" | "resourceId">[],
  speakers: Set<string>, syncedAt: string, load: () => ReturnType<typeof loadEffects>,
  loadGrowth: () => Promise<Growth>, previous?: string,
) {
  const favoriteIds = (JSON.parse(await readFile(join(out, "favorites.json"), "utf8")) as CatalogRow[]).map(f => f.id);
  const growth = await loadGrowth().catch(async error => {
    if (!previous) throw error;
    const read = await priorArchive(previous);
    if (JSON.stringify((await read("meta/sources")).growth) !== JSON.stringify(effectSource)) throw error;
    console.warn("::warning::Reusing pinned growth tables", error.message);
    if ((await read("meta/coverage")).monsterSelection !== "MonsterTable.Id") throw error;
    const restored = {} as Growth;
    const ids = new Set(favoriteIds);
    for (const key of Object.keys(growthSources) as (keyof Growth)[]) {
      const rows: CatalogRow[] = await read(key);
      restored[key] = key.startsWith("favorite-") ? rows.filter(row => ids.has(row.id)) : rows;
    }
    return restored;
  });
  const tables = {
    ...growth,
    ...await buildCombat(raw, out, characters),
    ...await buildTables(raw, characters, speakers),
  };
  const root = join(out, "catalog");
  await mkdir(join(root, "meta"), { recursive: true });
  const snapshot = new Date(syncedAt).toISOString().replace(/\D/g, "");
  const files: Manifest["files"] = {};
  async function emit(key: string, value: unknown) {
    const body = JSON.stringify(value);
    files[key] = {
      sha256: createHash("sha256").update(body).digest("hex"),
      count: Array.isArray(value) ? value.length : undefined,
    };
    await writeFile(join(root, key + ".json"), body);
  }
  for (const [key, rows] of Object.entries(tables)) {
    if (!rows.length) throw new Error("Empty catalog: " + key);
    await emit(key, rows);
  }
  const levels = await load().then(definitions => effectLevels(definitions, tables.skills), error => {
    if (!previous) throw error;
    console.warn("::warning::Effect tables unavailable. Checking the prior release.", error.message);
    return restoreEffects(previous, tables.skills);
  });
  for (const [i, rows] of levels.entries()) {
    if (!rows.length) throw new Error("Empty effect level " + (i + 1));
    await emit("effects-" + (i + 1), rows);
  }
  const combined = { ...tables, effects: levels.flat() };
  const dictionary = effectDictionary(levels);
  const reverse = reverseIndex(combined, references);
  await emit("reverse", reverse);
  const metadata = describe({ ...combined, reverse });
  await emit("meta/effect-enums", { FunctionType: dictionary });
  await emit("meta/coverage", {
    monsterSelection: "MonsterTable.Id",
    missingEffects: levels.map((rows, i) => ({
      level: i + 1, unavailableSkills: tables.skills.length - rows.length,
      missingFunctionIds: [...new Set(rows.flatMap(r => r.missing as number[]))],
    })),
    unidentifiedFunctionTypes: dictionary.filter(d => !d.label).map(d => d.code),
    missingFavorites: favoriteIds.filter(id => !growth["favorite-exp"].some(r => r.id === id)),
  });
  for (const [key, value] of Object.entries({ ...metadata, units, references, sources }))
    await emit("meta/" + key, value);
  await save(root, "meta/manifest", { snapshot, syncedAt, files, history: [] });
}

const manifest = (root: string): Promise<Manifest | null> =>
  readFile(join(root, "meta/manifest.json"), "utf8").then(body => JSON.parse(body)).catch(e => {
    if (e.code !== "ENOENT") throw e;
    return null;
  });

export async function saveCatalogHistory(previous: string, current: string) {
  const old = join(previous, "catalog");
  const root = join(current, "catalog");
  const next = await manifest(root);
  if (!next) return;
  const prior = await manifest(old);
  if (!prior) return;
  const changed = JSON.stringify(prior.files) !== JSON.stringify(next.files);
  const history = changed ? [prior.snapshot, ...prior.history] : prior.history;
  if (history.includes(next.snapshot) || new Set(history).size !== history.length)
    throw new Error("Duplicate catalog timestamp");

  const blobs = join(root, "snapshots/files");
  const written = new Set<string>();
  for (const id of history) {
    if (!/^\d{17}$/.test(id)) throw new Error("Invalid catalog timestamp");
    const source = id === prior.snapshot ? old : join(old, "snapshots", id);
    const version = id === prior.snapshot ? prior : await manifest(source);
    if (version?.snapshot !== id) throw new Error("Missing or mismatched catalog " + id);
    const dest = join(root, "snapshots", id);
    await mkdir(join(dest, "meta"), { recursive: true });
    await save(dest, "meta/manifest", version);
    for (const [key, { sha256 }] of Object.entries(version.files)) {
      if (!/^(?:meta\/)?[a-z0-9-]+$/.test(key) || !/^[a-f0-9]{64}$/.test(sha256))
        throw new Error("Invalid catalog file reference");
      if (written.has(sha256) || next.files[key]?.sha256 === sha256) continue;
      // The previous release may still have full directories from before deduplication.
      const body = prior.files[key]?.sha256 === sha256
        ? await verifiedFile(old, key, sha256)
        : await verifiedFile(old, "snapshots/files/" + sha256, sha256).catch(e => {
            if (e.code !== "ENOENT") throw e;
            return verifiedFile(source, key, sha256);
          });
      if (!written.size) await mkdir(blobs, { recursive: true });
      await writeFile(join(blobs, sha256 + ".json"), body);
      written.add(sha256);
    }
  }
  await save(root, "meta/manifest", changed ? { ...next, history } : prior);
}
