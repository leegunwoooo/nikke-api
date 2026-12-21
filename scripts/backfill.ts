import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { packSnapshot, unpackSnapshot, type SnapshotIndex } from "../src/snapshots.js";

// The two archived builds match subsets of this immutable release byte for byte.
// Pin both hashes so a later roster can never be mistaken for historical data.
const anchor = "20261221002730256";
const added = new Set([203401, 253001, 352201]);
const observations = [
  "2026-10-30T08:04:10.319Z", "2026-11-02T10:26:50.537Z", "2026-11-03T00:12:19.442Z",
  "2026-11-03T03:14:47.317Z", "2026-11-04T04:26:37.148Z", "2026-11-13T06:40:56.157Z",
];
const id = observations[0].replace(/\D/g, "");

function verified(rows: ReturnType<typeof unpackSnapshot>, expected: string) {
  const body = JSON.stringify(packSnapshot(rows));
  if (createHash("sha256").update(body).digest("hex") !== expected)
    throw new Error("Archived snapshot checksum mismatch");
  return body;
}

export async function backfill(dir: string, index: SnapshotIndex) {
  const first = index.snapshots.at(-1);
  if (first?.id !== anchor) return;
  const rows = unpackSnapshot(JSON.parse(await readFile(join(dir, anchor + ".json"), "utf8")));
  verified(rows, "1bc99084879575f57fc74b3c0b85f9338ff3c5629c56f9b56bd32d44e37790d6");
  const older = rows.filter(row => !added.has(row.id));
  const body = verified(older, "caf1b9a15de5dcfe473833a09a1d43e8f9c024039eab60d3a79e3d340e6ced6d");
  await writeFile(join(dir, id + ".json"), body);
  first.observedAt = ["2026-12-07T02:00:58.634Z", first.syncedAt];
  index.snapshots.push({ id, syncedAt: observations[0], count: older.length, observedAt: observations });
  for (const row of older) {
    const credit = index.credits[row.id]?.find(entry => entry.snapshotId === anchor);
    if (credit) Object.assign(credit, { snapshotId: id, syncedAt: observations[0] });
  }
}
