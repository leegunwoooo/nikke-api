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
