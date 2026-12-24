import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

test("reviewed video presets retain source dimensions, transition cuts and crop bounds", () => {
  const presets = JSON.parse(readFileSync("content/burst-cutscenes/video-presets.json", "utf8"));
  assert.deepEqual(keys.map(key => presets[key]), [
    { width: 608, height: 1080, start: 41.35, end: 46.55, crop: [584, 632, 24, 114] },
    { width: 1920, height: 1080, start: 42.7, end: 47.85, crop: [1160, 994, 380, 0] },
    { width: 1920, height: 1080, start: 38.6, end: 42.55, crop: [1160, 994, 380, 0] },
    { width: 1920, height: 1080, start: 23.8, end: 28.7, crop: [1160, 976, 380, 0] },
  ]);
});

test("local video import is repeatable, rolls back failed publication and survives resync", t => {
  if (spawnSync("ffprobe", ["-version"]).status !== 0) return t.skip("requires ffprobe");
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
  const preset = (crop: unknown, end = 0.7, width = 160, height = 90) =>
    writeFileSync(path.join(cwd, "content/burst-cutscenes/video-presets.json"),
      JSON.stringify({ "999_0": { width, height, start: 0.2, end, crop } }));
  const run = (args: string[], fail = false, existing = false) => {
    const fault = "import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';" +
      "const rename=fs.renameSync;fs.renameSync=(a,b)=>{if(b.endsWith('manifest.json')) throw Error('injected');rename(a,b)};syncBuiltinESMExports()";
    return execFileSync(process.execPath, ["--import", "tsx", ...(fail ? ["--import", "data:text/javascript," + encodeURIComponent(fault)] : []),
      path.resolve("scripts/import-burst-video.ts"), "--media", "media", "--key", "999_0", "--ffmpeg", ffmpeg,
      "--input", "silent.mp4", ...args, ...(existing ? [] : ["--channel", "Official", "--title", fail ? "Changed" : "Test",
      "--url", "https://example.org/clip"])], { cwd, stdio: "pipe" }).toString();
  };
  const preview = ["--preview", "review.gif"];
  preset(undefined);
  assert.throws(() => run(preview), /Expected preset crop/);
  preset("full", 0.7, 161);
  assert.throws(() => run(preview), /Source resolution mismatch/);
  preset([80, 80, 10, 0], 0.7, 160, 91);
  assert.throws(() => run(preview), /Source resolution mismatch/);
  preset("full");
  const nested = path.join(cwd, "media/burst-gif/nested");
  mkdirSync(nested);
  symlinkSync(nested, path.join(cwd, "alias"), "junction");
  for (const target of ["media/burst-gif/other.gif", "media/../media/burst-gif/nested/new.gif",
    path.join(nested, "absolute.gif"), "alias/new.gif"]) {
    assert.throws(() => run(["--preview", target]), /outside burst-gif/);
    assert.equal(existsSync(path.resolve(cwd, target)), false);
  }
  writeFileSync(path.join(cwd, "old.gif"), "keep");
  assert.throws(() => run(["--preview", "old.gif"]), /already exists/);
  assert.equal(readFileSync(path.join(cwd, "old.gif"), "utf8"), "keep");
  assert.throws(() => run([]), /reviewed-all-frames/);
  const confirm = "--confirm-no-logo-name-card-or-notice";
  assert.throws(() => run([confirm]), /reviewed-all-frames/);
  const full = run(["--preview", "full.gif"]).trim().split(" ").at(-1)!;
  assert.throws(() => run(["--reviewed-all-frames", full]), /confirm-no-logo-name-card-or-notice/);
  preset([80, 80, 10, 0]);
  const digest = run(preview).trim().split(" ").at(-1)!;
  assert.notEqual(full, digest);
  assert.throws(() => run(["--reviewed-all-frames", digest]), /confirm-no-logo-name-card-or-notice/);
  assert.throws(() => run(["--reviewed-all-frames", full, confirm]), /differs from reviewed/);
  assert.deepEqual(JSON.parse(read(2).toString()), []);
  const reviewed = ["--reviewed-all-frames", digest, confirm];
  assert.match(run(reviewed), /10 frames/);
  assert.deepEqual(read(0), readFileSync(path.join(cwd, "review.gif")));
  const snapshot = files.map((_, i) => read(i));
  assert.deepEqual(JSON.parse(read(2).toString()), ["999_0"]);
  assert.deepEqual(JSON.parse(read(3).toString()), { version: { bytes: 0, ref: "old" }, "999_0": { bytes: read(0).length } });
  assert.match(read(1).toString(), /999_0.gif .*https:\/\/example.org\/clip.*Official/);
  run(reviewed, false, true);
  assert.deepEqual(files.map((_, i) => read(i)), snapshot);
  assert.throws(() => run(reviewed, true), /injected/);
  assert.deepEqual(files.map((_, i) => read(i)), snapshot);
  preset("full", 5);
  assert.throws(() => run(reviewed), /Incomplete GIF/);
  assert.deepEqual(files.map((_, i) => read(i)), snapshot);
  execFileSync(process.execPath, ["--import", "tsx", path.resolve("scripts/render-burst-gifs.ts"), "--out", "media/burst-gif", "--resync"], { cwd });
  assert.equal(JSON.parse(read(3).toString())["999_0"].bytes, read(0).length);
});

test("costume list and detail carry the same GIF link and viewer as the burst route", async () => {
  const base = fsStorage(path.join(import.meta.dirname, "fixtures/dist"));
  const app = await createApp({
    ...base,
    readText: async file => file === "burst-gif-manifest.json"
      ? JSON.stringify({ "10_1": { bytes: 123 }, version: { ref: "abc" } }) : base.readText(file),
  }, { publicOrigin: "https://api.example" });
  const json = async (url: string): Promise<any> => (await app.request(url)).json();
  const expected = (await json("/api/nikkes/1/burst")).costumes.find((co: any) => co.id === 10012);
  assert.equal(expected.burstCutscene.gif.bytes, 123);
  assert.equal(expected.burstViewerUrl, "https://api.example/burst-viewer?id=10_1");
  const { costumes } = await json("/api/costumes");
  const name = encodeURIComponent("테스트 코스튬");
  for (const row of [costumes.find((co: any) => co.id === 10012), await json("/api/costumes/10012"), await json("/api/costumes/" + name)]) {
    assert.deepEqual(row.burstCutscene.gif, expected.burstCutscene.gif);
    assert.equal(row.burstCutscene.viewerUrl, expected.burstViewerUrl);
    assert.equal(row.burstViewerUrl, expected.burstViewerUrl);
  }
  assert.equal(costumes.find((co: any) => co.id === 30018).burstViewerUrl, undefined);
  assert.deepEqual(await json("/api/costumes/10012?fields=burstCutscene.gif.bytes"), { burstCutscene: { gif: { bytes: 123 } } });
});
