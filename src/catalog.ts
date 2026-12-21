export type CatalogRow = Record<string, unknown>;
type Scope = "list" | "detail" | "references" | "variants" | "meta";
function route(file: string, summary: string, filters: string[] = [], scope: Scope = "list", path = file) {
  return { path: "/api/" + path, file, summary, filters, scope };
}
const meta = (name: string, summary: string) => route("meta/" + name, summary, [], "meta");
export const catalogRoutes = [
  route("skills", "스킬 원본 계수와 발동 설정", ["id", "characterId", "favoriteId", "group_id", "functionId"]),
  route("skills", "스킬 내부 설정 상세", [], "detail", "skills/:id"),
  route("skills", "스킬을 참조하는 캐릭터와 소장품", [], "references", "skills/:id/references"),
  route("effects", "수집 버전별 스킬 효과와 발동 조건", ["id", "characterId", "favoriteId", "functionId", "functionType", "buff", "level"]),
  route("effects", "기본 스킬 ID의 레벨별 효과 정의", ["level"], "detail", "skills/:id/effects"),
  route("shots", "무기 발사 설정", ["id", "characterId", "weapon_type", "functionId"]),
  route("shots", "발사 설정 상세", [], "detail", "shots/:id"),
  route("elements", "속성 코드와 약점 관계", ["id", "element"]),
  route("raw", "캐릭터 원본 수치와 식별자", [], "detail", "nikkes/:id/raw"),
  route("towers", "타워별 층수와 권장 전투력", ["tower_type", "floor", "stage_id"]),
  route("materials", "강화 재료와 스페어 바디", ["id", "item_type", "item_rare"]),
  route("level-costs", "레벨별 성장 비용", ["type", "level"]),
  route("recycle-research", "리사이클 룸 연구 효과", ["id", "recycle_type", "recycle_sub_type"]),
  route("expressions", "표정 애니메이션과 적용 예외", ["animation_name", "name"]),
  route("variants", "등급·돌파·코어별 내부 ID", ["grade", "core"], "variants", "nikkes/:id/variants"),
  route("squads", "스쿼드와 소속 캐릭터", ["id", "characterId", "squad"]),
  route("ids", "캐릭터 ID 대응표", ["characterId", "resource_id", "name_code", "variantId", "speaker"]),
  route("speakers", "공개 씬의 화자 키와 리소스 ID", ["speaker", "resource_id", "characterId"]),
  meta("schema", "데이터 구조와 자료형"),
  meta("enums", "관측된 열거형 값"),
  meta("units", "원본 수치 단위와 변환 규칙"),
  meta("sources", "데이터 출처와 빌드 시각"),
  meta("references", "테이블 간 참조 관계"),
  meta("manifest", "데이터 버전과 체크섬"),
];

const numeric = new Set(["id", "functionId", "functionType", "buff", "characterId", "favoriteId", "variantId", "group_id", "resource_id",
  "name_code", "grade", "core", "floor", "stage_id", "level"]);

export function filterCatalog(filters: string[], rows: CatalogRow[], query: Record<string, string>) {
  for (const key of filters) {
    const value = query[key]?.trim();
    if (value === undefined) continue;
    if (!value || (numeric.has(key) && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))))
      return "invalid " + key;
    rows = rows.filter(row => {
      if (Array.isArray(row.functions) && ["functionId", "functionType", "buff"].includes(key))
        return row.functions.some(fn =>
          (query.functionId === undefined || fn.Id === Number(query.functionId)) &&
          (query.functionType === undefined || fn.FunctionType === Number(query.functionType)) &&
          (query.buff === undefined || fn.Buff === Number(query.buff)));
      if (key === "functionId")
        return Number(value) > 0 && Object.entries(row).some(([field, ids]) =>
          field.endsWith("_function_id_list") && Array.isArray(ids) && ids.includes(Number(value)));
      if ((key === "characterId" || key === "favoriteId") && Array.isArray(row.references))
        return row.references.some(ref => ref[key] === Number(value) &&
          (query.characterId === undefined || ref.characterId === Number(query.characterId)) &&
          (query.favoriteId === undefined || ref.favoriteId === Number(query.favoriteId)));
      if (key === "characterId" && Array.isArray(row.characterIds)) return row.characterIds.includes(Number(value));
      if (key === "variantId" && Array.isArray(row.variant_ids)) return row.variant_ids.includes(Number(value));
      if (key === "speaker" && Array.isArray(row.scene_ids)) return row.scene_ids.includes(value);
      return row[key] === (numeric.has(key) ? Number(value) : value);
    });
  }
  return rows;
}

export function catalogPaths(pagination: unknown[]) {
  return Object.fromEntries(catalogRoutes.map(({ path, file, summary, scope, filters }) => {
    const paged = scope !== "detail" && scope !== "meta";
    const parameters = [
      ...(path.includes(":id") ? [{ name: "id", in: "path", required: true, schema: { type: "integer", minimum: 1 } }] : []),
      { name: "snapshot", in: "query", schema: { type: "string", pattern: "^[0-9]{17}$" }, description: "/api/meta/manifest의 수집 버전" },
      ...filters.map(name => ({
        name, in: "query",
        schema: file === "effects" && name === "level"
          ? { type: "integer", minimum: 1, maximum: 10, default: 1 }
          : numeric.has(name) ? { type: "integer", minimum: 0 } : { type: "string" },
      })),
      ...(scope === "meta" ? [] : [{ name: "fields", in: "query", schema: { type: "string" } }]),
      ...(paged ? pagination : []),
    ];
    const responses = {
      200: { description: paged ? "목록 (count, offset, rows)" : summary },
      400: { description: "잘못된 요청" },
      404: { description: "ID 또는 수집 버전 없음" },
      503: { description: "데이터 준비 전" },
    };
    return [path.replace(":id", "{id}"), { get: { tags: ["catalog"], summary, parameters, responses } }];
  }));
}
