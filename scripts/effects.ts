import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CatalogRow } from "../src/catalog.js";

export const effectSource = {
  repository: "SkyXMoon/NikkeAssets",
  revision: "51c01a56d9c3a2962e77f1adf3e582256492c8cf",
  region: "global",
  version: "qa-261029-10b/579369",
};
const hashes = {
  ArenaReward: "1e7e792028568226f9e42c0a68c0f7d10c133aa06e24537dc9f465ba212c3c48",
  Arena: "40d2df58f4a4f7b9617a42adad1fdbebaad9cc30a2a4b530b8ed3b655253241e",
  BoostBuff: "2db538fb32c173c556e933021e6ddca2f7c0e3023c814284e181c5033037ebd8",
  InfraCoreGrade: "c998ed22ccdc6d4914f408ab77859ba3e87739bb3039e1cd71625f261f0e2052",
  ItemConsume: "15a16f385b0074e538c399ed48b876d787a433b6f7e218493f4ee9ee007c2280",
  CoverStatEnhance: "11d19ada8395c3b0739146bfe32b81a0e0208cbbea171809f9a126add7ae821b",
  FavoriteItemExp: "3fde0dd64de66940711c0e6f3aba74f1a54becd9c4b214c899cdaafd3789ef1b",
  FavoriteItemProbability: "29c176e380de67c6b3c48f6bb5dd3a9b92ac144281523140206d457fdd1e0560",
  FavoriteItem: "38b4f50eecfede676823779a5fec67aea9d2e54f640d41206acc3d09fee88614",
  ItemEquipExp: "b17e08d21ce7fb57c9c62f598b6afae3955eaa68a41d4195cf8146017eba3198",
  MonsterCallingList: "8472d772153f3f706978d8d89ef432268f9f84f96468b5e28a7681aa0425fd60",
  MonsterParts: "dda4b57cf4ed912ed20b68a8d04b25df6b5d8ceff8d629c5d07d9369d3ae9b4a",
  MonsterSkill: "dd2387789bdee987fd30ca3a2436219c20c5c30a51b1fef4ea356ef4ad7edeef",
  MonsterStatEnhance: "4c47a63600dc713cb214cbd4fb1c6ff49baba16b1fad9b1b3dbda1eb539b4bb4",
  Monster: "45bfd1f168639e7fc55ec33d67316129d73bdc2fc7457bab666b44cb5b167801",
  SkillInfo: "c03f9548b9cc9177403d29b0a64a1365cb0eacba088ae98b77b168e999ed0a53",
  StateEffect: "f54c216a12bc0384892005cd1a554e806f32aa4bf3d52cda97e8d8176ad24003",
  CharacterSkill: "262f5050ffd4a4cd4f6b10696b48942bf9a6e64778feeb703814208ec5e5ec64",
  Function: "4bd80191a1410f20c4f9ed9a64b4cd23874a717f531be896e189a38e48f07377",
};

type Info = { Id: number; GroupId: number; SkillLevel: number; NextLevelId: number };
type State = { Functions: { Function: number }[]; UseFunctionIdList: number[]; HurtFunctionIdList: number[] };
type Active = {
  BeforeUseFunctionIdList: number[]; BeforeHurtFunctionIdList: number[];
  AfterUseFunctionIdList: number[]; AfterHurtFunctionIdList: number[];
};
type Effect = Record<string, unknown> & { Id: number; ConnectedFunction: number[] };
type Tables = {
  info: Map<number, Info>; state: Map<number, State>;
  active: Map<number, Active>; effects: Map<number, Effect>;
};

export async function archiveTable<T>(cache: string, name: keyof typeof hashes) {
  await mkdir(cache, { recursive: true });
  const file = join(cache, name + ".json");
  const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");
  let data = await readFile(file).catch(e => {
    if (e.code !== "ENOENT") throw e;
    return null;
  });
  if (!data || digest(data) !== hashes[name]) {
    const { repository, revision, region } = effectSource;
    const url = `https://raw.githubusercontent.com/${repository}/${revision}/${region}/staticdata/json/${name}Table.json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
    if (!res.ok) throw new Error(name + " HTTP " + res.status);
    data = Buffer.from(await res.arrayBuffer());
    if (digest(data) !== hashes[name]) throw new Error("Checksum mismatch: " + name);
    await writeFile(file, data);
  }
  const source = JSON.parse(data.toString());
  const records = new Map<number, T>();
  // ArenaReward has no Id. Its unique key is the start of the rank range.
  for (const row of source.records) {
    const key = name === "ArenaReward" ? row.MinRank : row.Id;
    if (!Number.isSafeInteger(key)) throw new Error("Invalid archive key: " + name);
    records.set(key, row);
  }
  if (source.source_version !== effectSource.version || records.size !== source.record_count)
    throw new Error("Invalid archive table: " + name);
  return records;
}

export async function loadEffects(cache: string): Promise<Tables> {
  const table = <T>(name: keyof typeof hashes) => archiveTable<T>(cache, name);
  return {
    info: await table<Info>("SkillInfo"), state: await table<State>("StateEffect"),
    active: await table<Active>("CharacterSkill"), effects: await table<Effect>("Function"),
  };
}

const fields = `Id GroupId Level DescriptionLocalkey Buff BuffRemove FunctionType FunctionStandard FunctionValueType
 FunctionValue FullCount IsCancel DelayType DelayValue DurationType DurationValue LimitValue
 FunctionTarget TimingTriggerType TimingTriggerStandard TimingTriggerValue StatusTriggerType
 StatusTriggerStandard StatusTriggerValue StatusTrigger2Type StatusTrigger2Standard
 StatusTrigger2Value KeepingType ConnectedFunction`.split(/\s+/);

function resolve(tables: Tables, id: number) {
  const state = tables.state.get(id);
  const active = tables.active.get(id);
  const triggers: Record<string, number[]> = {};
  if (state) {
    triggers.Functions = state.Functions.map(f => f.Function);
    triggers.UseFunctionIdList = state.UseFunctionIdList;
    triggers.HurtFunctionIdList = state.HurtFunctionIdList;
  } else if (active) {
    for (const key of ["BeforeUseFunctionIdList", "BeforeHurtFunctionIdList", "AfterUseFunctionIdList", "AfterHurtFunctionIdList"] as const)
      triggers[key] = active[key];
  } else return null;

  const pending = new Set<number>();
  for (const [key, ids] of Object.entries(triggers)) {
    triggers[key] = ids.filter(n => n > 0);
    for (const n of triggers[key]) pending.add(n);
  }
  const functions = [];
  const missing = [];
  // A Set visits newly added links once, including in cycles.
  for (const n of pending) {
    const row = tables.effects.get(n);
    if (!row) {
      missing.push(n);
      continue;
    }
    functions.push(Object.fromEntries(fields.map(key => [key, row[key]])));
    for (const child of row.ConnectedFunction) if (child > 0) pending.add(child);
  }
  return { table: state ? "StateEffect" : "CharacterSkill", triggers, functions, missing };
}

export function effectLevels(tables: Tables, skills: CatalogRow[]) {
  const levels: CatalogRow[][] = Array.from({ length: 10 }, () => []);
  for (const skill of skills) {
    let id = Number(skill.id);
    for (const [i, rows] of levels.entries()) {
      const info = tables.info.get(id);
      if (!info || info.GroupId !== skill.group_id || info.SkillLevel !== i + 1) break;
      const effects = resolve(tables, id);
      if (effects) rows.push({
        id: skill.id, level: i + 1, levelSkillId: id, references: skill.references,
        sourceVersion: effectSource.version, ...effects,
      });
      id = info.NextLevelId;
      if (!id) break;
    }
  }
  return levels;
}
