import { readFile } from "node:fs/promises";
import { join } from "node:path";

type Character = { id: number; name: Record<string, string> };
type Snapshot = { syncedAt: string; characters: Character[] };
type Scene = { groupId: string; name?: string };
type Line = { speakerName?: string; speaker?: string; text?: string | null };
type Change =
  | ({ kind: "character" } & Character)
  | ({ kind: "scene" | "updated"; addedLines: number } & Scene);

const readJson = async <T>(root: string, file: string): Promise<T> =>
  JSON.parse(await readFile(join(root, file), "utf8"));

export function addedLines(prev: Line[], curr: Line[]) {
  const key = (l: Line) => JSON.stringify([l.speakerName ?? l.speaker, l.text]);
  const counts = new Map<string, number>();
  for (const l of prev) {
    if (l.text) counts.set(key(l), (counts.get(key(l)) ?? 0) + 1);
  }
  let added = 0;
  for (const l of curr) {
    if (!l.text) continue;
    const k = key(l);
    const n = counts.get(k) ?? 0;
    if (n > 0) counts.set(k, n - 1);
    else added++;
  }
  return added;
}

export async function dataChanges(previous: string, current: string) {
  const before = await readJson<Snapshot>(previous, "characters.json");
  const after = await readJson<Snapshot>(current, "characters.json");
  const ids = new Set(before.characters.map(c => c.id));
  const changes: Change[] = [];
  for (const { id, name } of after.characters) {
    if (!ids.has(id)) changes.push({ kind: "character", id, name });
  }
  const groups = new Set((await readJson<Scene[]>(previous, "scenes.json")).map(s => s.groupId));
  for (const { groupId, name } of await readJson<Scene[]>(current, "scenes.json")) {
    if (!/^[\w-]+$/.test(groupId)) throw new Error("invalid scene id");
    const file = `scenes/${groupId}.json`;
    const exists = groups.has(groupId);
    const prev = exists ? (await readJson<{ lines: Line[] }>(previous, file)).lines : [];
    const curr = (await readJson<{ lines: Line[] }>(current, file)).lines;
    const added = addedLines(prev, curr);
    if (!exists || added) changes.push({ kind: exists ? "updated" : "scene", groupId, name, addedLines: added });
  }
  return { from: before.syncedAt, to: after.syncedAt, changes };
}
