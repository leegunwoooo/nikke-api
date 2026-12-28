import type { Storage } from "./storage.js";

type Row = Record<string, unknown>;
type Index = { revision: string; maps: Row[]; seasons: Row[] };
type Result = { rows: unknown[]; meta: Row } | { detail: Row } | { error: string; status: 400 | 404 | 503 };
function route(path: string, summary: string, list = true, filters: string[] = []) {
  return { path: "/api/" + path, summary, list, filters };
}
export const libraryRoutes = [
  route("maps", "캠페인 및 이벤트 지도 목록", true, ["kind", "chapter", "mode"]),
  route("maps/:id", "지도 메타데이터와 난이도 연결", false),
  route("maps/:id/relics", "유실물 좌표와 보상"),
  route("maps/:id/gates", "게이트 좌표와 개방 조건"),
  route("maps/:id/switches", "스위치 좌표와 대상 게이트"),
  route("maps/:id/stages", "지도 내 스테이지 위치"),
  route("towers/:id/enemies", "타워 층별 적 목록"),
  route("towers/:id/waves", "타워 웨이브별 적과 등장 시각"),
  route("towers/:id/battle", "타워 전투 규칙과 시간", false),
  route("towers/:id/rewards", "타워 보상", false),
  route("raids/seasons", "레이드 시즌 및 전투 그룹", true, ["kind"]),
  route("raids/:id/bosses", "그룹별 보스와 난이도"),
  route("overload/options", "오버로드 옵션별 확률과 레벨 수치"),
  route("overload/costs", "오버로드 개조·변경·잠금 비용", false),
  route("outpost/levels", "전초기지 방어 레벨별 시간당 생산량", true, ["level"]),
];

const layers: Record<string, string> = { relics: "relic", gates: "gate", switches: "switch", stages: "stage" };

export async function readLibrary(storage: Storage, route: typeof libraryRoutes[number],
  id: string | undefined, query: Record<string, string>): Promise<Result> {
  const absent = { error: "not found", status: 404 } as const;
  const missing = { error: "library data unavailable", status: 503 } as const;
  const [, , section, part, child] = route.path.split("/");
  if (id !== undefined && !/^[a-zA-Z0-9_-]+$/.test(id)) return absent;
  const read = <T>(key: string) => storage.readJson<T>("library/" + key + ".json");
  const index = await read<Index>("index");
  const { revision } = index;
  const list = (rows: unknown[], extra: Row = {}) => ({ rows, meta: { revision, ...extra } });
  const detail = (data: Row) => ({ detail: { revision, ...data } });
  const filtered = (rows: Row[], extra?: Row): Result => {
    for (const key of route.filters) {
      const value = query[key];
      if (value === undefined) continue;
      if (key === "chapter" || key === "level") {
        if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || (key === "level" && !Number(value)))
          return { error: "invalid " + key, status: 400 };
        rows = rows.filter(r => r[key] === Number(value));
      } else rows = rows.filter(r => String(r[key] ?? "").toLowerCase() === value.toLowerCase());
    }
    return list(rows, extra);
  };
  if (section === "maps") {
    if (!part) return filtered(index.maps);
    if (!index.maps.some(r => r.id === id)) return absent;
    const { markers, ...map } = await read<{ markers: Row[] } & Row>("map-" + id);
    return child ? list(markers.filter(r => r.layer === layers[child]), { mapId: id }) : detail({ map });
  }
  if (section === "raids") {
    if (part === "seasons") return filtered(index.seasons);
    if (!index.seasons.some(s => s.id === id)) return absent;
    return list(await read<Row[]>("raid-" + id), { seasonId: id });
  }
  if (section === "towers") {
    if (!id || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return absent;
    const stageId = Number(id);
    const towers = await storage.readJson<{ stage_id: number }[]>("catalog/towers.json");
    if (!towers.some(t => t.stage_id === stageId)) return absent;
    const shard = await read<Record<number, Row>>("tower-" + Math.floor(stageId / 100));
    const row = shard[stageId];
    if (!row || !(child in row)) return missing;
    const meta = { stageId, powerMismatch: row.powerMismatch };
    return route.list ? list(row[child] as unknown[], meta) : detail({ ...meta, [child]: row[child] });
  }
  if (part === "costs") return detail({ costs: await read<Row>("costs") });
  const { rows, ...extra } = await read<{ rows: Row[] } & Row>(part);
  return filtered(rows, extra);
}
