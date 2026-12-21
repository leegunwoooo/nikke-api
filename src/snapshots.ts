import type { Nikke, NikkeDetail } from "./types.js";

export function snapshotRow(n: Nikke, detail: NikkeDetail) {
  const { id, resourceId, name, rarity, element, burst, weapon } = n;
  const { cv, combat, skills, statsPerLevel } = detail;
  return {
    id, resourceId, name, rarity, element, class: n.class, burst, weapon, combat, statsPerLevel,
    // Voice keys are audio tracks, not translations to flatten with ?lang.
    voices: Object.entries(cv).map(([voiceLang, actor]) => ({ voiceLang, actor })),
    skills: skills.map(({ slot, id, values, cooltime }) => ({ slot, id, values, cooltime })),
  };
}

export type SnapshotRow = ReturnType<typeof snapshotRow>;
export type SnapshotMeta = { id: string; syncedAt: string; count: number; observedAt?: string[] };
export type SnapshotIndex = {
  snapshots: SnapshotMeta[];
  credits: Record<string, { snapshotId: string; syncedAt: string; voices: SnapshotRow["voices"] }[]>;
};

export function compareSnapshots(before: SnapshotRow[], after: SnapshotRow[]) {
  const a = new Map(before.map(row => [row.id, row]));
  const b = new Map(after.map(row => [row.id, row]));
  const changes = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const old = a.get(id), next = b.get(id);
    if (!old || !next) {
      changes.push({ id, kind: old ? "removed" : "added", before: old, after: next });
      continue;
    }
    const keys = (Object.keys(next) as (keyof SnapshotRow)[]).filter(k =>
      JSON.stringify(old[k]) !== JSON.stringify(next[k]));
    if (!keys.length) continue;
    const pick = (row: SnapshotRow) => Object.fromEntries(keys.map(k => [k, row[k]]));
    changes.push({ id, name: next.name, kind: "modified", before: pick(old), after: pick(next) });
  }
  return changes;
}

// Many characters share all 1,400 levels of base stats. Store each curve once per snapshot.
export function packSnapshot(rows: SnapshotRow[]) {
  const curves: SnapshotRow["statsPerLevel"][] = [];
  const indices = new Map<string, number>();
  const characters = rows.map(({ statsPerLevel, ...row }) => {
    const key = JSON.stringify(statsPerLevel);
    if (!indices.has(key)) indices.set(key, curves.push(statsPerLevel) - 1);
    return { ...row, curve: indices.get(key)! };
  });
  return { characters, curves };
}

export function unpackSnapshot({ characters, curves }: ReturnType<typeof packSnapshot>) {
  return characters.map(({ curve, ...row }) => ({ ...row, statsPerLevel: curves[curve] }));
}
