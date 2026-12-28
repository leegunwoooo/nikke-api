import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

type Row = Record<string, unknown>;
type Marker = Row & { layer: string; pos: number[] };
type MapInfo = Row & { id: string; thumb?: string };
type Season = { id: string | number; title: string; number?: number; bosses: (Row & { name: string; art?: string })[] };

const read = async <T>(file: string): Promise<T> => JSON.parse(await readFile(file, "utf8"));

export async function importLibrary(api: string, out: string, revision: string) {
  const root = join(out, "library");
  await mkdir(root, { recursive: true });
  const emit = (key: string, data: unknown) => writeFile(join(root, key + ".json"), JSON.stringify(data));
  const maps = await read<MapInfo[]>(join(api, "maps.json"));
  const summaries = [];
  for (const { thumb, ...summary } of maps) {
    const { id } = summary;
    if (!/^[a-z0-9_-]+$/i.test(id)) throw new Error("Invalid map ID");
    const map = await read<{ id: string; markers: Marker[]; versions: Row[] }>(join(api, "map/id." + id + ".json"));
    if (map.id !== id || !map.markers.every(m => Array.isArray(m.pos) && m.pos.length === 3 && m.pos.every(Number.isFinite)))
      throw new Error("Invalid map " + id);
    const markers = map.markers.filter(m => ["relic", "gate", "switch", "stage"].includes(m.layer));
    summaries.push(summary);
    await emit("map-" + id, { ...summary, versions: map.versions, markers });
  }
  const raids = await read<Record<string, { seasons: Season[] }>>(join(api, "raids.json"));
  const seasons = [];
  for (const [kind, data] of Object.entries(raids)) {
    for (const { id, title, number, bosses } of data.seasons) {
      const key = kind + "-" + id;
      if (!/^[a-z0-9_-]+$/i.test(key) || !bosses.length) throw new Error("Invalid raid " + key);
      seasons.push({ id: key, kind, sourceId: id, number, title, bossCount: bosses.length });
      await emit("raid-" + key, bosses.map(({ art, ...boss }) => boss));
    }
  }
  for (const list of [summaries, seasons]) {
    if (!list.length || new Set(list.map(x => x.id)).size !== list.length) throw new Error("Missing or duplicate library IDs");
  }
  const overload = await read<{ gearRarity: string; slots: number[]; types: Row[]; costs: Row }>(join(api, "overload.json"));
  const outpost = await read<{ storageHours: number; levels: Row[] }>(join(api, "progression/outpost.json"));
  if (!overload.types.length || !Object.keys(overload.costs).length || !outpost.levels.length) throw new Error("Empty progression data");
  await emit("options", { rows: overload.types, gearRarity: overload.gearRarity, slots: overload.slots });
  await emit("costs", overload.costs);
  await emit("levels", { rows: outpost.levels, storageHours: outpost.storageHours });
  await emit("index", { revision, maps: summaries, seasons });
}
