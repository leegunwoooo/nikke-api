import assert from "node:assert/strict";
import { test } from "node:test";
import { bounded, recentJson } from "../src/read-cache.js";

test("concurrent reads share a load, hits update recency, failures retry", async () => {
  const calls: string[] = [];
  const read = recentJson(async file => {
    calls.push(file);
    if (file === "bad") throw new Error("unavailable");
    return { file };
  }, 2);
  const [first, second] = await Promise.all([read("a"), read("a")]);
  assert.equal(first, second);
  for (const key of ["b", "a", "c", "a", "b"]) await read(key);
  assert.deepEqual(calls, ["a", "b", "c", "b"]);
  await assert.rejects(read("bad"), /unavailable/);
  await assert.rejects(read("bad"), /unavailable/);
  assert.deepEqual(calls.slice(4), ["bad", "bad"]);
});

test("evicted load failure cannot remove the replacement for the same file", async () => {
  let reject!: (e: Error) => void;
  let calls = 0;
  const read = recentJson(async () => ++calls === 1
    ? new Promise((_, fail) => { reject = fail; }) : calls, 1);
  const first = read("a");
  await read("b");
  await read("a");
  reject(new Error("old"));
  await assert.rejects(first, /old/);
  assert.equal(await read("a"), 3);
});

test("timeouts still reject stuck reads", async () => {
  await assert.rejects(bounded(new Promise(() => {}), "timeout", 1), /timeout/);
});
