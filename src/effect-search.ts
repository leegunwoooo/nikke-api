import type { CatalogRow } from "./catalog.js";
import { effectLabels } from "./effect-labels.js";

const codes = new Map(Object.entries(effectLabels).map(([code, label]) => [label, Number(code)]));

export function searchEffects(rows: CatalogRow[], query: Record<string, string>) {
  const requested = (query.effects ?? "").split(",").map(term => term.trim());
  const types = new Set<number>();
  for (const term of requested) {
    const code = /^(0|[1-9]\d*)$/.test(term) ? Number(term) : codes.get(term);
    if (code === undefined || !Number.isSafeInteger(code)) return "invalid effects";
    types.add(code);
  }
  if (query.buff !== undefined && !/^\d+$/.test(query.buff)) return "invalid buff";
  const hits = new Map<number, { found: Set<number>; matches: CatalogRow[] }>();
  for (const row of rows) {
    const functions = (row.functions as CatalogRow[]).filter(fn =>
      types.has(fn.FunctionType as number) && (query.buff === undefined || fn.Buff === Number(query.buff)));
    if (!functions.length) continue;
    for (const ref of row.references as CatalogRow[]) {
      if (typeof ref.characterId !== "number") continue;
      const hit = hits.get(ref.characterId) ?? { found: new Set<number>(), matches: [] as CatalogRow[] };
      for (const fn of functions) {
        const code = fn.FunctionType as number;
        hit.found.add(code);
        hit.matches.push({ ...ref, skillId: row.id, level: row.level, functionId: fn.Id,
          functionType: code, label: effectLabels[code] ?? null, buff: fn.Buff });
      }
      hits.set(ref.characterId, hit);
    }
  }
  return [...hits].filter(([, hit]) => hit.found.size === types.size)
    .map(([characterId, hit]) => ({ characterId, matches: hit.matches }));
}
