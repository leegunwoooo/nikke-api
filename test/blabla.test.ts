
import assert from "node:assert/strict";
import { test } from "node:test";
import { blaCredsContext, gameApi, resetBlaSession, type BlaCreds } from "../src/blabla.js";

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
