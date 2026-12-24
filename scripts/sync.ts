import { existsSync } from "node:fs";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { cdnUrl } from "../src/cdn.js";
import { LIBRARY_COMMIT, syncLibrary } from "./library-stories.js";

const OUT_DIR = path.resolve("data/raw");

// path templates -> output filename. {l} is replaced with each locale.
const STATIC_RESOURCES: [string, string][] = [
  ["character/character_id_map.json", "character_id_map.json"],
  ["character/character_avatar_map.json", "character_avatar_map.json"],
  ["character/character_skill_map.json", "character_skill_map.json"],
  ["character/CharacterLevelTable.json", "CharacterLevelTable.json"],
  ["character/AttractiveLevelTable.json", "AttractiveLevelTable.json"],
  ["character/RecycleResearchStatTable.json", "RecycleResearchStatTable.json"],
  ["character/scene_characeter_list_v2.json", "scene_characeter_list_v2.json"],
  ["equip/favorite_rare_map.json", "favorite_rare_map.json"],
  ["tower/tower_list.json", "tower_list.json"],
  ["stage/stage_list.json", "stage_list.json"],
  ["spine/spine-layers.json", "spine_layers.json"],
  // nikke lists — filenames differ per locale; ko's complete list has NO suffix
  // (nikke_list_ko_v2.json is a stale 154-entry subset)
  ["character/ko/nikke_list_v2.json", "nikke_list_ko_v2.json"],
  ["character/en/nikke_list_en_v2.json", "nikke_list_en_v2.json"],
  ["character/ja/nikke_list_ja_v2.json", "nikke_list_ja_v2.json"],
  ["character/zh-TW/nikke_list_zh-TW_v2.json", "nikke_list_zh-TW_v2.json"],
  // ko scene/archive lists live at the unsuffixed path (same convention as nikke_list ko)
  ["scene/ko/scene_list.json", "scene_list_ko.json"],
  ["archive/ko/archive_list.json", "archive_list_ko.json"],
  // scene/ 쪽 구 archive_list에는 archive/ 쪽에 없는 콜라보 이벤트(event_ce004 등)만 남아 있어 합집합으로 수집
  ["scene/ko/archive_list.json", "scene_archive_list_ko.json"],
  ["scene/ko/sudden_list.json", "sudden_list_ko.json"],
];

const LANG_RESOURCES: [string, string][] = [
  ["character/{l}/character_face_list.json", "character_face_list_{l}.json"],
  ["equip/ItemEquipTable-{l}.json", "ItemEquipTable_{l}.json"],
  ["equip/equip_option_table_v2-{l}.json", "equip_option_table_{l}.json"],
  ["archive/{l}/archive_list_{l}.json", "archive_list_{l}.json"],
  ["scene/{l}/archive_list_{l}.json", "scene_archive_list_{l}.json"],
  ["scene/{l}/scene_list_{l}.json", "scene_list_{l}.json"],
  ["scene/{l}/sudden_list_{l}.json", "sudden_list_{l}.json"],
];

const LOCALES = ["ko", "en", "ja", "zh-TW"];

// per-character detail data, keyed by resource_id
async function syncRoleData(): Promise<number> {
  // read a synced nikke list to get resource ids
  let ids: number[] = [];
  try {
    const raw = await import("node:fs/promises").then((fs) =>
      fs.readFile(path.join(OUT_DIR, "nikke_list_en_v2.json"), "utf8"),
    );
    const list = JSON.parse(raw) as { resource_id: number }[];
    ids = [...new Set(list.map((x) => x.resource_id))];
  } catch {
    console.log("roledata: nikke_list_en_v2.json missing, skipped");
    return 0;
  }

  let done = 0;
  const queue: [string, string][] = [];
  for (const rid of ids) {
    for (const l of LOCALES) {
      // roledata uses lowercase locale (zh-tw), nikke_list uses zh-TW
      queue.push([`roledata/${rid}-v2-${l.toLowerCase()}.json`, `roledata_${rid}_${l}.json`]);
    }
  }
  const CONCURRENCY = 8;
  for (let i = 0; i < queue.length; i += CONCURRENCY) {
    const results = await Promise.all(
      queue.slice(i, i + CONCURRENCY).map(([p, out]) => download(p, out)),
    );
    done += results.filter((r) => r === "ok").length;
  }
  return done;
}

// ko-only scene detail (dialogue) files, keyed by scenario_group_id
async function syncScenes(): Promise<number> {
  const fs = await import("node:fs/promises");
  const queue: [string, string][] = [];
  try {
    const blob = await Promise.all(
      [
        "scene_list_ko.json",
        "sudden_list_ko.json",
        "archive_list_ko.json",
        "scene_archive_list_ko.json",
      ].map((f) =>
        fs.readFile(path.join(OUT_DIR, f), "utf8"),
      ),
    );
    const groupIds = [
      ...new Set(
        [...blob.join("").matchAll(/"scenario_group_id"\s*:\s*"([^"]+)"/g)].map((m) => m[1]),
      ),
    ];
    for (const gid of groupIds) {
      queue.push([`scene/ko/scene_detail_${gid}.json`, `scene_${gid}.json`]);
    }
    // voice maps — same key rule as the SPA: d_main_NN for main, whole gid for events
    // (fully-voiced events have a map per group; others 404 harmlessly)
    const voiceKeys = new Set(
      groupIds
        .map((g) => g.match(/d_main_\d+/)?.[0] ?? (g.startsWith("event_") ? g : null))
        .filter(Boolean) as string[],
    );
    for (const p of voiceKeys) {
      queue.push([`scene/voice_map/${p}.json`, `voice_map_${p}.json`]);
    }
  } catch {
    console.log("scenes: ko list files missing, skipped");
  }

  // attractive (호감도) scenario groups live in roledata, on a different CDN path
  for (const f of await fs.readdir(OUT_DIR)) {
    if (!(f.startsWith("roledata_") && f.endsWith("_ko.json"))) continue;
    const r = JSON.parse(await fs.readFile(path.join(OUT_DIR, f), "utf8"));
    for (const s of r.attractive_scenario_list ?? []) {
      const gid: string | undefined = s.attractive_scenario_group_id;
      if (gid && !queue.some(([, o]) => o === `attract_${gid}.json`)) {
        queue.push([`attractscene/${gid}-ko.json`, `attract_${gid}.json`]);
      }
    }
  }

  let done = 0;
  const CONCURRENCY = 8;
  for (let i = 0; i < queue.length; i += CONCURRENCY) {
    const results = await Promise.all(
      queue.slice(i, i + CONCURRENCY).map(([p, out]) => download(p, out)),
    );
    done += results.filter((r) => r === "ok").length;
  }
  return done;
}

// favorite (소장품) item details, ids come from favorite_rare_map.json
async function syncFavorites(): Promise<number> {
  const fs = await import("node:fs/promises");
  let ids: number[] = [];
  try {
    const map = JSON.parse(
      await fs.readFile(path.join(OUT_DIR, "favorite_rare_map.json"), "utf8"),
    );
    for (const v of Object.values(map)) if (Array.isArray(v)) ids.push(...(v as number[]));
    ids = [...new Set(ids)];
  } catch {
    console.log("favorites: favorite_rare_map.json missing, skipped");
    return 0;
  }

  const queue: [string, string][] = [];
  for (const id of ids) {
    for (const l of LOCALES) {
      // equip files use lowercase zh-tw
      queue.push([`equip/${l.toLowerCase()}/favorite_${id}.json`, `favorite_${id}_${l}.json`]);
    }
  }
  let done = 0;
  const CONCURRENCY = 8;
  for (let i = 0; i < queue.length; i += CONCURRENCY) {
    const results = await Promise.all(
      queue.slice(i, i + CONCURRENCY).map(([p, out]) => download(p, out)),
    );
    done += results.filter((r) => r === "ok").length;
  }
  return done;
}

// harmony cubes — no index file exists, so probe the known tid range
async function syncCubes(): Promise<number> {
  const tids: number[] = [];
  for (let tid = 1000300; tid <= 1000399; tid++) {
    try {
      const res = await fetchWithRetry(cdnUrl(`equip/ko/cube_${tid}.json`), { method: "HEAD" });
      if (res.ok) tids.push(tid);
      // only a 404 means the tid is unused — anything else would drop a real cube
      else if (res.status !== 404) syncErrors.push(`cube ${tid}: HTTP ${res.status}`);
    } catch (e) {
      syncErrors.push(`cube ${tid}: ${(e as Error).message}`);
    }
  }
  const queue: [string, string][] = [];
  for (const tid of tids) {
    for (const l of LOCALES) {
      queue.push([`equip/${l.toLowerCase()}/cube_${tid}.json`, `cube_${tid}_${l}.json`]);
    }
  }
  let done = 0;
  const CONCURRENCY = 8;
  for (let i = 0; i < queue.length; i += CONCURRENCY) {
    const results = await Promise.all(
      queue.slice(i, i + CONCURRENCY).map(([p, out]) => download(p, out)),
    );
    done += results.filter((r) => r === "ok").length;
  }
  return done;
}

async function fetchWithRetry(url: string, init?: RequestInit, tries = 3): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, init);
      if (res.status < 500) return res;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (e) {
      lastErr = e;
    }
    await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
  }
  throw lastErr;
}

// fetch + body read inside one retry unit: "terminated" errors surface
// during res.text(), after fetch() already resolved — retrying fetch alone
// would never see them
async function fetchTextWithRetry(url: string, tries = 5): Promise<{ status: number; body: string }> {
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      // 4xx is a real answer (missing file) — only retry server errors
      if (res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status}`);
      } else {
        return { status: res.status, body: await res.text() };
      }
    } catch (e) {
      lastErr = e;
    }
    // exponential-ish backoff with jitter — GH runners occasionally lose
    // the connection mid-body ("terminated") to this CDN
    const wait = 1000 * 2 ** i + Math.floor(Math.random() * 500);
    await new Promise((r) => setTimeout(r, wait));
  }
  throw lastErr;
}

type DownloadResult = "ok" | "missing" | "error";

// non-404 failures after retries — a genuinely missing file (404) is
// tolerable, a persistent 5xx/parse failure means the CDN or the file is
// sick and the build must not ship
const syncErrors: string[] = [];

async function download(pathTemplate: string, outName: string): Promise<DownloadResult> {
  const url = cdnUrl(pathTemplate);
  try {
    const { status, body } = await fetchTextWithRetry(url);
    if (status === 404) {
      console.log(`404  ${pathTemplate}`);
      return "missing";
    }
    JSON.parse(body); // sanity check
    await writeFile(path.join(OUT_DIR, outName), body);
    console.log(`ok  ${outName.padEnd(40)} ${(body.length / 1024).toFixed(1).padStart(8)} KB`);
    return "ok";
  } catch (e) {
    console.log(`err ${pathTemplate}: ${(e as Error).message}`);
    syncErrors.push(pathTemplate);
    return "error";
  }
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  let ok = 0;
  const failed: string[] = [];
  const fetched = new Set<string>();
  const fetchTo = async (p: string, out: string) => {
    if ((await download(p, out)) === "ok") {
      ok++;
      fetched.add(out);
    } else failed.push(out);
  };
  for (const [p, out] of STATIC_RESOURCES) await fetchTo(p, out);
  for (const locale of LOCALES) {
    for (const [tpl, outTpl] of LANG_RESOURCES) {
      const p = tpl.replace(/\{l\}/g, locale);
      const out = outTpl.replace(/\{l\}/g, locale);
      await fetchTo(p, out);
    }
  }
  console.log(`\n${ok} resources synced -> ${OUT_DIR}`);

  // fail loudly on partial syncs — missing inputs would otherwise be built
  // and deployed as silently broken data. Check right after the static
  // downloads so a known-bad input fails in ~10s instead of after the
  // minutes-long bulk fetch. zh-TW equip tables do not exist upstream,
  // so they're excluded from the required set.
  const OPTIONAL = new Set(["ItemEquipTable_zh-TW.json", "equip_option_table_zh-TW.json"]);
  const required = [
    ...STATIC_RESOURCES.map(([, out]) => out),
    ...LANG_RESOURCES.flatMap(([, out]) => LOCALES.map((l) => out.replace(/\{l\}/g, l))),
  ].filter((f) => !OPTIONAL.has(f));
  // ko lists live at unsuffixed paths, so their LANG_RESOURCES path always 404s:
  // a name counts as failed only if no path delivered it
  const missing = failed.filter((f) => !OPTIONAL.has(f) && !fetched.has(f));
  for (const f of required) {
    if (!existsSync(path.join(OUT_DIR, f)) && !missing.includes(f)) missing.push(f);
  }
  if (missing.length) {
    console.error(`sync incomplete — ${missing.length} required files missing:\n${missing.join("\n")}`);
    process.exit(1);
  }

  const n = await syncRoleData();
  console.log(`${n} roledata files synced`);

  const s = await syncScenes();
  console.log(`${s} scene detail files synced (ko)`);

  const fv = await syncFavorites();
  console.log(`${fv} favorite item files synced`);

  const cb = await syncCubes();
  console.log(`${cb} harmony cube files synced`);

  // a pinned download either works or fails the sync, like any required input
  const fetchedLibrary = await syncLibrary();
  console.log(`story archive ${LIBRARY_COMMIT.slice(0, 7)} ${fetchedLibrary ? "synced" : "already present"}`);

  // corpus-level sanity: a bulk-download failure leaves a plausible-looking
  // count. Expect ~824 roledata files (206 chars x 4 locales) and ~3200
  // scene bodies — fail if wildly short.
  const files = await readdir(OUT_DIR);
  const short: string[] = [];
  if (files.filter((f) => f.startsWith("roledata_")).length < 800) short.push("roledata_*");
  const sceneBodies = files.filter((f) => /^(scene|attract)_/.test(f) && !/list|archive/.test(f)).length;
  if (sceneBodies < 3000) short.push("scene bodies");
  if (short.length) {
    console.error(`sync incomplete — corpus too small: ${short.join(", ")} (${files.length} files total)`);
    process.exit(1);
  }
  if (syncErrors.length) {
    console.error(`sync incomplete — ${syncErrors.length} non-404 failures:\n${syncErrors.join("\n")}`);
    process.exit(1);
  }
}

main();
