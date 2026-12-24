import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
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

test("full render and shard merge retain imported GIFs even after ArtHub adds a matching job", t => {
  const cwd = mkdtempSync(path.join(import.meta.dirname, "gif-render-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const dir of ["scripts", "src", "content/burst-cutscenes", "manifests"]) mkdirSync(path.join(cwd, dir), { recursive: true });
  for (const file of ["scripts/render-burst-gifs.ts", "src/burst-playback.ts"])
    copyFileSync(path.join(import.meta.dirname, "..", file), path.join(cwd, file));
  const registered = JSON.parse(readFileSync("content/burst-cutscenes/video-gifs.json", "utf8"));
  for (const key of keys) assert.ok(registered.includes(key));
  writeFileSync(path.join(cwd, "content/burst-cutscenes/video-gifs.json"), JSON.stringify(keys));
  writeFileSync(path.join(cwd, "content/burst-cutscenes/catalog.json"), JSON.stringify({
    entries: [{ resourceId: 530, skinIndex: 0 }],
  }));
  const manifest = path.join(cwd, "manifests/burst-gif-manifest.json");
  const run = (...args: string[]) => execFileSync(process.execPath,
    ["--import", "tsx", "scripts/render-burst-gifs.ts", "--out", "out", ...args], { cwd });
  const check = (file = manifest) => {
    const m = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(m["999_0"], undefined);
    for (const key of keys) assert.deepEqual(m[key], gifs[key]);
  };
  writeFileSync(manifest, JSON.stringify({ ...gifs, "999_0": { bytes: 1 } }));
  assert.match(run().toString(), /0 ok \/ 0 failed/);
  check();
  run("--shard", "0/2");
  run("--shard", "1/2");
  check(manifest + ".part0");
  check(manifest + ".part1");
  writeFileSync(manifest + ".part1", JSON.stringify({ "530_0": { bytes: 1 }, "999_0": { bytes: 1 } }));
  run("--merge", "2");
  check();
});

test("local video import is repeatable, rolls back failed publication and survives resync", t => {
  let ffmpeg = "ffmpeg";
  if (spawnSync(ffmpeg, ["-version"]).status !== 0) {
    const bundled = spawnSync("python", ["-c", "import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())"], { encoding: "utf8" });
    if (bundled.status !== 0) return t.skip("requires ffmpeg");
    ffmpeg = bundled.stdout.trim();
  }
  const cwd = mkdtempSync(path.join(import.meta.dirname, "video-import-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const dir of ["content/burst-cutscenes", "manifests", "media/burst-gif"])
    mkdirSync(path.join(cwd, dir), { recursive: true });
  const files = ["media/burst-gif/999_0.gif", "media/README.md", "content/burst-cutscenes/video-gifs.json", "manifests/burst-gif-manifest.json"];
  const read = (i: number) => readFileSync(path.join(cwd, files[i]));
  writeFileSync(path.join(cwd, files[1]), "### 공식 시연 영상에서 추출한 버스트 GIF\r\n| 파일 | 공식 시연 영상 | 게시 공식 채널 |\r\n|---|---|---|\r\n\r\n©Proxima Beta Pte. Limited ©SHIFT UP CORP.");
  writeFileSync(path.join(cwd, files[2]), "[]");
  writeFileSync(path.join(cwd, files[3]), '{"version":{"bytes":0,"ref":"old"}}');
  execFileSync(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=160x90:r=20:d=1", "-an", "silent.mp4"], { cwd });
  const run = (end: string, fail = false) => {
    const fault = "import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';" +
      "const rename=fs.renameSync;fs.renameSync=(a,b)=>{if(b.endsWith('manifest.json')) throw Error('injected');rename(a,b)};syncBuiltinESMExports()";
    return execFileSync(process.execPath, ["--import", "tsx", ...(fail ? ["--import", "data:text/javascript," + encodeURIComponent(fault)] : []),
      path.resolve("scripts/import-burst-video.ts"), "--media", "media", "--key", "999_0", "--ffmpeg", ffmpeg,
      "--input", "silent.mp4", "--start", "0.2", "--end", end, "--channel", "Official", "--title", fail ? "Changed" : "Test",
      "--url", "https://example.org/clip"], { cwd, stdio: "pipe" }).toString();
  };
  assert.match(run("0.7"), /10 frames/);
  const snapshot = files.map((_, i) => read(i));
  assert.deepEqual(JSON.parse(read(2).toString()), ["999_0"]);
  assert.deepEqual(JSON.parse(read(3).toString()), { version: { bytes: 0, ref: "old" }, "999_0": { bytes: read(0).length } });
  assert.match(read(1).toString(), /999_0.gif .*https:\/\/example.org\/clip.*Official/);
  run("0.7");
  assert.deepEqual(files.map((_, i) => read(i)), snapshot);
  assert.throws(() => run("0.9", true), /injected/);
  assert.deepEqual(files.map((_, i) => read(i)), snapshot);
  assert.throws(() => run("5"), /Incomplete GIF/);
  assert.deepEqual(files.map((_, i) => read(i)), snapshot);
  execFileSync(process.execPath, ["--import", "tsx", path.resolve("scripts/render-burst-gifs.ts"), "--out", "media/burst-gif", "--resync"], { cwd });
  assert.equal(JSON.parse(read(3).toString())["999_0"].bytes, read(0).length);
});
