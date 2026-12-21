import { backfill } from "./backfill.js";
import { saveCatalogHistory } from "./catalog.js";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { packSnapshot, unpackSnapshot, snapshotRow, compareSnapshots, type SnapshotIndex, type SnapshotRow } from "../src/snapshots.js";
import type { Nikke } from "../src/types.js";

const read = async (file: string) => JSON.parse(await readFile(file, "utf8"));

// Carry history in data-latest. Never discard it on an unreadable prior release.
export async function saveSnapshots(previous: string, current: string) {
  const dir = join(current, "snapshots");
  const index: SnapshotIndex = { snapshots: [], credits: {} };
  await mkdir(dir, { recursive: true });
  const old = join(previous, "snapshots");
  const prior = await read(join(old, "index.json")).catch(e => {
    if (e.code !== "ENOENT") throw e;
    return null;
  });
  let last: SnapshotRow[] = [];
  if (prior) {
    Object.assign(index, prior);
    await cp(old, dir, { recursive: true });
    last = unpackSnapshot(await read(join(dir, index.snapshots[0].id + ".json")));
  }
  for (const root of prior ? [current] : [previous, current]) {
    const { characters, syncedAt }: { characters: Nikke[]; syncedAt: string } = await read(join(root, "characters.json"));
    const id = new Date(syncedAt).toISOString().replace(/\D/g, "");
    const rows = [];
    for (const n of characters) {
      const detail = await read(join(root, "details", n.id + ".json"));
      rows.push(snapshotRow(n, detail));
    }
    if (!rows.length) throw new Error("empty snapshot");
    if (!compareSnapshots(last, rows).length) continue;
    if (index.snapshots.some(s => s.id === id)) throw new Error("duplicate snapshot timestamp");
    await writeFile(join(dir, id + ".json"), JSON.stringify(packSnapshot(rows)));
    index.snapshots.unshift({ id, syncedAt, count: rows.length });
    for (const { id: nikke, voices } of rows) {
      const history = index.credits[nikke] ??= [];
      if (JSON.stringify(history[0]?.voices) !== JSON.stringify(voices))
        history.unshift({ snapshotId: id, syncedAt, voices });
    }
    last = rows;
  }
  await backfill(dir, index);
  await writeFile(join(dir, "index.json"), JSON.stringify(index));
  await saveCatalogHistory(previous, current);
  return index;
}
