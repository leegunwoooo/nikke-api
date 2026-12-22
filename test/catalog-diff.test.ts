import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogDelta, pointerValue } from "../src/catalog-diff.js";

test("catalog changes use stable keys, JSON pointers and tombstones", () => {
  const before = [{ id: 4, a: 1, b: 2 }, { id: 2, x: [{ "a~/b": 0 }] }, { id: 3 }];
  const after = [{ b: 2, a: 1, id: 4 }, { id: 2, x: [{ "a~/b": 1 }, null] }, { id: 1 }];
  assert.deepEqual(catalogDelta("skills", before, after), [
    { key: "1", op: "add", row: after[2], fields: [""] },
    { key: "2", op: "update", row: after[1], fields: ["/x/0/a~0~1b", "/x/1"] },
    { key: "3", op: "remove", fields: [""] },
  ]);
  assert.equal(pointerValue(after[1], "/x/0/a~0~1b"), 1);
  assert.equal(pointerValue(after[1], "/x/1"), null);
  assert.equal(pointerValue(after[1], "/x/length"), undefined);
  assert.throws(() => catalogDelta("skills", [{}], []), /Missing/);
  assert.throws(() => catalogDelta("skills", [], [{ id: 1 }, { id: "1" }]), /duplicate/);
});

test("expression groups preserve multiple rows with the same name", () => {
  const rows = [{ animation_name: "idle", name: "a" }, { animation_name: "idle", name: "b" }];
  const [change] = catalogDelta("expressions", rows.slice(0, 1), rows);
  assert.deepEqual(change, { key: "idle", op: "update", fields: ["/rows/1"], row: { animation_name: "idle", rows } });
});
