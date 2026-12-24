import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const ROOT = path.join(import.meta.dirname, "..");

test("fingerprint changes when a repo-kept input that build.ts puts in dist changes", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fingerprint-"));
  try {
    for (const d of ["content/favorite-stories", "content/library-stories", "manifests"])
      cpSync(path.join(ROOT, d), path.join(dir, d), { recursive: true });
    const preload = path.join(dir, "preload.mjs");
    writeFileSync(preload, 'globalThis.fetch = async () => new Response("[]");');
    const fingerprint = () => {
      const run = spawnSync(process.execPath,
        ["--import", import.meta.resolve("tsx"), "--import", pathToFileURL(preload).href, path.join(ROOT, "scripts/fingerprint.ts")],
        { cwd: dir, encoding: "utf8" });
      assert.equal(run.status, 0, run.stderr);
      return run.stdout.trim().split("\n").at(-1);
    };
    let last = fingerprint();
    assert.equal(fingerprint(), last);
    for (const file of ["manifests/burst-gif-manifest.json", "manifests/spine-gif-manifest.json", "content/favorite-stories/d_favorite_bay.json"]) {
      writeFileSync(path.join(dir, file), "{}");
      const next = fingerprint();
      assert.notEqual(next, last, file);
      last = next;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
