import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { createApp } from "../src/factory.js";
import { fsStorage } from "../src/storage.js";

const app = await createApp(fsStorage(path.join(import.meta.dirname, "fixtures/dist")));
const json = async (url: string) => {
  const res = await app.request(url);
  assert.equal(res.status, 200, url);
  return res.json() as Promise<any>;
};

test("?fields keeps a whole list when a path inside it is also asked for", async () => {
  const { costumes } = await json("/api/nikkes/1?fields=costumes");
  assert.equal(costumes.length, 2);
  for (const fields of ["costumes,costumes.0.id", "costumes.0.id,costumes"])
    assert.deepEqual((await json("/api/nikkes/1?fields=" + fields)).costumes, costumes, fields);
  assert.deepEqual(await json("/api/nikkes/1?fields=costumes.0.id"), { costumes: { 0: { id: costumes[0].id } } });
});

test("overlapping ?fields never write into the shared character data", async () => {
  const before = await json("/api/nikkes/1");
  assert.ok(Array.isArray(before.details.attractiveScenarios));
  await json("/api/nikkes/1?fields=details,details.attractiveScenarios.0.sceneGroupId");
  assert.deepEqual(await json("/api/nikkes/1"), before);
});
