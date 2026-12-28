import { libraryRoutes } from "./library.js";
export const campaignRoutes = [
  { path: "/api/stages/:id/enemies", summary: "스테이지의 랩처 종류와 추정 능력치", list: true },
  { path: "/api/stages/:id/waves", summary: "웨이브별 랩처 수와 최초·최종 등장 시각", list: true },
  { path: "/api/stages/:id/battle", summary: "전투 규칙, 제한 시간, 거리별 수와 목표 ID", list: false },
  { path: "/api/stages/:id/rewards", summary: "스테이지 보상과 확률", list: false },
  { path: "/api/monsters/:id/stages", summary: "해당 랩처가 등장하는 캠페인 스테이지", list: true },
  { path: "/api/monster-models", summary: "랩처 모델과 변형 ID 목록", list: true },
  { path: "/api/monster-models/:id", summary: "랩처 모델과 변형 ID", list: false },
];

export function campaignPaths(pagination: unknown[]) {
  return Object.fromEntries([...campaignRoutes.map(r => ({ ...r, filters: [] as string[] })), ...libraryRoutes].map(({ path, summary, list, filters }) => [
    path.replace(":id", "{id}"), { get: { summary, tags: ["campaign"], parameters: [
      ...(path.includes(":id") ? [{ name: "id", in: "path", required: true,
        schema: /^\/api\/(maps|raids)\//.test(path) ? { type: "string" } : path.startsWith("/api/stages/") ? { type: "string", example: "50-36" } : { type: "integer", minimum: 1 } }] : []),
      ...filters.map(name => ({ name, in: "query", schema: ["level", "chapter"].includes(name)
        ? { type: "integer", minimum: name === "level" ? 1 : 0 } : { type: "string" } })),
      ...(list ? [...pagination, { name: "fields", in: "query", schema: { type: "string" } }] : []),
    ], responses: {
      200: { description: list ? "revision, count, offset, rows" : "revision 및 상세 정보" },
      400: { description: "잘못된 페이지" }, 404: { description: "대상 없음" },
      503: { description: "자료 준비 전" },
    } } },
  ]));
}
