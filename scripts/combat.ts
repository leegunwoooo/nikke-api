import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Nikke } from "../src/types.js";

type Row = Record<string, unknown> & { id: number };
type Usage = { characterId?: number; favoriteId?: number; slot: string; skill_change_slot?: number };
type Used = Row & { references: Usage[] };

const shotKeys = `
  weapon_type attack_type counter_enermy prefer_target prefer_target_condition
  prefer_target_arena prefer_target_condition_arena shot_timing fire_type input_type
  is_targeting damage shot_count muzzle_count multi_target_count center_shot_count
  max_ammo maintain_fire_stance fire_timing reload_time reload_bullet reload_start_ammo
  rate_of_fire_reset_time rate_of_fire end_rate_of_fire rate_of_fire_change_pershot
  burst_energy_pershot target_burst_energy_pershot spot_first_delay spot_last_delay
  start_accuracy_circle_scale end_accuracy_circle_scale accuracy_change_pershot
  accuracy_change_speed auto_start_accuracy_circle_scale auto_end_accuracy_circle_scale
  auto_accuracy_change_pershot auto_accuracy_change_speed zoom_rate multi_aim_range
  spot_projectile_speed charge_time full_charge_damage full_charge_burst_energy
  spot_radius_object spot_radius spot_explosion_range core_damage_rate penetration
  box_width box_height use_function_id_list hurt_function_id_list camera_work
  shake_id ShakeType ShakeWeight`;

const skillKeys = `
  group_id skill_level next_level_id level_up_cost_id skill_cooltime skill_cooltime_list
  attack_type counter_type prefer_target prefer_target_condition prefer_target_arena
  prefer_target_condition_arena skill_type skill_value_data duration_type duration_value
  before_use_function_id_list before_hurt_function_id_list after_use_function_id_list
  after_hurt_function_id_list description_value_list shake_id`;

const roleKeys = `
  resource_id name_code original_rare grade_core_id grow_grade stat_enhance_id class
  element_id critical_ratio critical_damage shot_id bonusrange_min bonusrange_max
  use_burst_skill change_burst_step burst_apply_delay burst_duration ulti_skill_id
  skill1_id skill1_table skill2_id skill2_table eff_category_type eff_category_value
  category_type_1 category_type_2 category_type_3 corporation squad piece_id`;

function pick(row: Row, fields: string): Row {
  const result: Row = { id: row.id };
  for (const key of fields.trim().split(/\s+/)) {
    if (row[key] != null) result[key] = row[key];
  }
  return result;
}

function valid(row: unknown): row is Row {
  return !!row && typeof row === "object" && "id" in row &&
    typeof row.id === "number" && Number.isSafeInteger(row.id) && row.id > 0;
}

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(valid) : [];
}

async function read(file: string) {
  return JSON.parse(await readFile(file, "utf8"));
}

function add(index: Map<number, Used>, value: unknown, keys: string, ref: Usage) {
  if (!valid(value)) return;
  let row = index.get(value.id);
  if (!row) {
    row = { ...pick(value, keys), references: [] };
    index.set(value.id, row);
  }
  row.references.push(ref);
}

function sorted<T extends Row>(index: Map<number, T>) {
  return [...index.values()].sort((a, b) => a.id - b.id);
}

export async function buildCombat(raw: string, out: string, characters: Pick<Nikke, "id" | "resourceId">[]) {
  const skills = new Map<number, Used>();
  const shots = new Map<number, Used>();
  const elements = new Map<number, Row>();
  const materials = new Map<number, Row>();
  const squads = new Map<number, Row & { characterIds: number[] }>();
  const roles = new Map<number, Row>();

  for (const { id, resourceId } of characters) {
    const role = await read(join(raw, `roledata_${resourceId}_ko.json`));
    if (!valid(role)) throw new Error("invalid role " + resourceId);
    if (role.is_visible === false) continue;
    roles.set(id, { ...pick(role, roleKeys), id, source_id: role.id });
    add(shots, role.shot_detail, shotKeys, { characterId: id, slot: "shot" });
    for (const slot of ["skill1", "skill2", "ulti_skill"]) {
      add(skills, role[`${slot}_detail`], skillKeys, { characterId: id, slot });
      const costs = role[`${slot}_cost_detail`];
      if (!Array.isArray(costs)) continue;
      for (const cost of costs) {
        for (const m of rows(cost?.costs)) {
          materials.set(m.id, pick(m, "name_localkey resource_id item_rare item_type item_sub_type stack_max"));
        }
      }
    }
    for (const e of rows(role.element_details)) {
      elements.set(e.id, pick(e, "group_id element weak_element_id element_code_name_localekey"));
    }
    const piece = role.piece_detail;
    if (valid(piece)) materials.set(piece.id, pick(piece,
      "name_localkey item_type item_sub_type item_rare resource_id corporation class stack_max"));
    const s = role.squad_detail;
    if (valid(s)) {
      let squad = squads.get(s.id);
      if (!squad) {
        squad = { ...pick(s, "squad squad_name"), characterIds: [] };
        squads.set(s.id, squad);
      }
      squad.characterIds.push(id);
    }
  }

  for (const favorite of rows(await read(join(out, "favorites.json")))) {
    const characterId = valid(favorite.character) ? favorite.character.id : undefined;
    if (characterId !== undefined && !roles.has(characterId)) continue;
    const data = await read(join(raw, `favorite_${favorite.id}_ko.json`));
    const ref = { favoriteId: favorite.id, characterId };
    for (const entry of data.favoriteitem_skill_group_data ?? [])
      add(skills, entry.info, skillKeys, { ...ref, slot: "favorite", skill_change_slot: entry.skill_change_slot });
    for (const entry of rows(data.collection_skill_group_data))
      add(skills, entry, skillKeys, { ...ref, slot: "collection" });
  }

  return {
    skills: sorted(skills), shots: sorted(shots), elements: sorted(elements),
    raw: sorted(roles), materials: sorted(materials), squads: sorted(squads),
  };
}
