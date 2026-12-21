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

export async function loadEffects(cache: string): Promise<Tables> {
  await mkdir(cache, { recursive: true });
  async function table<T>(name: keyof typeof hashes) {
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
    for (const row of source.records) records.set(row.Id, row);
    if (source.source_version !== effectSource.version || records.size !== source.record_count)
      throw new Error("Invalid effect table: " + name);
    return records;
  }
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
