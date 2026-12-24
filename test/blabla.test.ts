
import assert from "node:assert/strict";
import { test } from "node:test";
import { blaCredsContext, decodeOpenid, gameApi, resetBlaSession, type BlaCreds } from "../src/blabla.js";

test("concurrent accounts and credential refreshes keep login and cookies separate", async () => {
  resetBlaSession();
  const original = globalThis.fetch;
  const old: BlaCreds = { open_id: "first", token: "old", uid: "1", channel_id: 6, expires: "" };
  const refreshed = { ...old, token: "new" };
  const other = { ...old, open_id: "second", uid: "2" };
  const loginIds: string[] = [];
  const cookies: string[] = [];
  let releaseOld!: () => void;
  const oldGate = new Promise<void>(resolve => { releaseOld = resolve; });
  globalThis.fetch = (async (input, init) => {
    const body = JSON.parse(String(init?.body));
    if (String(input).endsWith("/api/user/Login")) {
      const id = body.game_openid + "-" + body.game_token;
      loginIds.push(id);
      if (id === "first-old") await oldGate;
      return Response.json({ code: 0 }, { headers: { "set-cookie": "game_session=" + id } });
    }
    cookies.push(new Headers(init?.headers).get("Cookie")!);
    return Response.json({ code: 0, data: {} });
  }) as typeof fetch;
  const lookup = (creds: BlaCreds) => blaCredsContext.run(creds, () => gameApi("Game", "GetUserProfileBasicInfo", {}));
  try {
    const pending = [lookup(old), lookup(old)];
    await Promise.all([lookup(refreshed), lookup(other)]);
    releaseOld();
    await Promise.all(pending);
    await lookup(refreshed);
    assert.deepEqual(loginIds, ["first-old", "first-new", "second-old"]);
    assert.deepEqual(cookies.sort(), [
      "game_session=first-new", "game_session=first-new", "game_session=first-old",
      "game_session=first-old", "game_session=second-old",
    ]);
  } finally {
    releaseOld();
    globalThis.fetch = original;
    resetBlaSession();
  }
});

test("a login that never answers times out instead of hanging every later lookup", async () => {
  resetBlaSession();
  const original = globalThis.fetch;
  const timeout = AbortSignal.timeout;
  const keepAlive = setInterval(() => {}, 1000); // AbortSignal.timeout alone doesn't hold the process open
  const creds: BlaCreds = { open_id: "hang", token: "t", uid: "", channel_id: 6, expires: "" };
  const lookup = () => blaCredsContext.run(creds, () => gameApi("Game", "GetUserProfileBasicInfo", {}));
  const limits: number[] = [];
  let logins = 0;
  AbortSignal.timeout = (ms) => (limits.push(ms), timeout.call(AbortSignal, 20));
  globalThis.fetch = (async (input, init) => {
    if (!String(input).endsWith("/api/user/Login")) return Response.json({ code: 0, data: {} });
    if (++logins > 1) return Response.json({ code: 0 }, { headers: { "set-cookie": "game_session=ok" } });
    return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)));
  }) as typeof fetch;
  const settled = (p: Promise<unknown>) =>
    Promise.race([p.then(() => "ok", () => "failed"), new Promise((resolve) => setTimeout(resolve, 500, "hung"))]);
  try {
    assert.equal(await settled(lookup()), "failed");
    assert.equal(await settled(lookup()), "ok"); // the hung session is not reused
    assert.ok(limits.length > 0 && limits.every((ms) => ms > 1000 && ms <= 30_000));
  } finally {
    clearInterval(keepAlive);
    AbortSignal.timeout = timeout;
    globalThis.fetch = original;
    resetBlaSession();
  }
});

test("decodeOpenid reads percent-encoded ids and share URLs with a fragment", () => {
  const share = "https://www.blablalink.com/user?openid=";
  // 9, 10 and 11 digits give base64 with no, two and one padding characters
  for (const id of ["123456789", "1234567890", "12345678901"]) {
    const raw = Buffer.from(`29080-${id}`).toString("base64");
    const enc = encodeURIComponent(raw);
    const bare = raw.replace(/=+$/, "");
    for (const input of [
      id, raw, bare, enc, ` ${raw}\n`, share + raw, share + enc, share + encodeURIComponent(enc),
      `${share}${enc}&lang=ko`, `${share}${enc}#tab`, `${share}${bare}#tab`,
    ]) assert.deepEqual(decodeOpenid(input), { intlOpenId: id }, input);
  }
  for (const bad of ["", "abc", "%ZZ", `${share}%ZZ`, "12345!", "MjkwODAtMTIzNDU2Nzg5MDE!3D", "MjkwODAtMTIz=NDU2"])
    assert.equal(decodeOpenid(bad), null, bad);
});

test("decodeOpenid ignores text pasted around the id", () => {
  for (const id of ["123456789", "1234567890", "12345678901"]) {
    const raw = Buffer.from(`29080-${id}`).toString("base64");
    const share = `https://www.blablalink.com/user?openid=${encodeURIComponent(raw)}`;
    for (const input of [
      `(${share})`, `<${share}>`, `"${share}"`, `[profile](${share})`, `${share}.`, `${share},`, `${share}입니다`,
      `${share}\u200b`, ...(raw.endsWith("=") ? [`${share}/`] : []), `"${raw}"`, `\`${raw}\``, `${raw},`,
    ]) assert.deepEqual(decodeOpenid(input), { intlOpenId: id }, input);
  }
});
