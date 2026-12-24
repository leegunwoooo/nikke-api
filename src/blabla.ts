// Blablalink authenticated API client.
// Uses the owner's Level Infinite credentials (env: BLA_OPEN_ID, BLA_TOKEN,
// BLA_UID, BLA_CHANNEL_ID, BLA_EXPIRES — the values from localStorage
// `__ss_storage_ls_cache_login_meta__` after logging into blablalink) to
// obtain a `game_*` cookie session via /api/user/Login, then calls the
// game-proxy endpoints used by the ShiftyPad profile pages.

import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";

const BASE = "https://api.blablalink.com";

// an upstream call that never answers would hang its request, and a hung login
// would hang every later lookup that shares the session
const TIMEOUT_MS = 15_000;
const upstream = (path: string, init: RequestInit) =>
  fetch(`${BASE}${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });

export interface BlaCreds {
  open_id: string;
  token: string;
  uid: string;
  channel_id: number;
  expires: string;
}
export const blaCredsContext = new AsyncLocalStorage<BlaCreds>();

export class BlaCredentialsUnavailable extends Error {}

const sessions = new Map<string, Promise<string>>();
const MAX_SESSIONS = 32;

export const resetBlaSession = () => sessions.clear();

const envCreds = (): BlaCreds | null =>
  process.env.BLA_OPEN_ID && process.env.BLA_TOKEN
    ? {
        open_id: process.env.BLA_OPEN_ID,
        token: process.env.BLA_TOKEN,
        uid: process.env.BLA_UID ?? "",
        channel_id: Number(process.env.BLA_CHANNEL_ID ?? 6),
        expires: process.env.BLA_EXPIRES ?? "",
      }
    : null;

// the lookup account's own credentials — for calls that need "the viewer's"
// identity (e.g. its home server area), not a target player's
export const accountCreds = () => blaCredsContext.getStore() ?? envCreds();

async function doLogin(c: BlaCreds): Promise<string> {
  const { open_id: openId, token } = c;
  const res = await upstream("/api/user/Login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    redirect: "manual",
    body: JSON.stringify({
      game_openid: openId,
      game_channelid: c.channel_id,
      game_token: token,
      game_id: "29080",
      game_expire_time: c.expires,
      game_uid: c.uid,
    }),
  });
  const cookies = res.headers
    .getSetCookie()
    .map((s) => s.split(";")[0])
    .filter(Boolean);
  const j = (await res.json()) as { code?: number };
  if (j.code !== 0 || !cookies.length) throw new Error("blabla login failed");
  return cookies.join("; ");
}

function login(creds: BlaCreds, key: string): Promise<string> {
  const existing = sessions.get(key);
  if (existing) return existing;

  if (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value!);
  const pending = doLogin(creds).catch((error: unknown) => {
    if (sessions.get(key) === pending) sessions.delete(key);
    throw error;
  });
  sessions.set(key, pending);
  return pending;
}

export interface GameResponse<T = unknown> {
  code: number;
  code_type?: number;
  msg?: string;
  data: T;
}

// upstream "request too frequently" — bursts (e.g. the roster endpoint's
// multi-area sweep) trip this even on a healthy session. Retried with
// backoff below; returning the last response keeps the caller's error real.
const RATE_LIMIT_CODES = new Set([212000]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function post<T>(path: string, body: Record<string, unknown>): Promise<GameResponse<T>> {
  const creds = accountCreds();
  if (!creds) throw new BlaCredentialsUnavailable("blabla credentials not configured");
  const key = createHash("sha256").update(
    JSON.stringify([creds.open_id, creds.token, creds.uid, creds.channel_id, creds.expires]),
  ).digest("hex");
  let limited: GameResponse<T> | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) await sleep(400 * 2 ** (attempt - 1) + Math.random() * 200);
    for (let i = 0; i < 2; i++) {
      const session = login(creds, key);
      const cookie = await session;
      const r = await upstream(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(body),
      });
      const j = (await r.json()) as GameResponse<T>;
      if (j.code === 300001 || j.code === 300004) {
        // A slow rejection from an expired session cannot invalidate its replacement.
        if (sessions.get(key) === session) sessions.delete(key);
        continue;
      }
      if (RATE_LIMIT_CODES.has(j.code ?? -1)) {
        limited = j;
        break;
      }
      return j;
    }
    if (!limited) throw new Error("blabla auth failed"); // session rejected twice
    // rate limited — the outer loop backs off and retries
  }
  if (limited) return limited;
  throw new Error("blabla auth failed");
}

export const gameApi = <T = unknown>(
  service: "Game" | "Tools",
  method: string,
  body: Record<string, unknown>,
) => post<T>(`/api/game/proxy/${service}/${method}`, body);

// /api/game/direct/* is the unauthenticated public variant (redeem codes,
// guild cards, ...) — no session, no credentials, safe to call freely.
export async function gameApiDirect<T = unknown>(
  method: string,
  body: Record<string, unknown> = {},
): Promise<GameResponse<T>> {
  const r = await upstream(`/api/game/direct/Game/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await r.json()) as GameResponse<T>;
}

export const playerInfo = <T = unknown>(intlOpenId: string) =>
  post<T>("/api/ugc/direct/standalonesite/User/GetUserGamePlayerInfo", {
    intl_open_id: intlOpenId,
  });

// shared-profile openid: base64 of "<game_id>-<intl_open_id>"
export function decodeOpenid(input: string): { intlOpenId: string } | null {
  let oid = input.trim();
  const m = oid.match(/openid=([^&#\s]+)/); // accept full share URLs too
  if (m) oid = m[1];
  try {
    // an id copied from the address bar still has its padding as %3D, and is
    // encoded once more when it is passed on
    for (let i = 0; i < 2 && oid.includes("%"); i++) oid = decodeURIComponent(oid);
  } catch {
    return null; // malformed percent-encoding — not a valid share URL
  }
  // Buffer skips characters outside base64 and decodes the rest, which can turn
  // a damaged id into someone else's. Text around the id is fine (a quote, the
  // closing bracket or word after a pasted link), more base64 behind a gap is not
  const [, body = "", pad = "", tail = ""] = oid.match(/^[^\w+/-]*([\w+/\s-]+)(=*)(.*)$/s) ?? [];
  if (!body || (pad ? /^[\w+-]/ : /[\w+/-]/).test(tail)) return null;
  const parts = Buffer.from(body, "base64").toString("utf8").split("-");
  const id = parts.length === 2 ? parts[1] : oid;
  return /^\d+$/.test(id) ? { intlOpenId: id } : null;
}
