// How far a cube's own level table (level1/level2/level3, one per skill slot) takes
// a skill. The skill's value list always has 10 entries, but a maxed cube only
// reaches level 3 or 6 — the rest are numbers no cube in the game can show.
export function cubeSkillMaxLevel(cube: any, groupId: number): number {
  const slot = (cube.harmonycube_skill_group ?? []).findIndex((e: any) => e?.group_id === groupId);
  return Math.max(0, ...(cube[`level${slot + 1}`] ?? []));
}
