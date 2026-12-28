import { campaignRevision } from "./campaign.js";
import crypto from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { cdnUrl } from "../src/cdn.js";
import { FAVORITE_DIR } from "./favorite-stories.js";
import { LIBRARY_COMMIT, LIBRARY_REPO, TRANSCRIPT_DIR } from "./library-stories.js";

// Representative files whose content changes when game data updates.
// Per-character ko roledata is added below so skill/stat-only patches are caught too.
// scene_detail-only changes are covered by the weekly forced redeploy.
const PATHS = [
  "character/ko/nikke_list_v2.json",
  "character/en/nikke_list_en_v2.json",
  "character/ja/nikke_list_ja_v2.json",
  "character/zh-TW/nikke_list_zh-TW_v2.json",
  "character/character_id_map.json",
  "character/character_skill_map.json",
  "character/CharacterLevelTable.json",
  "character/RecycleResearchStatTable.json",
  "character/ko/character_face_list.json",
  "character/scene_characeter_list_v2.json",
  "character/AttractiveLevelTable.json",
  "scene/ko/scene_list.json",
  "archive/ko/archive_list.json",
  "scene/ko/archive_list.json",
  "scene/ko/sudden_list.json",
  "equip/ItemEquipTable-ko.json",
  "equip/equip_option_table_v2-ko.json",
  "equip/favorite_rare_map.json",
  "tower/tower_list.json",
  "stage/stage_list.json",
];

async function fetchText(p: string, tries = 3): Promise<string | null> {
  // transient network errors (ECONNRESET etc.) must not kill the whole run —
  // same retry pattern as sync.ts fetchWithRetry
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(cdnUrl(p));
      if (!res.ok && (res.status < 500 || i === tries - 1)) {
        console.log(`warn: ${res.status} ${p}`);
        return null;
      }
      if (res.ok) return await res.text();
      lastErr = new Error(`HTTP ${res.status}`);
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    } catch (e) {
      lastErr = e;
      console.log(`warn: fetch failed (attempt ${i + 1}/${tries}) ${p}: ${e}`);
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }
  throw lastErr;
}

async function main() {
  const hash = crypto.createHash("sha256");
  const bodies = new Map<string, string>();
  for (const p of PATHS) {
    const body = await fetchText(p);
    // a missing base file means the CDN is unhealthy — fail instead of
    // producing a bogus fingerprint that would trigger (and store) a bad deploy
    if (body === null) process.exit(1);
    bodies.set(p, body);
    hash.update(body);
  }

  const list = JSON.parse(bodies.get("character/ko/nikke_list_v2.json")!) as { resource_id: number }[];
  const rids = [...new Set(list.map((x) => x.resource_id))].sort((a, b) => a - b);
  const CONCURRENCY = 8;
  let ok = 0;
  for (let i = 0; i < rids.length; i += CONCURRENCY) {
    const batch = rids.slice(i, i + CONCURRENCY);
    const texts = await Promise.all(batch.map((rid) => fetchText(`roledata/${rid}-v2-ko.json`)));
    batch.forEach((rid, j) => {
      hash.update(`${rid}:${texts[j] ?? "missing"}`);
      if (texts[j] !== null) ok++;
    });
  }

  // repo-kept scripts and gif manifests go into dist too, so editing them must trigger a redeploy
  for (const dir of [FAVORITE_DIR, TRANSCRIPT_DIR, "manifests"]) {
    for (const f of readdirSync(dir).sort()) hash.update(readFileSync(path.join(dir, f)));
  }
  // so does moving the pinned story archive
  hash.update(campaignRevision());
  hash.update(`${LIBRARY_REPO}@${LIBRARY_COMMIT}`);
  // build inputs that change dist without touching the CDN — editing them
  // must trigger a redeploy, not wait for the weekly forced one
  for (const f of [
    "scripts/build.ts",
    "scripts/campaign.ts",
    "scripts/library-data.ts",
    "scripts/monster-ko.json",
    "scripts/cubes.ts",
    "scripts/main-chapters.ts",
    "scripts/effects.ts",
    "scripts/catalog.ts",
    "scripts/growth.ts",
    "src/effect-labels.ts",
    "scripts/backfill.ts",
    "scripts/library-stories.ts",
    "src/events.ts",
    "scripts/event-titles.json",
  ]) {
    try {
      hash.update(readFileSync(f));
    } catch {
      // file may not exist in every checkout — absence shouldn't kill the fingerprint
    }
  }

  console.log(`fingerprint over ${PATHS.length} base + ${ok}/${rids.length} roledata files:`);
  console.log(hash.digest("hex"));
}

main();
