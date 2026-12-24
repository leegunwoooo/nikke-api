import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { createApp } from "../src/factory.js";
import { fsStorage } from "../src/storage.js";

const base = fsStorage(path.join(import.meta.dirname, "fixtures/dist"));
const app = await createApp(base);
const json = async (url: string) => {
  const res = await app.request(url);
  assert.equal(res.status, 200, url);
  return res.json() as Promise<any>;
};

test("/api/meta/filters lists the prologue as stage chapter 0", async () => {
  assert.ok((await json("/api/stages?chapter=0")).count > 0);
  assert.deepEqual((await json("/api/meta/filters")).stageChapters, [0, 1]);
});

test("a search that normalizes to nothing matches no one on any list", async () => {
  for (const blank of ["%20", "-", "_-"]) {
    for (const url of ["costumes?q=", "costumes?nikke=", "equips?q=", "equips/options?q=", "avatars?q=", "favorites?q=",
      "favorites?nikke=", "cubes?q=", "relics?q=", "relics?collection=", "recruitments?q=", "voice-actors?q=", "nikkes?cv=", "archives?type="])
      assert.equal((await json("/api/" + url + blank)).count, 0, url + blank);
    // same rule as /api/nikkes/:id, not a list of every costume
    assert.equal((await app.request("/api/costumes/" + blank)).status, 404, blank);
  }
  // an empty value is still no filter
  for (const url of ["costumes?q=", "favorites?nikke=", "voice-actors?q=", "relics?q="])
    assert.ok((await json("/api/" + url)).count > 0, url);
});
