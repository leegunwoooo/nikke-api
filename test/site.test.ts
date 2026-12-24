import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { slugify } from "../site/.vitepress/slugify.js";
import { addExample } from "../site/scripts/openapi-example.js";
import { buildOpenapi } from "../src/openapi.js";

test("docs site examples keep the documented response schema", () => {
  const op = structuredClone(buildOpenapi("test").paths["/api/nikkes/{id}/burst"].get) as any;
  const schema = structuredClone(op.responses["200"].content["application/json"].schema);
  assert.ok(schema);
  addExample(op, { id: 1 });
  assert.deepEqual(op.responses["200"].content["application/json"], { schema, example: { id: 1 } });
  const bare: any = { responses: { "200": { description: "x" } } };
  addExample(bare, []);
  assert.deepEqual(bare.responses["200"].content["application/json"], { example: [] });
});

test("table of contents links in the MCP guide match the docs site heading ids", () => {
  const guide = readFileSync(new URL("../docs/mcp.md", import.meta.url), "utf8");
  assert.match(readFileSync(new URL("../site/.vitepress/config.ts", import.meta.url), "utf8"), /anchor: \{ slugify \}/);
  const ids = new Set([...guide.matchAll(/^#{1,6} (.+)$/gm)].map(m => slugify(m[1])));
  const links = [...guide.matchAll(/\]\(#([^)]+)\)/g)].map(m => m[1]);
  assert.ok(links.length >= 10);
  assert.deepEqual(links.filter(link => !ids.has(link)), []);
});
