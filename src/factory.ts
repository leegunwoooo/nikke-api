import { bounded, recentJson } from "./read-cache.js";
import { libraryRoutes, readLibrary } from "./library.js";
import { campaignRoutes } from "./campaign.js";
import { searchEffects } from "./effect-search.js";
import { createHash } from "node:crypto";
import { catalogDelta, indexCatalog, pointerValue } from "./catalog-diff.js";
import { catalogRoutes, syncTables, effectChain, filterCatalog, type CatalogRow } from "./catalog.js";
import recruitmentData from "../content/recruitments.json" with { type: "json" };
import { filterActors, tracks, type VoiceActor } from "./voice-actors.js";
import { compareSnapshots, unpackSnapshot, type SnapshotIndex, type SnapshotRow } from "./snapshots.js";
import { Hono } from "hono";
import type { Context } from "hono";
import { cors } from "hono/cors";
// Storage keys use URL separators even when the app runs on Windows.
import { posix as path } from "node:path";
import { cacheHeaders, USER_PATH } from "./cache.js";
import { cdnUrl } from "./cdn.js";
import { burstVoiceFor, getBurstCutscene, withBurstCutscenes, withBurstVoices, type DetailVoice } from "./burst.js";
import { createBurstViewer } from "./burst-viewer.js";
import { eventIdOf, groupEventScenes } from "./events.js";
import { baseName, buildFamilies } from "./family.js";
import { favoriteRouteEntries, ROUTE_COVERAGE_CHAPTER, ROUTE_SOURCES, STORY_ROUTE } from "./story-route.js";
import { SCENE_CATEGORIES } from "./scene-categories.js";
import { fieldsOf, LOCALES, localize, pickFields } from "./fields.js";
import { accountCreds, BlaCredentialsUnavailable, blaCredsContext, type BlaCreds, decodeOpenid, gameApi, gameApiDirect, playerInfo } from "./blabla.js";
import { createNikkeMcp } from "./mcp.js";
import { publicOrigin } from "./public-origin.js";
import { llmsTxt, mcpGuide, type ToolInfo } from "./llms.js";
import { buildOpenapi } from "./openapi.js";
import { favLevelBase } from "./favorite-level.js";
import type { BurstCutscene, Nikke } from "./types.js";
import { isMissingFile, type Storage } from "./storage.js";

// share one in-flight load across concurrent callers; failures evict
// themselves so a transient error never becomes a permanent cache entry
const memo = <T>(fn: () => Promise<T>) => {
  let p: Promise<T> | undefined;
  return () => p ??= bounded(fn(), "load timeout").catch(error => {
    p = undefined;
    throw error;
  });
};

// NFC first: text copied on macOS arrives as decomposed Hangul, which no NFC
// name or line contains
const norm = (s: string) => s.normalize("NFC").toLowerCase().replace(/[\s:_\-·]/g, "");
const truthy = (v?: string) => v === "1" || v === "true";
// partial match on any value. A query that normalizes to nothing (whitespace,
// separators) matches no one — "".includes would otherwise match everything
const matchesAny = (values: unknown[], query: string) => {
  const nq = norm(query);
  return !!nq && values.some((v) => norm(String(v ?? "")).includes(nq));
};

// event titles carry real punctuation ('A.C.P.U.! FREEZE!', 'CLAY, MORE'), so
// title search keeps only letters/digits of any script (incl. Korean) —
// everything else (whitespace, punctuation, symbols) is dropped on both sides
const searchNorm = (s: string) => s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

// partial match under a normalizer. A query that normalizes to nothing ("!!!")
// would match every value, so it is compared as typed instead
const partial = (q: string, by: (s: string) => string) => {
  const nq = by(q), raw = q.trim();
  return (v: string) => (nq ? by(v).includes(nq) : v.includes(raw));
};

// ?page=N (1-based) or ?offset=N paging — page wins when both are given.
// page without limit defaults to a 50-item page size; the 500 cap applies
// only to an explicit ?limit= — no params at all returns the full list.
// Non-integer or out-of-range values are rejected so typos don't silently
// widen results. Exported for tests.
export function resolvePaging(
  qs: { page?: string; limit?: string; offset?: string },
  total: number,
) {
  // Number(" ") is 0 — a blank value is a typo, not an offset
  const num = (v?: string) => (v == null || v === "" ? undefined : v.trim() ? Number(v) : NaN);
  const page = num(qs.page);
  const limit = num(qs.limit);
  const offset = num(qs.offset);
  for (const [k, v] of Object.entries({ page, limit, offset })) {
    if (v !== undefined && (!Number.isSafeInteger(v) || v < (k === "offset" ? 0 : 1))) {
      return { error: `invalid ${k}` } as const;
    }
  }
  const lim = limit ? Math.min(limit, 500) : page ? 50 : total;
  const off = page ? (page - 1) * lim : (offset ?? 0);
  if (!Number.isSafeInteger(off)) return { error: "invalid page" } as const;
  return { off, lim, page: page ?? 0 };
}

function pageQuery(c: Context, total: number) {
  return resolvePaging(
    { page: c.req.query("page"), limit: c.req.query("limit"), offset: c.req.query("offset") },
    total,
  );
}
// the right comparison — exported for tests
export function makeNikkeMatchers(charRef: (nameCode?: number | null) => any) {
  // digits only: name_code / character id / resourceId — never names
  const matchesNikkeId = (query: string, ch: any) => {
    if (!/^\d+$/.test(query)) return false;
    const ref = charRef(ch.name_code) as any;
    const n = Number(query);
    return ch.name_code === n || ref?.id === n || ref?.resourceId === n;
  };
  // free text: partial name match across all locales — works for digit
  // names too ("102" -> N102), which the old unified matcher missed
  const matchesNikkeName = (query: string, ch: any) => {
    if (!query) return true;
    const ref = charRef(ch.name_code) as any;
    const nq = norm(query);
    // separators only ("-", " ") would otherwise match every name
    return !!nq && !!ref?.name && Object.values(ref.name as object).some((nm) => norm(nm).includes(nq));
  };
  // unified match for the :nameOrId path param — id OR name
  const matchesNikke = (query: string, ch: any) =>
    !query ? true : matchesNikkeId(query, ch) || matchesNikkeName(query, ch);
  return { matchesNikkeId, matchesNikkeName, matchesNikke };
}
interface InternalBindings {
  blaCreds?: BlaCreds;
  boundBlablaid?: string;
}

type AreaResolution =
  | { areaId: number }
  | { error: true; code?: number; areas?: number[]; invalid?: true };

// GetUserGamePlayerInfo is session-scoped: it ignores intl_open_id and always
// reports the LOOKUP ACCOUNT's own server, so it can resolve the account's
// area (the lineups default) but never a target player's. A target's server
// is found by probing each candidate once — a player moves servers ~never,
// so the result is memoized per openid. Module-level so tests can reset it.
const targetAreaMemo = new Map<string, Promise<AreaResolution>>();
const TARGET_AREA_MEMO_MAX = 512;

export const resetTargetAreaMemo = () => targetAreaMemo.clear();

export async function createApp(storage: Storage, options: { stamp?: { syncedAt: string; version: string }; buildId?: string; publicOrigin?: string } = {}) {
  const origin = publicOrigin(options.publicOrigin);
interface CharacterData {
  count: number;
  syncedAt: string;
  version?: string;
  characters: Nikke[];
}

const loadCharacters = memo(async () => {
  const characterData: CharacterData = JSON.parse(
    await storage.readText(path.join("characters.json")),
  );
  if (options.stamp && (characterData.syncedAt !== options.stamp.syncedAt ||
      (characterData.version && characterData.version !== options.stamp.version))) throw new Error("data stamp changed");
  const characters = characterData.characters.map(withBurstCutscenes);
  const byId = new Map(characters.map((c) => [c.id, c]));
  const byResourceId = new Map(characters.map((c) => [c.resourceId, c]));
  const burstOwner = new Map<string, { nikke: Nikke; skinIndex: number }>();
  for (const n of characters) {
    if (n.burstCutscene) burstOwner.set(n.burstCutscene.id, { nikke: n, skinIndex: 0 });
    for (const co of n.costumes) if (co.burstCutscene) burstOwner.set(co.burstCutscene.id, { nikke: n, skinIndex: co.skinIndex });
  }
  const families = buildFamilies(characters);
  // costume id → character + costume (built from the character list)
  const costumeOwner = new Map<number, { nikke: Nikke; costume: Nikke["costumes"][number] }>();
  for (const n of characters) {
    for (const co of n.costumes) costumeOwner.set(co.id, { nikke: n, costume: co });
  }
  return { characters, byId, byResourceId, burstOwner, families, costumeOwner,
    syncedAt: characterData.syncedAt, version: characterData.version };
});
let characters: Nikke[];
let byId: Map<number, Nikke>, byResourceId: Map<number, Nikke>;
let burstOwner: Map<string, { nikke: Nikke; skinIndex: number }>;
let costumeOwner: Map<number, { nikke: Nikke; costume: Nikke["costumes"][number] }>;
let families: ReturnType<typeof buildFamilies>;
async function ensureCharacters() {
  const loaded = await loadCharacters();
  ({ characters, byId, byResourceId, burstOwner, families, costumeOwner } = loaded);
  return { syncedAt: loaded.syncedAt, version: loaded.version };
}
const characterData = options.stamp ?? await ensureCharacters();
const detailCache = new Map<number, Promise<unknown>>();

// null when the data has no detail file; a failed read rejects, so a response
// that is about the detail never goes out (and gets edge-cached) without it
async function readDetail(id: number): Promise<unknown | null> {
  let p = detailCache.get(id);
  if (!p) {
    p = storage
      .readText(path.join("details", `${id}.json`))
      .then((raw) => JSON.parse(raw) as unknown)
      .catch((e) => {
        detailCache.delete(id);
        if (isMissingFile(e)) return null;
        throw e;
      });
    detailCache.set(id, p);
  }
  return p;
}
const getDetail = (id: number) => readDetail(id).catch(() => null);
const DETAIL_DOWN = { error: "character detail unavailable — retry shortly" };

async function withDetail(n: Nikke): Promise<unknown> {
  const details = await readDetail(n.id);
  return details ? { ...withBurstVoices(n, details as { voices?: DetailVoice[] }), details } : n;
}

interface SceneIndexEntry {
  groupId: string;
  name?: string;
  lines: number;
  category?: string;
  type?: string;
  nikke?: string;
  source?: string;
  collection?: string;
  libraryCategory?: string;
  chapter?: number;
  chapterStep?: number;
}

interface EventEntry {
  id: string;
  title: string;
  episodes: number;
  totalLines: number;
  scenes: string[];
  source?: string;
  libraryCategory?: string;
}

interface FavoriteIndexEntry {
  id: number;
  rare?: string;
  type?: string; // "Favorite" = 애장품, "Collection" = 지휘관 인형
  nameCode?: number; // the 애장품's owner; absent on dolls
  character?: { id: number; name: Record<string, string> };
  name: Record<string, string>;
  weaponType?: string;
}

// index files are immutable per deployment — parse once, reuse across requests.
// a read failure must not become a permanent empty list: evict the promise and
// propagate the error so the route returns 5xx instead of a fake empty 200
function lazyIndex<T>(file: string): () => Promise<T[]> {
  return memo(async () => JSON.parse(await storage.readText(path.join(file))) as T[]);
}

const getScenes = lazyIndex<SceneIndexEntry>("scenes.json");
const sceneIndex = memo(async () => new Map((await getScenes()).map(s => [s.groupId, s])));
const sceneTerms = memo(async () => new Map((await getScenes()).map(s =>
  [s, [s.groupId, s.name, s.collection, s.libraryCategory].map(v => norm(v ?? ""))])));
const getEvents = lazyIndex<EventEntry>("events.json");
const getFavorites = lazyIndex<FavoriteIndexEntry>("favorites.json");
const getCubes = lazyIndex<{ id: number; rare?: string; name: Record<string, string> }>(
  "cubes.json",
);

// pre-rendered lobby idle animations live in the nikke-api-media repo and
// are served through jsDelivr — the API only needs the manifest to know
// which "<resourceId>_<skinIndex>" files exist
const MEDIA_BASE = "https://cdn.jsdelivr.net/gh/leegunwoooo/nikke-api-media@";
type GifEntry = { bytes: number; ref?: string };
type GifManifest = Record<string, GifEntry>;
// TTL-bound: manifests change whenever media re-renders, but the app's
// data-stamp watch only covers characters.json — without this a warm isolate
// would serve the pre-render manifest forever. Read errors propagate so the
// *.gif routes can answer 503 instead of "no gif for this skin".
const GIF_MANIFEST_TTL = 300_000;
const gifManifestLoader = (file: string) => {
  let cache: { at: number; p: Promise<GifManifest> } | undefined;
  return () => {
    if (!cache || Date.now() - cache.at > GIF_MANIFEST_TTL)
      cache = { at: Date.now(), p: storage.readJson<GifManifest>(file) };
    return cache.p.catch((e) => ((cache = undefined), Promise.reject(e)));
  };
};
const getGifManifest = gifManifestLoader("spine-gif-manifest.json");
const getBurstGifManifest = gifManifestLoader("burst-gif-manifest.json");
// urls are pinned to the media commit recorded in the manifest — @main would
// hand browsers a 7-day cache of stale renders after every re-render push
const gifBase = (m: GifManifest) => MEDIA_BASE + (m["version"]?.ref ?? "main");
const spineGif = (m: GifManifest, resourceId: number, skinIndex: number, anim = "idle") => {
  const key = anim === "idle" ? `${resourceId}_${skinIndex}` : `${resourceId}_${skinIndex}_${anim}`;
  const e = m[key];
  return e ? { url: `${gifBase(m)}/spine-gif/${key}.gif`, bytes: e.bytes } : undefined;
};
// every rendered animation for one skin, keyed by anim name ("idle" for the
// plain <rid>_<skin> file — the rest carry a _<anim> suffix)
const spineGifs = (m: GifManifest, resourceId: number, skinIndex: number) => {
  const base = `${resourceId}_${skinIndex}`;
  const urlBase = gifBase(m);
  const gifs: Record<string, { url: string; bytes: number }> = {};
  for (const [k, e] of Object.entries(m)) {
    const anim = k === base ? "idle" : k.startsWith(`${base}_`) ? k.slice(base.length + 1) : undefined;
    if (anim) gifs[anim] = { url: `${urlBase}/spine-gif/${k}.gif`, bytes: e.bytes };
  }
  return Object.keys(gifs).length ? gifs : undefined;
};
const burstGif = (m: GifManifest, resourceId: number, skinIndex: number) => {
  const e = m[`${resourceId}_${skinIndex}`];
  return e ? { url: `${gifBase(m)}/burst-gif/${resourceId}_${skinIndex}.gif`, bytes: e.bytes } : undefined;
};
// A GIF-only skin keeps its nullable/base Spine metadata but opens its own viewer.
const burstFields = (burst: object | null, m: GifManifest, resourceId: number, skinIndex: number) => {
  const gif = burstGif(m, resourceId, skinIndex);
  const burstViewerUrl = gif && !getBurstCutscene(resourceId, skinIndex)
    ? `${origin}/burst-viewer?id=${resourceId}_${skinIndex}` : undefined;
  return {
    burstCutscene: burst && { ...burst, gif, ...(burstViewerUrl && { viewerUrl: burstViewerUrl }) },
    burstViewerUrl,
  };
};
// every burstCutscene a character-shaped object would serialize gets its gif —
// keeps /api/nikkes and /api/nikkes/:id consistent with the /burst route
const wantsBurstGif = (fields: string[] | undefined) =>
  !fields || fields.some((f) => f === "burstCutscene" || f.startsWith("burstCutscene.") || f === "burstViewerUrl" || f === "costumes" || f.startsWith("costumes."));
const withBurstGifs = <T extends { burstCutscene?: any; costumes?: any[] }>(
  o: T, m: GifManifest, resourceId: number,
): T => ({
  ...o,
  ...(o.burstCutscene !== undefined ? burstFields(o.burstCutscene, m, resourceId, 0) : {}),
  ...(o.costumes
    ? {
        costumes: o.costumes.map((co: any) => ({
          ...co,
          ...burstFields(co.burstCutscene ?? null, m, resourceId, co.skinIndex),
        })),
      }
    : {}),
});

// costume rows are standalone here, so the owner comes from the costume tid
const withCostumeGifs = async <T extends { id: number; burstCutscene?: any }>(rows: T[], fields: string[] | undefined) => {
  const m = wantsBurstGif(fields) ? await getBurstGifManifest().catch(() => null) : null;
  return !m ? rows : rows.map((row) => {
    const owner = costumeOwner.get(row.id);
    return owner ? { ...row, ...burstFields(row.burstCutscene ?? null, m, owner.nikke.resourceId, owner.costume.skinIndex) } : row;
  });
};

// --- profile normalization helpers ---
let nameCodeMap: Record<string, number> | null = null;
let avatarMap: Record<string, { resourceId: number; costumeIndex: number }> | null = null;
let favNameMap: Map<number, Record<string, string>> | null = null;
let cubeNameMap: Map<number, { name: Record<string, string>; rare?: string }> | null = null;
let equipItemMap: Record<string, {
  name: Record<string, string>; class?: string; rare?: string; slot?: string; icon?: string;
}> | null = null;
let equipOptionMap: Record<string, {
  groupId: number; rank: number; name: Record<string, string>;
}> | null = null;

let recycleMap: Map<number, { type?: string; subType?: string }> | null = null;

// dist data the route can't answer without — propagate read errors instead of
// returning a fallback that memo() would then cache permanently
async function loadDistJson<T>(file: string): Promise<T> {
  return JSON.parse(await storage.readText(path.join(file))) as T;
}

const loadNameCodeMap = memo(async () => {
  const [nc, av] = await Promise.all([
    loadDistJson<Record<string, number>>("name_code_map.json"),
    loadDistJson<Record<string, { resourceId: number; costumeIndex: number }>>("avatar_map.json"),
  ]);
  nameCodeMap ??= nc;
  avatarMap ??= av;
  return nameCodeMap;
});

// the maps are assigned only once they are filled — an empty one left behind by
// a failed read would drop every name for the life of the process
const loadFavNames = memo(async () => (favNameMap ??= new Map((await getFavorites()).map((f) => [f.id, f.name]))));

const loadCubeNames = memo(async () => (cubeNameMap ??= new Map((await getCubes()).map((cu) => [cu.id, cu]))));

const loadEquipMaps = memo(async () => {
  const [items, options] = await Promise.all([
    loadDistJson<NonNullable<typeof equipItemMap>>("equip_item_map.json"),
    loadDistJson<NonNullable<typeof equipOptionMap>>("equip_option_map.json"),
  ]);
  equipItemMap ??= items;
  equipOptionMap ??= options;
  return { equipItemMap, equipOptionMap };
});

let costumeMapData: Record<string, any> | null = null;
const getCostumeMap = memo(async () => {
  costumeMapData ??= await loadDistJson<Record<string, any>>("costume_map.json");
  return costumeMapData;
});

// Unique-grade costume side-stories ship as event_* scene groups named
// after the costume; the scene index has no costume link, so this map is
// maintained manually — add new costume tids as their events surface.
const COSTUME_SCENE_PREFIX: Record<number, string> = {
  30018: "event_firstaffection", // 모더니아 — 퍼스트 어펙션
  50012: "event_nonsensered", // 레드후드 — 넌센스 레드
};

const storyScenesOf = (tid: number, scenes: SceneIndexEntry[]) => {
  const prefix = COSTUME_SCENE_PREFIX[tid];
  return prefix
    ? scenes.filter((s) => s.groupId.startsWith(prefix)).map((s) => s.groupId)
    : [];
};

// normalized shape served by /api/costumes — costume_map tid -> costume meta
// joined with the character list for images + owner
const costumeRow = (tid: number, co: any, scenes: SceneIndexEntry[] = []) => {
  const n = byResourceId.get(co.resourceId);
  const owned = costumeOwner.get(tid);
  return {
    id: tid,
    name: co.name ?? null,
    description: co.description ?? null,
    grade: co.grade ?? null,
    costumeIndex: co.costumeIndex ?? 0,
    images: owned?.costume.images ?? null,
    burstCutscene: Number.isInteger(co.costumeIndex) ? (getBurstCutscene(co.resourceId, co.costumeIndex) ?? getBurstCutscene(co.resourceId)) : null,
    character: n ? { id: n.id, resourceId: n.resourceId, name: n.name, rarity: n.rarity } : null,
    storyScenes: storyScenesOf(tid, scenes),
  };
};

// normalized shape served by /api/stages.
// chapter_id counts the prologue as 1 ("0-1" -> 1, "44-36" -> 45) while the
// game's own display and scene chapters are 0-based — subtract to match.
const stageRow = (s: any) => ({
  id: s.id,
  chapter: s.chapter_id - 1,
  mode: s.chapter_mod,
  battlePower: s.standard_battle_power ?? 0,
  name: s.name_localkey?.name ?? "",
  scenarios: { enter: s.enter_scenario ?? null, exit: s.exit_scenario ?? null },
});

// Keep just the normalized rows, shared by profile lookups, lists and details.
const getStageRows = memo(async () => (await loadDistJson<any[]>("tables/stage_list.json")).map(stageRow));
const loadStageMap = memo(async () => new Map((await getStageRows()).map(s => [s.id, s])));

// norm() drops the hyphen, which would make "21-1" and "2-11" the same stage.
// A separator beside a digit is that hyphen however it was typed ("44_36",
// "44 36"); any other one carries nothing ("44-36-boss", "EX-STAGE")
const stageNorm = (s: string) =>
  s.trim().toLowerCase()
    .replace(/(^|\d)[\s:_\-·]+(?=\d|$)/g, "$1-")
    .replace(/[\s:_·]|(?<!\d|^)-|-(?!\d|$)/g, "");

const stageNames = memo(async () => new Map((await getStageRows()).map(s => [s, stageNorm(s.name)])));

// A short prefix can match several modes. Preserve source order and prefer Normal.
const stageIdFromParam = async (param: string): Promise<number | null> => {
  if (/^\d+$/.test(param)) return Number(param);
  const nq = stageNorm(param);
  if (!nq) return null;
  const endsInDigit = /\d$/.test(nq);
  let first: number | null = null;
  for (const [s, name] of await stageNames()) {
    if (!name.startsWith(nq) || (endsInDigit && /\d/.test(name.charAt(nq.length)))) continue;
    if (s.mode === "Normal") return s.id;
    first ??= s.id;
  }
  return first;
};

// optional table: without it the research types are null, and the next request
// tries again
const loadRecycleMap = async (): Promise<NonNullable<typeof recycleMap>> => {
  if (recycleMap) return recycleMap;
  try {
    const tbl: { records?: { id: number; recycle_type?: string; recycle_sub_type?: string }[] } =
      JSON.parse(await storage.readText(path.join("tables", "RecycleResearchStatTable.json")));
    return (recycleMap = new Map(
      (tbl.records ?? []).map((r) => [r.id, { type: r.recycle_type, subType: r.recycle_sub_type }]),
    ));
  } catch {
    return new Map();
  }
};

const CORP_NAMES: Record<number, string> = {
  1: "ELYSION",
  2: "MISSILIS",
  3: "TETRA",
  4: "PILGRIM",
  7: "ABNORMAL",
};

// owned-nikke matchers, split so ?id=/?name= (and the unified :nameOrId) can pick

// shared lookup context for user-profile normalization
async function loadProfileLookups() {
  const [ncMap, favNames, favs, cubeNames, { equipItemMap, equipOptionMap }, stages, recycles] =
    await Promise.all([
      loadNameCodeMap(),
      loadFavNames(),
      getFavorites(),
      loadCubeNames(),
      loadEquipMaps(),
      loadStageMap(),
      loadRecycleMap(),
    ]);
  const charInfo = (n: Nikke, image?: string) => ({
    id: n.id,
    resourceId: n.resourceId,
    name: n.name,
    rarity: n.rarity,
    class: n.class,
    burst: n.burst,
    corporation: n.corporation,
    element: n.element,
    image: image ?? n.images.icon,
  });
  const charRef = (nameCode?: number | null) => {
    if (!nameCode) return null;
    const rid = ncMap?.[String(nameCode)];
    const n = rid != null ? byResourceId.get(rid) : undefined;
    return n ? { nameCode, ...charInfo(n) } : { nameCode };
  };
  // avatar/icon ids are a different namespace (character_avatar_map: id -> resource+costume)
  const avatarRef = (iconId?: number | null) => {
    if (!iconId) return null;
    const a = avatarMap?.[String(iconId)];
    const n = a ? byResourceId.get(a.resourceId) : undefined;
    if (!n || !a) return { iconId };
    // costumes[] isn't in skinIndex order — match the index, not the position
    const costume = a.costumeIndex > 0 ? n.costumes.find((co) => co.skinIndex === a.costumeIndex) : undefined;
    return { iconId, costumeIndex: a.costumeIndex, ...charInfo(n, costume?.images.icon) };
  };
  const cubeRef = (tid?: number, lv?: number) =>
    !tid ? null : { id: tid, level: lv ?? 0, name: cubeNames.get(tid)?.name ?? null };
  const favType = new Map(favs.map((f) => [f.id, f.type]));
  const favRef = (tid?: number, lv?: number) => {
    if (!tid) return null;
    const type = favType.get(tid);
    return { id: tid, level: (lv ?? 0) + favLevelBase(type), name: favNames.get(tid) ?? null, ...(type ? { type } : {}) };
  };
  // a doll in the slot can mean the game has no 애장품 for this character yet.
  // Older data has no type/nameCode: say nothing rather than "none exists"
  const ownFavByCode = new Map(favs.filter((f) => f.nameCode).map((f) => [f.nameCode, f]));
  const ownFavRef = (nameCode: number) => {
    if (!favs.some((f) => f.type)) return {};
    const f = ownFavByCode.get(nameCode);
    return { ownFavoriteItem: f ? { id: f.id, name: f.name } : null };
  };
  const costumeRef = (tid?: number | null) => {
    if (!tid) return null;
    const hit = costumeOwner.get(tid);
    if (!hit) return { id: tid };
    return {
      id: tid,
      skinIndex: hit.costume.skinIndex,
      name: hit.costume.name ?? null,
      character: charInfo(hit.nikke, hit.costume.images.icon),
    };
  };
  const stageRef = (stageId?: number) => {
    if (!stageId) return null;
    const s = stages.get(stageId);
    return s ? { stageId, chapter: s.chapter, mode: s.mode, stage: s.name } : { stageId };
  };
  const optionRef = (effectById: Map<string, any>) => (oid?: number) => {
    if (!oid) return null;
    const o = equipOptionMap?.[String(oid)];
    const fd = effectById.get(String(oid))?.function_details?.[0];
    const value =
      fd?.function_value != null
        ? {
            type: fd.function_type ?? null,
            value: fd.function_value_type === "Percent" ? fd.function_value / 100 : fd.function_value,
            unit: fd.function_value_type === "Percent" ? "%" : null,
          }
        : null;
    return o ? { id: oid, name: o.name, rank: o.rank, value } : { id: oid, value };
  };
  const equipRef = (effectById: Map<string, any>) => {
    const opt = optionRef(effectById);
    return (d: Record<string, any>, slot: string) => {
      const tid = d[`${slot}_equip_tid`];
      if (!tid) return null;
      const item = equipItemMap?.[String(tid)];
      return {
        tid,
        name: item?.name ?? null,
        class: item?.class ?? null,
        rare: item?.rare ?? null,
        icon: item?.icon ?? null,
        tier: d[`${slot}_equip_tier`] ?? 0,
        level: d[`${slot}_equip_lv`] ?? 0,
        corporation: CORP_NAMES[d[`${slot}_equip_corporation_type`]] ?? null,
        options: [1, 2, 3].map((i) => opt(d[`${slot}_equip_option${i}_id`])).filter(Boolean),
      };
    };
  };
  const normalizeNikke = (ch: any, d: any, effectById: Map<string, any>) => {
    const eq = equipRef(effectById);
    return {
      character: charRef(ch.name_code),
      level: ch.lv ?? d.lv ?? 0,
      combat: ch.combat ?? d.combat ?? 0,
      arenaCombat: d.arena_combat ?? 0,
      grade: ch.grade ?? d.grade ?? 0,
      core: ch.core ?? d.core ?? 0,
      costume: costumeRef(d.costume_tid || ch.costume_id),
      skills: { skill1: d.skill1_lv ?? 0, skill2: d.skill2_lv ?? 0, burst: d.ulti_skill_lv ?? 0 },
      attractiveLevel: d.attractive_lv ?? 0,
      favoriteItem: favRef(d.favorite_item_tid, d.favorite_item_lv),
      ...ownFavRef(ch.name_code),
      cube: cubeRef(d.harmony_cube_tid, d.harmony_cube_lv),
      arenaCube: cubeRef(d.arena_harmony_cube_tid, d.arena_harmony_cube_lv),
      // output key is "body" to match /api/equips slot naming; upstream
      // fields are still torso_equip_* so eq() keeps the "torso" prefix
      equipment: {
        head: eq(d, "head"),
        body: eq(d, "torso"),
        arm: eq(d, "arm"),
        leg: eq(d, "leg"),
      },
    };
  };
  return {
    charRef,
    avatarRef,
    cubeRef,
    favRef,
    costumeRef,
    stageRef,
    normalizeNikke,
    ...makeNikkeMatchers(charRef),
    recycles,
  };
}

// for callers that await it only after their upstream calls: a read that fails
// in the meantime is reported at that await, and must not crash Node as an
// unhandled rejection
const startProfileLookups = () => {
  const p = loadProfileLookups();
  p.catch(() => {});
  return p;
};

let nameIndex: { character: Nikke; names: string[] }[] | undefined;
function findByName(q: string): Nikke[] {
  const nq = norm(q);
  if (!nq) return [];
  nameIndex ??= characters.map(character => ({ character, names: Object.values(character.name).map(norm) }));
  const exact: Nikke[] = [], partial: Nikke[] = [];
  for (const { character, names } of nameIndex) {
    if (names.includes(nq)) exact.push(character);
    else if (names.some(name => name.includes(nq))) partial.push(character);
  }
  return exact.concat(partial);
}

function resolveCharacter(key: string): Nikke | Nikke[] | undefined {
  if (/^\d+$/.test(key)) {
    const id = Number(key);
    const hit = byId.get(id) ?? byResourceId.get(id);
    if (hit) return hit;
  }

  const hits = findByName(key);
  if (hits.length === 0) return undefined;

  const nq = norm(key);
  const exact = hits.filter((n) =>
    Object.values(n.name).some((name) => norm(name) === nq)
  );
  // different characters can share a name ("사쿠라", "Rei") — offer them all
  if (exact.length) return exact.length === 1 ? exact[0] : exact;

  return hits.length === 1 ? hits[0] : hits;
}

function candidates(hits: Nikke[]) {
  return {
    count: hits.length,
    characters: hits.map((n) => ({
      id: n.id,
      resourceId: n.resourceId,
      name: n.name,
    })),
  };
}

// endpoints that stream raw files via c.body skip the lang middleware —
// when a valid ?lang= is present they must go through c.json instead
const wantsLang = (c: Context) => {
  const l = c.req.query("lang");
  return l != null && LOCALES.has(l);
};

const app = new Hono<{ Bindings: InternalBindings }>();
app.use("*", cors());
// a code deploy has to change the ETag too, not just a data deploy
app.use("*", cacheHeaders(options.buildId ? `${characterData.syncedAt}|${options.buildId}` : characterData.syncedAt));

// Hono bindings are supplied by the in-process Worker or MCP caller.
app.use("*", (c, next) => {
  const creds = c.env?.blaCreds;
  return creds ? blaCredsContext.run(creds, next) : next();
});

// ?lang=ko|en|ja|zh-TW flattens {ko,en,ja,zh-TW} objects into single strings
// on every JSON response
app.use("*", async (c, next) => {
  const lang = c.req.query("lang");
  if (!lang || !LOCALES.has(lang)) return next();
  const orig = c.json.bind(c);
  c.json = ((obj: unknown, ...rest: unknown[]) =>
    orig(localize(obj, lang), ...(rest as []))) as typeof c.json;
  await next();
});

// Default new routes to requiring character indexes. MCP dispatches its own REST requests.
if (options.stamp) app.use("*", async (c, next) => {
  const path = c.req.path;
  const independent = ["/", "/openapi.json", "/docs", "/mcp", "/api/maps", "/api/towers", "/api/monsters"].includes(path)
    || ((path === "/api/lines" || path === "/api/scenes") && !truthy(c.req.query("family")));
  if (!characters && !independent) {
    try { await ensureCharacters(); }
    catch { return c.json({ error: "character data unavailable" }, 503); }
  }
  return next();
});

const burstTitle = (n: Nikke, co?: Nikke["costumes"][number]) =>
  [n.name.ko ?? n.name.en, typeof co?.name === "string" ? co.name : co?.name?.ko ?? co?.name?.en].filter(Boolean).join(" · ") || "버스트 컷씬";

app.route("/", createBurstViewer(burst => {
  const owner = burstOwner.get(burst.id);
  const co = owner?.nikke.costumes.find(co => co.skinIndex === owner.skinIndex);
  return owner ? burstTitle(owner.nikke, co) : "버스트 컷씬";
}, fetch, async burst => {
  const owner = burstOwner.get(burst.id);
  if (!owner) return undefined;
  const detail = await getDetail(owner.nikke.id) as { voices?: DetailVoice[] } | null;
  return burstVoiceFor(detail?.voices, owner.skinIndex);
}, async (resourceId, skinIndex) => {
  const n = byResourceId.get(resourceId);
  const co = n?.costumes.find(c => c.skinIndex === skinIndex);
  if (!n || (skinIndex && !co) || getBurstCutscene(resourceId, skinIndex)) return;
  const manifest = await getBurstGifManifest().catch(() => null);
  if (!manifest) return null;
  const gif = burstGif(manifest, resourceId, skinIndex);
  if (gif) return { url: gif.url, title: burstTitle(n, co) };
}));

app.get("/", (c) =>
  c.json({
    name: "nikke-data-api",
    version: characterData.version ?? "0.0.0",
    source: "Unofficial — data © SHIFT UP / Level Infinite",
    syncedAt: characterData.syncedAt,
    endpoints: {
      ...Object.fromEntries([...catalogRoutes, ...campaignRoutes, ...libraryRoutes].map(r => ["GET " + r.path, r.summary])),
      "GET /api/nikkes":
        "list; filters: q, element, class, burst, corporation, weapon, rarity; limit/offset pagination",
      "GET /api/nikkes/:id": "detail by id / resourceId / name (fuzzy)",
      "GET /api/meta/filters": "available filter values",
      "GET /api/scenes": "story scene index (ko)",
      "GET /api/scenes/:groupId": "scene dialogue lines (ko)",
      "GET /api/events": "story event list — event_* scene groups; filter: q",
      "GET /api/events/:id": "event detail — episode scene list",
      "GET /api/events/:id/script": "whole event script, episode by episode ('speaker: text')",
      "GET /api/recruitments": "Korean recruitment history by q, nikke, year, kind and rerun",
      "GET /api/voice-actors": "voice credits by q (localized name) or voiceLang (audio track)",
      "GET /api/voice-actors/:id": "localized credit and character roles",
      "GET /api/snapshots": "character data versions, newest first",
      "GET /api/snapshots/:id": "character stats, skills and credits by version; ?nikke=id",
      "GET /api/patches": "character changes between snapshots; ?from=&to=&nikke=",
      "GET /api/nikkes/:id/cv-history": "recorded voice credits by character ID",
      "GET /api/changes": "character and scene additions since the preceding data release",
      "GET /api/character-voice": "Korean dialogue samples, endings and addresses by speaker",
      "GET /api/lines": "dialogue search; q (text) and/or speaker, previousSpeaker, nextSpeaker, context, family, category; 50 per page by default",
      "GET /api/nikkes/:id/spine": "Spine animation asset URLs (stand/aim/cover) and burstCutscene, per costume; stand.gif points to a pre-rendered lobby idle gif",
      "GET /api/nikkes/:id/spine.gif?skin=&anim=": "302 redirect to a pre-rendered lobby animation gif on jsDelivr (idle, action)",
      "GET /api/nikkes/:id/burst": "Burst cutscene asset URLs, viewer links and pre-rendered gif links (base and exact costumes; missing = null)",
      "GET /api/nikkes/:id/burst.gif?skin=": "302 redirect to the pre-rendered burst cutscene gif on jsDelivr",
      "GET /api/nikkes/:id/appearances": "scenes and events a character speaks in (all versions)",
      "GET /api/story/route": "story reading order (community guide)",
      "GET /api/story/next": "next stories on the route; chapter|after, done, required",
      "GET /api/stages": "campaign stage list; filters: q, chapter, mode; limit/offset",
      "GET /api/stages/:id": "stage detail (id)",
      "GET /api/stages/:id/lineups": "community clear-ranking lineups for a stage (BlablaLink opt-in leaderboard; live) — ?sort=low|high ?nikke= ?area=",
      "GET /api/codes": "active CDK redemption codes (BlablaLink public feed, no auth)",
      "GET /api/costumes": "costume list; filters: q, grade, nikke; limit/offset",
      "GET /api/costumes/:id": "costume detail (costume tid)",
      "GET /api/equips": "equipment item list; filters: q, class, rare, slot; limit/offset",
      "GET /api/equips/options": "equipment option list; filters: q, groupId, rank",
      "GET /api/equips/options/:id": "equipment option detail",
      "GET /api/equips/:id": "equipment item detail (equip tid)",
      "GET /api/avatars": "avatar icon list; filters: q, resourceId; limit/offset",
      "GET /api/avatars/:iconId": "avatar detail (icon id)",
      "GET /api/favorites": "소장품(favorite item) list; filters: q, rare",
      "GET /api/favorites/:id": "소장품 detail — per-level stats, skills",
      "GET /api/cubes": "하모니 큐브 list; filter: q",
      "GET /api/cubes/:id": "큐브 detail — per-level stats, skills",
      "GET /api/archives": "in-game record-room (archive) album hierarchy — events, dates, scenes",
      "GET /api/archives/:id": "one archive entry by id",
      "GET /api/relics": "유실물(lost relic) scenes with per-collection rollups; filters: q, category(lost_relics|event_lost_relics), collection",
      "GET /api/tables": "list raw table files",
      "GET /api/tables/:file": "raw synced table JSON",
      "GET /api/cdn?path=": "resolve a Blablalink CDN resource path to its URL",
      "POST /mcp": "MCP (Streamable HTTP, stateless) — connect ChatGPT/Claude to these routes as tools",
      "GET /mcp": "MCP setup instructions (text/markdown) for people and AI assistants",
      "GET /llms.txt": "llms.txt index for AI assistants",
      "GET /api/user/:blablaid":
        "shared-profile lookup (blablaid = blablalink openid, or ?blablaid=/?url=)",
      "GET /api/user/:blablaid/nikke?q=":
        "owned-nikke list (same filters as /api/nikkes)",
      "GET /api/user/:blablaid/nikke/:nameOrId":
        "single owned-nikke detail (nameOrId = name/id/nameCode)",
      "GET /api/user/:blablaid/nikke-builds?names=|all=1":
        "several or all owned-nikke details in one upstream call (comma-separated names/ids)",
      "GET /api/user/:blablaid/roster?area=":
        "full owned roster, upstream-shaped (characters+details+stateEffects+outpost per area)",
    },
    fields:
      "?fields=a,b.c on nikkes, favorites, cubes, scene detail and user-nikke routes trims each object to those (dot) paths",
    lang: "?lang=ko|en|ja|zh-TW flattens localized objects to a single string",
  }),
);

const seenRecruitments = new Set<number>();
const noticeUrl = (id: number) => `https://game.naver.com/lounge/nikke/board/detail/${id}`;
const recruitments = recruitmentData.map(({ notice, correction, ...row }) => {
  const rerun = seenRecruitments.has(row.nikkeId);
  seenRecruitments.add(row.nikkeId);
  return { ...row, rerun, source: noticeUrl(notice), ...(correction ? { correction: noticeUrl(correction) } : {}) };
}).reverse();

app.get("/api/recruitments", c => {
  const { q, nikke, year, rerun, kind } = c.req.query();
  if (nikke !== undefined && !/^\d+$/.test(nikke)) return c.json({ error: "invalid nikke" }, 400);
  if (year !== undefined && !/^\d{4}$/.test(year)) return c.json({ error: "invalid year" }, 400);
  if (rerun !== undefined && !["0", "1", "true", "false"].includes(rerun))
    return c.json({ error: "invalid rerun" }, 400);
  if (kind !== undefined && !["limited", "special", "selection"].includes(kind))
    return c.json({ error: "invalid kind" }, 400);
  const ids = q ? new Set(findByName(q).map(n => n.id)) : undefined;
  return paged(c, "recruitments", recruitments.filter(r =>
    (!q || matchesAny([r.name], q) || ids?.has(r.nikkeId)) &&
    (!nikke || r.nikkeId === Number(nikke)) && (!year || r.start.startsWith(year)) &&
    (!kind || r.kind === kind) && (rerun === undefined || r.rerun === truthy(rerun))), {}, fieldsOf(c));
});

type CatalogManifest = {
  snapshot: string; history: string[]; syncedAt: string;
  files: Record<string, { sha256: string }>;
};
const catalogManifest = memo(() => storage.readJson<CatalogManifest>("catalog/meta/manifest.json"));

async function historicCatalog(version: CatalogManifest, latest: CatalogManifest, key: string) {
  const sha = version.files[key]?.sha256;
  if (!sha || !/^[a-f0-9]{64}$/.test(sha)) return null;
  const same = latest.files[key]?.sha256 === sha;
  const file = same ? "catalog/" + key : "catalog/snapshots/files/" + sha;
  const body = await storage.readText(file + ".json").catch(() =>
    storage.readText("catalog/snapshots/" + version.snapshot + "/" + key + ".json"));
  if (createHash("sha256").update(body).digest("hex") !== sha) return null;
  return JSON.parse(body) as CatalogRow[] | CatalogRow;
}

async function catalogVersion(latest: CatalogManifest, id: string) {
  if (id === latest.snapshot) return latest;
  if (!/^\d{17}$/.test(id) || !latest.history.includes(id)) return null;
  const archived = await storage.readJson<CatalogManifest>("catalog/snapshots/" + id + "/meta/manifest.json").catch(() => null);
  return archived?.snapshot === id && archived.files && Array.isArray(archived.history) ? archived : null;
}

async function catalogComparison(c: Context, latest: CatalogManifest, version: CatalogManifest, history: boolean) {
  const { table, key, from, field, limit, offset, page } = c.req.query();
  if (!syncTables.has(table) || key === "" || (from !== undefined && !/^\d{17}$/.test(from)))
    return c.json({ error: "invalid table, key or from" }, 400);
  const unavailable = () => c.json({ error: "catalog unavailable" }, 503);
  const read = async (v: CatalogManifest) => {
    const rows = await historicCatalog(v, latest, table);
    if (!Array.isArray(rows)) throw new Error("Missing catalog data");
    return rows;
  };
  try {
    if (history) {
      if (!key || !field?.startsWith("/") || /~(?![01])/.test(field))
        return c.json({ error: "key and JSON pointer field required" }, 400);
      const ids = [version.snapshot, ...version.history];
      const pg = resolvePaging({ page, offset, limit: limit || "5" }, ids.length);
      if ("error" in pg || pg.lim > 10) return c.json({ error: "invalid history page" }, 400);
      const rows = [];
      // Many snapshots share a multi-megabyte table. Cache only the selected row per request.
      const byHash = new Map<string, CatalogRow | undefined>();
      for (const id of ids.slice(pg.off, pg.off + pg.lim)) {
        const v = id === version.snapshot ? version : await catalogVersion(latest, id);
        if (!v) return unavailable();
        if (!v.files[table]) {
          rows.push({ snapshot: id, status: "no-table" });
          continue;
        }
        const hash = v.files[table].sha256;
        if (!byHash.has(hash)) byHash.set(hash, indexCatalog(table, await read(v)).get(key));
        const row = byHash.get(hash);
        const value = row && pointerValue(row, field);
        const status = !row ? "no-row" : value === undefined ? "no-field" : "present";
        rows.push({ snapshot: id, status, value });
      }
      return c.json({ table, key, field, count: ids.length, offset: pg.off, rows });
    }

    const start = from ?? version.history[0];
    if (start && start !== version.snapshot && !version.history.includes(start))
      return c.json({ error: "unknown or newer base snapshot" }, 404);
    const prior = start ? await catalogVersion(latest, start) : null;
    if (start && !prior) return unavailable();
    if (!version.files[table]) return c.json({ error: "table absent from snapshot" }, 404);
    const initial = !prior?.files[table];
    const meta = { table, from: start ?? null, snapshot: version.snapshot, initial };
    if (prior?.files[table]?.sha256 === version.files[table].sha256)
      return paged(c, "rows", [], meta);
    const before = initial ? [] : await read(prior!);
    const changes = catalogDelta(table, before, await read(version), key);
    return paged(c, "rows", changes, meta);
  } catch {
    return unavailable();
  }
}

// Effect levels are large. Retain only the last level, and never mix in history.
const readEffects = recentJson(file => storage.readJson(file), 1);
// Index by source array identity so an archived snapshot cannot reuse current rows.
const monsterById = new WeakMap<CatalogRow[], Map<unknown, CatalogRow>>();
const relatedByGroup = new WeakMap<CatalogRow[], Map<unknown, CatalogRow[]>>();
function monsterRows(data: CatalogRow[], field: "GroupId" | "MonsterModelId", value: unknown) {
  let groups = relatedByGroup.get(data);
  if (!groups) {
    groups = new Map();
    for (const row of data) {
      const group = groups.get(row[field]);
      if (group) group.push(row);
      else groups.set(row[field], [row]);
    }
    relatedByGroup.set(data, groups);
  }
  return groups.get(value) ?? [];
}
const catalogLists = new Map<string, () => Promise<CatalogRow[]>>();
for (const route of catalogRoutes) {
  if (!route.file.includes("/") && route.file !== "effects" && !catalogLists.has(route.file))
    catalogLists.set(route.file, lazyIndex<CatalogRow>("catalog/" + route.file + ".json"));
  app.get(route.path, async c => {
    const query = c.req.query();
    const id = c.req.param("id");
    if (id !== undefined && (!/^[1-9][0-9]*$/.test(id) || !Number.isSafeInteger(Number(id))))
      return c.json({ error: "invalid id" }, 400);
    const level = query.level ?? "1";
    if (route.file === "effects" && !/^(?:[1-9]|10)$/.test(level))
      return c.json({ error: "invalid effect level" }, 400);
    const key = route.file === "effects" ? "effects-" + level : route.file;
    const snapshot = query.snapshot;
    if (snapshot !== undefined && !/^\d{17}$/.test(snapshot))
      return c.json({ error: "invalid snapshot" }, 400);
    const comparison = route.scope === "changes" || route.scope === "history";
    const needVersion = comparison || snapshot || key === "meta/manifest" || key === "meta/sources";
    const latest = needVersion ? await catalogManifest().catch(() => null) : null;
    if (needVersion && !latest) return c.json({ error: "catalog unavailable" }, 503);
    let version = latest;
    if (latest && snapshot && snapshot !== latest.snapshot) {
      if (!latest.history.includes(snapshot)) return c.json({ error: "snapshot not found" }, 404);
      version = await catalogVersion(latest, snapshot);
      if (!version) return c.json({ error: "catalog unavailable" }, 503);
    }
    if (comparison && latest && version) return catalogComparison(c, latest, version, route.scope === "history");
    if (key === "meta/manifest") return c.json(version);
    const readCatalog = (key: string) => {
      const cached = catalogLists.get(key);
      return (version && latest && version !== latest
        ? historicCatalog(version, latest, key)
        : cached ? cached() : key.startsWith("effects-") ? readEffects<CatalogRow[]>("catalog/" + key + ".json")
        : storage.readJson<CatalogRow[] | CatalogRow>("catalog/" + key + ".json")
      ).catch(() => null);
    };
    const [data, monsters] = await Promise.all([
      readCatalog(key), route.scope === "monster" ? readCatalog("monsters") : null,
    ]);
    if (!data) return c.json({ error: "catalog unavailable" }, 503);
    if (key === "meta/sources" && version) return c.json({ ...data, syncedAt: version.syncedAt });
    if (route.scope === "meta") return c.json(data);
    if (!Array.isArray(data)) return c.json({ error: "invalid catalog" }, 503);
    if (route.scope === "search") {
      const hits = searchEffects(data, query);
      if (typeof hits === "string") return c.json({ error: hits }, 400);
      const results = hits.map(hit => ({ ...hit, name: byId.get(hit.characterId)?.name }));
      return paged(c, "rows", results, {}, fieldsOf(c));
    }
    let rows = data;
    if (route.scope === "monster") {
      if (!Array.isArray(monsters)) return c.json({ error: "catalog unavailable" }, 503);
      let index = monsterById.get(monsters);
      if (!index) {
        index = new Map(monsters.map(row => [row.id, row]));
        monsterById.set(monsters, index);
      }
      const monster = index.get(Number(id));
      if (!monster) return c.json({ error: "not found" }, 404);
      if (key === "monster-skills") {
        const skills = new Set((monster.SkillData as CatalogRow[]).map(s => s.SkillId));
        rows = data.filter(row => skills.has(row.id));
      } else if (key === "monster-parts") {
        rows = monsterRows(data, "MonsterModelId", monster.MonsterModelId);
      } else {
        rows = monsterRows(data, "GroupId", monster.StatenhanceId);
      }
    } else if (route.scope === "detail" || route.scope === "chain" || route.scope === "references") {
      const item = data.find(row => row.id === Number(id));
      if (!item) return c.json({ error: route.file === "effects" ? "no definition for this skill and level" : "not found" }, 404);
      if (route.scope === "chain") return c.json(pickFields(effectChain(item), fieldsOf(c)));
      if (route.scope === "detail") return c.json(pickFields(item, fieldsOf(c)));
      rows = item.references as CatalogRow[];
    } else if (route.scope === "variants") {
      rows = data.filter(row => row.characterId === Number(id));
      if (!rows.length) return c.json({ error: "not found" }, 404);
    }
    const results = filterCatalog(route.filters, rows, query);
    if (typeof results === "string") return c.json({ error: results }, 400);
    return paged(c, "rows", results, {}, fieldsOf(c));
  });
}

const actors = lazyIndex<VoiceActor>("voice-actors.json");
const actorView = ({ characterIds, ...actor }: VoiceActor) => ({
  ...actor, characters: characterIds.map(id => ({ id, name: byId.get(id)?.name })),
});

app.get("/api/voice-actors", async c => {
  const { q, voiceLang } = c.req.query();
  if (voiceLang !== undefined && !tracks.some(track => track === voiceLang))
    return c.json({ error: "invalid voiceLang" }, 400);
  const index = await actors().catch(() => null);
  if (!index) return c.json({ error: "voice actor index unavailable" }, 503);
  return paged(c, "voiceActors", filterActors(index, q, voiceLang).map(actorView), {}, fieldsOf(c));
});

app.get("/api/voice-actors/:id", async c => {
  const index = await actors().catch(() => null);
  if (!index) return c.json({ error: "voice actor index unavailable" }, 503);
  const actor = index.find(a => a.id === c.req.param("id"));
  return actor ? c.json(actorView(actor)) : c.json({ error: "not found" }, 404);
});

app.get("/api/nikkes", async (c) => {
  const { q, element, class: cls, burst, corporation, weapon, rarity, limit, offset } = c.req.query();
  let list = characters;
  if (q) list = findByName(q);
  // ?family=1 widens a name search to every version of the matched
  // characters (original + 이격), grouped per family
  if (q && truthy(c.req.query("family"))) {
    list = [...new Set(list.map((n) => families.of(n)))].flatMap((f) => f.members);
  }
  const { cv, voiceLang } = c.req.query();
  if (cv || voiceLang !== undefined) {
    if (voiceLang !== undefined && !tracks.some(track => track === voiceLang))
      return c.json({ error: "invalid voiceLang" }, 400);
    const index = await actors().catch(() => null);
    if (!index) return c.json({ error: "voice actor index unavailable" }, 503);
    const ids = new Set(filterActors(index, cv, voiceLang).flatMap(a => a.characterIds));
    list = list.filter(n => ids.has(n.id));
  }
  const n = (v?: string) => v?.toLowerCase();
  if (element) list = list.filter((x) => n(x.element ?? undefined) === n(element));
  if (cls) list = list.filter((x) => n(x.class) === n(cls));
  if (burst) list = list.filter((x) => n(x.burst) === n(burst));
  if (corporation) list = list.filter((x) => n(x.corporation) === n(corporation));
  if (weapon) list = list.filter((x) => n(x.weapon.type ?? undefined) === n(weapon));
  if (rarity) list = list.filter((x) => n(x.rarity) === n(rarity));
  const total = list.length;
  const pg = pageQuery(c, total);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  const fields = fieldsOf(c);
  const bgm = wantsBurstGif(fields) ? await getBurstGifManifest().catch(() => null) : null;
  const rows = list.slice(pg.off, pg.off + pg.lim);
  return c.json({
    count: total,
    offset: pg.off,
    ...(pg.page ? { page: pg.page, totalPages: Math.ceil(total / pg.lim) } : {}),
    characters: pickFields(bgm ? rows.map((x) => withBurstGifs(x, bgm, x.resourceId)) : rows, fields),
  });
});

app.get("/api/nikkes/:id", async (c) => {
  const key = c.req.param("id");
  const fields = fieldsOf(c);
  const needDetail = !fields || fields.some((f) => f === "details" || f.startsWith("details."));
  // started up front so the manifest and detail reads overlap
  const bgmP = wantsBurstGif(fields) ? getBurstGifManifest().catch(() => null) : Promise.resolve(null);
  const one = async (n: Nikke) => {
    const [d, bgm] = await Promise.all([needDetail ? (withDetail(n) as Promise<object>).catch(() => null) : (n as object), bgmP]);
    if (!d) return c.json(DETAIL_DOWN, 503);
    const out = bgm ? withBurstGifs(d as { burstCutscene?: any; costumes?: any[] }, bgm, n.resourceId) : d;
    return c.json(pickFields({ ...out, family: families.view(families.of(n)) }, fields));
  };
  if (/^\d+$/.test(key)) {
    const n = Number(key);
    const hit = byId.get(n) ?? byResourceId.get(n);
    if (hit) return one(hit);
  }
  const hits = findByName(key);
  if (hits.length === 1) return one(hits[0]);
  if (hits.length > 1) {
    const bgm = await bgmP;
    return c.json({
      count: hits.length,
      characters: pickFields(bgm ? hits.map((x) => withBurstGifs(x, bgm, x.resourceId)) : hits, fields),
    });
  }
  return c.json({ error: "not found" }, 404);
});

app.get("/api/meta/filters", async (c) => {
  // 0 is a real value (the prologue's stage chapter), so only drop blanks
  const uniq = <T>(arr: (T | null | undefined)[]) => [...new Set(arr.filter((v) => v != null && v !== ""))] as T[];
  const [stages, costumes, { equipItemMap: items, equipOptionMap: options }] = await Promise.all([
    getStageRows(),
    getCostumeMap(),
    loadEquipMaps(),
  ]);
  return c.json({
    elements: uniq(characters.map((x) => x.element)),
    classes: uniq(characters.map((x) => x.class)),
    bursts: uniq(characters.map((x) => x.burst)),
    corporations: uniq(characters.map((x) => x.corporation)),
    weapons: uniq(characters.map((x) => x.weapon.type)),
    rarities: uniq(characters.map((x) => x.rarity)),
    stageModes: uniq(stages.map(s => s.mode)),
    stageChapters: uniq(stages.map(s => s.chapter)).sort((a, b) => a - b),
    costumeGrades: uniq(Object.values(costumes).map((x: any) => x.grade)),
    equipClasses: uniq(Object.values(items ?? {}).map((x: any) => x.class)),
    equipRares: uniq(Object.values(items ?? {}).map((x: any) => x.rare)),
    equipSlots: uniq(Object.values(items ?? {}).map((x: any) => x.slot)),
    equipOptionRanks: uniq(Object.values(options ?? {}).map((x: any) => x.rank as number)).sort(
      (a, b) => a - b,
    ),
  });
});

app.get("/api/scenes", async (c) => {
  const { q, category, nikke, limit, offset } = c.req.query();
  const maxChapter = c.req.query("maxChapter");
  if (maxChapter !== undefined && !validChapter(maxChapter)) return c.json({ error: "invalid maxChapter" }, 400);
  let list = await getScenes();
  if (maxChapter !== undefined) list = list.filter(scene => withinChapter(scene, maxChapter));
  if (category) list = list.filter((s) => s.category === category);
  const fam = nikke && truthy(c.req.query("family")) ? families.byName(nikke) : undefined;
  if (fam) {
    const names = new Set(families.names(fam).map(norm));
    list = list.filter((s) => s.nikke != null && names.has(norm(s.nikke)));
  } else if (nikke) {
    const hit = partial(nikke, norm);
    list = list.filter((s) => s.nikke != null && hit(s.nikke));
  }
  if (q) {
    const term = norm(q);
    if (term) {
      const terms = await sceneTerms();
      list = list.filter(s => terms.get(s)?.some(v => v.includes(term)));
    } else {
      const hit = partial(q, norm);
      list = list.filter(s => [s.groupId, s.name, s.collection, s.libraryCategory].some(v => hit(v ?? "")));
    }
  }
  const total = list.length;
  const pg = pageQuery(c, total);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  return c.json({
    count: total,
    offset: pg.off,
    ...(pg.page ? { page: pg.page, totalPages: Math.ceil(total / pg.lim) } : {}),
    scenes: pickFields(list.slice(pg.off, pg.off + pg.lim), fieldsOf(c)),
  });
});

// event_* scenes grouped per story event — episode/prologue/epilogue/
// intermission/_e/_s suffixes are stripped to get the event id. Event
// names aren't in the source data, so the id is the identifier.
const eventGroups = memo(async (): Promise<Map<string, EventEntry>> => {
  const built = await getEvents();
  if (built.length) {
    // older dist builds omit libraryCategory on library events; backfill from scenes.json
    if (built.some((e) => e.source === "library" && !e.libraryCategory)) {
      const scenes = await getScenes().catch(() => [] as SceneIndexEntry[]);
      const byGid = new Map(scenes.map((s) => [s.groupId, s]));
      return new Map(
        built.map((e) => {
          const cat = e.libraryCategory ?? (e.source === "library" ? byGid.get(e.scenes[0])?.libraryCategory : undefined);
          return [e.id, cat ? { ...e, libraryCategory: cat } : e];
        }),
      );
    }
    return new Map(built.map((e) => [e.id, e]));
  }
  // legacy dist without events.json — group scenes on the fly
  return groupEventScenes(await getScenes());
});

app.get("/api/events", async (c) => {
  const { q } = c.req.query();
  let list = [...(await eventGroups()).values()];
  if (q) {
    const hit = partial(q, searchNorm);
    list = list.filter((e) => hit(e.id) || hit(e.title));
  }
  const total = list.length;
  const pg = pageQuery(c, total);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  return c.json({
    count: total,
    offset: pg.off,
    ...(pg.page ? { page: pg.page, totalPages: Math.ceil(total / pg.lim) } : {}),
    events: pickFields(list.slice(pg.off, pg.off + pg.lim), fieldsOf(c)),
  });
});

app.get("/api/events/:id", async (c) => {
  const id = c.req.param("id");
  if (!/^[\w-]+$/.test(id)) return c.json({ error: "invalid id" }, 400);
  const [eg, sceneIdx] = await Promise.all([eventGroups(), sceneIndex()]);
  const ev = eg.get(id);
  if (!ev) return c.json({ error: "not found" }, 404);
  return c.json(
    pickFields(
      {
        id: ev.id,
        title: ev.title,
        episodes: ev.episodes,
        totalLines: ev.totalLines,
        source: ev.source,
        ...(ev.libraryCategory ? { libraryCategory: ev.libraryCategory } : {}),
        scenes: ev.scenes.map((g) => ({
          groupId: g,
          name: sceneIdx.get(g)?.name ?? null,
          lines: sceneIdx.get(g)?.lines ?? 0,
        })),
      },
      fieldsOf(c),
    ),
  );
});


app.get("/api/scenes/:groupId", async (c) => {
  const gid = c.req.param("groupId");
  if (!/^[\w-]+$/.test(gid)) return c.json({ error: "invalid groupId" }, 400);
  const { page, limit, offset, around, radius, maxChapter } = c.req.query();
  if (maxChapter !== undefined) {
    if (!validChapter(maxChapter)) return c.json({ error: "invalid maxChapter" }, 400);
    if (!withinChapter((await getScenes()).find(s => s.groupId === gid), maxChapter))
      return c.json({ error: "scene outside chapter range" }, 404);
  }
  let body: string;
  try {
    body = await storage.readText(path.join("scenes", `${gid}.json`));
  } catch (e) {
    if (!isMissingFile(e)) throw e;
    return c.json({ error: "not found" }, 404);
  }
  const fields = fieldsOf(c);
  const paging = page !== undefined || limit !== undefined || offset !== undefined;
  if (around === undefined && radius === undefined && !paging && !fields && !wantsLang(c))
    return c.body(body, 200, { "Content-Type": "application/json" });

  const scene = JSON.parse(body);
  const count = scene.lines.length;
  if (around !== undefined) {
    if (paging) return c.json({ error: "around is mutually exclusive with paging" }, 400);
    const center = Number(around), r = Number(radius ?? 5);
    if (!/^\d+$/.test(around) || center >= count) return c.json({ error: "invalid around" }, 400);
    if (!/^\d+$/.test(radius ?? "5") || r > 25) return c.json({ error: "invalid radius" }, 400);
    const start = Math.max(0, center - r);
    return c.json(pickFields({ ...scene, count, offset: start, lines: scene.lines.slice(start, center + r + 1) }, fields));
  }
  if (radius !== undefined) return c.json({ error: "radius requires around" }, 400);
  if (!paging) return c.json(pickFields(scene, fields));
  const pg = pageQuery(c, count);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  const end = pg.off + pg.lim;
  return c.json(pickFields({
    ...scene, count, offset: pg.off, lines: scene.lines.slice(pg.off, end),
    ...(end < count ? { nextOffset: end } : {}),
  }, fields));
});

// every scene's dialogue reduced to speaker + text + normalized speaker,
// read once on first use — line search scans these, and routes that only
// need one scene's lines don't pay for the whole corpus. Per-line norm
// strings are replaced by a per-scene joined blob (see joinLines): 450k
// unique normalized strings took the isolate over the 128MB ceiling.
interface ScriptLine { s: string; ns: string; t: string; branch?: string; choice?: boolean; sub?: boolean }
// joint = normalized texts joined with \n (searchNorm strips whitespace,
// so \n can never appear inside a line or a normalized query), off[i] =
// start offset of line i. indexOf over joint + binary search replaces a
// full normalize pass on every search — ~15MB vs ~100MB of norm strings.
// Raw [speakerIdx, text] tuples are kept instead of line objects — 450k
// wrapper objects would cost ~25MB on their own.
interface SceneLines { sp: string[]; sns: string[]; l: [number, string][]; joint: string; off: Int32Array }
const joinLines = (sp: string[], l: [number, string][]): SceneLines => {
  let joint = "";
  const off = new Int32Array(l.length);
  l.forEach(([, t], i) => {
    off[i] = joint.length;
    joint += searchNorm(t) + "\n";
  });
  return { sp, sns: sp.map(norm), l, joint, off };
};
// offset → line index (largest start <= p)
const lineOf = (starts: Int32Array, p: number): number => {
  let lo = 0,
    hi = starts.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    starts[m] <= p ? (lo = m) : (hi = m - 1);
  }
  return lo;
};
const scriptCache = new Map<string, Promise<ScriptLine[]>>();
const getScript = (g: string): Promise<ScriptLine[]> => {
  let p = scriptCache.get(g);
  if (!p) {
    p = storage
      .readText(path.join("scenes", `${g}.json`))
      .then((raw) =>
        (JSON.parse(raw).lines ?? []).map((l: any) => ({
          s: l.speakerName ?? l.speaker ?? "",
          ns: norm(l.speakerName ?? l.speaker ?? ""),
          t: l.text ?? "",
          ...(l.branch ? { branch: l.branch, choice: l.window === "Choice" } : {}),
          // SubScenario rows are cutscene markers, not dialogue — kept here so
          // the index still matches the scene's lines[], flagged for readers
          ...(l.window === "SubScenario" ? { sub: true } : {}),
        })),
      )
      .catch((e) => (scriptCache.delete(g), Promise.reject(e)));
    scriptCache.set(g, p);
  }
  return p;
};
// build emits one shard per scene category (lines/<cat>.json) — a
// category-filtered search reads a single file, and even an unfiltered
// scan is 6 parallel fetches instead of thousands of scene reads. Speaker
// strings are deduped per scene; ns is normalized once on load and text
// norms live in each scene's joint blob — see SceneLines).
const LINE_CATS = [...SCENE_CATEGORIES, "etc"];
const shardCache = new Map<string, Promise<Map<string, SceneLines>>>();
const getShard = (cat: string): Promise<Map<string, SceneLines>> => {
  let p = shardCache.get(cat);
  if (!p) {
    p = storage
      .readText(path.join("lines", `${cat}.json`))
      .then((raw) => {
        const shard = JSON.parse(raw) as Record<string, { sp: string[]; l: [number, string][] }>;
        const m = new Map<string, SceneLines>();
        for (const [g, scene] of Object.entries(shard)) m.set(g, joinLines(scene.sp, scene.l));
        return m;
      })
      .catch(async (e) => {
        // a failed read is not a missing shard: falling through would cache a
        // partial corpus and answer searches with too few lines
        if (!isMissingFile(e)) throw e;
        // dists predating lines/ shards — read that category's scene files
        // directly (slower, same result). Re-dedupe speaker strings like
        // the shard format so speaker checks stay index-based
        const m = new Map<string, SceneLines>();
        const scenes = (await getScenes()).filter((s) => (s.category ?? "etc") === cat);
        await Promise.all(
          scenes.map((s) =>
            getScript(s.groupId)
              .then((ls) => {
                const sp: string[] = [];
                const idx = new Map<string, number>();
                for (const l of ls) if (!idx.has(l.s)) idx.set(l.s, sp.push(l.s) - 1);
                m.set(s.groupId, joinLines(sp, ls.map((l) => [idx.get(l.s)!, l.t])));
              })
              .catch((err) => {
                if (!isMissingFile(err)) throw err;
              }),
          ),
        );
        return m;
      })
      .catch((e) => (shardCache.delete(cat), Promise.reject(e)));
    shardCache.set(cat, p);
  }
  return p;
};
// unfiltered scans merge all shards once per app instance (the merged Map
// only holds references) instead of rebuilding 5.3k entries per request
let mergedLines: Promise<Map<string, SceneLines>> | undefined;
const getScripts = (category?: string): Promise<Map<string, SceneLines>> =>
  category
    ? getShard(category)
    : (mergedLines ??= Promise.all(LINE_CATS.map(getShard)).then((maps) => {
        const all = new Map<string, SceneLines>();
        for (const m of maps) for (const [g, s] of m) all.set(g, s);
        return all;
      }).catch((e) => ((mergedLines = undefined), Promise.reject(e))));

// scene → story event, for labelling hits
const eventOfScene = memo(async () => {
  const m = new Map<string, { id: string; title: string }>();
  for (const e of (await eventGroups()).values()) for (const g of e.scenes) m.set(g, { id: e.id, title: e.title });
  return m;
});

const sceneLabel = (s: SceneIndexEntry | undefined, ev?: { id: string; title: string }) => ({
  name: s?.name ?? null,
  category: s?.category ?? null,
  ...(s?.collection ? { collection: s.collection } : {}),
  ...(s?.nikke ? { nikke: s.nikke } : {}),
  ...(ev ? { event: ev } : {}),
});

// one event's whole script, episode by episode, paged on episodes — the
// "summarize this event" path without a get_scene call per episode
app.get("/api/events/:id/script", async (c) => {
  const id = c.req.param("id");
  if (!/^[\w-]+$/.test(id)) return c.json({ error: "invalid id" }, 400);
  const ev = (await eventGroups()).get(id);
  if (!ev) return c.json({ error: "not found" }, 404);
  const pg = pageQuery(c, ev.scenes.length);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  const ids = ev.scenes.slice(pg.off, pg.off + pg.lim);
  const idx = new Map((await getScenes()).map((s) => [s.groupId, s]));
  // a genuinely missing scene file is an empty episode — but a fetch
  // failure must surface as an error, or the truncated script gets
  // cached as a 200 for a full day
  const scripts = await Promise.all(
    ids.map((g) =>
      getScript(g).catch((e) => {
        if (isMissingFile(e)) return [] as ScriptLine[];
        throw e;
      }),
    ),
  );
  return c.json({
    id: ev.id,
    title: ev.title,
    count: ev.scenes.length,
    offset: pg.off,
    episodes: ids.map((g, i) => ({
      groupId: g,
      name: idx.get(g)?.name ?? null,
      // a flat text needs its branches marked, or every option's lines read as one story
      lines: scripts[i].filter((l) => !l.sub).map((l) => {
        const text = l.s && l.s !== "Narration" ? `${l.s}: ${l.t}` : l.t;
        return l.branch ? `[${l.choice ? "선택지 " : ""}${l.branch}] ${text}` : text;
      }),
    })),
  });
});

const validChapter = (v: string) => /^\d+$/.test(v) && Number.isSafeInteger(Number(v));
const withinChapter = (scene: SceneIndexEntry | undefined, cap?: string) =>
  cap === undefined || (scene?.category === "main" && scene.chapter != null && scene.chapter <= Number(cap));

type Quote = {
  groupId: string; line: number; speaker: string; text: string;
  previousSpeaker?: string; scene: ReturnType<typeof sceneLabel>;
};

function balanced(samples: Map<string, Quote[]>, limit: number) {
  const result: Quote[] = [];
  for (let index = 0; index < limit; index++) {
    for (const items of samples.values()) {
      if (items[index]) result.push(items[index]);
      if (result.length === limit) return result;
    }
  }
  return result;
}

const snapshotIndex = memo(() => storage.readJson<SnapshotIndex>("snapshots/index.json"));
const readSnapshot = async (id: string) => unpackSnapshot(await storage.readJson(`snapshots/${id}.json`));

function paged(c: Context, key: string, rows: unknown[], meta: object = {}, fields?: string[]) {
  const pg = pageQuery(c, rows.length);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  const limit = c.req.query("limit") || pg.page ? pg.lim : 50;
  return c.json({ ...meta, count: rows.length, offset: pg.off, [key]: pickFields(rows.slice(pg.off, pg.off + limit), fields) });
}

app.get("/api/snapshots", async c => {
  const index = await snapshotIndex().catch(() => null);
  if (!index) return c.json({ error: "snapshot index unavailable" }, 503);
  return paged(c, "snapshots", index.snapshots, {}, fieldsOf(c));
});

app.get("/api/snapshots/:id", async c => {
  const index = await snapshotIndex().catch(() => null);
  if (!index) return c.json({ error: "snapshot index unavailable" }, 503);
  const meta = index.snapshots.find(s => s.id === c.req.param("id"));
  if (!meta) return c.json({ error: "unknown snapshot" }, 404);
  const nikke = c.req.query("nikke");
  if (nikke !== undefined && !/^\d+$/.test(nikke)) return c.json({ error: "invalid nikke" }, 400);
  const rows = await readSnapshot(meta.id);
  return paged(c, "characters", nikke ? rows.filter(r => r.id === Number(nikke)) : rows, meta, fieldsOf(c));
});

app.get("/api/patches", async c => {
  const index = await snapshotIndex().catch(() => null);
  if (!index) return c.json({ error: "snapshot index unavailable" }, 503);
  const { to = index.snapshots[0]?.id, nikke } = c.req.query();
  const pos = index.snapshots.findIndex(s => s.id === to);
  const from = c.req.query("from") ?? index.snapshots[pos + 1]?.id;
  if (pos < 0 || (from !== undefined && !index.snapshots.some(s => s.id === from)))
    return c.json({ error: "unknown snapshot" }, 404);
  if (nikke !== undefined && !/^\d+$/.test(nikke)) return c.json({ error: "invalid nikke" }, 400);
  if (!from || from === to) return paged(c, "changes", [], { from: from ?? null, to }, fieldsOf(c));
  const [a, b] = await Promise.all([readSnapshot(from), readSnapshot(to)]);
  const filter = (r: SnapshotRow) => !nikke || r.id === Number(nikke);
  return paged(c, "changes", compareSnapshots(a.filter(filter), b.filter(filter)), { from, to }, fieldsOf(c));
});

app.get("/api/nikkes/:id/cv-history", async c => {
  const id = c.req.param("id");
  if (!/^\d+$/.test(id)) return c.json({ error: "numeric character id required" }, 400);
  const index = await snapshotIndex().catch(() => null);
  if (!index) return c.json({ error: "snapshot index unavailable" }, 503);
  const rows = index.credits[id];
  if (!rows) return c.json({ error: "not found" }, 404);
  return paged(c, "history", rows, { id: Number(id) }, fieldsOf(c));
});

app.get("/api/changes", async (c) => {
  const data = await storage.readJson<{ from: string; to: string; changes: unknown[] }>("changes.json").catch(() => null);
  if (!data || data.to !== characterData.syncedAt)
    return c.json({ error: "changes unavailable for this data release" }, 503);
  const count = data.changes.length;
  const pg = pageQuery(c, count);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  const limit = c.req.query("limit") || pg.page ? pg.lim : 50;
  return c.json({ from: data.from, to: data.to, count, offset: pg.off, changes: data.changes.slice(pg.off, pg.off + limit) });
});

app.get("/api/character-voice", async (c) => {
  const { speaker, maxChapter, withSpeaker } = c.req.query();
  const limit = Number(c.req.query("limit") ?? 18);
  if (!speaker || !norm(speaker)) return c.json({ error: "speaker required" }, 400);
  if (withSpeaker !== undefined && !norm(withSpeaker)) return c.json({ error: "invalid withSpeaker" }, 400);
  if (!Number.isInteger(limit) || limit < 1 || limit > 60) return c.json({ error: "invalid limit" }, 400);
  if (maxChapter !== undefined && !validChapter(maxChapter)) return c.json({ error: "invalid maxChapter" }, 400);
  const fam = truthy(c.req.query("family")) ? families.byName(speaker) : undefined;
  // scripts label an alternate version with its base name, so only the scenes
  // filed under the version itself are certain to be its lines
  const variant = fam ? undefined : characters.find(({ name }) =>
    name.ko && baseName(name.ko) !== name.ko && Object.values(name).some((v) => norm(v) === norm(speaker)));
  const variantNames = variant && new Set(Object.values(variant.name).map(norm));
  const names = new Set((fam ? families.names(fam) : [variant ? baseName(variant.name.ko!) : speaker]).map(norm));
  const [scenes, evOf, scripts] = await Promise.all([
    getScenes(), eventOfScene(), getScripts(maxChapter === undefined ? undefined : "main"),
  ]);
  const samples = new Map<string, Quote[]>();
  const endings = new Map<string, number>(), addresses = new Map<string, number>();
  const top = (counts: Map<string, number>) =>
    [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([text, count]) => ({ text, count }));
  let matchedLines = 0;
  for (const scene of scenes) {
    if (!withinChapter(scene, maxChapter)) continue;
    if (variantNames && !variantNames.has(norm(scene.nikke ?? ""))) continue;
    const { groupId, category = "etc" } = scene;
    const sc = scripts.get(groupId);
    if (!sc || !sc.sns.some(name => names.has(name))) continue;
    let best = -1;
    for (const [i, [si, text]] of sc.l.entries()) {
      if (!names.has(sc.sns[si]) || !text.trim()) continue;
      if (withSpeaker && (!i || sc.sns[sc.l[i - 1][0]] !== norm(withSpeaker))) continue;
      matchedLines++;
      for (const [ending] of text.matchAll(/[가-힣]{2,3}(?=[.!?…~]+|$)/g))
        endings.set(ending, (endings.get(ending) ?? 0) + 1);
      for (const [address] of text.matchAll(/[가-힣]{1,6}님|선배|후배|대장|지휘관|@UserName/g))
        addresses.set(address, (addresses.get(address) ?? 0) + 1);
      // Prefer a complete, medium-length utterance over a pause or a monologue.
      if (best < 0 || Math.abs(text.length - 36) < Math.abs(sc.l[best][1].length - 36)) best = i;
    }
    if (best < 0) continue;
    const items = samples.get(category) ?? [];
    if (items.length >= limit) continue;
    const [si, text] = sc.l[best];
    items.push({
      groupId, line: best, speaker: sc.sp[si], text,
      previousSpeaker: best ? sc.sp[sc.l[best - 1][0]] : undefined,
      scene: sceneLabel(scene, evOf.get(groupId)),
    });
    samples.set(category, items);
  }
  return c.json({ speaker, matchedLines, endings: top(endings), addresses: top(addresses), samples: balanced(samples, limit) });
});

// full-text search over dialogue; speaker narrows to one character (and,
// with family=1, every version of them)
app.get("/api/lines", async (c) => {
  const { q, speaker, category, maxChapter } = c.req.query();
  const { previousSpeaker, nextSpeaker, context } = c.req.query();
  const prev = norm(previousSpeaker ?? ""), next = norm(nextSpeaker ?? "");
  if (previousSpeaker !== undefined && !prev) return c.json({ error: "invalid previousSpeaker" }, 400);
  if (nextSpeaker !== undefined && !next) return c.json({ error: "invalid nextSpeaker" }, 400);
  if (context !== undefined && !/^[0-5]$/.test(context)) return c.json({ error: "invalid context" }, 400);
  const radius = Number(context ?? 0);
  const withSpeaker = norm(c.req.query("withSpeaker") ?? "");
  const exactSpeaker = truthy(c.req.query("exactSpeaker"));
  if (maxChapter !== undefined && !validChapter(maxChapter)) return c.json({ error: "invalid maxChapter" }, 400);
  if (c.req.query("withSpeaker") !== undefined && !withSpeaker) return c.json({ error: "invalid withSpeaker" }, 400);
  if (!q && !speaker) return c.json({ error: "q or speaker required" }, 400);
  // cheap validation happens before any data loading — bad page/limit or a
  // query that normalizes to nothing shouldn't read a single file
  const nq = q ? searchNorm(q) : "";
  const punctuation = q && !nq ? q.trim().replaceAll("…", "...") : "";
  const ns = speaker ? norm(speaker) : "";
  if ((!nq && !ns) || (q && !q.trim()) || (speaker && !ns)) return c.json({ error: "q or speaker required" }, 400);
  const page = c.req.query("page"), limit = c.req.query("limit"), offset = c.req.query("offset");
  for (const [k, v] of Object.entries({ page, limit, offset })) {
    if (v !== undefined && v !== "" && (!Number.isInteger(Number(v)) || Number(v) < (k === "offset" ? 0 : 1))) {
      return c.json({ error: `invalid ${k}` }, 400);
    }
  }
  const fam = speaker && !exactSpeaker && truthy(c.req.query("family")) ? families.byName(speaker) : undefined;
  const speakers = fam ? new Set(families.names(fam).map(norm)) : undefined;
  const [idx, evOf, scripts] = await Promise.all([
    sceneIndex(),
    eventOfScene(),
    getScripts(maxChapter !== undefined && !category ? "main" : category),
  ]);
  // count every match but only materialize hits inside the requested page
  const pg0 = { page: page ? Number(page) : undefined, limit: limit ? Number(limit) : undefined, offset: offset ? Number(offset) : undefined };
  type Row = { line: number; speaker: string; text: string };
  const hits: (Row & { groupId: string; before?: Row[]; after?: Row[] })[] = [];
  let count = 0;
  // always a page — unlike the other lists, the full result here is the whole
  // corpus (450k lines, ~78MB) for a query as short as one character
  const lim = pg0.limit ? Math.min(pg0.limit, 500) : 50;
  const off = pg0.page ? (pg0.page - 1) * lim : (pg0.offset ?? 0);
  const matchesSpeaker = (name: string) =>
    (!speaker || (speakers ? speakers.has(name) : exactSpeaker ? name === ns : name.includes(ns)))
    && (!withSpeaker || name !== withSpeaker);
  for (const [g, sc] of scripts) {
    if (!withinChapter(idx.get(g), maxChapter)) continue;
    if (speaker && !sc.sns.some(matchesSpeaker)) continue;
    if (withSpeaker && (!sc.sns.includes(withSpeaker) || !sc.l.some(([si]) => sc.sns[si] === withSpeaker))) continue;
    const record = (i: number) => {
      const [si, t] = sc.l[i];
      if (!matchesSpeaker(sc.sns[si] ?? "")) return;
      if (prev && (!i || sc.sns[sc.l[i - 1][0]] !== prev)) return;
      if (next && (i + 1 >= sc.l.length || sc.sns[sc.l[i + 1][0]] !== next)) return;
      if (punctuation && !t.replaceAll("…", "...").includes(punctuation)) return;
      if (count >= off && hits.length < lim) {
        const hit = { groupId: g, line: i, speaker: sc.sp[si] ?? "", text: t };
        if (!radius) hits.push(hit);
        else {
          // Keep raw positions, including markers. Only expand the returned page.
          const rows = (start: number, end: number) => sc.l.slice(start, end).map(([id, text], j) =>
            ({ line: start + j, speaker: sc.sp[id] ?? "", text }));
          hits.push({ ...hit, before: rows(Math.max(0, i - radius), i), after: rows(i + 1, i + 1 + radius) });
        }
      }
      count++;
    };
    if (nq) {
      // Advance by line even when its speaker is excluded.
      let pos = 0;
      while ((pos = sc.joint.indexOf(nq, pos)) !== -1) {
        const i = lineOf(sc.off, pos);
        record(i);
        pos = sc.off[i + 1] ?? sc.joint.length;
      }
    } else {
      for (let i = 0; i < sc.l.length; i++) record(i);
    }
  }
  const pg = pageQuery(c, count);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  return c.json({
    count,
    offset: pg.off,
    lines: hits.map((h) => ({ ...h, scene: sceneLabel(idx.get(h.groupId), evOf.get(h.groupId)) })),
  });
});

// Spine viewer assets per skin, with separately sourced burst cutscenes.
// stand entries get a `gif` link when a pre-rendered lobby animation exists.
app.get("/api/nikkes/:id/spine", async (c) => {
  const key = c.req.param("id");
  const found = resolveCharacter(key);
  if (Array.isArray(found)) return c.json(candidates(found));
  if (!found) return c.json({ error: "not found" }, 404);
  const [detail, gm, bgm] = await Promise.all([
    getDetail(found.id) as Promise<{ voices?: DetailVoice[] } | null>,
    getGifManifest().catch(() => ({} as GifManifest)),
    getBurstGifManifest().catch(() => ({} as GifManifest)),
  ]);
  const n = withBurstVoices(found, detail);
  const withGif = (sp: Nikke["spine"], skinIndex: number) =>
    sp?.stand
      ? { ...sp, stand: { ...sp.stand, gif: spineGif(gm, n.resourceId, skinIndex), gifs: spineGifs(gm, n.resourceId, skinIndex) } }
      : sp;
  return c.json({
    id: n.id,
    resourceId: n.resourceId,
    name: n.name,
    spine: withGif(n.spine, 0) ?? null,
    ...burstFields(n.burstCutscene ?? null, bgm, n.resourceId, 0),
    costumes: n.costumes.map((co) => ({
      id: co.id,
      skinIndex: co.skinIndex,
      name: co.name,
      spine: withGif(co.spine, co.skinIndex) ?? null,
      ...burstFields(co.burstCutscene ?? null, bgm, n.resourceId, co.skinIndex),
    })),
  });
});

// gif urls sit in <img> tags, where a candidate list only breaks the picture:
// when characters share the exact name, the first one stays the answer
const resolveGifCharacter = (key: string) => {
  const found = resolveCharacter(key);
  return Array.isArray(found) && Object.values(found[0]!.name).some((n) => norm(n) === norm(key)) ? found[0] : found;
};

// Pre-rendered lobby idle gif — the bytes live on jsDelivr (nikke-api-media),
// so this hands out a redirect rather than proxying them.
app.get("/api/nikkes/:id/spine.gif", async (c) => {
  const key = c.req.param("id");
  const found = resolveGifCharacter(key);
  if (Array.isArray(found)) return c.json(candidates(found));
  if (!found) return c.json({ error: "not found" }, 404);
  const skin = Number(c.req.query("skin") ?? "0");
  if (!Number.isInteger(skin) || skin < 0) return c.json({ error: "invalid skin" }, 400);
  const anim = c.req.query("anim") ?? "idle";
  if (!/^\w+$/.test(anim)) return c.json({ error: "invalid anim" }, 400);
  const gm = await getGifManifest().catch(() => null);
  if (!gm) return c.json({ error: "gif manifest unavailable — retry shortly" }, 503);
  const g = spineGif(gm, found.resourceId, skin, anim);
  if (!g) return c.json({ error: "no rendered gif for this skin" }, 404);
  return c.redirect(g.url, 302);
});

// Pre-rendered burst cutscene gif — same story as spine.gif: bytes live on
// jsDelivr (nikke-api-media/burst-gif), the API only redirects.
app.get("/api/nikkes/:id/burst.gif", async (c) => {
  const key = c.req.param("id");
  const found = resolveGifCharacter(key);
  if (Array.isArray(found)) return c.json(candidates(found));
  if (!found) return c.json({ error: "not found" }, 404);
  const skin = Number(c.req.query("skin") ?? "0");
  if (!Number.isInteger(skin) || skin < 0) return c.json({ error: "invalid skin" }, 400);
  const bgm = await getBurstGifManifest().catch(() => null);
  if (!bgm) return c.json({ error: "gif manifest unavailable — retry shortly" }, 503);
  const g = burstGif(bgm, found.resourceId, skin);
  if (!g) return c.json({ error: "no rendered gif for this skin" }, 404);
  return c.redirect(g.url, 302);
});

app.get("/api/nikkes/:id/burst", async (c) => {
  const key = c.req.param("id");
  const match = resolveCharacter(key);
  if (!match) return c.json({ error: "not found" }, 404);
  // started up front so the manifest and detail reads overlap
  const bgmP = getBurstGifManifest().catch(() => ({} as GifManifest));
  const voiced = async (n: Nikke) => withBurstVoices(n, await getDetail(n.id) as { voices?: DetailVoice[] } | null);
  const row = (n: Nikke, bgm: GifManifest) => ({
    id: n.id,
    resourceId: n.resourceId,
    name: n.name,
    ...burstFields(n.burstCutscene ?? null, bgm, n.resourceId, 0),
    costumes: n.costumes.map(co => ({ id: co.id, skinIndex: co.skinIndex, name: co.name, ...burstFields(co.burstCutscene ?? null, bgm, n.resourceId, co.skinIndex) })),
  });
  if (!Array.isArray(match)) {
    const [n, bgm] = await Promise.all([voiced(match), bgmP]);
    return c.json(pickFields(row(n, bgm), fieldsOf(c)));
  }
  const [ns, bgm] = await Promise.all([Promise.all(match.map(voiced)), bgmP]);
  return c.json({ count: ns.length, characters: pickFields(ns.map(n => row(n, bgm)), fieldsOf(c)) });
});

// every scene a character speaks in (all versions of them), most lines first
app.get("/api/nikkes/:id/appearances", async (c) => {
  const key = c.req.param("id");
  const n = resolveCharacter(key);
  if (Array.isArray(n)) return c.json(candidates(n));
  const fam = n ? families.of(n) : families.byName(key);
  if (!fam) return c.json({ error: "not found" }, 404);
  const { category, maxChapter } = c.req.query();
  if (maxChapter !== undefined && !validChapter(maxChapter)) return c.json({ error: "invalid maxChapter" }, 400);
  const speakers = new Set(families.names(fam).map(norm));
  const [idx, evOf, scripts] = await Promise.all([
    sceneIndex(),
    eventOfScene(),
    getScripts(maxChapter !== undefined && !category ? "main" : category),
  ]);
  const rows: { groupId: string; lines: number }[] = [];
  for (const [g, sc] of scripts) {
    if (!withinChapter(idx.get(g), maxChapter)) continue;
    const spoken = sc.l.filter(([si]) => speakers.has(sc.sns[si] ?? "")).length;
    if (spoken) rows.push({ groupId: g, lines: spoken });
  }
  rows.sort((a, b) => b.lines - a.lines);
  // events are what people browse by, so roll scenes up per event too
  const events = new Map<string, { id: string; title: string; scenes: number; lines: number }>();
  for (const r of rows) {
    const ev = evOf.get(r.groupId);
    if (!ev) continue;
    const e = events.get(ev.id) ?? { ...ev, scenes: 0, lines: 0 };
    e.scenes++;
    e.lines += r.lines;
    events.set(ev.id, e);
  }
  const pg = pageQuery(c, rows.length);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  return c.json({
    family: families.view(fam),
    count: rows.length,
    offset: pg.off,
    events: [...events.values()].sort((a, b) => b.lines - a.lines),
    scenes: rows.slice(pg.off, pg.off + pg.lim).map((r) => ({ ...r, ...sceneLabel(idx.get(r.groupId), evOf.get(r.groupId)) })),
  });
});

// --- story play order (curated in story-route.ts) ---

// main chapter (game number, as the game's scene list files them) → its scene groupIds in play order
const mainChapters = async () => {
  const m = new Map<number, { id: string; step: number }[]>();
  for (const s of await getScenes()) {
    if (s.category !== "main" || s.chapter == null) continue;
    m.set(s.chapter, [...(m.get(s.chapter) ?? []), { id: s.groupId, step: s.chapterStep ?? 0 }]);
  }
  return new Map([...m].map(([chapter, list]) => [chapter, list.sort((x, y) => x.step - y.step).map((x) => x.id)]));
};

async function storyRoute() {
  const [chapters, events, scenes] = await Promise.all([mainChapters(), eventGroups(), getScenes()]);
  const last = Math.max(-1, ...chapters.keys());
  // events and side stories the game data lacks can still be in the archive, under the guide's title
  const libraryByTitle = new Map([...events.values()].filter((v) => v.source === "library").map((v) => [searchNorm(v.title), v.id]));
  const extra = Array.from({ length: Math.max(0, last - ROUTE_COVERAGE_CHAPTER) }, (_, i) => ({ kind: "main" as const, chapter: ROUTE_COVERAGE_CHAPTER + 1 + i }));
  return [...STORY_ROUTE, ...extra, ...favoriteRouteEntries(scenes)].map((e, step) => {
    if (e.kind === "main") {
      const sc = chapters.get(e.chapter) ?? [];
      const note = e.chapter > ROUTE_COVERAGE_CHAPTER ? "가이드 범위 밖 — 이벤트 배치 정보 없음" : "note" in e ? e.note : undefined;
      return { step, kind: "main" as const, key: `chapter:${e.chapter}`, ids: [] as string[], chapter: e.chapter, title: `메인 ${e.chapter}챕터`, required: true, scenes: sc.length, firstScene: sc[0] ?? null, inData: sc.length > 0, ...(note ? { note } : {}) };
    }
    if (e.kind === "favorite") {
      return { step, kind: e.kind, key: e.sceneGroupId, ids: [e.sceneGroupId], title: e.title, nikke: e.nikke, required: false, scenes: 1, firstScene: e.sceneGroupId, inData: true, note: e.note };
    }
    // bonus episodes ship as their own "<id>_bNN" events — they belong to the same entry
    const found = e.ids.flatMap((id) => [id, ...[...events.keys()].filter((k) => k.startsWith(`${id}_b`) && /_b\d+$/.test(k))]).filter((id) => events.has(id));
    const library = e.kind === "affection" ? undefined : libraryByTitle.get(searchNorm(e.title));
    if (library) found.push(library);
    const affectionScenes = e.nikke ? scenes.filter((s) => s.category === "attractive" && s.nikke === e.nikke).length : 0;
    const inData = e.kind === "affection" ? affectionScenes > 0 : found.length > 0;
    return {
      step,
      kind: e.kind,
      key: e.ids[0] ?? `${e.kind}:${e.title}`,
      ids: found,
      title: e.title,
      ...(e.nikke ? { nikke: e.nikke } : {}),
      required: e.required,
      ...(e.importance ? { importance: e.importance } : {}),
      ...(e.kind === "affection" ? { scenes: affectionScenes } : { episodes: found.reduce((n, id) => n + (events.get(id)?.episodes ?? 0), 0) }),
      // archive-only entries have no event to look scenes up from in the game data
      ...(library && found.length === 1 ? { firstScene: events.get(library)?.scenes[0] ?? null } : {}),
      inData,
      ...(e.note || !inData ? { note: [e.note, inData ? "" : "이 API 데이터에는 스크립트가 없음"].filter(Boolean).join(" · ") } : {}),
    };
  });
}

app.get("/api/story/route", async (c) => {
  const entries = await storyRoute();
  const placed = new Set(entries.flatMap((e) => e.ids));
  const unplaced = [...(await eventGroups()).values()].filter((e) => !placed.has(e.id)).map((e) => ({ id: e.id, title: e.title, episodes: e.episodes }));
  return c.json({ sources: ROUTE_SOURCES, coverageChapter: ROUTE_COVERAGE_CHAPTER, count: entries.length, entries, unplaced });
});

// where to go next: after main chapter N (or a given route entry), skipping
// what was already read; `missed` lists required stories placed before that
// point that weren't marked read
app.get("/api/story/next", async (c) => {
  const { chapter, after } = c.req.query();
  const parts = (s: string) => s.split(",").map(searchNorm).filter(Boolean);
  const doneParts = parts(c.req.query("done") ?? "");
  const done = new Set(doneParts);
  // an empty ?limit= counts as absent, like the paged lists
  const limitN = Number(c.req.query("limit") || 5);
  if (!Number.isInteger(limitN) || limitN < 1) return c.json({ error: "invalid limit" }, 400);
  const limit = Math.min(limitN, 20);
  const requiredOnly = truthy(c.req.query("required"));
  const entries = await storyRoute();
  type Entry = (typeof entries)[number];
  // an entry is named by its key, any of its event ids, its title or (main) its chapter number
  const names = (e: Entry) => [e.key, ...e.ids, e.title, ...(e.kind === "main" ? [String(e.chapter)] : [])].map(searchNorm);
  // titles carry commas too ("NEW YEAR, NEW SWORD") — the split leaves such a
  // title as consecutive parts of `done`
  const spells = (title: string) => {
    const want = parts(title);
    return want.length > 1 && doneParts.some((_, i) => want.every((p, j) => doneParts[i + j] === p));
  };
  let pos: number;
  if (after) {
    const na = searchNorm(after);
    pos = entries.findIndex((e) => names(e).includes(na));
    if (pos < 0) return c.json({ error: `"${after}" is not on the route — use a title or event id from /api/story/route` }, 404);
  } else if (chapter != null && chapter !== "") {
    const n = Number(chapter);
    if (!Number.isInteger(n) || n < -1) return c.json({ error: "invalid chapter" }, 400);
    // -1 = nothing read yet; otherwise the main chapter itself
    pos = n === -1 ? -1 : entries.findIndex((e) => e.kind === "main" && e.chapter === n);
    if (n !== -1 && pos < 0) return c.json({ error: `chapter ${n} is not on the route` }, 404);
  } else {
    return c.json({ error: "chapter or after required" }, 400);
  }
  const isDone = (e: Entry) => names(e).some((n) => done.has(n)) || spells(e.title) || spells(e.key);
  const next = entries.slice(pos + 1).filter((e) => !isDone(e) && (!requiredOnly || e.required)).slice(0, limit);
  // only meaningful when the reader says what they've read
  const missed = done.size ? entries.slice(0, Math.max(pos, 0)).filter((e) => e.kind !== "main" && e.required && e.inData && !isDone(e)) : [];
  return c.json({ position: pos >= 0 ? entries[pos] : null, next, missed, sources: ROUTE_SOURCES });
});

// Bounded working set for neighboring map, tower and campaign requests.
const readShard = recentJson(file => storage.readJson(file), 8);
const towerIds = memo(async () => new Set((await catalogLists.get("towers")!()).map(t => t.stage_id)));
for (const route of libraryRoutes) {
  app.get(route.path, async c => {
    if (route.list) {
      const paging = pageQuery(c, 0);
      if ("error" in paging) return c.json({ error: paging.error }, 400);
    }
    const data = await readLibrary(readShard, towerIds, route, c.req.param("id"), c.req.query()).catch(() => null);
    if (!data) return c.json({ error: "library data unavailable" }, 503);
    if ("error" in data) return c.json({ error: data.error }, data.status);
    return "rows" in data ? paged(c, "rows", data.rows, data.meta, fieldsOf(c)) : c.json(data.detail);
  });
}

const campaignIndex = memo(() => storage.readJson<{ revision: string; missing: number[]; powerMismatch: number[] }>("campaign/index.json"));
const campaignModels = memo(() => storage.readJson<CatalogRow[]>("campaign/models.json"));
const campaignReverse = memo(() => storage.readJson<Record<number, number[]>>("campaign/reverse.json"));
for (const route of campaignRoutes) {
  app.get(route.path, async c => {
    const param = c.req.param("id");
    const unavailable = () => c.json({ error: "campaign data unavailable" }, 503);
    const absent = () => c.json({ error: "not found" }, 404);
    if (route.list) {
      const paging = pageQuery(c, 0);
      if ("error" in paging) return c.json({ error: paging.error }, 400);
    }
    const index = await campaignIndex().catch(() => null);
    if (!index) return unavailable();
    const { revision } = index;
    if (route.path.startsWith("/api/stages/")) {
      const stageId = await stageIdFromParam(param ?? "");
      if (!stageId || !(await loadStageMap()).has(stageId)) return absent();
      if (index.missing.includes(stageId)) return unavailable();
      const shard = await readShard<Record<number, Record<string, unknown>>>(
        "campaign/stage-" + Math.floor(stageId / 1000) + ".json").catch(() => null);
      const key = route.path.split("/").at(-1)!;
      const row = shard?.[stageId];
      if (!row || !(key in row)) return unavailable();
      const meta = { revision, stageId, powerMismatch: index.powerMismatch.includes(stageId) };
      return route.list ? paged(c, "rows", row[key] as unknown[], meta, fieldsOf(c))
        : c.json({ ...meta, [key]: row[key] });
    }
    const id = Number(param);
    if (param !== undefined && (!/^[1-9][0-9]*$/.test(param) || !Number.isSafeInteger(id))) return absent();
    if (route.path === "/api/monsters/:id/stages") {
      const reverse = await campaignReverse().catch(() => null);
      if (!reverse) return unavailable();
      if (!reverse[id]) return absent();
      const ids = new Set(reverse[id]);
      return paged(c, "rows", (await getStageRows()).filter(s => ids.has(s.id)),
        { revision, monsterId: id, missingStages: index.missing.length }, fieldsOf(c));
    }
    const models = await campaignModels().catch(() => null);
    if (!models) return unavailable();
    if (route.list) return paged(c, "rows", models, { revision }, fieldsOf(c));
    const model = models.find(r => r.id === id);
    return model ? c.json({ revision, model }) : absent();
  });
}

app.get("/api/stages", async (c) => {
  const { q, chapter, mode, limit, offset } = c.req.query();
  let list = await getStageRows();
  if (chapter) {
    const ch = Number(chapter);
    if (Number.isNaN(ch)) return c.json({ error: "invalid chapter" }, 400);
    list = list.filter((s) => s.chapter === ch);
  }
  if (mode) {
    const modeKey = norm(mode);
    list = list.filter(s => norm(s.mode) === modeKey);
  }
  if (q) {
    const nq = norm(q) && stageNorm(q); // separators only match nothing
    const names = await stageNames();
    list = nq ? list.filter(s => names.get(s)!.includes(nq)) : [];
  }
  const total = list.length;
  const pg = pageQuery(c, total);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  return c.json({
    count: total,
    offset: pg.off,
    ...(pg.page ? { page: pg.page, totalPages: Math.ceil(total / pg.lim) } : {}),
    stages: pickFields(list.slice(pg.off, pg.off + pg.lim), fieldsOf(c)),
  });
});

app.get("/api/stages/:id", async (c) => {
  const stageId = await stageIdFromParam(c.req.param("id"));
  const s = stageId == null ? null : (await loadStageMap()).get(stageId);
  if (!s) return c.json({ error: "not found" }, 404);
  return c.json(pickFields(s, fieldsOf(c)));
});

// BlablaLink's opt-in clear leaderboard — the lowest-combat squads that cleared
// this stage, across all servers. Live upstream data on the shared account:
// area_id is the lookup account's home server unless ?area= overrides it
// (same convention as the site's own rank panel). squad[].tid's last two
// digits are a skin slot, so character resolution normalizes to the base id.
// Personal fields stay out — the response only carries the public nickname.
app.get("/api/stages/:id/lineups", async (c) => {
  const stageId = await stageIdFromParam(c.req.param("id"));
  if (stageId == null) return c.json({ error: "not found" }, 404);
  try {
    const creds = accountCreds();
    if (!creds) return c.json({ error: "blabla credentials not configured" }, 503);
    const resolved = await resolveAccountArea(c);
    if ("error" in resolved) return areaFailure(c, resolved);
    const res = await gameApi("Game", "GetMainQuestClearRankList", {
      stage_id: stageId,
      area_id: resolved.areaId,
    });
    if (res.code === 1303001) return c.json({ error: "unknown stage" }, 404);
    if (res.code !== 0)
      return c.json({ error: res.msg ?? "upstream error", code: res.code }, 502);
    const { stageRef } = await loadProfileLookups();
    const lineups = (((res.data as any)?.list ?? []) as any[]).map((e) => ({
      rank: e.rank,
      nickname: e.nickname,
      areaId: e.area_id,
      clearedAt: e.cleared_at ? Number(e.cleared_at) : null,
      totalCombat: e.total_combat,
      squad: (e.squad ?? [])
        .map((s: any) => {
          // skin-suffixed tid (xxNN, NN>1) → base character id (xx01); an id
          // already in the map is kept as-is so nonstandard ids pass through
          const charId = byId.has(s.tid) ? s.tid : s.tid - (s.tid % 100) + 1;
          const n = byId.get(charId);
          return {
            slot: s.slot,
            character: n
              ? {
                  id: n.id,
                  resourceId: n.resourceId,
                  name: n.name.ko ?? n.name.en,
                  image: n.images.icon,
                }
              : { id: charId },
            skin: s.tid - charId,
            level: s.lv,
            combat: s.combat,
          };
        })
        .sort((a: any, b: any) => a.slot - b.slot),
      uuid: e.uuid,
    }));
    let list = lineups;
    const nikke = c.req.query("nikke");
    if (nikke) {
      const numeric = /^\d+$/.test(nikke) ? Number(nikke) : null;
      const nq = norm(nikke);
      const ids =
        numeric !== null
          ? null
          : new Set(
              characters
                .filter((ch) => nq && Object.values(ch.name ?? {}).some((nm) => norm(String(nm)).includes(nq)))
                .map((ch) => ch.id),
            );
      list = list.filter((e) =>
        e.squad.some((s: any) =>
          ids ? ids.has(s.character.id) : s.character.id === numeric || s.character.resourceId === numeric,
        ),
      );
    }
    const sort = c.req.query("sort") ?? "low";
    if (sort !== "low" && sort !== "high")
      return c.json({ error: "invalid sort — low|high" }, 400);
    if (sort === "high") list = [...list].sort((a, b) => b.totalCombat - a.totalCombat);
    return c.json({
      stage: stageRef(stageId) ?? { stageId },
      areaId: resolved.areaId,
      count: list.length,
      lineups: pickFields(list, fieldsOf(c)),
    });
  } catch (e) {
    return userException(c, e);
  }
});

// BlablaLink's public CDK redemption list — the /api/game/direct path needs
// no session or credentials. `active` = currently inside the validity window.
app.get("/api/codes", async (c) => {
  const res = await gameApiDirect("GetCdkRedemption").catch(() => null);
  if (!res) return c.json({ error: "upstream lookup failed" }, 502);
  if (res.code !== 0)
    return c.json({ error: res.msg ?? "upstream error", code: res.code }, 502);
  const now = Math.floor(Date.now() / 1000);
  const codes = (((res.data as any)?.cdk_redemption_list ?? []) as any[]).map(
    (e) => {
      const validStart = Number(e.valid_time_start) || null;
      const validEnd = Number(e.valid_time_end) || null;
      return {
        code: e.cdk,
        regions: String(e.intl_game_id ?? "")
          .split(",")
          .filter(Boolean),
        status: e.status,
        validStart,
        validEnd,
        displayUntil: e.display_time ? Number(e.display_time) : null,
        active:
          validStart != null && validEnd != null && validStart <= now && now <= validEnd,
      };
    },
  );
  return c.json({ count: codes.length, codes: pickFields(codes, fieldsOf(c)) });
});

app.get("/api/costumes", async (c) => {
  const { q, grade, nikke, limit, offset } = c.req.query();
  const scenes = await getScenes();
  let list = Object.entries(await getCostumeMap()).map(([tid, co]) =>
    costumeRow(Number(tid), co, scenes),
  );
  if (grade) list = list.filter((x) => norm(x.grade ?? "") === norm(grade));
  if (nikke) {
    list = list.filter((x) => {
      const ch = x.character;
      if (!ch) return false;
      if (/^\d+$/.test(nikke)) {
        const nId = Number(nikke);
        if (ch.id === nId || ch.resourceId === nId) return true;
      }
      return matchesAny(Object.values(ch.name), nikke);
    });
  }
  if (q) list = matchName(list, q);
  const total = list.length;
  const pg = pageQuery(c, total);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  const fields = fieldsOf(c);
  return c.json({
    count: total,
    offset: pg.off,
    ...(pg.page ? { page: pg.page, totalPages: Math.ceil(total / pg.lim) } : {}),
    costumes: pickFields(await withCostumeGifs(list.slice(pg.off, pg.off + pg.lim), fields), fields),
  });
});

// single-costume rows carry that costume's own voice set — voice lines
// tagged costumeIndex == the costume's skinIndex, from the owner's detail
// file. Costumes without unique lines get voices: [].
const costumeWithVoices = async <T extends object>(tid: number, row: T) => {
  const owner = costumeOwner.get(tid);
  const detail = owner ? ((await readDetail(owner.nikke.id)) as { voices?: DetailVoice[] } | null) : null;
  const voices = (detail?.voices ?? []).filter((v) => v.costumeIndex === owner?.costume.skinIndex);
  const burst = (row as { burstCutscene?: BurstCutscene | null }).burstCutscene;
  const own = burstVoiceFor(detail?.voices, owner?.costume.skinIndex ?? 0);
  const baseV = burstVoiceFor(detail?.voices, 0);
  const enriched = burst && owner ? { ...burst, voice: { burst: own.burst ?? baseV.burst, ready: own.ready ?? baseV.ready, full: own.full ?? baseV.full } } : burst;
  return { ...row, burstCutscene: enriched ?? null, voices };
};

app.get("/api/costumes/:id", async (c) => {
  const id = c.req.param("id");
  const fields = fieldsOf(c);
  const scenes = await getScenes();
  const one = async (row: ReturnType<typeof costumeRow>) => {
    // only these come from the owner's detail file; other fields don't wait on it
    const needDetail = !fields || fields.some((f) => /^(voices|burstCutscene)(\.|$)/.test(f));
    const full = needDetail ? await costumeWithVoices(row.id, row).catch(() => null) : row;
    return full ? c.json(pickFields((await withCostumeGifs([full], fields))[0], fields)) : c.json(DETAIL_DOWN, 503);
  };
  // numeric: costume tid lookup; otherwise name match like /api/nikkes/:id
  if (/^\d+$/.test(id)) {
    const co = (await getCostumeMap())[id];
    if (!co) return c.json({ error: "not found" }, 404);
    return one(costumeRow(Number(id), co, scenes));
  }
  const hits = matchName(
    Object.entries(await getCostumeMap()).map(([tid, co]) => costumeRow(Number(tid), co, scenes)),
    id,
  );
  if (hits.length === 1) return one(hits[0]);
  if (hits.length > 1) return c.json({ count: hits.length, costumes: pickFields(await withCostumeGifs(hits, fields), fields) });
  return c.json({ error: "not found" }, 404);
});

// ItemEquipTable_{locale}.json — equip stats, option-slot rates, reroll
// costs and the (localized) flavor text; equip_item_map only has names
interface EquipTableRecord {
  id: number;
  name_localkey?: string;
  description_localkey?: string;
  stat?: { stat_type?: string; stat_value?: number }[];
  option_slot?: { option_slot?: number; option_slot_success_ratio?: number }[];
  option_cost?: number;
  option_change_cost?: number;
  option_lock_cost?: number;
}
let equipTables: {
  byId: Map<number, EquipTableRecord>;
  desc: Map<number, Record<string, string>>;
} | null = null;
const loadEquipTables = memo(async () => {
  if (!equipTables) {
    const byId = new Map<number, EquipTableRecord>();
    const desc = new Map<number, Record<string, string>>();
    const [ko, en, ja] = await Promise.all(
      ["ko", "en", "ja"].map(async (l) => {
        const t = await loadDistJson<EquipTableRecord[] | { records?: EquipTableRecord[] }>(
          `tables/ItemEquipTable_${l}.json`,
        );
        return Array.isArray(t) ? t : (t.records ?? []);
      }),
    );
    for (const r of ko) byId.set(r.id, r);
    for (const [i, tbl] of [ko, en, ja].entries()) {
      const l = ["ko", "en", "ja"][i];
      for (const r of tbl) {
        if (r.description_localkey) {
          const d = desc.get(r.id) ?? {};
          d[l] = r.description_localkey.replace(/_x000D_/g, "").trim();
          desc.set(r.id, d);
        }
      }
    }
    equipTables = { byId, desc };
  }
  return equipTables;
});

// normalized rows served by /api/equips
const equipRow = (tid: number, item: any, tbl?: Awaited<ReturnType<typeof loadEquipTables>>) => {
  const r = tbl?.byId.get(tid);
  const stats = Object.fromEntries(
    (r?.stat ?? []).filter((s) => s.stat_type && s.stat_type !== "None").map((s) => [s.stat_type, s.stat_value ?? 0]),
  );
  const optionSlots = (r?.option_slot ?? [])
    .map((s, i) => ({ slot: i + 1, success: (s.option_slot_success_ratio ?? 0) / 10000 }))
    .filter((s) => s.success > 0);
  return {
    id: tid,
    name: item.name ?? null,
    class: item.class ?? null,
    rare: item.rare ?? null,
    slot: item.slot ?? null,
    icon: item.icon ?? null,
    stats: Object.keys(stats).length ? stats : null,
    optionSlots: optionSlots.length ? optionSlots : null,
    costs:
      r && (r.option_cost || r.option_change_cost || r.option_lock_cost)
        ? { open: r.option_cost ?? 0, change: r.option_change_cost ?? 0, lock: r.option_lock_cost ?? 0 }
        : null,
    description: tbl?.desc.get(tid) ?? null,
  };
};
const optionRow = (oid: number, o: any) => ({
  id: oid,
  groupId: o.groupId ?? null,
  rank: o.rank ?? null,
  name: o.name ?? null,
});
const matchName = <T extends { name?: any }>(list: T[], q: string) =>
  list.filter((x) => matchesAny(Object.values(x.name ?? {}), q));

// static /options must be registered before /:id — the param route would
// otherwise swallow it as id="options"
app.get("/api/equips/options", async (c) => {
  const { q, groupId, rank, limit, offset } = c.req.query();
  await loadEquipMaps();
  let list = Object.entries(equipOptionMap ?? {}).map(([oid, o]) => optionRow(Number(oid), o));
  if (groupId) {
    const g = Number(groupId);
    if (Number.isNaN(g)) return c.json({ error: "invalid groupId" }, 400);
    list = list.filter((x) => x.groupId === g);
  }
  if (rank) {
    const r = Number(rank);
    if (Number.isNaN(r)) return c.json({ error: "invalid rank" }, 400);
    list = list.filter((x) => x.rank === r);
  }
  if (q) list = matchName(list, q);
  const total = list.length;
  const pg = pageQuery(c, total);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  return c.json({
    count: total,
    offset: pg.off,
    ...(pg.page ? { page: pg.page, totalPages: Math.ceil(total / pg.lim) } : {}),
    options: pickFields(list.slice(pg.off, pg.off + pg.lim), fieldsOf(c)),
  });
});

app.get("/api/equips/options/:id", async (c) => {
  const id = c.req.param("id");
  if (!/^\d+$/.test(id)) return c.json({ error: "invalid id" }, 400);
  await loadEquipMaps();
  const o = equipOptionMap?.[id];
  if (!o) return c.json({ error: "not found" }, 404);
  return c.json(pickFields(optionRow(Number(id), o), fieldsOf(c)));
});

app.get("/api/equips", async (c) => {
  const { q, class: cls, rare, slot, limit, offset } = c.req.query();
  const [tbl] = await Promise.all([loadEquipTables(), loadEquipMaps()]);
  let list = Object.entries(equipItemMap ?? {}).map(([tid, item]) => equipRow(Number(tid), item, tbl));
  if (cls) list = list.filter((x) => norm(x.class ?? "") === norm(cls));
  if (rare) list = list.filter((x) => norm(x.rare ?? "") === norm(rare));
  if (slot) list = list.filter((x) => norm(x.slot ?? "") === norm(slot));
  if (q) list = matchName(list, q);
  const total = list.length;
  const pg = pageQuery(c, total);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  return c.json({
    count: total,
    offset: pg.off,
    ...(pg.page ? { page: pg.page, totalPages: Math.ceil(total / pg.lim) } : {}),
    equips: pickFields(list.slice(pg.off, pg.off + pg.lim), fieldsOf(c)),
  });
});

app.get("/api/equips/:id", async (c) => {
  const id = c.req.param("id");
  if (!/^\d+$/.test(id)) return c.json({ error: "invalid id" }, 400);
  const [tbl] = await Promise.all([loadEquipTables(), loadEquipMaps()]);
  const item = equipItemMap?.[id];
  if (!item) return c.json({ error: "not found" }, 404);
  return c.json(pickFields(equipRow(Number(id), item, tbl), fieldsOf(c)));
});

// normalized row served by /api/avatars — avatar_map iconId -> resource+costume
// joined with the character list for owner + resolved icon image
const avatarRow = (iconId: number, a: { resourceId: number; costumeIndex: number }) => {
  const n = byResourceId.get(a.resourceId);
  const costume = n && a.costumeIndex > 0 ? n.costumes.find((co) => co.skinIndex === a.costumeIndex) : undefined;
  return {
    iconId,
    resourceId: a.resourceId,
    costumeIndex: a.costumeIndex,
    image: costume?.images.icon ?? n?.images.icon ?? null,
    character: n ? { id: n.id, resourceId: n.resourceId, name: n.name, rarity: n.rarity } : null,
  };
};

app.get("/api/avatars", async (c) => {
  const { q, resourceId, orphans, limit, offset } = c.req.query();
  await loadNameCodeMap();
  let list = Object.entries(avatarMap ?? {}).map(([k, a]) => avatarRow(Number(k), a));
  if (resourceId) {
    const r = Number(resourceId);
    if (Number.isNaN(r)) return c.json({ error: "invalid resourceId" }, 400);
    list = list.filter((x) => x.resourceId === r);
  }
  if (orphans === "true") list = list.filter((x) => x.character === null);
  if (q) list = list.filter((x) => x.character && matchesAny(Object.values(x.character.name), q));
  const total = list.length;
  const pg = pageQuery(c, total);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  return c.json({
    count: total,
    offset: pg.off,
    ...(pg.page ? { page: pg.page, totalPages: Math.ceil(total / pg.lim) } : {}),
    avatars: pickFields(list.slice(pg.off, pg.off + pg.lim), fieldsOf(c)),
  });
});

app.get("/api/avatars/:iconId", async (c) => {
  const id = c.req.param("iconId");
  if (!/^\d+$/.test(id)) return c.json({ error: "invalid iconId" }, 400);
  await loadNameCodeMap();
  const a = avatarMap?.[id];
  if (!a) return c.json({ error: "not found" }, 404);
  return c.json(pickFields(avatarRow(Number(id), a), fieldsOf(c)));
});

// only a file the data doesn't have is a 404 — an id the lists hand out must
// not look deleted because one read failed
const readFailure = (c: Context, e: unknown) =>
  isMissingFile(e) ? c.json({ error: "not found" }, 404) : c.json({ error: "data unavailable — retry shortly" }, 503);

app.get("/api/favorites", async (c) => {
  const { q, rare, nikke } = c.req.query();
  let list = await getFavorites();
  if (rare) list = list.filter((x) => x.rare?.toLowerCase() === rare.toLowerCase());
  if (nikke) {
    list = list.filter(
      (x) =>
        String(x.nameCode) === nikke ||
        String(x.character?.id) === nikke ||
        matchesAny(Object.values(x.character?.name ?? {}), nikke),
    );
  }
  if (q) list = matchName(list, q);
  const total = list.length;
  const pg = pageQuery(c, total);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  return c.json({
    count: total,
    offset: pg.off,
    ...(pg.page ? { page: pg.page, totalPages: Math.ceil(total / pg.lim) } : {}),
    favorites: pickFields(list.slice(pg.off, pg.off + pg.lim), fieldsOf(c)),
  });
});

app.get("/api/favorites/:id", async (c) => {
  const id = c.req.param("id");
  if (!/^\d+$/.test(id)) return c.json({ error: "invalid id" }, 400);
  let body: string;
  try {
    body = await storage.readText(path.join("favorites", `${id}.json`));
  } catch (e) {
    return readFailure(c, e);
  }
  const fields = fieldsOf(c);
  if (fields || wantsLang(c)) return c.json(pickFields(JSON.parse(body), fields));
  return c.body(body, 200, { "Content-Type": "application/json" });
});

app.get("/api/cubes", async (c) => {
  const { q } = c.req.query();
  let list = await getCubes();
  if (q) list = matchName(list, q);
  const total = list.length;
  const pg = pageQuery(c, total);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  return c.json({
    count: total,
    offset: pg.off,
    ...(pg.page ? { page: pg.page, totalPages: Math.ceil(total / pg.lim) } : {}),
    cubes: pickFields(list.slice(pg.off, pg.off + pg.lim), fieldsOf(c)),
  });
});

app.get("/api/cubes/:id", async (c) => {
  const id = c.req.param("id");
  if (!/^\d+$/.test(id)) return c.json({ error: "invalid id" }, 400);
  let body: string;
  try {
    body = await storage.readText(path.join("cubes", `${id}.json`));
  } catch (e) {
    return readFailure(c, e);
  }
  const fields = fieldsOf(c);
  if (fields || wantsLang(c)) return c.json(pickFields(JSON.parse(body), fields));
  return c.body(body, 200, { "Content-Type": "application/json" });
});

app.get("/api/tables", async (c) => {
  try {
    const files = await storage.list("tables");
    return c.json({ files });
  } catch {
    // a failed manifest read is not "no tables" — a 200 with an empty list
    // would be edge-cached for a day. 503 skips the cache middleware.
    return c.json({ error: "table list unavailable — retry shortly" }, 503);
  }
});

app.get("/api/tables/:file", async (c) => {
  const file = c.req.param("file");
  if (!/^[\w.-]+\.json$/.test(file)) return c.json({ error: "invalid file" }, 400);
  try {
    const body = await storage.readText(path.join("tables", file));
    // ?offset/&limit= page top-level arrays and {records:[]} tables —
    // the raw tables are up to ~8k rows, too large for a single MCP
    // tool response
    const off = c.req.query("offset"), lim = c.req.query("limit");
    if (off != null || lim != null) {
      const data = JSON.parse(body);
      const rows = Array.isArray(data) ? data : (data as { records?: unknown[] })?.records;
      if (!Array.isArray(rows)) return c.json({ error: "not a list table" }, 400);
      const pg = pageQuery(c, rows.length);
      if ("error" in pg) return c.json({ error: pg.error }, 400);
      return c.json({
        count: rows.length,
        offset: pg.off,
        rows: pickFields(rows.slice(pg.off, pg.off + pg.lim), fieldsOf(c)),
      });
    }
    if (wantsLang(c)) return c.json(JSON.parse(body));
    return c.body(body, 200, { "Content-Type": "application/json" });
  } catch (e) {
    return readFailure(c, e);
  }
});

// 지휘부 기록실 — the in-game archive browser's own hierarchy: album
// categories → archive events → progress groups → scenes. scene_archive_list
// is the same table plus event dates, merged here by entry id.
// Tables are per-locale like scenes; ?lang= picks the file.
type ArchiveSection = {
  id: number | null;
  subCategoryId: number | null;
  name: string | null;
  thumbnail: string | null;
  eventId: number | null;
  eventName: string | null;
  uiPrefab: string | null;
};
const archiveCache = new Map<string, Promise<unknown[]>>();
const emptyIfMissing = (e: unknown) => {
  if (isMissingFile(e)) return [];
  throw e;
};
const getArchives = (lang: string) => {
  let p = archiveCache.get(lang);
  if (!p) {
    p = (async () => {
      const [archives, sceneArchives] = await Promise.all([
        // a locale the data doesn't ship is empty; a failed read is not
        storage.readText(path.join("tables", `archive_list_${lang}.json`)).then(JSON.parse).catch(emptyIfMissing),
        storage.readText(path.join("tables", `scene_archive_list_${lang}.json`)).then(JSON.parse).catch(emptyIfMissing),
      ]);
      const dateById = new Map<number, { start: string | null; end: string | null }>();
      const dateByEvent = new Map<number, { start: string | null; end: string | null }>();
      for (const e of sceneArchives as any[]) {
        const ev = e.record_main_archive_event_id?.event?.value;
        const d = { start: ev?.event_start_date ?? null, end: ev?.event_end_date ?? null };
        dateById.set(e.id, d);
        const v = e.record_main_archive_event_id?.value;
        if (v != null) dateByEvent.set(v, d);
      }
      return (archives as any[]).map((e) => {
        const main = e.record_main_archive_event_id ?? {};
        const ev = main.event ?? {};
        const kids = ev.child?.value ?? [];
        const dates = dateById.get(e.id) ?? dateByEvent.get(main.value);
        return {
          id: e.id,
          eventId: main.value ?? null,
          type: ev.value?.event_system_type ?? kids[0]?.value?.event_system_type ?? null,
          ...(dates && (dates.start || dates.end) ? { startDate: dates.start, endDate: dates.end } : {}),
          children: kids.map((k: any) => {
            // shape A wraps nodes in {value:…}; the 1000xxx entries (shape B)
            // keep the same fields flat under album.scene
            const sc = k.story?.album?.scene;
            const scv: any = sc?.value ?? sc;
            // shape A: scenes live in sc.sub_category_id (sibling of sc.value,
            // where sub_category_id is just the numeric id); shape B puts the
            // {value,scenes} holder inside the flat scene record
            const sub: any =
              sc?.sub_category_id && typeof sc.sub_category_id === "object"
                ? sc.sub_category_id
                : scv?.sub_category_id;
            const scenes = (sub?.scenes?.value ?? []).map((s: any) => ({
              groupId: s.value?.scenario_group_id ?? null,
              name: s.scenario_name_localkey?.scenario_name ?? null,
            }));
            const section: ArchiveSection | null = scv
              ? {
                  id: scv.id ?? null,
                  subCategoryId:
                    sub?.value ?? (typeof scv?.sub_category_id === "number" ? scv.sub_category_id : null),
                  name: sc?.sub_category_name_localkey?.chapter_name ?? scv.sub_category_name_localkey?.chapter_name ?? null,
                  thumbnail: scv.sub_category_thumbnail ?? null,
                  eventId: scv.event_id ?? null,
                  eventName: scv.event_name_localkey ?? null,
                  uiPrefab: scv.ui_prefab ?? null,
                }
              : null;
            return {
              id: k.value?.id ?? null,
              type: k.value?.event_system_type ?? null,
              order: k.value?.archive_story_progress_group_order ?? null,
              progressLocale: k.value?.archive_story_progress_locale ?? null,
              album: k.story?.value
                ? { id: k.story.value.id ?? null, name: k.story.name_value ?? null, categoryGroup: k.story.value.album_category_group ?? null }
                : null,
              section,
              ...(scenes[0]?.groupId ? { event: eventIdOf(scenes[0].groupId) } : {}),
              scenes,
            };
          }),
        };
      });
    })().catch((e) => (archiveCache.delete(lang), Promise.reject(e)));
    archiveCache.set(lang, p);
  }
  return p;
};

app.get("/api/archives", async (c) => {
  const lang = c.req.query("lang") ?? "ko";
  if (!LOCALES.has(lang)) return c.json({ error: "invalid lang" }, 400);
  let list = await getArchives(lang).catch(() => null);
  if (!list) return c.json({ error: "archives unavailable — retry shortly" }, 503);
  const type = c.req.query("type");
  if (type) list = list.filter((a: any) => a.type && norm(a.type) === norm(type));
  const total = list.length;
  const pg = pageQuery(c, total);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  return c.json({
    count: total,
    offset: pg.off,
    ...(pg.page ? { page: pg.page, totalPages: Math.ceil(total / pg.lim) } : {}),
    archives: pickFields(list.slice(pg.off, pg.off + pg.lim), fieldsOf(c)),
  });
});

app.get("/api/archives/:id", async (c) => {
  const lang = c.req.query("lang") ?? "ko";
  if (!LOCALES.has(lang)) return c.json({ error: "invalid lang" }, 400);
  const id = c.req.param("id");
  if (!/^\d+$/.test(id)) return c.json({ error: "invalid id" }, 400);
  const list = await getArchives(lang).catch(() => null);
  if (!list) return c.json({ error: "archives unavailable — retry shortly" }, 503);
  const a = list.find((x: any) => x.id === Number(id));
  if (!a) return c.json({ error: "not found" }, 404);
  return c.json(pickFields(a, fieldsOf(c)));
});

// 유실물 — library lost_relics/event_lost_relics scenes. The game files them
// as named collectible sets (어느 남자의 수기, OLD TALES 유실물 …), so the
// list rolls scenes up per collection too.
const RELIC_CATEGORIES = new Set(["lost_relics", "event_lost_relics"]);

app.get("/api/relics", async (c) => {
  const { q, category, collection } = c.req.query();
  let list = (await getScenes()).filter((s) => RELIC_CATEGORIES.has(s.libraryCategory ?? ""));
  if (category) {
    if (!RELIC_CATEGORIES.has(category)) {
      return c.json({ error: `category must be one of: ${[...RELIC_CATEGORIES].join(", ")}` }, 400);
    }
    list = list.filter((s) => s.libraryCategory === category);
  }
  if (collection) list = list.filter((s) => matchesAny([s.collection], collection));
  if (q) list = list.filter((s) => matchesAny([s.groupId, s.name, s.collection], q));
  const collections = new Map<string, { name: string; libraryCategory?: string; scenes: number; lines: number }>();
  for (const s of list) {
    const key = s.collection ?? "";
    const e = collections.get(key) ?? { name: key, libraryCategory: s.libraryCategory, scenes: 0, lines: 0 };
    e.scenes++;
    e.lines += s.lines ?? 0;
    collections.set(key, e);
  }
  const total = list.length;
  const pg = pageQuery(c, total);
  if ("error" in pg) return c.json({ error: pg.error }, 400);
  return c.json({
    count: total,
    offset: pg.off,
    ...(pg.page ? { page: pg.page, totalPages: Math.ceil(total / pg.lim) } : {}),
    collections: [...collections.values()],
    relics: pickFields(list.slice(pg.off, pg.off + pg.lim), fieldsOf(c)),
  });
});

// static /api/user/nikke must be registered before /api/user/:blablaid — the
// param route would otherwise swallow it as blablaid="nikke"
app.get("/api/user", userProfile);
app.get("/api/user/nikke", userNikkeList);
app.get("/api/user/nikke/:nameOrId", userNikkeDetail);
app.get("/api/user/nikke-builds", userNikkeBuilds);
app.get("/api/user/roster", userRoster);
app.get("/api/user/:blablaid", userProfile);
app.get("/api/user/:blablaid/nikke", userNikkeList);
app.get("/api/user/:blablaid/nikke/:nameOrId", userNikkeDetail);
app.get("/api/user/:blablaid/nikke-builds", userNikkeBuilds);
app.get("/api/user/:blablaid/roster", userRoster);

class UserUpstreamError extends Error {
  constructor(readonly code: number) { super("upstream lookup failed"); }
}

const userUpstreamFailure = (c: Context, code?: number) =>
  c.json({ error: "upstream lookup failed", code: Number.isFinite(code) ? code : undefined }, 502);

// same-id accounts can exist on several servers — when the probe can't pick
// one, ask for ?area= instead of serving the wrong person's profile
const areaFailure = (c: Context, resolved: Extract<AreaResolution, { error: true }>) =>
  resolved.invalid
    ? c.json({ error: "unsupported area" }, 400)
    : resolved.areas
    ? c.json({ error: "openid exists on multiple servers — pass ?area=", areas: resolved.areas }, 409)
    : userUpstreamFailure(c, resolved.code);

const userException = (c: Context, error: unknown) =>
  error instanceof BlaCredentialsUnavailable
    ? c.json({ error: "blabla credentials not configured" }, 503)
    : userUpstreamFailure(c, error instanceof UserUpstreamError ? error.code : undefined);

const publicOutpost = (response: { code: number; data: unknown }) =>
  response.code === 0 ? ((response.data as any)?.outpost_info ?? null) : null;

async function userProfile(c: Context) {
  const q = openidInput(c);
  const target = decodeOpenid(q);
  if (!target) return c.json({ error: "invalid blablaid" }, 400);
  try {
    const resolved = await resolveAreaId(c, target.intlOpenId);
    if ("error" in resolved) return areaFailure(c, resolved);
    const areaId = resolved.areaId;
    const body = { intl_open_id: target.intlOpenId, nikke_area_id: areaId };
    const [basic, outpost, { charRef, avatarRef, stageRef, recycles }] = await Promise.all([
      gameApi("Game", "GetUserProfileBasicInfo", body),
      gameApi("Game", "GetUserProfileOutpostInfo", body).catch(() => null),
      loadProfileLookups(),
    ]);
    if (basic.code !== 0) return userUpstreamFailure(c, basic.code);

    const bi = (basic.data as any)?.basic_info ?? {};
    const op = outpost ? publicOutpost(outpost) : null;

    const corporations: Record<string, number> = {};
    for (const x of bi.corporation_character_counts ?? []) {
      corporations[CORP_NAMES[x.corporation_type] ?? `TYPE_${x.corporation_type}`] = x.count;
    }

    return c.json({
      intlOpenId: target.intlOpenId,
      areaId,
      profile: {
        nickname: bi.nickname ?? bi.role_name,
        level: bi.lv,
        icon: avatarRef(bi.icon_id),
        iconIsPrism: !!bi.is_icon_prism,
        avatarFrame: bi.avatar_frame ?? 0,
        teamCombat: bi.team_combat,
        gsn: bi.gsn,
        nikkeCount: bi.character_count,
        costumeCount: bi.character_costume_count,
        campaign: {
          normal: stageRef(bi.progress_normal_campaign),
          hard: stageRef(bi.progress_hard_campaign),
          easy: stageRef(bi.progress_easy_campaign),
        },
        towers: {
          tribe: bi.progress_tribe_tower,
          tetra: bi.progress_tetra_tower,
          elysion: bi.progress_elysion_tower,
          missilis: bi.progress_missilis_tower,
          pilgrim: bi.progress_pilgrim_tower,
        },
        corporations,
        currencies: bi.currencies ?? [],
        overclock: {
          currentSubSeasonHighScore: bi.sim_room_overclock_current_sub_season_high_score,
          latestSeasonHighScore: bi.sim_room_overclock_latest_season_high_score,
          history: (bi.sim_room_overclock_high_score_history ?? []).map((h: any) => ({
            season: h.season,
            optionLevel: h.option_level,
            options: h.option_list ?? [],
          })),
        },
        profileTeam: (bi.profile_team ?? [])
          .map((t: any) => ({ slot: t.slot, character: charRef(t.name_code) }))
          .sort((a: any, b: any) => a.slot - b.slot),
        isBanned: !!bi.is_banned,
        createdAt: Number(bi.created_at) || null,
        lastActionAt: Number(bi.last_action_at) || null,
      },
      outpost: op == null ? null : op.is_hide ? { isHidden: true } : {
        infraCoreLevel: op?.infra_core_level,
        outpostBattleLevel: op?.outpost_battle_level,
        synchroLevel: op?.synchro_level,
        synchroSlotsUsed: op?.synchro_nonempty_slot_count,
        jukeboxCount: op?.jukebox_count,
        tacticAcademy: { class: op?.tactic_academy_class, lesson: op?.tactic_academy_lesson },
        recycleRoom: (op?.recycle_room_researches ?? []).map((r: any) => ({
          tid: r.tid,
          type: recycles.get(r.tid)?.type ?? null,
          subType: recycles.get(r.tid)?.subType ?? null,
          level: r.lv,
          exp: r.exp,
        })),
        memorials: op?.memorial_counts ?? [],
        isHidden: false,
      },
    });
  } catch (e) {
    return userException(c, e);
  }
}

// the target's blablalink openid may come from the path
// (/api/user/:blablaid/...) or ?blablaid= — ?openid=/?url= kept for compat
const openidInput = (c: Context) =>
  c.req.param("blablaid") ??
  c.req.query("blablaid") ??
  c.req.query("openid") ??
  c.req.query("url") ??
  "";

// intl_open_ids are per-server — the same id can belong to a different
// (usually empty) account on another server, so a bare code-0 hit is not
// proof the probe found the target
type AreaProbeHit = { ok: true; area: number; populated: boolean };
type AreaProbeMiss = { ok: false; area: number; code: number };
type AreaProbe = AreaProbeHit | AreaProbeMiss;

// codes that definitively mean "no such player here" — anything else may be
// transient and earns one retry before the sweep result is trusted
const AREA_PROBE_NOT_FOUND = new Set([1300017, 1303001]);

// one server's unusable reply (HTML error page, dropped connection) counts as
// that server failing, like an error code does — not as the whole sweep failing
const areaReplyFailed = (e: unknown) => {
  if (e instanceof BlaCredentialsUnavailable) throw e;
  return { code: NaN, data: null };
};

const probeTargetArea = async (intlOpenId: string, area: number): Promise<AreaProbe> => {
  const res = await gameApi("Game", "GetUserProfileBasicInfo", {
    intl_open_id: intlOpenId,
    nikke_area_id: area,
  }).catch(areaReplyFailed);
  if (res.code !== 0) return { ok: false, area, code: res.code ?? 0 };
  const bi = (res.data as any)?.basic_info ?? {};
  const populated = (bi.character_count ?? 0) > 0 || (bi.lv ?? 0) > 1;
  return { ok: true, area, populated };
};

const pickProbeArea = (results: AreaProbe[]): AreaResolution => {
  const hits = results.filter((r): r is AreaProbeHit => r.ok);
  // played accounts beat same-id empties elsewhere; several played hits are
  // genuinely ambiguous — refuse rather than serve the wrong person's profile
  const candidates = hits.some((h) => h.populated) ? hits.filter((h) => h.populated) : hits;
  if (candidates.length > 1)
    return { error: true, areas: candidates.map((h) => h.area) };
  // an empty account is only the answer once every other server has said "no
  // such player" — one that kept failing may hold the played account
  const failed = results.find((r): r is AreaProbeMiss => !r.ok && !AREA_PROBE_NOT_FOUND.has(r.code));
  if (failed && !candidates[0]?.populated) return { error: true, code: failed.code };
  if (candidates.length === 1) return { areaId: candidates[0]!.area };
  const codes = results.map((r) => (r.ok ? 0 : r.code));
  // prefer a real failure code over the param-invalid noise wrong servers give
  return { error: true, code: codes.find((c) => c !== 1303001) ?? codes[0] };
};

const findTargetArea = async (intlOpenId: string): Promise<AreaResolution> => {
  const sweep = () => mapLimit(ROSTER_AREAS, 5, (a) => probeTargetArea(intlOpenId, a));
  let results = await sweep();
  // a transient miss can hide the true area while a foreign same-id account
  // elsewhere still hits — retry non-definitive failures once
  const retryAreas = results
    .filter((r): r is AreaProbeMiss => !r.ok && !AREA_PROBE_NOT_FOUND.has(r.code))
    .map((r) => r.area);
  if (retryAreas.length) {
    const retried = await mapLimit(retryAreas, 5, (a) => probeTargetArea(intlOpenId, a));
    const byArea = new Map(retried.map((r) => [r.area, r]));
    results = results.map((r) => (r.ok ? r : byArea.get(r.area) ?? r));
  }
  return pickProbeArea(results);
};

// ?area= lets an edge cache skip the probe — nikke_area_id (the server a
// player is on) changes only on a server transfer
async function resolveAreaId(c: Context, intlOpenId: string): Promise<AreaResolution> {
  const q = c.req.query("area");
  if (q && !/^\d+$/.test(q)) return { error: true, invalid: true };
  if (q) return { areaId: Number(q) };
  let p = targetAreaMemo.get(intlOpenId);
  if (!p) {
    if (targetAreaMemo.size >= TARGET_AREA_MEMO_MAX)
      targetAreaMemo.delete(targetAreaMemo.keys().next().value!);
    p = findTargetArea(intlOpenId);
    targetAreaMemo.set(intlOpenId, p);
    // failures aren't worth memoizing — a transient upstream error would
    // otherwise pin this openid to 502s until the isolate recycles. The
    // identity check keeps a stale settle from evicting a newer probe.
    const evict = () => {
      if (targetAreaMemo.get(intlOpenId) === p) targetAreaMemo.delete(intlOpenId);
    };
    p.then((r) => ("error" in r ? evict() : undefined), evict);
  }
  return p;
}

async function resolveAccountArea(c: Context): Promise<AreaResolution> {
  const q = c.req.query("area");
  if (q && !/^\d+$/.test(q)) return { error: true, invalid: true };
  if (q) return { areaId: Number(q) };
  // the lookup account's own server — only the session-scoped playerInfo can
  // report it. Called per request (no memo): reseeded creds on another
  // server must take effect on the next call, not after an isolate recycle.
  const creds = accountCreds();
  if (!creds) throw new BlaCredentialsUnavailable("blabla credentials not configured");
  const info = await playerInfo<{ area_id?: string }>(creds.open_id);
  if (info.code === 0 && info.data) return { areaId: Number(info.data.area_id ?? 0) };
  return { error: true, code: info.code };
}

// shared helper for the user-nikke routes: resolve the profile target
// and fetch the owned-character list (never the per-character details)
async function loadOwnedNikkes(c: Context) {
  const q = openidInput(c);
  const target = decodeOpenid(q);
  if (!target) return { error: c.json({ error: "invalid blablaid" }, 400) };
  const resolved = await resolveAreaId(c, target.intlOpenId);
  if ("error" in resolved) return { error: areaFailure(c, resolved) };
  const body = { intl_open_id: target.intlOpenId, nikke_area_id: resolved.areaId };
  const chars = await gameApi("Game", "GetUserCharacters", body);
  if (chars.code !== 0)
    return {
      error: ROSTER_PRIVATE_CODES.has(chars.code)
        ? c.json({ error: "nikke list is private", reason: "private" }, 404)
        : userUpstreamFailure(c, chars.code),
    };
  const owned = ((chars.data as any)?.characters ?? []) as any[];
  return { body, owned };
}

const ownedNikkeSummary = (charRef: any) => (ch: any) => ({
  character: charRef(ch.name_code),
  level: ch.lv ?? 0,
  combat: ch.combat ?? 0,
  grade: ch.grade ?? 0,
  core: ch.core ?? 0,
});

// lightweight per-nikke list on a shared profile — same filters as
// /api/nikkes (q + element/class/burst/corporation/weapon/rarity), never
// triggers the detail call
async function userNikkeList(c: Context) {
  try {
    const lookups = startProfileLookups(); // dist reads overlap the upstream calls
    const res = await loadOwnedNikkes(c);
    if ("error" in res) return res.error;
    const { q, id, name, element, class: cls, burst, corporation, weapon, rarity } = c.req.query();
    const { charRef, matchesNikkeId, matchesNikkeName } = await lookups;
    const n = (v?: string | null) => v?.toLowerCase();
    const nikkes = res.owned
      .filter((ch) => (!id || matchesNikkeId(id, ch)) && matchesNikkeName(name ?? q ?? "", ch))
      .map(ownedNikkeSummary(charRef))
      .filter((x) => {
        const ch = x.character;
        return (
          (!element || n(ch?.element) === n(element)) &&
          (!cls || n(ch?.class) === n(cls)) &&
          (!burst || n(ch?.burst) === n(burst)) &&
          (!corporation || n(ch?.corporation) === n(corporation)) &&
          (!rarity || n(ch?.rarity) === n(rarity))
        );
      })
      .filter((x) => !weapon || n(byId.get(x.character?.id ?? 0)?.weapon?.type) === n(weapon))
      .sort((a, b) => b.combat - a.combat);
    return c.json({ count: nikkes.length, nikkes: pickFields(nikkes, fieldsOf(c)) });
  } catch (e) {
    return userException(c, e);
  }
}

// a name equal to one hit wins over the other versions (이격) — null when no
// single hit has exactly that name
const pickExactOwned = (key: string, hits: any[], charRef: any) => {
  const ref = (ch: any) => charRef(ch.name_code) as any;
  const exact = hits.filter((ch) =>
    Object.values(ref(ch)?.name ?? {}).some((x) => norm(String(x)) === norm(key)),
  );
  if (exact.length !== 1) return null;
  return {
    ch: exact[0],
    alsoMatched: hits
      .filter((ch) => ch !== exact[0])
      .map((ch) => ({ id: ref(ch)?.id, name: ref(ch)?.name })),
  };
};

// single owned nikke detail — nameOrId is name / id / resourceId / nameCode,
// matched like /api/nikkes/:id (fuzzy name); multiple hits return the list.
// ?exact=1 lets a name equal to one hit win over the other versions (이격) —
// resolved here so the caller doesn't spend a second rate-limited lookup
async function userNikkeDetail(c: Context) {
  try {
    const lookups = startProfileLookups(); // dist reads overlap the upstream calls
    const res = await loadOwnedNikkes(c);
    if ("error" in res) return res.error;
    const key = c.req.param("nameOrId") ?? "";
    const { charRef, normalizeNikke, matchesNikke } = await lookups;
    const fields = fieldsOf(c);
    let hits = res.owned.filter((ch) => matchesNikke(key, ch));
    if (hits.length === 0) return c.json({ error: "not found" }, 404);
    let alsoMatched: { id?: number; name?: unknown }[] | undefined;
    if (hits.length > 1 && c.req.query("exact")) {
      const picked = pickExactOwned(key, hits, charRef);
      if (picked) {
        alsoMatched = picked.alsoMatched;
        hits = [picked.ch];
      }
    }
    if (hits.length > 1)
      return c.json({
        count: hits.length,
        nikkes: pickFields(
          hits.map(ownedNikkeSummary(charRef)).sort((a, b) => b.combat - a.combat),
          fields,
        ),
      });
    const ch = hits[0];
    const details = await gameApi("Game", "GetUserCharacterDetails", {
      ...res.body,
      name_codes: [ch.name_code],
    });
    if (details.code !== 0) throw new UserUpstreamError(details.code);
    const detailByCode = new Map<number, any>(
      ((details.data as any)?.character_details ?? []).map((x: any) => [x.name_code, x]),
    );
    const effectById = new Map<string, any>(
      (((details.data as any)?.state_effects ?? []) as any[]).map((e: any) => [String(e.id), e]),
    );
    return c.json(
      pickFields(
        { ...normalizeNikke(ch, detailByCode.get(ch.name_code) ?? {}, effectById), ...(alsoMatched ? { alsoMatched } : {}) },
        fields,
      ),
    );
  } catch (e) {
    return userException(c, e);
  }
}

// several owned nikkes' details from one GetUserCharacterDetails call —
// looking them up one by one costs two upstream calls each and trips the
// rate limit. Each name resolves like ?exact=1; only the page's name_codes
// are fetched, so paging on stays cheap. ?all=1 takes every owned nikke,
// strongest first, instead of names.
const NIKKE_BUILDS_MAX = 50;
async function userNikkeBuilds(c: Context) {
  try {
    const names = [...new Set((c.req.query("names") ?? "").split(",").map((s) => s.trim()).filter(Boolean))];
    const all = !!c.req.query("all");
    if (all && names.length) return c.json({ error: "use either names or all" }, 400);
    if (!all && names.length === 0) return c.json({ error: "names required (comma-separated names or ids), or all=1" }, 400);
    if (names.length > NIKKE_BUILDS_MAX) return c.json({ error: `at most ${NIKKE_BUILDS_MAX} names` }, 400);
    const lookups = startProfileLookups(); // dist reads overlap the upstream calls
    const res = await loadOwnedNikkes(c);
    if ("error" in res) return res.error;
    const { charRef, normalizeNikke, matchesNikke } = await lookups;
    const picked = new Map<number, { ch: any; alsoMatched?: { id?: number; name?: unknown }[] }>();
    if (all) {
      for (const ch of [...res.owned].sort((a, b) => (b.combat ?? 0) - (a.combat ?? 0))) picked.set(ch.name_code, { ch });
    }
    const notFound: string[] = [];
    const ambiguous: { query: string; candidates: { id?: number; name?: unknown }[] }[] = [];
    for (const key of names) {
      const hits = res.owned.filter((ch) => matchesNikke(key, ch));
      if (hits.length === 0) notFound.push(key);
      else if (hits.length === 1) picked.set(hits[0].name_code, { ch: hits[0] });
      else {
        const exact = pickExactOwned(key, hits, charRef);
        if (exact) picked.set(exact.ch.name_code, exact);
        else
          ambiguous.push({
            query: key,
            candidates: hits.map((ch) => {
              const ref = charRef(ch.name_code) as any;
              return { id: ref?.id, name: ref?.name };
            }),
          });
      }
    }
    const selected = [...picked.values()];
    const pg = pageQuery(c, selected.length);
    if ("error" in pg) return c.json({ error: pg.error }, 400);
    const page = selected.slice(pg.off, pg.off + pg.lim);
    const codes = page.map((x) => x.ch.name_code);
    const chunks: number[][] = [];
    for (let i = 0; i < codes.length; i += ROSTER_DETAIL_BATCH) chunks.push(codes.slice(i, i + ROSTER_DETAIL_BATCH));
    const details = await mapLimit(chunks, 3, async (name_codes) => {
      const d = await gameApi("Game", "GetUserCharacterDetails", { ...res.body, name_codes });
      if (d.code !== 0) throw new UserUpstreamError(d.code);
      return d.data as any;
    });
    const detailByCode = new Map<number, any>(
      details.flatMap((d) => d?.character_details ?? []).map((x: any) => [x.name_code, x]),
    );
    const effectById = new Map<string, any>(
      details.flatMap((d) => d?.state_effects ?? []).map((e: any) => [String(e.id), e]),
    );
    return c.json({
      count: selected.length,
      offset: pg.off,
      nikkes: pickFields(
        page.map(({ ch, alsoMatched }) => ({
          ...normalizeNikke(ch, detailByCode.get(ch.name_code) ?? {}, effectById),
          ...(alsoMatched?.length ? { alsoMatched } : {}),
        })),
        fieldsOf(c),
      ),
      ...(notFound.length ? { notFound } : {}),
      ...(ambiguous.length ? { ambiguous } : {}),
    });
  } catch (e) {
    return userException(c, e);
  }
}

// ── bulk roster (upstream-shaped) ─────────────────────────────────────────
// Same payload the calculator's blablalink proxy worker returns: raw
// GetUserCharacters + GetUserCharacterDetails rows so downstream consumers
// (e.g. the damage calculator) can apply their own interpretation without
// losing fields the normalized endpoints drop. A detail-call failure aborts
// the whole request (502) like the worker — silently dropping an area that
// has characters would hide real data.
const ROSTER_AREAS = [83, 81, 84, 82, 85]; // KR, JP, Global, NA, SEA
const ROSTER_DETAIL_BATCH = 200; // upstream truncates larger name_codes lists

// bounded parallelism — fully parallel sweeps (~30 calls at once) trip
// blablalink's 212000 rate limit. Pool sizes keep worst-case concurrency
// ~9 (5 area sweeps + 3 detail chunks + outpost), well under the limit;
// post()'s backoff catches the rare burst anyway.
const mapLimit = async <T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> => {
  const out = new Array<R>(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const j = i++;
        out[j] = await fn(items[j]!);
      }
    }),
  );
  return out;
};
// upstream codes meaning "the owner hid their nikke list" — not a failure
const ROSTER_PRIVATE_CODES = new Set([1301002, 1303002]);

interface RosterArea {
  area: number;
  characters: unknown[];
  details: unknown[];
  stateEffects: unknown[];
  outpost: unknown;
}
interface RosterFail {
  failedCode: number;
}

async function collectRosterArea(openid: string, area: number): Promise<RosterArea | RosterFail> {
  const body = { intl_open_id: openid, nikke_area_id: area };
  const roster = await gameApi("Game", "GetUserCharacters", body).catch(areaReplyFailed);
  const characters =
    roster.code === 0 ? ((roster.data as any)?.characters ?? null) : null;
  if (!characters?.length)
    return { failedCode: roster.code ?? 0 };

  const codes = characters.map((x: any) => x.name_code);
  // outpost needs a separate privacy toggle upstream — absence is normal,
  // and it overlaps the detail chunks instead of adding a serial round-trip
  const outpostP = gameApi("Game", "GetUserProfileOutpostInfo", body)
    .then((info) => {
      const outpost = publicOutpost(info);
      return outpost?.is_hide ? null : outpost;
    })
    .catch(() => null);
  const chunks: any[][] = [];
  for (let i = 0; i < codes.length; i += ROSTER_DETAIL_BATCH)
    chunks.push(codes.slice(i, i + ROSTER_DETAIL_BATCH));
  const results = await mapLimit(chunks, 3, (name_codes) =>
    gameApi("Game", "GetUserCharacterDetails", { ...body, name_codes }),
  );
  const details: unknown[] = [];
  const stateEffects: unknown[] = [];
  for (const chunk of results) {
    if (chunk.code !== 0) throw new UserUpstreamError(chunk.code);
    details.push(...((chunk.data as any)?.character_details ?? []));
    stateEffects.push(...((chunk.data as any)?.state_effects ?? []));
  }
  return { area, characters, details, stateEffects, outpost: await outpostP };
}

async function userRoster(c: Context) {
  const q = openidInput(c);
  const target = decodeOpenid(q);
  if (!target) return c.json({ error: "invalid blablaid" }, 400);
  const areaParam = c.req.query("area");
  const area = areaParam == null || areaParam === "" ? null : Number(areaParam);
  if (area !== null && (!Number.isInteger(area) || !ROSTER_AREAS.includes(area)))
    return c.json({ error: "unsupported area" }, 400);
  try {
    // all five areas at once — each is a single GetUserCharacters call for
    // empty areas, so the sweep costs one round-trip instead of three
    const results = await mapLimit(area === null ? ROSTER_AREAS : [area], 5, (a) =>
      collectRosterArea(target.intlOpenId, a),
    );
    const areas = results.filter((r): r is RosterArea => !("failedCode" in r));
    if (areas.length === 0) {
      const failures = results as RosterFail[];
      if (failures.some((f) => ROSTER_PRIVATE_CODES.has(f.failedCode)))
        return c.json({ error: "nikke list is private", reason: "private" }, 404);
      // code 0 means the server answered with no characters. That is an empty
      // roster, unless another server failed and may be hiding the real one
      const codes = failures.map((f) => f.failedCode);
      const failed = codes.find((code) => code !== 0 && !AREA_PROBE_NOT_FOUND.has(code));
      if (failed !== undefined || !codes.includes(0)) return userUpstreamFailure(c, failed ?? codes[0]);
    }
    return c.json(
      pickFields({ intlOpenId: target.intlOpenId, areas }, fieldsOf(c)),
    );
  } catch (e) {
    return userException(c, e);
  }
}

app.get("/api/cdn", (c) => {
  const p = c.req.query("path");
  if (!p || p.includes("..")) return c.json({ error: "path required" }, 400);
  return c.json({ path: p, url: cdnUrl(p) });
});

app.get("/openapi.json", (c) => c.json(buildOpenapi(characterData.version ?? "0.0.0")));

// MCP endpoint for ChatGPT/Claude connectors — tools wrap the GET routes above
const mcpFor = (bindings?: InternalBindings) =>
  createNikkeMcp(async (p) => app.request(p, undefined, bindings),
    characterData.version ?? "0.0.0", origin, bindings?.boundBlablaid);
const mcp = mcpFor();

// tool names/descriptions for the plain-text guide, read once from the server itself
let toolInfo: Promise<ToolInfo[]> | undefined;
const listTools = () =>
  (toolInfo ??= mcp
    .fetch(
      new Request("http://local/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      }),
    )
    .then((r) => r.text())
    .then((t) => JSON.parse(t.split("\n").find((l) => l.startsWith("data: "))!.slice(6)).result.tools as ToolInfo[])
    .catch(() => ((toolInfo = undefined), [])));

// a person or an AI assistant opening the MCP URL does a plain GET — answer
// with setup instructions; MCP clients (Accept: text/event-stream) still get
// the transport's own 405 for GET in stateless mode
app.get("/mcp", async (c, next) => {
  if ((c.req.header("accept") ?? "").includes("text/event-stream")) return next();
  c.header("Vary", "Accept"); // no-store comes from cacheHeaders (see cache.ts)
  c.header("Link", '</llms.txt>; rel="describedby"');
  return c.body(mcpGuide(origin, await listTools()), 200, { "Content-Type": "text/markdown; charset=utf-8" });
});
app.all("/mcp", (c) => (c.env ? mcpFor(c.env) : mcp).fetch(c.req.raw));

app.get("/llms.txt", (c) =>
  c.body(llmsTxt(origin), 200, { "Content-Type": "text/markdown; charset=utf-8" }),
);

app.notFound((c) => c.json({ error: "not found" }, 404));

// unhandled route errors still come back as JSON — a bare exception would
// otherwise surface as an empty/non-JSON 500
app.onError((err, c) => {
  if (USER_PATH(c.req.path)) return c.json({ error: "internal error" }, 500, { "Cache-Control": "no-store" });
  console.error(`[api] ${c.req.method} ${c.req.path}: ${err?.message ?? err}`);
  return c.json({ error: "internal error" }, 500);
});

app.get("/docs", (c) =>
  c.html(`<!doctype html>
<html><head><title>nikke-api docs</title><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/></head>
<body>
<script id="api-reference" data-url="/openapi.json"></script>
<script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
</body></html>`),
);

  return app;
}
