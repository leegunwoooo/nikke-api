import { effectLevels, effectSource, type loadEffects } from "./effects.js";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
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
  effects: effectSource,
  provider: "BlablaLink", rights: "SHIFT UP / Level Infinite", locale: "ko",
  tables: {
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

export async function buildCatalog(
  raw: string, out: string, characters: Pick<Nikke, "id" | "resourceId">[],
  speakers: Set<string>, syncedAt: string, definitions: Awaited<ReturnType<typeof loadEffects>>,
) {
  const tables = {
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
  const levels = effectLevels(definitions, tables.skills);
  for (const [i, rows] of levels.entries()) {
    if (!rows.length) throw new Error("Empty effect level " + (i + 1));
    await emit("effects-" + (i + 1), rows);
  }
  const metadata = describe({ ...tables, effects: levels.flat() });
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
  const history = join(root, "snapshots");
  if (prior.history.length) await cp(join(old, "snapshots"), history, { recursive: true });
  if (JSON.stringify(prior.files) === JSON.stringify(next.files)) {
    await save(root, "meta/manifest", prior);
    return;
  }
  if (!/^\d{17}$/.test(prior.snapshot) || prior.snapshot === next.snapshot || prior.history.includes(next.snapshot))
    throw new Error("Invalid catalog timestamp");
  const dest = join(history, prior.snapshot);
  await mkdir(dest, { recursive: true });
  // Exclude older snapshots so each archive holds only one version.
  await cp(old, dest, { recursive: true, filter: file => file !== join(old, "snapshots") });
  await save(root, "meta/manifest", { ...next, history: [prior.snapshot, ...prior.history] });
}
