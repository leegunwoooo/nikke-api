import { importLibrary } from "./library-data.js";
import labels from "./monster-ko.json";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Community display names only. Keep the original English and variant code intact.
const names = new Map(Object.entries(labels).map(([key, value]) => [key.toLowerCase(), value]));
export function monsterNameKo(name: string): string | null {
  const code = name.match(/ (?:[A-Z]\.){4}$/)?.[0] ?? "";
  const base = name.slice(0, name.length - code.length).toLowerCase();
  const translated = names.get(base) ?? (base.startsWith("exceed ") && names.has(base.slice(7))
    ? "익시드 " + names.get(base.slice(7)) : null);
  return translated ? translated + code : null;
}

const terms = new Map(Object.entries({
  Metal: "금속", Unknown: "미상", Bio: "생체", Energy: "에너지", None: "없음",
  Boss: "보스", Centurion: "센추리온", Elite: "엘리트", Minion: "미니언", Thrash: "잡몹",
  Rapture: "랩처", "Dark Matter": "다크 매터", Huge: "초대형", Big: "대형", Medium: "중형", Small: "소형",
  Walk: "지상", Fly: "공중", Defender: "방어형", Supporter: "지원형", Attacker: "화력형",
  Master: "마스터", Servant: "서번트", Selfless: "셀프리스", Tyrant: "타일런트",
  Lord: "로드", Heretic: "헬레틱", Queen: "퀸",
  Fire: "작열", Electric: "전격", Water: "수냉", Wind: "풍압", Iron: "철갑",
}));
const ko = (value: string) => terms.get(value) ?? null;

function imageUrl(revision: string, key?: string | null) {
  return key && /^[a-z0-9_-]+$/i.test(key)
    ? "https://raw.githubusercontent.com/coolguydlm123/nikke-library/" + revision + "/img/icons-monster/" + key + ".webp"
    : null;
}

const repo = "https://github.com/coolguydlm123/nikke-library.git";
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", timeout: 180000 });

export function campaignRevision() {
  const sha = process.env.NIKKE_CAMPAIGN_REVISION || git("ls-remote", repo, "refs/heads/gh-pages").split(/\s/)[0];
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("Invalid Nikke Library revision");
  return sha;
}

// Only materialize the public data files. Never run code from the data repository.
export async function buildCampaign(raw: string, out: string) {
  const dir = await mkdtemp(join(tmpdir(), "nikke-campaign-"));
  try {
    const revision = campaignRevision();
    git("clone", "-q", "--depth=1", "--filter=blob:none", "--no-checkout", "-b", "gh-pages", repo, dir);
    if (git("-C", dir, "rev-parse", "HEAD").trim() !== revision)
      throw new Error("Nikke Library changed during refresh");
    git("-C", dir, "sparse-checkout", "set", "--no-cone", "/api/stage/*.json", "/api/monsters.json", "/api/stages.json",
      "/api/maps.json", "/api/map/*.json", "/api/raids.json", "/api/overload.json", "/api/progression/outpost.json");
    git("-C", dir, "checkout", "-q");
    const api = join(dir, "api");
    await importCampaign(api, raw, out, revision);
    await importLibrary(api, out, revision);
    await importTowers(api, out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

type Enemy = { art?: string; id: number; name: string; grade: string; element: string[]; stats?: Record<string, number> };
type Spawn = Enemy & { count: number; from: number; to: number };
type Item = { type: string; id: number; name: string; amount: number; chance: number };
type Stage = {
  id: number; mode: string; category: string; lv: number; cp: number; quickBattle: boolean;
  battle: { mode: string; battleTime: number; repeat: boolean; distance: Record<string, number>;
    targets: Enemy[]; enemies: Enemy[]; waves: Spawn[][]; spawnData: boolean };
  reward: null | { userExp: number; characterExp: number; items: Item[] };
};
type Model = { icon?: string | null; id: number; name: string; grade: string; generation: string; attribute: string;
  size: string; move: string; role: string };
type DisplaySource = Pick<Model, "id" | "name" | "icon">;

export function modelDisplay(model: DisplaySource, models: DisplaySource[], revision: string) {
  // Locale_Monster:1520030131_appearance_name is numeric. Nikke Library substitutes the prefab.
  const restore = model.id === 152013 && model.name === "bbg003_ce002";
  const name = restore ? "9810811510911663" : model.name;
  const own = imageUrl(revision, model.icon);
  const fallback = !own && model.id === 452092 && name === "Providence"
    ? imageUrl(revision, models.find(m => m.id === 452002 && m.name === name)?.icon)
    : null;
  return { name, nameKo: restore ? name : monsterNameKo(name),
    imageUrl: own ?? fallback, imageFallback: fallback !== null };
}

type Local = { id: number; chapter_id: number; chapter_mod: string; standard_battle_power: number; name_localkey: { name: string } };
// Offline importer only. Avoid a thread-pool round trip per tiny stage file.
const stageFile = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8"));
const json = async <T>(file: string): Promise<T> => JSON.parse(await readFile(file, "utf8"));

export async function importCampaign(api: string, raw: string, out: string, revision: string) {
  const root = join(out, "campaign");
  await mkdir(root, { recursive: true });
  const emit = (key: string, value: unknown) => writeFile(join(root, key + ".json"), JSON.stringify(value));
  const stages = await json<Local[]>(join(raw, "stage_list.json"));
  const catalog = await json<{ chapters: { modes: Record<string, { id: number }[]> }[] }>(join(api, "stages.json"));
  const available = new Set(catalog.chapters.flatMap(c => Object.values(c.modes).flat().map(r => r.id)));
  const monsters = await json<{ id: number; MonsterModelId: number }[]>(join(out, "catalog/monsters.json"));
  const models = await json<Model[]>(join(api, "monsters.json"));
  const byId = new Map(monsters.map(m => [m.id, m.MonsterModelId]));
  const modelRows = models.map(({ id, name, icon, grade, generation, attribute, size, move, role }) =>
    ({ id, ...modelDisplay({ id, name, icon }, models, revision), grade, generation, attribute, size, move, role,
      ko: { grade: ko(grade), generation: ko(generation), attribute: ko(attribute), size: ko(size), move: ko(move), role: ko(role) },
      monsterIds: monsters.filter(m => m.MonsterModelId === id).map(m => m.id) }));
  if (!modelRows.length || !byId.size) throw new Error("Empty monster data");
  await emit("models", modelRows);
  const reverse: Record<number, number[]> = Object.fromEntries(monsters.map(m => [m.id, []]));
  const shards = new Map<number, Record<number, unknown>>();
  const missing: number[] = [], powerMismatch: number[] = [];
  const unknown = new Set<number>();
  for (const local of stages) {
    const id = local.id;
    if (!Number.isSafeInteger(id)) throw new Error("Invalid stage ID");
    if (!available.has(id)) { missing.push(id); continue; }
    const row = stageFile<Stage>(join(api, "stage/id." + id + "__kind.campaign.json"));
    const b = row.battle;
    if (row.id !== id || row.mode !== local.chapter_mod || !b?.enemies.length || !b.waves.length || !b.battleTime)
      throw new Error("Invalid campaign stage " + id);
    if (row.cp !== local.standard_battle_power) powerMismatch.push(id);
    const key = Math.floor(id / 1000);
    if (!shards.has(key)) shards.set(key, {});
    shards.get(key)![id] = battleData(row, byId, revision, monsterId => {
      if (!byId.has(monsterId)) unknown.add(monsterId);
      (reverse[monsterId] ??= []).push(id);
    });
  }
  if (!shards.size) throw new Error("No matching campaign stages");
  for (const [key, rows] of shards) await emit("stage-" + key, rows);
  await emit("reverse", reverse);
  await emit("index", { revision, missing, powerMismatch, unknownMonsterIds: [...unknown], count: stages.length - missing.length });
}

function battleData(row: Stage, byId: Map<number, number>, revision: string, observe?: (id: number) => void) {
  const { id, battle: b } = row;
  const enemies = b.enemies.map(({ id: monsterId, name, art, grade, element, stats }) => {
    if (!Number.isSafeInteger(monsterId) || monsterId <= 0) throw new Error("Invalid enemy at " + id);
    observe?.(monsterId);
    return { id: monsterId, name, nameKo: monsterNameKo(name), imageUrl: imageUrl(revision, art),
      grade, element, stats, ko: { grade: ko(grade), element: element.map(ko) }, modelId: byId.get(monsterId) ?? null };
  });
  const waves = b.waves.map((wave, i) => ({ wave: i + 1, spawns: wave.map(({ id, count, from, to }) => {
    if (!enemies.some(e => e.id === id) || !Number.isInteger(count) || count < 1) throw new Error("Invalid spawn " + id);
    return { monsterId: id, count, from, to };
  }) }));
  const reward = row.reward;
  return {
    enemies, waves,
    battle: { category: row.category, level: row.lv, quickBattle: row.quickBattle, mode: b.mode,
      battleTime: b.battleTime, repeat: b.repeat, distance: b.distance, spawnData: b.spawnData,
      targetIds: b.targets.map(t => t.id) },
    rewards: reward && { userExp: reward.userExp, characterExp: reward.characterExp,
      items: reward.items.map(({ type, id, name, amount, chance }) => ({ type, id, name, amount, chance })) },
  };
}

export async function importTowers(api: string, out: string) {
  const root = join(out, "library");
  await mkdir(root, { recursive: true });
  const { revision } = await json<{ revision: string }>(join(root, "index.json"));
  const monsters = await json<{ id: number; MonsterModelId: number }[]>(join(out, "catalog/monsters.json"));
  const byId = new Map(monsters.map(m => [m.id, m.MonsterModelId]));
  const local = await json<{ stage_id: number; standard_battle_power: number }[]>(join(out, "catalog/towers.json"));
  const { towers } = await json<{ towers: { floors: { id: number }[] }[] }>(join(api, "stages.json"));
  const ids = new Set(towers.flatMap(t => t.floors.map(f => f.id)));
  const groups = new Map<number, typeof local>();
  for (const floor of local) {
    if (!Number.isSafeInteger(floor.stage_id)) throw new Error("Invalid tower ID");
    const group = Math.floor(floor.stage_id / 100);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(floor);
  }
  if (!groups.size || !local.some(f => ids.has(f.stage_id))) throw new Error("No matching tower floors");
  for (const [group, floors] of groups) {
    const rows: Record<number, unknown> = {};
    for (const { stage_id: id, standard_battle_power } of floors) {
      if (!ids.has(id)) { rows[id] = null; continue; }
      const row = stageFile<Stage & { kind: string }>(join(api, "stage/id." + id + "__kind.tower.json"));
      if (row.kind !== "tower" || row.id !== id || !row.battle?.enemies.length || !row.battle.waves.length)
        throw new Error("Invalid tower stage " + id);
      rows[id] = { ...battleData(row, byId, revision), powerMismatch: row.cp !== standard_battle_power };
    }
    await writeFile(join(root, "tower-" + group + ".json"), JSON.stringify(rows));
  }
}
