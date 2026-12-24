import assert from "node:assert/strict";
import { test } from "node:test";
import { cubeSkillMaxLevel } from "../scripts/cubes.js";

test("a cube skill tops out where the cube's level table does, not at its last listed value", () => {
  // shape of cube 1000303: one skill entry per slot, an empty third slot
  const cube = {
    level1: [1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3],
    level2: [0, 0, 0, 0, 1, 1, 1, 1, 2, 3, 4, 4, 5, 5, 6],
    level3: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    harmonycube_skill_group: [{ group_id: 40091, skill_level: 1 }, { group_id: 40092, skill_level: 1 }, null],
  };
  assert.equal(cubeSkillMaxLevel(cube, 40091), 3);
  assert.equal(cubeSkillMaxLevel(cube, 40092), 6);
  assert.equal(cubeSkillMaxLevel(cube, 1), 0);
  assert.equal(cubeSkillMaxLevel({}, 40091), 0);
});
