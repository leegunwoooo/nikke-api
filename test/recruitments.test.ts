import assert from "node:assert/strict";
import { test } from "node:test";
import rows from "../content/recruitments.json" with { type: "json" };

test("recruitments are chronological, uniquely sourced and use KST or maintenance dates", () => {
  const keys = new Set<string>();
  let last = "";
  for (const row of rows) {
    assert.ok(row.start >= last);
    last = row.start;
    assert.match(row.start, /^\d{4}-\d\d-\d\d(T\d\d:\d\d:\d\d\+09:00)?$/);
    assert.match(row.end, /\+09:00$/);
    assert.ok(Date.parse(row.start) < Date.parse(row.end));
    assert.ok(row.rate > 0 && row.rate <= 100);
    assert.ok(["limited", "special", "selection"].includes(row.kind));
    assert.ok(row.notice > 0 && row.nikkeId > 0);
    const key = [row.nikkeId, row.start, row.bannerId ?? row.nikkeId].join("/");
    assert.ok(!keys.has(key), key);
    keys.add(key);
  }
});
