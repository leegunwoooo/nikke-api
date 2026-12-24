import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const ROOT = path.join(import.meta.dirname, "..");

test("a name the locale's character list lacks comes from that locale's roledata", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "build-"));
  try {
    const raw = path.join(dir, "data/raw");
    mkdirSync(raw, { recursive: true });
    const put = (file: string, body: unknown) => writeFileSync(path.join(raw, file), JSON.stringify(body));
    const nikke = (resource_id: number, name: string) =>
      ({ id: resource_id * 100 + 1, resource_id, original_rare: "SSR", class: "Attacker", use_burst_skill: "Step1", name_localkey: { name } });
    writeFileSync(path.join(dir, "package.json"), '{"version":"0.0.0"}');
    put("nikke_list_ko_v2.json", [nikke(10, "라피"), nikke(13, "마리안")]);
    put("nikke_list_zh-TW_v2.json", [nikke(10, "拉毗")]);
    put("roledata_10_zh-TW.json", { name_localkey: "다른 이름" });
    put("roledata_13_zh-TW.json", { name_localkey: "瑪麗安" });
    // characters.json is written first; this tiny corpus fails the build only after that
    spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), path.join(ROOT, "scripts/build.ts")], { cwd: dir });
    const { characters } = JSON.parse(readFileSync(path.join(dir, "data/dist/characters.json"), "utf8"));
    assert.deepEqual(characters.map((c: { name: unknown }) => c.name), [
      { ko: "라피", "zh-TW": "拉毗" },
      { ko: "마리안", "zh-TW": "瑪麗安" },
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
