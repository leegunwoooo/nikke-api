import type { CatalogRow } from "./catalog.js";

const keyFields = new Map([
  ["towers", "stage_id"], ["level-costs", "level"], ["ids", "characterId"], ["speakers", "speaker"],
]);

export function indexCatalog(table: string, rows: CatalogRow[]) {
  const index = new Map<string, CatalogRow>();
  const field = keyFields.get(table) ?? "id";
  for (const row of rows) {
    // Expression names repeat. Replace the entire animation group on change.
    if (table === "expressions" && typeof row.animation_name === "string") {
      const name = row.animation_name;
      if (!index.has(name)) index.set(name, { animation_name: name, rows: [] });
      (index.get(name)!.rows as CatalogRow[]).push(row);
      continue;
    }
    const value = row[field];
    if ((typeof value !== "string" && typeof value !== "number") || value === "" || index.has(String(value)))
      throw new Error("Missing or duplicate key: " + table + "." + field);
    index.set(String(value), row);
  }
  return index;
}

export function pointerValue(row: CatalogRow, pointer: string) {
  let value: unknown = row;
  for (const part of pointer.slice(1).split("/")) {
    const name = part.replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(value) && !/^(0|[1-9]\d*)$/.test(name)) return undefined;
    if (!value || typeof value !== "object" || !Object.hasOwn(value, name)) return undefined;
    value = (value as CatalogRow)[name];
  }
  return value;
}

function changedFields(a: unknown, b: unknown, path: string, out: string[]) {
  if (a === b) return;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) {
    out.push(path);
    return;
  }
  for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const child = path + "/" + name.replaceAll("~", "~0").replaceAll("/", "~1");
    if (!Object.hasOwn(a, name) || !Object.hasOwn(b, name)) out.push(child);
    else changedFields((a as CatalogRow)[name], (b as CatalogRow)[name], child, out);
  }
}

type Change = { key: string; op: "add" | "update" | "remove"; row?: CatalogRow; fields: string[] };

export function catalogDelta(table: string, before: CatalogRow[], after: CatalogRow[], key?: string) {
  const old = indexCatalog(table, before);
  const next = indexCatalog(table, after);
  const ids = key === undefined ? [...new Set([...old.keys(), ...next.keys()])].sort() : [key];
  const changes: Change[] = [];
  for (const id of ids) {
    const prev = old.get(id);
    const row = next.get(id);
    if (!prev && !row) continue;
    if (!prev) changes.push({ key: id, op: "add", row, fields: [""] });
    else if (!row) changes.push({ key: id, op: "remove", fields: [""] });
    else {
      const fields: string[] = [];
      changedFields(prev, row, "", fields);
      if (fields.length) changes.push({ key: id, op: "update", row, fields: fields.sort() });
    }
  }
  return changes;
}
