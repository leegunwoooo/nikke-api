import assert from "node:assert/strict";
import { test } from "node:test";
import { addedLines } from "../scripts/data-changes.js";

test("new dialogue counts repeated lines, ignores moves and cutscene markers", () => {
  const a = { speakerName: "라피", text: "네." };
  const b = { speakerName: "아니스", text: "네." };
  assert.equal(addedLines([a, b], [b, a, a, { text: null }]), 1);
  assert.equal(addedLines([a], [b]), 1);
});
