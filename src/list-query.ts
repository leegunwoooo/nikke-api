// Public scalar keys only. Do not allow arbitrary paths or sort cached arrays in place.
export const SORT_KEYS = {
  "/api/nikkes": ["id", "resourceId", "rarity", "class", "corporation"],
  "/api/scenes": ["groupId", "category", "chapter", "lines"],
  "/api/events": ["id", "title", "episodes", "totalLines"],
  "/api/stages": ["id", "chapter", "mode", "battlePower"],
  "/api/costumes": ["id", "grade", "costumeIndex"],
  "/api/equips/options": ["id", "groupId", "rank"],
  "/api/equips": ["id", "rare", "slot", "class"],
  "/api/avatars": ["iconId", "resourceId", "costumeIndex"],
  "/api/favorites": ["id", "rare"],
  "/api/cubes": ["id"],
  "/api/archives": ["id", "eventId", "startDate", "endDate"],
  "/api/relics": ["groupId", "collection", "lines"],
} as const;

// Older clients could send arbitrary sort/order hints. Ignore the pair unless
// the whole request is meaningful, both at the edge and in the REST handler.
export function validSort(path: string, sort?: string, order?: string): sort is string {
  if (!sort || !Object.hasOwn(SORT_KEYS, path)) return false;
  const keys: readonly string[] = SORT_KEYS[path as keyof typeof SORT_KEYS];
  return keys.includes(sort) && (order === undefined || order === "asc" || order === "desc");
}

export function ordered<T extends object>(rows: T[], key: string, desc: boolean): T[] {
  const value = (row: T) => (row as Record<string, string | number | null>)[key];
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    // Missing values stay last in either direction. Ties retain source order.
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    const sign = desc ? -1 : 1;
    if (typeof x === "number" && typeof y === "number") return sign * (x - y);
    return sign * (String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0);
  });
}
