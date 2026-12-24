import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { createApp } from "../src/factory.js";
import { buildOpenapi } from "../src/openapi.js";
import { fsStorage } from "../src/storage.js";

const app = await createApp(fsStorage(path.join(import.meta.dirname, "fixtures/dist")));
const spec = buildOpenapi("test") as any;
const operations = Object.entries(spec.paths).map(([url, item]: [string, any]) => ({ url, op: item.get }));
const query = (op: any): string[] => op.parameters.filter((p: any) => p.in === "query").map((p: any) => p.name);

test("every operation declares each parameter once", async () => {
  for (const { url, op } of operations) {
    const keys = op.parameters.map((p: any) => `${p.in}:${p.name}`);
    assert.deepEqual(keys, [...new Set(keys)], url);
    assert.ok(query(op).includes("lang"), url);
  }
  assert.equal((await app.request("/api/archives?lang=fr")).status, 400);
});
