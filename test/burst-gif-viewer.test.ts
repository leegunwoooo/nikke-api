import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { createApp } from "../src/factory.js";
import { fsStorage } from "../src/storage.js";

const keys = ["530_0", "522_0", "34_0", "280_2"];
const gifs = Object.fromEntries(keys.map(key => [key, { bytes: 123 }]));

test("GIF-only viewer links survive null Spine and take precedence over a costume's base viewer", async () => {
  const base = fsStorage(path.join(import.meta.dirname, "fixtures/dist"));
  const data = JSON.parse(await base.readText("characters.json"));
  data.characters = keys.map(key => {
    const resourceId = Number(key.split("_")[0]);
    return { ...data.characters[0], id: resourceId, resourceId, costumes: resourceId === 280 ? data.characters[0].costumes : [] };
  });
  const app = await createApp({
    ...base,
    readText: async file => file === "characters.json" ? JSON.stringify(data)
      : file === "burst-gif-manifest.json" ? JSON.stringify({ ...gifs, version: { ref: "abc" } }) : base.readText(file),
  }, { publicOrigin: "https://api.example" });
  for (const key of keys) {
    const [rid, skin] = key.split("_").map(Number);
    const url = "/burst-viewer?id=" + key;
    for (const suffix of ["/burst", "/spine", "?fields=burstCutscene,burstViewerUrl,costumes"]) {
      const row: any = await (await app.request("/api/nikkes/" + rid + suffix)).json();
      const appearance = skin ? row.costumes.find((co: any) => co.skinIndex === skin) : row;
      assert.equal(appearance.burstViewerUrl, "https://api.example" + url);
      if (skin) {
        assert.equal(appearance.burstCutscene.id, "c280_00_skillcut");
        assert.equal(appearance.burstCutscene.viewerUrl, appearance.burstViewerUrl);
        assert.notEqual(row.burstCutscene.viewerUrl, appearance.burstViewerUrl);
      } else assert.equal(row.burstCutscene, null);
    }
    const response = await app.request(url);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(html.includes("@abc/burst-gif/" + key + ".gif"));
    assert.doesNotMatch(html, /burst-player|burst-assets/);
  }
  assert.equal((await app.request("/burst-viewer?id=280_1")).status, 404);
});

test("full render and shard merge retain imported GIFs with no Spine jobs", t => {
  const cwd = mkdtempSync(path.join(import.meta.dirname, "gif-render-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const dir of ["scripts", "src", "content/burst-cutscenes", "manifests"]) mkdirSync(path.join(cwd, dir), { recursive: true });
  for (const file of ["scripts/render-burst-gifs.ts", "src/burst-playback.ts"])
    copyFileSync(path.join(import.meta.dirname, "..", file), path.join(cwd, file));
  writeFileSync(path.join(cwd, "content/burst-cutscenes/catalog.json"), '{"entries":[]}');
  const manifest = path.join(cwd, "manifests/burst-gif-manifest.json");
  const run = (...args: string[]) => execFileSync(process.execPath,
    ["--import", "tsx", "scripts/render-burst-gifs.ts", "--out", "out", ...args], { cwd });
  const check = () => {
    const m = JSON.parse(readFileSync(manifest, "utf8"));
    for (const key of keys) assert.deepEqual(m[key], gifs[key]);
  };
  writeFileSync(manifest, JSON.stringify(gifs));
  run();
  check();
  run("--shard", "0/2");
  run("--shard", "1/2");
  run("--merge", "2");
  check();
});
