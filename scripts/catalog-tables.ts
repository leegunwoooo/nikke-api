import { readFile } from "node:fs/promises";
import { join } from "node:path";

type Variant = {
  id: number;
  resource_id: number;
  name_code: number;
  grade_core_id: number;
  grade: number;
  core: number;
};

export async function buildTables(
  raw: string,
  characters: { id: number; resourceId: number }[],
  speakers: Set<string>,
) {
  async function rows<T = Record<string, unknown>>(filename: string): Promise<T[]> {
    const data = JSON.parse(await readFile(join(raw, filename + ".json"), "utf8"));
    const records = data.records ?? data;
    if (!Array.isArray(records) || !records.length) throw new Error("Empty table: " + filename);
    return records;
  }
  const [towers, levels, research, expressions, mapping, scenes] = await Promise.all([
    rows("tower_list"),
    rows("CharacterLevelTable"),
    rows("RecycleResearchStatTable"),
    rows("character_face_list_ko"),
    rows<Variant>("character_id_map"),
    rows<{ id: string; resource_id: number }>("scene_characeter_list_v2"),
  ]);
  const published = scenes.filter(s => speakers.has(s.id));
  const variants: (Variant & { characterId: number })[] = [];
  const ids = characters.map(({ id, resourceId }) => {
    const candidates = mapping.filter(v => v.resource_id === resourceId);
    const codes = new Set(candidates.map(v => v.name_code));
    const nameCode = candidates.find(v => v.id === id)?.name_code
      ?? (codes.size === 1 ? candidates[0]?.name_code : undefined);
    const matches = candidates.filter(v => nameCode != null && v.name_code === nameCode);
    for (const v of matches) variants.push({ ...v, characterId: id });
    return {
      characterId: id, resource_id: resourceId, name_code: nameCode ?? null,
      variant_ids: matches.map(v => v.id),
      scene_ids: published.filter(s => s.resource_id === resourceId).map(s => s.id),
    };
  });
  return {
    towers, "level-costs": levels, "recycle-research": research, expressions, variants, ids,
    speakers: published.map(s => ({
      speaker: s.id, resource_id: s.resource_id,
      characterIds: ids.filter(i => i.resource_id === s.resource_id).map(i => i.characterId),
    })),
  };
}
