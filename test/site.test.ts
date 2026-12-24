import assert from "node:assert/strict";
import { test } from "node:test";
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
