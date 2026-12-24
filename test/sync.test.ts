import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { cdnUrl } from "../src/cdn.js";
import { LIBRARY_COMMIT } from "../scripts/library-stories.js";

const ROOT = path.join(import.meta.dirname, "..");

// sync.ts runs on import, so run it for real with a fake CDN and an already full corpus
function runSync(cubeProbe: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "sync-"));
  try {
    const raw = path.join(dir, "data/raw");
    mkdirSync(raw, { recursive: true });
    mkdirSync(path.join(dir, "data/library/scripts"), { recursive: true });
    writeFileSync(path.join(dir, "data/library/COMMIT"), LIBRARY_COMMIT);
    for (let i = 0; i < 800; i++) writeFileSync(path.join(raw, `roledata_${i}_en.json`), "{}");
    for (let i = 0; i < 3000; i++) writeFileSync(path.join(raw, `scene_${i}.json`), "{}");
    const preload = path.join(dir, "preload.mjs");
    writeFileSync(preload, `
const wait = globalThis.setTimeout;
globalThis.setTimeout = (fn, _ms, ...args) => wait(fn, 0, ...args);
globalThis.fetch = async (url, init) => {
  if (init?.method !== "HEAD") return new Response("[]");
  if (url === ${JSON.stringify(cdnUrl("equip/ko/cube_1000305.json"))}) { ${cubeProbe} }
  return new Response(null, { status: 404 });
};
`);
    return spawnSync(process.execPath,
      ["--import", import.meta.resolve("tsx"), "--import", pathToFileURL(preload).href, path.join(ROOT, "scripts/sync.ts")],
      { cwd: dir, encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("sync fails when a cube probe cannot tell whether the cube exists", () => {
  const clean = runSync("return new Response(null, { status: 404 });");
  assert.equal(clean.status, 0, clean.stderr);
  for (const probe of ["return new Response(null, { status: 503 });", "return new Response(null, { status: 403 });", 'throw new Error("reset");']) {
    const run = runSync(probe);
    assert.equal(run.status, 1, probe);
    assert.match(run.stderr, /cube 1000305/);
  }
});
