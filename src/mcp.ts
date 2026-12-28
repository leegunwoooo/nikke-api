import { SORT_KEYS } from "./list-query.js";
import { libraryRoutes } from "./library.js";
import { campaignRoutes } from "./campaign.js";
import { catalogRoutes } from "./catalog.js";
import { createMcpHandler, McpServer, ResourceNotFoundError, ResourceTemplate } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { SCENE_CATEGORIES } from "./scene-categories.js";

// MCP (Model Context Protocol) face of the REST API, served at /mcp so
// ChatGPT/Claude connectors can use the data as tools. Every tool is a thin
// wrapper over an existing GET route — the handler is handed a fetcher
// (app.request) instead of importing app.ts, so there is one implementation.
// Stateless: a fresh server per request, which is what serverless needs.

type Fetcher = (path: string) => Promise<Response>;

// LLM context is the scarce resource — big payloads (a nikke detail is ~130KB,
// the full stage list ~600KB) are shrunk to this many characters
const MAX_CHARS = 60_000;
// read_event can page on from truncated.nextOffset, so its pages stay well
// under a model's context budget — the other tools can't continue, so a
// lower cap would lose data instead
const EVENT_PAGE_CHARS = 20_000;
// two details with statsPerLevel, which compare_nikkes promises to fit, are
// ~65,000 characters — under MAX_CHARS the second one was dropped
const COMPARE_CHARS = 70_000;
// full builds overflow MAX_CHARS past roughly 35 nikkes — no point paying for
// more details upstream than one page can return
const BUILDS_PAGE = 50;
// a page under MAX_CHARS gets no truncated note from fitJson, and without one
// a model reads 50 of 131 as the whole answer
const noteMoreBuilds = (d: any) => {
  const reached = (d?.offset ?? 0) + (d?.nikkes?.length ?? 0);
  return d?.count > reached
    ? {
        ...d,
        truncated: {
          field: "nikkes",
          returned: d.nikkes.length,
          omitted: d.count - reached,
          nextOffset: reached,
          hint: "more nikkes remain — call again with this offset",
        },
      }
    : d;
};

const INSTRUCTIONS = `Unofficial NIKKE (GODDESS OF VICTORY: NIKKE) game data. Data © SHIFT UP / Level Infinite.
- Character names exist in ko/en/ja/zh-TW and searches match any of them; responses default to Korean (lang=ko).
- Story scene scripts are Korean only. Favorite-item (애장품, category "favorite") scripts are transcribed from videos, not game data: they may have typos and follow only the choice taken in the video (chosen: true).
- category "library" scenes are stories the game data doesn't serve (messenger chats, lost relics, side stories, sub quests, older events), from a community archive. A.C.P.U.! HO HO HOLD IT! Part 1 (lib_a_c_p_u_ho_ho_hold_it_1_*) is transcribed from a video instead, so it may have typos; it lists both options for its two choices (in _03 and _06) and marks only the chosen branches (1.2 and 1.1). They have speaker names but no voice or icons. Lines inside a choice carry branch ("<block>.<option>", nested pairs for nested choices): read one branch, not all of them. next says which scene follows. Story collections are also events (source "library", ids lib_*, with libraryCategory "event_stories"|"side_stories"|"special_stories"): read_event marks those lines "[1.1] ..." and options "[선택지 1.1] ...".
- Alternate versions (이격, e.g. "라피 : 레드 후드") are linked to their original: name searches and character story lookups cover every version unless a tool says otherwise.
- Filters take English enum values; Korean terms map as noted in each parameter (e.g. 철갑 = Iron).
- Lists are paged with limit/offset. Oversized responses come back with a "truncated" object telling you how to fetch the rest.
- get_user_* tools query the live game API through a shared account: they are slow and rate limited, so call them only when the user gives a BlablaLink share link.`;

const LANG = z
  .enum(["ko", "en", "ja", "zh-TW"])
  .default("ko")
  .describe("Language to flatten localized names/text into (default ko)");
const FAMILY = z
  .boolean()
  .default(true)
  .describe("Also cover the character's other versions (original + 이격). Default true");
const MAX_CHAPTER = z.number().int().nonnegative().optional().describe("Only main story through this chapter");
const ROW_FIELDS = z.string().optional().describe("Comma-separated fields per row, including dotted paths. Keeps page metadata.");
const listOptions = (path: keyof typeof SORT_KEYS) => ({
  fields: ROW_FIELDS,
  sort: z.enum(SORT_KEYS[path]).optional(),
  order: z.enum(["asc", "desc"]).optional().describe("Requires sort, defaults to asc"),
});
const LIMIT = z.number().int().min(1).max(100).default(20);
const OFFSET = z.number().int().min(0).default(0);
const BLABLAID = z
  .string()
  .min(1)
  .describe("BlablaLink share id (base64 openid) or the whole share URL (https://www.blablalink.com/user?openid=...). Optional when the connector is registered via POST /mcp/register");
const AREA = z
  .number()
  .int()
  .optional()
  .describe("Server area: 83 KR · 81 JP · 84 Global · 82 NA · 85 SEA. Omit to auto-detect; needed when the same openid exists on several servers");

// filter values are English and matched case-insensitively by the routes;
// enums keep models from guessing, the Korean names map user wording
const FILTERS = {
  element: z
    .enum(["Fire", "Water", "Wind", "Electronic", "Iron"])
    .optional()
    .describe("Element: Fire=작열, Water=수냉, Wind=풍압, Electronic=전격, Iron=철갑"),
  class: z
    .enum(["Attacker", "Defender", "Supporter"])
    .optional()
    .describe("Class: Attacker=화력형, Defender=방어형, Supporter=지원형"),
  burst: z.enum(["I", "II", "III", "All"]).optional().describe("Burst stage (All = usable at any stage)"),
  corporation: z
    .enum(["ELYSION", "MISSILIS", "TETRA", "PILGRIM", "ABNORMAL"])
    .optional()
    .describe("Manufacturer: 엘리시온 / 미실리스 / 테트라 / 필그림 / 어브노멀"),
  weapon: z
    .enum(["AR", "SMG", "SG", "SR", "RL", "MG"])
    .optional()
    .describe("Weapon: AR=돌격소총, SMG=기관단총, SG=샷건, SR=저격소총, RL=런처, MG=기관총"),
  rarity: z.enum(["SSR", "SR", "R"]).optional(),
};

// voices (~80KB) and statsPerLevel (~30KB) dominate a detail — opt-in only
const NIKKE_DEFAULT_FIELDS = [
  "id", "resourceId", "name", "rarity", "class", "burst", "corporation", "element", "weapon",
  "details.skills", "details.backstory", "details.squad", "details.cv", "details.combat",
  "details.attractiveScenarios", "details.favoriteStory", "family",
];
const NIKKE_EXTRA = {
  statsPerLevel: "details.statsPerLevel",
  voices: "details.voices",
  shot: "details.shot",
  statEnhance: "details.statEnhance",
  skillCosts: "details.skillCosts",
  teammateList: "details.teammateList",
  costumes: "costumes",
  images: "images",
  icons: "icons,skillIcons",
  spine: "spine",
  burstCutscene: "burstCutscene,burstViewerUrl",
  // pseudo-include — no extra API field, it only keeps the raw per-skill
  // icon/descriptionTemplate/values that the default response strips
  skillLevels: "",
} as const;

// routes api_get may reach — the rest have dedicated tools, and /api/user
// (live upstream calls) stays closed, and so does /api/stages/:id/lineups —
// it spends the same shared account, so only the rate-limited
// get_stage_lineups may call it; /api/tables is allowed but big raw
// tables need ?limit/offset to fit a tool response
const catalogPaths = [
  ...libraryRoutes.map(r => new RegExp("^" + r.path.replace(":id", "[a-zA-Z0-9_-]+") + "$")),
  ...campaignRoutes.map(r => new RegExp("^" + r.path.replace(":id", r.path.startsWith("/api/stages/") ? "[0-9]+(?:-[0-9]+)?" : "[0-9]+") + "$")),
  ...catalogRoutes.map(r => new RegExp("^" + r.path.replace(":id", "[0-9]+") + "$")),
];
const API_GET_ALLOWED = /^\/api\/(stages(?!\/[^/]*\/)|costumes|equips|avatars|cubes|meta|cdn|tables|archives|relics|nikkes\/[^/?]+\/(spine|spine\.gif|burst|burst\.gif))(\/|\?|$)/;

const READ_ONLY = { readOnlyHint: true, idempotentHint: true, openWorldHint: false } as const;
// live account data — upstream game API calls through the server's
// configured BlablaLink session, so these touch the outside world
const LIVE = { readOnlyHint: true, idempotentHint: true, openWorldHint: true } as const;

// a burst guard for the live user tools: per instance, so it only stops a
// single runaway tool loop from draining the shared account's rate limit
const USER_CALLS_PER_MINUTE = 30;
const userCalls: number[] = [];
export const resetUserRateLimit = () => userCalls.splice(0); // tests only
const userRateLimited = () => {
  const now = Date.now();
  while (userCalls.length && now - userCalls[0] > 60_000) userCalls.shift();
  if (userCalls.length >= USER_CALLS_PER_MINUTE) return Math.ceil((60_000 - (now - userCalls[0])) / 1000);
  userCalls.push(now);
  return 0;
};

const qs = (params: Record<string, string | number | undefined>) => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : "";
};

const enc = encodeURIComponent;

const text = (t: string, isError = false) => ({
  content: [{ type: "text" as const, text: t }],
  ...(isError ? { isError: true } : {}),
});

/**
 * Fit a JSON body into MAX_CHARS without breaking it: the largest top-level
 * array is cut from the end and a `truncated` note says how to page on.
 * Bodies with no array to cut become an error asking for a narrower query.
 */
export function fitJson(body: string, max = MAX_CHARS, rawRows?: number[]): { text: string; isError?: boolean } {
  if (body.length <= max) return { text: body };
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return { text: body.slice(0, max) };
  }
  const obj = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  // Appearance offsets count scenes. Event totals repeat on every page.
  const appearancePage = obj && Array.isArray(obj.scenes) && Array.isArray(obj.events) && typeof obj.offset === "number";
  const key = appearancePage ? "scenes" : obj
    ? Object.keys(obj)
        .filter((k) => Array.isArray(obj[k]))
        .sort((a, b) => JSON.stringify(obj[b]).length - JSON.stringify(obj[a]).length)[0]
    : undefined;
  if (!obj || !key) {
    return {
      text: JSON.stringify({
        error: `response too large (${body.length} chars) — request fewer fields or a narrower query`,
      }),
      isError: true,
    };
  }
  const items = obj[key] as unknown[];
  // paged routes always echo their offset; without one there is no next page to
  // ask for (name candidates, compare_nikkes, stage lineups)
  const pageable = typeof obj.offset === "number";
  const offset = pageable ? (obj.offset as number) : 0;
  // The lean scene view can hide cutscene rows. Continue at the first omitted raw row.
  const resume = (n: number) => offset + (key === "lines" ? rawRows?.[n] ?? n : n);
  const render = (n: number) =>
    JSON.stringify({
      ...obj,
      [key]: items.slice(0, n),
      ...(key === "lines" && pageable ? { nextOffset: resume(n) } : {}),
      truncated: {
        field: key,
        returned: n,
        omitted: items.length - n,
        ...(pageable ? { nextOffset: resume(n) } : {}),
        hint: pageable
          ? "response was too large — page with offset/limit or request fewer fields"
          : "response was too large — narrow the query or request fewer fields",
      },
    });
  // largest item count that still fits
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (render(mid).length <= max) lo = mid;
    else hi = mid - 1;
  }
  if (lo === 0 && appearancePage) {
    return {
      text: JSON.stringify({ error: "appearance page too large — retry the same offset with includeEvents=false" }),
      isError: true,
    };
  }
  if (lo === 0 && items.length > 0) {
    // returning render(0) here would emit the SAME nextOffset the caller
    // just used — an empty page that pages forever. If the non-array
    // payload alone already exceeds the cap, or a single item does, the
    // query is simply too wide — say so instead of looping.
    return {
      text: JSON.stringify({
        error: `a single item at offset ${offset} exceeds ${max} chars — request fewer fields or a narrower query`,
      }),
      isError: true,
    };
  }
  return { text: render(lo) };
}

// one structured line per tool call — Vercel logs otherwise only show POST /mcp.
// off by default: in the worker this would log a line per request
const CALL_LOG = typeof process !== "undefined" && process.env?.NIKKE_MCP_LOG === "1";
const logCall = (tool: string, status: number, started: number, chars: number) => {
  if (!CALL_LOG) return;
  console.log(JSON.stringify({ mcp: tool, status, ms: Date.now() - started, chars }));
};

// JSON results also go out as structuredContent so clients that read typed
// output (ChatGPT apps, newer Claude clients) don't have to re-parse the text
const result = (t: string, isError = false) => {
  if (!isError) {
    try {
      const data = JSON.parse(t);
      if (data && typeof data === "object" && !Array.isArray(data)) {
        return { content: [{ type: "text" as const, text: t }], structuredContent: data as Record<string, unknown> };
      }
    } catch { /* not JSON — text only */ }
  }
  return text(t, isError);
};

async function call(api: Fetcher, tool: string, path: string, shape?: (data: any) => unknown, max = MAX_CHARS) {
  const started = Date.now();
  const res = await api(path);
  // redirect endpoints (e.g. /api/nikkes/:id/spine.gif) hand out the target
  // URL — a tool result should surface the link, not follow into binary
  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get("location") ?? "";
    const out = { text: JSON.stringify({ redirect: location }) };
    logCall(tool, res.status, started, out.text.length);
    return result(out.text, !location);
  }
  let body = await res.text();
  let rawRows: number[] | undefined;
  if (res.ok && shape) {
    const raw = JSON.parse(body);
    const shaped = shape(raw);
    body = JSON.stringify(shaped);
    if (tool === "get_scene" && shaped !== raw && body.length > max)
      rawRows = raw.lines.flatMap((l: any, i: number) => l.window === "SubScenario" ? [] : [i]);
  }
  const out = fitJson(body, max, rawRows);
  logCall(tool, res.status, started, out.text.length);
  return result(out.text, !res.ok || out.isError);
}

// scene lines carry a voice mp3 and an icon webp URL each — drop them unless
// asked, the dialogue is what a model reads
const shapeScene = (includeMedia: boolean) => (d: any) =>
  includeMedia || !Array.isArray(d?.lines)
    ? d
    : {
        ...d,
        // SubScenario rows are cutscene markers (text: null) — drop them from
        // the reading view; includeMedia returns the raw scene untouched
        lines: d.lines.filter((l: any) => l.window !== "SubScenario").map((l: any) => ({
          speaker: l.speakerName ?? l.speaker,
          text: l.text,
          ...(l.window === "Choice" ? { window: l.window } : {}),
          ...(l.chosen ? { chosen: true } : {}),
          ...(l.branch ? { branch: l.branch } : {}),
          ...(l.choiceId ? { choiceId: l.choiceId } : {}),
          ...(l.optionValue ? { optionValue: l.optionValue } : {}),
        })),
      };

// default detail shows rendered skill descriptions — the per-level
// icon/descriptionTemplate/values payload (~4KB/skill) is opt-in via
// include: ["skillLevels"]
const shapeNikke = (withSkillLevels: boolean) => (d: any) => {
  const skills = d?.details?.skills;
  if (withSkillLevels || !Array.isArray(skills)) return d;
  return {
    ...d,
    details: {
      ...d.details,
      skills: skills.map(({ icon, descriptionTemplate, values, ...rest }: any) => rest),
    },
  };
};

// "라피" also matches "라피 : 레드 후드", but a candidate whose name IS the
// query wins outright — in any locale, so "Rapi" resolves with lang=ko too.
// List rows carry name flattened to ?lang, so the other locales take one
// extra fetch of the same list without it (no per-candidate lookups).
const exactNameMatch = async (api: Fetcher, listPathNoLang: string, q: string, candidates: any[]) => {
  const n = (s: unknown) => String(s).replace(/\s/g, "").toLowerCase();
  const names = (c: any): unknown[] => (c?.name && typeof c.name === "object" ? Object.values(c.name) : [c?.name]);
  const hit = (list: any[]) => list.find((c) => names(c).some((x) => n(x) === n(q)));
  const exact = hit(candidates);
  if (exact) return exact;
  const res = await api(listPathNoLang);
  if (!res.ok) return undefined;
  const d: any = await res.json();
  return Array.isArray(d?.characters) ? hit(d.characters) : undefined;
};

// a plain glyph — the game's own art is not ours to use as a brand mark
const ICON = `data:image/svg+xml;base64,${Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1f2937"/><text x="32" y="44" font-family="Arial,sans-serif" font-size="30" font-weight="700" text-anchor="middle" fill="#f9fafb">N</text></svg>',
).toString("base64")}`;

export function buildServer(api: Fetcher, version: string, origin = "", boundBlablaid?: string) {
  // The Worker supplies the profile after checking the personal connector key.
  // edge — get_user_* tools may then omit the link
  const needBlablaid = () =>
    Promise.resolve(
      text(JSON.stringify({ error: "a BlablaLink share link is required — or register one at POST /mcp/register for a personal connector URL" }), true),
    );
  const server = new McpServer(
    {
      name: "nikke-api",
      title: "NIKKE Data API (unofficial)",
      version,
      ...(origin ? { websiteUrl: `${origin}/docs` } : {}),
      icons: [{ src: ICON, mimeType: "image/svg+xml", sizes: ["64x64"] }],
    },
    { instructions: INSTRUCTIONS },
  );
  const link = (p: string) => `${origin}${p}`;

  const userTool = <T>(name: string, run: (a: T) => Promise<ReturnType<typeof text>>) => async (a: T) => {
    const wait = userRateLimited();
    if (wait) {
      if (CALL_LOG) console.log(JSON.stringify({ mcp: name, status: 429 }));
      return text(JSON.stringify({ error: `rate limited — retry in ${wait}s` }), true);
    }
    return run(a);
  };

  const historyPage = {
    limit: LIMIT, offset: OFFSET,
    fields: ROW_FIELDS,
  };
  const nikkeId = z.number().int().positive().optional().describe("Numeric character ID");
  server.registerTool("list_snapshots", {
    title: "List character snapshots",
    description: "Recorded character data versions, newest first. observedAt lists verified archive observations when available. Timestamps are observations, not patch dates.",
    inputSchema: z.object(historyPage), annotations: READ_ONLY,
  }, async a => call(api, "list_snapshots", `/api/snapshots${qs(a)}`));

  server.registerTool("get_snapshot", {
    title: "Get historical character data",
    description: "Read numeric stats, skill values and voice credits for a version from list_snapshots.",
    inputSchema: z.object({ id: z.string().regex(/^\d{17}$/), nikke: nikkeId, ...historyPage }),
    annotations: READ_ONLY,
  }, async ({ id, ...params }) => call(api, "get_snapshot", `/api/snapshots/${id}${qs(params)}`));

  server.registerTool("compare_snapshots", {
    title: "Compare two snapshots",
    description: "Changed character fields between snapshot IDs. Defaults to the last two versions.",
    inputSchema: z.object({ from: z.string().optional(), to: z.string().optional(), nikke: nikkeId, ...historyPage }),
    annotations: READ_ONLY,
  }, async a => call(api, "compare_snapshots", `/api/patches${qs(a)}`));

  server.registerTool("get_cv_history", {
    title: "Get voice credit history",
    description: "First observed credits and subsequent credit changes. Dates do not imply recasting dates.",
    inputSchema: z.object({ id: z.number().int().positive(), ...historyPage }), annotations: READ_ONLY,
  }, async ({ id, ...params }) => call(api, "get_cv_history", `/api/nikkes/${id}/cv-history${qs(params)}`));

  const voiceLang = z.enum(["ko", "ja", "en"]).optional().describe("Audio track, independent of display language");
  server.registerTool("search_voice_actors", {
    title: "Search voice credits",
    description: "Find actors and their characters by localized credit name or audio track. IDs identify credits, not verified people.",
    inputSchema: z.object({ q: z.string().optional(), voiceLang, ...historyPage }), annotations: READ_ONLY,
  }, async a => call(api, "search_voice_actors", `/api/voice-actors${qs(a)}`));

  server.registerTool("get_voice_actor", {
    title: "Get a voice credit",
    description: "Read localized names and roles by credit ID from search_voice_actors.",
    inputSchema: z.object({ id: z.string().min(1) }), annotations: READ_ONLY,
  }, async a => call(api, "get_voice_actor", `/api/voice-actors/${enc(a.id)}`));

  server.registerTool("search_recruitments", {
    title: "Search Korean recruitment notices",
    description: "Published character rates in percent, KST dates and official sources. Date-only starts mean after maintenance. Rerun means previously recorded here.",
    inputSchema: z.object({
      q: z.string().optional(), nikke: nikkeId, year: z.number().int().min(1000).max(9999).optional(),
      kind: z.enum(["limited", "special", "selection"]).optional(), rerun: z.boolean().optional(), ...historyPage,
    }), annotations: READ_ONLY,
  }, async ({ rerun, ...params }) => call(api, "search_recruitments",
    `/api/recruitments${qs({ ...params, rerun: rerun === undefined ? undefined : Number(rerun) })}`));

  server.registerTool(
    "search_nikkes",
    {
      title: "Search NIKKE characters",
      description:
        "List/search NIKKE characters by name (any language) and filters. Returns id, name, rarity, class, burst, element, weapon, corporation. Use get_nikke for skills/stats.",
      inputSchema: z.object({
        q: z.string().optional().describe("Name substring, any language"),
        cv: z.string().optional().describe("Voice actor name"), voiceLang,
        ...FILTERS,
        family: FAMILY,
        ...listOptions("/api/nikkes"),
        limit: LIMIT,
        offset: OFFSET,
        lang: LANG,
      }),
      annotations: READ_ONLY,
    },
    async (a) =>
      call(
        api,
        "search_nikkes",
        `/api/nikkes${qs({
          q: a.q, cv: a.cv, voiceLang: a.voiceLang,
          family: a.family ? 1 : undefined,
          element: a.element,
          class: a.class,
          burst: a.burst,
          corporation: a.corporation,
          weapon: a.weapon,
          rarity: a.rarity,
          sort: a.sort, order: a.order, limit: a.limit,
          offset: a.offset,
          lang: a.lang,
          fields: a.fields?.trim() || "id,resourceId,name,rarity,class,burst,corporation,element,weapon",
        })}`,
      ),
  );

  server.registerTool(
    "get_nikke",
    {
      title: "Get NIKKE character detail",
      description:
        "Character detail: profile, skills (rendered at Lv10), backstory, squad, CV, affection (호감도) scene ids and the favorite-item (애장품) story scene id. Add more with include. An exact character name returns that character even when others also match — the rest are listed in alsoMatched. A name that only partially matches several characters returns a {count, characters} list instead — call again with one of their ids.",
      inputSchema: z.object({
        nameOrId: z.string().min(1).describe("Character name (partial, any language), id or resourceId"),
        include: z
          .array(z.enum(Object.keys(NIKKE_EXTRA) as [keyof typeof NIKKE_EXTRA]))
          .optional()
          .describe("Extra sections added to the default: statsPerLevel (~30KB), voices (~80KB, voice lines incl. costumeIndex), shot (weapon mechanics — damage/charge/rate-of-fire/burst-gauge units), statEnhance (limit-break & core bonus), skillCosts (per-level skill/burst upgrade materials — manuals, code manual; ~4KB), teammateList, costumes, images, icons (grade/class/element and skill icon URLs), spine (Spine asset URLs for stand/aim/cover), burstCutscene (base burst visual assets and viewer link; use get_nikke_burst for costumes too), skillLevels (raw skill icon/descriptionTemplate/values)"),
        lang: LANG,
      }),
      annotations: READ_ONLY,
    },
    async (a) => {
      const started = Date.now();
      const fields = [...NIKKE_DEFAULT_FIELDS, ...(a.include ?? []).map((k) => NIKKE_EXTRA[k]).filter(Boolean)].join(",");
      const shape = shapeNikke(a.include?.includes("skillLevels") ?? false);
      const path = (key: string, lang?: string) => `/api/nikkes/${enc(key)}${qs({ fields, lang })}`;
      let res = await api(path(a.nameOrId, a.lang));
      let body = await res.text();
      if (res.ok) {
        const d: any = JSON.parse(body);
        if (Array.isArray(d.characters)) {
          const exact = await exactNameMatch(api, path(a.nameOrId), a.nameOrId, d.characters);
          if (exact) {
            res = await api(path(String(exact.id), a.lang));
            body = await res.text();
            if (res.ok) {
              body = JSON.stringify({
                ...shape(JSON.parse(body)),
                alsoMatched: d.characters.filter((c: any) => c.id !== exact.id).map((c: any) => ({ id: c.id, name: c.name })),
              });
            }
          }
        } else {
          body = JSON.stringify(shape(d));
        }
      }
      const out = fitJson(body);
      logCall("get_nikke", res.status, started, out.text.length);
      return result(out.text, !res.ok || out.isError);
    },
  );

  server.registerTool(
    "search_scenes",
    {
      title: "Search story scenes",
      description:
        "List story scene scripts (Korean): main story, events, sudden (돌발), affection, favorite-item (애장품) and library scenes (messenger, lost relics, side stories, sub quests, events missing from the game data). q also matches a library scene's collection, e.g. \"ARK RANGER\" or \"blabla\". Use get_scene to read the dialogue.",
      inputSchema: z.object({
        maxChapter: MAX_CHAPTER,
        q: z.string().optional().describe("Scene name or groupId substring"),
        category: z.enum(SCENE_CATEGORIES).optional(),
        nikke: z.string().optional().describe("Affection and favorite-item scenes of this character (name or id)"),
        family: FAMILY,
        ...listOptions("/api/scenes"),
        limit: LIMIT,
        offset: OFFSET,
      }),
      annotations: READ_ONLY,
    },
    async (a) =>
      call(
        api,
        "search_scenes",
        `/api/scenes${qs({ q: a.q, maxChapter: a.maxChapter, category: a.category, nikke: a.nikke, family: a.family ? 1 : undefined, sort: a.sort, order: a.order, fields: a.fields, limit: a.limit, offset: a.offset })}`,
      ),
  );

  server.registerTool(
    "get_scene",
    {
      title: "Read a scene script",
      description:
        "Dialogue of one scene as {speaker, text} lines (Korean), by groupId from search_scenes or get_event.",
      inputSchema: z.object({
        maxChapter: MAX_CHAPTER,
        groupId: z.string().min(1),
        offset: z.number().int().nonnegative().optional().describe("Raw line offset. Resume with truncated.nextOffset or nextOffset."),
        limit: z.number().int().min(1).max(500).optional(),
        around: z.number().int().nonnegative().optional().describe("Raw line number from search_lines, instead of offset/limit"),
        radius: z.number().int().min(0).max(25).optional().describe("Rows either side of around (default 5)"),
        includeMedia: z
          .boolean()
          .default(false)
          .describe("Also return each line's voice and speaker icon URLs (much larger)"),
      }),
      annotations: READ_ONLY,
    },
    async ({ groupId, includeMedia, maxChapter, around, radius, offset, limit }) => call(
      api, "get_scene",
      `/api/scenes/${enc(groupId)}${qs({ maxChapter, around, radius, offset: offset ?? (around === undefined ? 0 : undefined), limit })}`,
      shapeScene(includeMedia),
    ),
  );

  server.registerTool(
    "list_events",
    {
      title: "List story events",
      description:
        "Story events with title and episode count (get_event lists the scenes). q matches the event id or title, ignoring punctuation.",
      inputSchema: z.object({
        q: z.string().optional(),
        ...listOptions("/api/events"),
        limit: LIMIT,
        offset: OFFSET,
      }),
      annotations: READ_ONLY,
    },
    async (a) =>
      call(
        api,
        "list_events",
        `/api/events${qs({ q: a.q, sort: a.sort, order: a.order, limit: a.limit, offset: a.offset, fields: a.fields?.trim() || "id,title,episodes,totalLines,source,libraryCategory" })}`,
      ),
  );

  server.registerTool(
    "get_event",
    {
      title: "Get story event",
      description: "One story event with its scenes in story order (groupId, name, line count).",
      inputSchema: z.object({ id: z.string().min(1).describe("Event id, e.g. event_claymore") }),
      annotations: READ_ONLY,
    },
    async (a) => call(api, "get_event", `/api/events/${enc(a.id)}`),
  );

  server.registerTool(
    "search_favorites",
    {
      title: "Search favorite items (애장품·소장품)",
      description:
        "Favorite items (애장품, 소장품) list with each 애장품's owner: type Favorite is a character's own 애장품 (SSR), Collection is a commander doll with no owner. Use nikke to find a character's 애장품, get_favorite for per-level stats and skills.",
      inputSchema: z.object({
        q: z.string().optional(),
        rare: z.enum(["SSR", "SR", "R"]).optional(),
        nikke: z.string().optional().describe("Owner: character name (partial, any language), id or nameCode"),
        ...listOptions("/api/favorites"),
        limit: LIMIT,
        offset: OFFSET,
        lang: LANG,
      }),
      annotations: READ_ONLY,
    },
    async (a) =>
      call(
        api,
        "search_favorites",
        `/api/favorites${qs({ q: a.q, rare: a.rare, nikke: a.nikke, sort: a.sort, order: a.order, fields: a.fields, limit: a.limit, offset: a.offset, lang: a.lang })}`,
      ),
  );

  server.registerTool(
    "get_favorite",
    {
      title: "Get favorite item detail",
      description: "Favorite item (소장품) detail: stats per level, collection and exclusive skills. Levels are as shown in game — 애장품 (Favorite) 1–3, dolls (Collection) 0–15 — the same scale as get_user_nikke favoriteItem.level.",
      inputSchema: z.object({ id: z.string().min(1), lang: LANG }),
      annotations: READ_ONLY,
    },
    async (a) => call(api, "get_favorite", `/api/favorites/${enc(a.id)}${qs({ lang: a.lang })}`),
  );

  server.registerTool(
    "read_event",
    {
      title: "Read a whole story event",
      description:
        "A story event's full script, episode by episode in story order, as 'speaker: text' lines (Korean). Use this to summarize or retell an event instead of calling get_scene per episode. Long events arrive over several pages — continue from truncated.nextOffset.",
      inputSchema: z.object({
        id: z.string().min(1).describe("Event id from list_events, e.g. event_BunnyX777"),
        offset: OFFSET.describe("First episode to return (0-based)"),
        limit: z.number().int().min(1).max(30).default(30).describe("Episodes per page"),
      }),
      annotations: READ_ONLY,
    },
    async (a) => call(api, "read_event", `/api/events/${enc(a.id)}/script${qs({ offset: a.offset, limit: a.limit })}`, undefined, EVENT_PAGE_CHARS),
  );

  server.registerTool(
    "get_data_changes",
    {
      title: "Get data changes",
      description:
        "List new characters, new scenes and added dialogue counts since the previous data release with pagination. Use limit and offset to page through the change log.",
      inputSchema: z.object({
        fields: ROW_FIELDS,
        limit: LIMIT,
        offset: OFFSET,
      }),
      annotations: READ_ONLY,
    },
    async (a) => {
      return call(
        api,
        "get_data_changes",
        `/api/changes${qs({ fields: a.fields, limit: a.limit, offset: a.offset })}`,
      );
    },
  );

  server.registerTool(
    "get_character_voice",
    {
      title: "Get character voice lines",
      description:
        "Sample Korean dialogue across scenes and categories, with source lines, previous speaker, heuristic endings and address counts. Exact speaker unless family is true. Scripts label an alternate version (이격) with its base name, so a full 이격 name (e.g. 라피 : 레드 후드) covers only that version's own affection scenes; its main story and event lines are under the base name. Returns up to 60 lines (default 18).",
      inputSchema: z.object({
        speaker: z.string().describe("Character name (Korean, e.g. 라피 or 라피 : 레드 후드)"),
        family: z.boolean().default(false).describe("Include other versions of the character"),
        maxChapter: MAX_CHAPTER,
        limit: z.number().int().min(1).max(60).default(18),
        withSpeaker: z.string().optional().describe("Only quotes immediately after this Korean speaker"),
      }),
      annotations: READ_ONLY,
    },
    async (a) => {
      return call(
        api,
        "get_character_voice",
        `/api/character-voice${qs({ speaker: a.speaker, withSpeaker: a.withSpeaker, family: a.family ? 1 : undefined, maxChapter: a.maxChapter, limit: a.limit })}`,
      );
    },
  );

  server.registerTool(
    "search_lines",
    {
      title: "Search story dialogue",
      description:
        "Full-text search over every story line (main, events, sudden, affection, favorite items, library — Korean). Find who said something, where a phrase or topic comes up, or all lines of one speaker. Each hit names its scene and event; read around it with get_scene.",
      inputSchema: z.object({
        q: z.string().optional().describe("Text to find in the dialogue (Korean), punctuation ignored except punctuation-only searches with speaker"),
        speaker: z.string().optional().describe("Only lines spoken by this character (Korean name, e.g. 라피)"),
        exactSpeaker: z.boolean().optional().describe("Match normalized speaker exactly, overriding family"),
        previousSpeaker: z.string().min(1).optional().describe("Exact speaker on the immediately preceding raw row in this scene"),
        nextSpeaker: z.string().min(1).optional().describe("Exact speaker on the immediately following raw row in this scene"),
        context: z.number().int().min(0).max(5).optional().describe("Include up to N raw rows on each side as before and after, including markers"),
        compact: z.boolean().optional().describe("Omit scene labels, keeping groupId, line, speaker and text"),
        withSpeaker: z.string().optional().describe("A different speaker in the same scene (exact Korean name)"),
        maxChapter: MAX_CHAPTER,
        family: FAMILY,
        category: z.enum(SCENE_CATEGORIES).optional(),
        fields: ROW_FIELDS,
        limit: LIMIT,
        offset: OFFSET,
      }),
      annotations: READ_ONLY,
    },
    async (a) => {
      if (!a.q && !a.speaker) return text(JSON.stringify({ error: "give q, speaker or both" }), true);
      return call(
        api,
        "search_lines",
        `/api/lines${qs({ q: a.q, speaker: a.speaker, exactSpeaker: a.exactSpeaker ? 1 : undefined,
          previousSpeaker: a.previousSpeaker, nextSpeaker: a.nextSpeaker, context: a.context,
          withSpeaker: a.withSpeaker, maxChapter: a.maxChapter, family: a.family && !a.exactSpeaker ? 1 : undefined, category: a.category, fields: a.fields, limit: a.limit, offset: a.offset })}`,
        a.compact ? ({ lines, ...page }) => ({
          ...page, lines: lines.map(({ scene, ...hit }: { scene: unknown }) => hit),
        }) : undefined,
      );
    },
  );

  server.registerTool(
    "nikke_appearances",
    {
      title: "Where a character appears in the story",
      description:
        "Every story scene a character speaks in (all of their versions), with line counts, plus the story events they appear in ranked by how much they talk. Answers 'which events feature X' or 'where does X show up'.",
      inputSchema: z.object({
        maxChapter: MAX_CHAPTER,
        nameOrId: z.string().min(1).describe("Character name (any language) or id"),
        includeEvents: z.boolean().optional().describe("Set false to omit event totals repeated on every page"),
        category: z.enum(SCENE_CATEGORIES).optional(),
        fields: ROW_FIELDS,
        limit: LIMIT,
        offset: OFFSET,
      }),
      annotations: READ_ONLY,
    },
    async (a) =>
      call(
        api,
        "nikke_appearances",
        `/api/nikkes/${enc(a.nameOrId)}/appearances${qs({ maxChapter: a.maxChapter, category: a.category, fields: a.fields, limit: a.limit, offset: a.offset })}`,
        a.includeEvents === false ? ({ events, ...page }) => page : undefined,
      ),
  );

  server.registerTool(
    "get_nikke_spine",
    {
      title: "Spine animation asset URLs",
      description:
        "Spine viewer asset URLs for a character — stand (lobby), aim (firing stance incl. fire/skill tracks) and cover (incl. reload) triplets {atlas, skeleton, texture} for the base appearance and every costume. Render with a Spine 4.1 runtime. Each stand also gets gif {url, bytes} (idle) and gifs: a map of every pre-rendered lobby animation on jsDelivr — idle (대기) and action (터치 리액션), usable directly in <img>. Also includes burstCutscene visual assets from ArtHub, all texture pages, playback.layers and a viewerUrl that plays the character and background together; null for unavailable skins. For browser playback use burstViewerUrl when present (GIF-only skin), otherwise burstCutscene.viewerUrl. Raw external asset URLs retain the source host's CORS policy.",
      inputSchema: z.object({
        nameOrId: z.string().min(1).describe("Character name (any language) or id"),
      }),
      annotations: READ_ONLY,
    },
    async (a) => call(api, "get_nikke_spine", `/api/nikkes/${enc(a.nameOrId)}/spine`),
  );

  server.registerTool(
    "get_nikke_burst",
    {
      title: "Burst cutscene assets and viewer",
      description: "Burst skill cutscene visual assets for a character and every costume: Spine atlas, skeleton, all texture pages, runtime version, animation tracks and playback.layers. gif {url, bytes} is a pre-rendered cutscene GIF on jsDelivr usable directly in <img> (absent for unrendered skins). voice.burst/ready/full hold the skin's burst-related lines — Korean text and audio URL (the viewer plays voice.burst alongside the cutscene). For skins with only a GIF, open burstViewerUrl even if burstCutscene is null. Otherwise viewerUrl plays the whole cutscene with background and character synchronized. Prefer an authored combined animation; otherwise render independent skeleton instances in layer order using the same camera and time, not multiple tracks on one skeleton. source.viewerUrl retains the original ArtHub viewer. Raw external asset URLs retain the source host's CORS policy. Costumes without a dedicated cutscene fall back to the base appearance's; null only when the character has none at all. Non-burst voice lines are separate (get_nikke include voices). Exact names win; ambiguous partial names return candidates.",
      inputSchema: z.object({ nameOrId: z.string().min(1).describe("Character name (any language), id or resourceId"), lang: LANG }),
      annotations: READ_ONLY,
    },
    async (a) => call(api, "get_nikke_burst", `/api/nikkes/${enc(a.nameOrId)}/burst${qs({ lang: a.lang ?? "ko" })}`),
  );

  server.registerTool(
    "compare_nikkes",
    {
      title: "Compare characters side by side",
      description:
        "Profile and skills of 2–4 characters in one response, for comparing kits or picking between them. Each entry is what get_nikke returns by default; add include for more.",
      inputSchema: z.object({
        nikkes: z.array(z.string().min(1)).min(2).max(4).describe("Character names (any language) or ids"),
        include: z
          .array(z.enum(Object.keys(NIKKE_EXTRA) as [keyof typeof NIKKE_EXTRA]))
          .optional()
          .describe("Extra sections, as in get_nikke (statsPerLevel is large — compare at most 2 with it)"),
        lang: LANG,
      }),
      annotations: READ_ONLY,
    },
    async (a) => {
      const started = Date.now();
      const fields = [...NIKKE_DEFAULT_FIELDS, ...(a.include ?? []).map((k) => NIKKE_EXTRA[k]).filter(Boolean)].join(",");
      const shape = shapeNikke(a.include?.includes("skillLevels") ?? false);
      const rows = await Promise.all(
        a.nikkes.map(async (q) => {
          const get = (key: string) => api(`/api/nikkes/${enc(key)}${qs({ fields, lang: a.lang })}`);
          let res = await get(q);
          let d: any = await res.json();
          if (!res.ok) return { query: q, error: d.error ?? `status ${res.status}` };
          if (Array.isArray(d.characters)) {
            // "라피" also matches "라피 : 레드 후드" — an exact name wins
            const exact = await exactNameMatch(api, `/api/nikkes/${enc(q)}${qs({ fields })}`, q, d.characters);
            if (!exact) return { query: q, ambiguous: d.characters.map((c: any) => ({ id: c.id, name: c.name })) };
            res = await get(String(exact.id));
            d = await res.json();
          }
          return shape(d);
        }),
      );
      const out = fitJson(JSON.stringify({ count: rows.length, nikkes: rows }), COMPARE_CHARS);
      logCall("compare_nikkes", 200, started, out.text.length);
      return result(out.text, out.isError);
    },
  );

  server.registerTool(
    "story_route",
    {
      title: "Story reading order",
      description:
        "The recommended order to read NIKKE's story (up to Chapter 50), from the community guide linked on the Arca Live NIKKE channel: main chapters (game numbering, 0-based) with events, side stories and affection stories slotted in, each marked required or optional (with importance) and with notes, including where other guides disagree. 'unplaced' lists events the guide doesn't position (mostly seasonal). Favorite-item stories (kind 'favorite') aren't in the guide: they sit optional at the very end, and that position says nothing about where they fall in the plot. Entries with inData=false have no script here. Credit the guide (sources.S) when presenting it.",
      inputSchema: z.object({}),
      annotations: READ_ONLY,
    },
    async () => call(api, "story_route", "/api/story/route"),
  );

  server.registerTool(
    "next_story",
    {
      title: "What to read next",
      description:
        "Next stories on the reading route from where the reader is. Give the last main chapter they finished (game numbering: Chapter 0 = the first; -1 = just starting) or the story they just finished, plus what they've already read. Returns next (in order; each says required or optional) and missed (required stories earlier on the route they haven't read — only when done is given).",
      inputSchema: z.object({
        chapter: z.number().int().min(-1).optional().describe("Last main chapter finished, game numbering (0-based)"),
        after: z.string().optional().describe("Or: the event id/title just finished, e.g. event_lastkingdom2 or 'LAST KINGDOM II'"),
        done: z.array(z.string()).optional().describe("Already read: titles ('RED ASH'), event ids, or main chapter numbers as strings"),
        requiredOnly: z.boolean().default(false).describe("Skip optional stories"),
        limit: z.number().int().min(1).max(20).default(5),
      }),
      annotations: READ_ONLY,
    },
    async (a) => {
      if (a.chapter === undefined && !a.after) return text(JSON.stringify({ error: "give chapter or after" }), true);
      // the route reads a comma inside a title as part of it, and clients also
      // send several titles as one comma-separated string
      const done = a.done?.join(",");
      return call(
        api,
        "next_story",
        `/api/story/next${qs({ chapter: a.chapter, after: a.after, done, required: a.requiredOnly ? 1 : undefined, limit: a.limit })}`,
      );
    },
  );

  server.registerTool(
    "api_get",
    {
      title: "Call another read endpoint",
      description:
        "Catalog (use limit=5 for skills and shots, snapshot from /api/meta/manifest). Monster models and stage enemies include unofficial Korean nameKo, ko labels and imageUrl. Models flag substitute art with imageFallback=true. Campaign stage example /api/stages/50-36/waves. Monster IDs link to /api/monsters/:id/stages. Use stage_id for towers, map id for relics and season id (solo-1000045) for raid bosses. Paths: " + [...campaignRoutes, ...libraryRoutes].map(r => r.path).join(", ") + ". Find characters matching ALL effect codes or Korean labels via /api/effect-nikkes?effects=1,2&level=1. See /api/meta/effect-enums. For archived buff and debuff records use /api/skills/:id/effects?level=1 or /api/effects?functionId=101030101. Use /api/meta/coverage for gaps and /api/meta/sources for pinned versions. Arena rewards use MinRank as id. Boost buffs expose conditions. Use /api/skills/:id/chain?level=1 for trigger roots and directed effect links. Use /api/catalog/changes?table=skills with from and snapshot for sync. /api/catalog/history needs table, key and a JSON pointer field. Monster and growth values are raw. Check sourceVersion and missing IDs: " + catalogRoutes.map(r => r.path).join(", ") + ". GET the endpoints without a dedicated tool: /api/stages (?chapter=&mode=), /api/stages/:id, /api/costumes (?nikke=&grade=), /api/costumes/:id, /api/equips, /api/equips/options, /api/cubes, /api/avatars, /api/meta/filters, /api/archives (?type=, in-game record-room hierarchy), /api/relics (?q=&category=lost_relics|event_lost_relics&collection=, 유실물 씬 + 컬렉션 롤업), /api/tables and /api/tables/:file (raw synced tables — tower_list, stage_list, CharacterLevelTable etc.; page big ones with ?limit=&offset=), /api/nikkes/:id/spine (asset urls; stand.gif = pre-rendered lobby idle gif) and /api/nikkes/:id/spine.gif?skin=&anim= (idle=로비 대기, action=터치 리액션) and /api/nikkes/:id/burst.gif?skin= (pre-rendered burst cutscene; both come back as a {redirect} to the jsDelivr file). Add lang=ko to flatten names. See /openapi.json for parameters.",
      inputSchema: z.object({
        path: z.string().startsWith("/api/").describe("Path with query string, e.g. /api/stages?chapter=1&lang=ko"),
      }),
      annotations: READ_ONLY,
    },
    async (a) => {
      // check what the router will actually see — the URL parser resolves
      // percent-encoded dot segments, so the raw string can't be trusted
      const u = new URL(a.path, "http://mcp");
      if (a.path.includes("..") || !(API_GET_ALLOWED.test(u.pathname) || catalogPaths.some(re => re.test(u.pathname)))) {
        return text(
          JSON.stringify({
            error:
              "path not allowed — api_get serves catalog, stages, costumes, equips, cubes, avatars, meta, cdn, tables, archives, relics and nikke spine/burst asset paths; use the dedicated tools for the rest",
          }),
          true,
        );
      }
      // list paths return the whole table without a limit — a bare
      // /api/stages is ~60k chars, so apply paging defaults when the
      // caller didn't set any (detail/meta/cdn paths are exempt)
      if (/^\/api\/(stages|costumes|equips|cubes|avatars)\/?$/.test(u.pathname) || u.pathname === "/api/equips/options") {
        if (!u.searchParams.has("limit")) u.searchParams.set("limit", "20");
        if (!u.searchParams.has("lang")) u.searchParams.set("lang", "ko");
      }
      // raw tables are whole files — default to paged reads too
      if (/^\/api\/tables\/.+/.test(u.pathname) && !u.searchParams.has("limit")) {
        const whole = u.pathname + u.search;
        u.searchParams.set("limit", "100");
        const page = await call(api, "api_get", u.pathname + u.search);
        // favorite_rare_map.json is an object — it has no rows to page
        return "isError" in page && page.content[0].text.includes("not a list table") ? call(api, "api_get", whole) : page;
      }
      return call(api, "api_get", u.pathname + u.search);
    },
  );

  server.registerTool(
    "get_user_profile",
    {
      title: "Get player profile",
      description:
        "A player's public profile (nickname, level, team combat, campaign progress, towers) from their BlablaLink share link. Live and rate limited.",
      inputSchema: z.object({ blablaid: BLABLAID.optional(), area: AREA, lang: LANG }),
      annotations: LIVE,
    },
    userTool("get_user_profile", (a: { blablaid?: string; area?: number; lang: string }) => {
      const blablaid = a.blablaid ?? boundBlablaid;
      return blablaid
        ? call(api, "get_user_profile", `/api/user${qs({ blablaid, area: a.area, lang: a.lang })}`)
        : needBlablaid();
    }),
  );

  server.registerTool(
    "get_user_nikkes",
    {
      title: "List a player's NIKKEs",
      description:
        "Characters a player owns with level, combat power, limit break (grade) and core, sorted by combat power (highest first) — enough for names and power rankings. Filters work like search_nikkes. A full roster can take more than one page — continue from truncated.nextOffset. Use get_user_nikke for one character's full build, get_user_nikke_builds for several, get_user_roster to cover every server. Live and rate limited.",
      inputSchema: z.object({
        blablaid: BLABLAID.optional(),
        area: AREA,
        name: z.string().optional().describe("Name substring, any language"),
        ...FILTERS,
        fields: z.string().optional().describe("Comma-separated dot paths kept per entry, e.g. 'character.name,level'"),
        offset: OFFSET,
        lang: LANG,
      }),
      annotations: LIVE,
    },
    userTool("get_user_nikkes", (a: Record<string, string | number | undefined>) => {
      const blablaid = a.blablaid ?? boundBlablaid;
      if (!blablaid) return needBlablaid();
      return call(
        api,
        "get_user_nikkes",
        `/api/user/nikke${qs({
          blablaid,
          area: a.area,
          name: a.name,
          element: a.element,
          class: a.class,
          burst: a.burst,
          corporation: a.corporation,
          weapon: a.weapon,
          rarity: a.rarity,
          fields: a.fields,
          lang: a.lang,
        })}`,
        // the route has no paging, so a roster past MAX_CHARS is cut here
        (d) => ({ ...d, offset: Number(a.offset ?? 0), nikkes: (d.nikkes ?? []).slice(Number(a.offset ?? 0)) }),
      );
    }),
  );

  server.registerTool(
    "get_user_nikke",
    {
      title: "Get one of a player's NIKKEs",
      description:
        "Build detail of one owned character: skill levels, equipment, cube, favorite item. favoriteItem.type is Favorite (애장품, level = phase 1–3) or Collection (a commander doll, level 0–15; not the character's own item); ownFavoriteItem is that character's 애장품, null when the game has none. An exact character name returns that character even when other owned versions also match — the rest are listed in alsoMatched. A name that only partially matches several owned characters returns a list — call again with an id. Live and rate limited.",
      inputSchema: z.object({
        blablaid: BLABLAID.optional(),
        area: AREA,
        nameOrId: z.string().min(1).describe("Character name (partial, any language) or id"),
        lang: LANG,
      }),
      annotations: LIVE,
    },
    userTool("get_user_nikke", (a: { blablaid?: string; area?: number; nameOrId: string; lang: string }) => {
      const blablaid = a.blablaid ?? boundBlablaid;
      return blablaid
        ? call(api, "get_user_nikke", `/api/user/nikke/${enc(a.nameOrId)}${qs({ blablaid, area: a.area, exact: "1", lang: a.lang })}`)
        : needBlablaid();
    }),
  );

  server.registerTool(
    "get_user_nikke_builds",
    {
      title: "Get several of a player's NIKKEs",
      description:
        "Build detail of several owned characters in one call: skill levels, equipment, cube, favorite item. Omit nikkes to cover every owned character, strongest first. Use this instead of repeated get_user_nikke calls, which trip the rate limit. Exact names win over other versions; notFound and ambiguous report names it couldn't resolve. Pass fields when only some values are needed — a full build is about 1,700 characters per nikke. Long answers come back in pages — continue from truncated.nextOffset. Live and rate limited.",
      inputSchema: z.object({
        blablaid: BLABLAID.optional(),
        area: AREA,
        nikkes: z.array(z.string().min(1)).min(1).max(50).optional().describe("Character names (any language) or ids. Omit for every owned character"),
        fields: z.string().optional().describe("Comma-separated dot paths kept per entry, e.g. 'character.name,favoriteItem'"),
        offset: OFFSET,
        lang: LANG,
      }),
      annotations: LIVE,
    },
    userTool("get_user_nikke_builds", (a: { blablaid?: string; area?: number; nikkes?: string[]; fields?: string; offset?: number; lang: string }) => {
      const blablaid = a.blablaid ?? boundBlablaid;
      return blablaid
        ? call(api, "get_user_nikke_builds", `/api/user/nikke-builds${qs({ blablaid, area: a.area, ...(a.nikkes ? { names: a.nikkes.join(",") } : { all: "1" }), fields: a.fields, limit: a.fields ? undefined : BUILDS_PAGE, offset: a.offset, lang: a.lang })}`, noteMoreBuilds)
        : needBlablaid();
    }),
  );

  server.registerTool(
    "get_user_roster",
    {
      title: "Get a player's full roster",
      description:
        "Every character a player owns, condensed to name_code/level/combat/grade/core per server area — the full upstream payload (details, equips, stateEffects, outpost) is too large for a tool response, use REST /api/user/:id/roster for that. Sweeps all 5 server areas (~1.3s) — pass area to fetch one. Live and rate limited.",
      inputSchema: z.object({
        blablaid: BLABLAID.optional(),
        area: z
          .number()
          .int()
          .optional()
          .describe("Server area: 83 KR · 81 JP · 84 Global · 82 NA · 85 SEA. Omit to sweep all five"),
      }),
      annotations: LIVE,
    },
    userTool("get_user_roster", (a: { blablaid?: string; area?: number }) => {
      const blablaid = a.blablaid ?? boundBlablaid;
      const shape = (d: any) => ({
        intlOpenId: d.intlOpenId,
        areas: (d.areas ?? []).map((ar: any) => ({
          area: ar.area,
          count: (ar.characters ?? []).length,
          characters: (ar.characters ?? []).map((ch: any) => ({
            name_code: ch.name_code,
            level: ch.lv,
            combat: ch.combat,
            grade: ch.grade,
            core: ch.core,
          })),
        })),
      });
      return blablaid
        ? call(api, "get_user_roster", `/api/user/roster${qs({ blablaid, area: a.area })}`, shape)
        : needBlablaid();
    }),
  );

  server.registerTool(
    "get_stage_lineups",
    {
      title: "Get stage clear lineups",
      description:
        "Community clear rankings for a campaign stage — the squads players cleared it with, lowest total combat first (BlablaLink opt-in leaderboard, cross-server). Accepts a stage id or a '44-36' style stage number. Live and rate limited.",
      inputSchema: z.object({
        stageId: z
          .union([z.number().int(), z.string()])
          .describe("Stage id (6044044) or stage number ('44-36')"),
        area: z
          .number()
          .int()
          .optional()
          .describe("Server area: 83 KR · 81 JP · 84 Global · 82 NA · 85 SEA. Omit for the lookup account's server"),
        sort: z
          .enum(["low", "high"])
          .optional()
          .describe("Order by total combat — 'low' (default, lowest first) or 'high'"),
        nikke: z
          .string()
          .optional()
          .describe("Only lineups containing this character — name (any language, partial) or id"),
      }),
      annotations: LIVE,
    },
    userTool("get_stage_lineups", (a: { stageId: number | string; area?: number; sort?: string; nikke?: string }) => {
      const shape = (d: any) => ({
        stage: d.stage,
        count: d.count,
        lineups: (d.lineups ?? []).map((e: any) => ({
          rank: e.rank,
          nickname: e.nickname,
          areaId: e.areaId,
          totalCombat: e.totalCombat,
          clearedAt: e.clearedAt,
          squad: (e.squad ?? []).map((s: any) => ({
            slot: s.slot,
            // a character newer than the data resolves to {id} only
            ...(s.character?.name ? { name: s.character.name } : { id: s.character?.id }),
            level: s.level,
            combat: s.combat,
          })),
        })),
      });
      return call(api, "get_stage_lineups", `/api/stages/${encodeURIComponent(a.stageId)}/lineups${qs({ area: a.area, sort: a.sort, nikke: a.nikke })}`, shape);
    }),
  );

  server.registerTool(
    "get_redeem_codes",
    {
      title: "Get active redeem codes",
      description:
        "CDK redemption codes (BlablaLink public feed) — code text, target server regions, validity window, and whether each is currently redeemable. Live and rate limited.",
      inputSchema: z.object({}),
      annotations: LIVE,
    },
    userTool("get_redeem_codes", () =>
      call(api, "get_redeem_codes", "/api/codes", (d: any) => ({
        count: d.count,
        codes: d.codes,
      })),
    ),
  );

  // ChatGPT's connector/deep-research contract: search(query) -> results with
  // id/title/url, fetch(id) -> one document. Ids are "<kind>:<key>".
  server.registerTool(
    "search",
    {
      title: "Search everything",
      description:
        "Search characters, story events, story scenes and favorite items at once. Returns ids for fetch. Prefer the specific tools when you know the kind.",
      inputSchema: z.object({ query: z.string().min(1) }),
      outputSchema: z.object({ results: z.array(z.object({ id: z.string(), title: z.string(), url: z.string() })) }),
      annotations: READ_ONLY,
    },
    async ({ query }) => {
      const started = Date.now();
      let failed = false;
      const get = async (p: string) => {
        const r = await api(p);
        if (!r.ok) failed = true;
        return r.ok ? ((await r.json()) as any) : {};
      };
      const q = enc(query);
      const [nikkes, events, scenes, favorites] = await Promise.all([
        get(`/api/nikkes?q=${q}&family=1&limit=8&lang=ko&fields=id,name`),
        get(`/api/events?q=${q}&limit=5&fields=id,title`),
        get(`/api/scenes?q=${q}&limit=5&fields=groupId,name,collection`),
        get(`/api/favorites?q=${q}&limit=5&lang=ko&fields=id,name`),
      ]);
      const results = [
        ...(nikkes.characters ?? []).map((c: any) => ({ id: `nikke:${c.id}`, title: String(c.name), url: link(`/api/nikkes/${c.id}`) })),
        ...(events.events ?? []).map((e: any) => ({ id: `event:${e.id}`, title: String(e.title ?? e.id), url: link(`/api/events/${e.id}`) })),
        ...(scenes.scenes ?? []).map((s: any) => ({ id: `scene:${s.groupId}`, title: [s.collection, s.name ?? s.groupId].filter(Boolean).join(" · "), url: link(`/api/scenes/${s.groupId}`) })),
        ...(favorites.favorites ?? []).map((f: any) => ({ id: `favorite:${f.id}`, title: String(f.name), url: link(`/api/favorites/${f.id}`) })),
      ];
      if (failed && !results.length) {
        logCall("search", 503, started, 0);
        return text(JSON.stringify({ error: "search is unavailable — retry shortly" }), true);
      }
      const out = JSON.stringify({ results });
      logCall("search", 200, started, out.length);
      return result(out);
    },
  );

  server.registerTool(
    "fetch",
    {
      title: "Fetch a document",
      description: "Fetch one item by an id from search (nikke:<id>, event:<id>, scene:<groupId>, favorite:<id>).",
      inputSchema: z.object({ id: z.string().min(1) }),
      outputSchema: z.object({
        id: z.string(),
        title: z.string(),
        text: z.string(),
        url: z.string(),
        metadata: z.object({ kind: z.string() }),
      }),
      annotations: READ_ONLY,
    },
    async ({ id }) => {
      const started = Date.now();
      const [kind, key] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
      const route: Record<string, [string, string, (d: any) => unknown]> = {
        nikke: [`/api/nikkes/${enc(key)}`, `?lang=ko&fields=${NIKKE_DEFAULT_FIELDS.join(",")}`, (d) => d],
        event: [`/api/events/${enc(key)}`, "", (d) => d],
        scene: [`/api/scenes/${enc(key)}`, "", shapeScene(false)],
        favorite: [`/api/favorites/${enc(key)}`, "?lang=ko", (d) => d],
      };
      const r = route[kind];
      if (!key || !r) return text(JSON.stringify({ error: `unknown id "${id}" — use an id returned by search` }), true);
      const res = await api(r[0] + r[1]);
      if (!res.ok) {
        logCall("fetch", res.status, started, 0);
        return text(await res.text(), true);
      }
      const data: any = r[2](await res.json());
      const doc = fitJson(JSON.stringify(data));
      const out = JSON.stringify({
        id,
        title: String(data.title ?? data.name ?? key),
        text: doc.text,
        url: link(r[0]),
        metadata: { kind },
      });
      logCall("fetch", res.status, started, out.length);
      return result(out);
    },
  );

  // a failed read must be a protocol error — an {"error"} body returned as
  // contents would be attached to the chat as if it were the document
  const readResource = async (uri: URL, path: string) => {
    const res = await api(path);
    if (res.status === 404) throw new ResourceNotFoundError(uri.href);
    if (!res.ok) throw new Error(`resource unavailable (${res.status})`);
    return { contents: [{ uri: uri.href, mimeType: "application/json", text: fitJson(await res.text()).text }] };
  };

  // resources: the filter vocabulary and per-character docs, for clients that
  // attach context instead of calling tools (Claude's @-mentions)
  server.registerResource(
    "filters",
    "nikke://filters",
    { title: "Filter values", description: "Every element/class/burst/corporation/weapon/rarity and other filter value", mimeType: "application/json" },
    (uri) => readResource(uri, "/api/meta/filters"),
  );

  server.registerResource(
    "nikke",
    new ResourceTemplate("nikke://nikke/{id}", {
      list: undefined,
      complete: {
        id: async (value) => {
          if (!value) return [];
          const r = await api(`/api/nikkes?q=${enc(value)}&limit=10&fields=id`);
          return r.ok ? ((await r.json()) as any).characters.map((c: any) => String(c.id)) : [];
        },
      },
    }),
    { title: "Character detail", description: "One character's profile and skills (Korean)", mimeType: "application/json" },
    (uri, vars) => readResource(uri, `/api/nikkes/${enc(String(vars.id))}?lang=ko&fields=${NIKKE_DEFAULT_FIELDS.join(",")}`),
  );

  return server;
}

export const createNikkeMcp = (api: Fetcher, version: string, origin: string, boundBlablaid?: string) =>
  createMcpHandler(() => buildServer(api, version, origin, boundBlablaid), {
    onerror: () => console.error(JSON.stringify({ mcp: "error" })),
  });
