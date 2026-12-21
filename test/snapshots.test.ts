import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveSnapshots } from "../scripts/snapshots.js";
import { fsStorage } from "../src/storage.js";
import { createApp } from "../src/factory.js";

test("snapshot migration, CV changes, no-op updates and rollback", async t => {
  const dir = await mkdtemp(join(tmpdir(), "nikke-snapshot-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const roots: string[] = [];
  for (const [i, actor] of ["A", "B", "B", "A"].entries()) {
    const root = join(dir, String(i));
    roots.push(root);
    await mkdir(join(root, "details"), { recursive: true });
    const syncedAt = new Date(Date.UTC(2026, 0, i + 1)).toISOString();
    const characters = [{ id: 1, name: { ko: "라피" }, costumes: [], resourceId: 10 }];
    await writeFile(join(root, "characters.json"), JSON.stringify({ characters, syncedAt }));
    await writeFile(join(root, "details/1.json"), JSON.stringify({ skills: [], cv: { ko: actor }, statsPerLevel: { hp: [5] } }));
    if (i) await saveSnapshots(roots[i - 1], root);
  }
  const app = await createApp(fsStorage(roots[3]));
  const read = async (path: string) => (await app.request("/api/" + path)).json() as Promise<any>;
  const { snapshots } = await read("snapshots");
  assert.equal(snapshots.length, 3);
  const [a, b, c] = snapshots;
  assert.deepEqual((await read("snapshots/" + a.id)).characters[0].statsPerLevel.hp, [5]);
  assert.equal((await read("patches")).changes[0].before.voices[0].actor, "B");
  assert.equal((await read(`patches?from=${c.id}&to=${a.id}`)).count, 0);
  assert.equal((await read("nikkes/1/cv-history")).history[1].snapshotId, b.id);
  assert.equal((await app.request("/api/snapshots/unknown")).status, 404);
  assert.equal((await app.request("/api/patches?nikke=x")).status, 400);
});

test("a mismatched archive anchor aborts instead of fabricating history", async t => {
  const { backfill } = await import("../scripts/backfill.js");
  const dir = await mkdtemp(join(tmpdir(), "nikke-archive-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const id = "20261221002730256";
  const index = { snapshots: [{ id, syncedAt: "2026-12-21T00:27:30.256Z", count: 209 }], credits: {} };
  await writeFile(join(dir, id + ".json"), JSON.stringify({ characters: [], curves: [] }));
  await assert.rejects(backfill(dir, index), /checksum mismatch/);
  assert.equal(index.snapshots.length, 1);
});
