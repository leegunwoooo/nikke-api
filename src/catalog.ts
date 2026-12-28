export type CatalogRow = Record<string, unknown>;
type Scope = "search" | "changes" | "history" | "chain" | "monster" | "list" | "detail" | "references" | "variants" | "meta";
function route(file: string, summary: string, filters: string[] = [], scope: Scope = "list", path = file) {
  return { path: "/api/" + path, file, summary, filters, scope };
}
const meta = (name: string, summary: string) => route("meta/" + name, summary, [], "meta");
export const catalogRoutes = [
  route("catalog/changes", "수집본 간 추가·수정·삭제 레코드", ["table", "from", "key"], "changes"),
  route("catalog/history", "레코드의 필드별 수집 이력", ["table", "key", "field"], "history"),
  route("arena", "아레나 설정", ["id", "ArenaType"]),
  route("arena-rewards", "아레나 순위 구간별 보상", ["MinRank", "MaxRank"], "list", "arena/rewards"),
  route("infra-core", "인프라 코어 등급별 경험치와 기능", ["Grade"]),
  route("consumables", "소비 아이템의 사용 조건과 수치", ["id", "ItemType", "ItemSubType", "ItemRare", "UseType"]),
  route("boost-buffs", "부스트 버프 조건", ["id", "GroupId", "ConditionType", "ConditionId"]),
  route("monsters", "소환표에 연결된 몬스터", ["id", "MonsterModelId", "UiGrade"]),
  route("monsters", "몬스터 원본 수치와 스킬 연결", [], "detail", "monsters/:id"),
  route("monster-skills", "몬스터가 사용하는 스킬", [], "monster", "monsters/:id/skills"),
  route("monster-parts", "모델별 몬스터 부위", [], "monster", "monsters/:id/parts"),
  route("monster-stats", "몬스터 성장 그룹의 레벨별 수치", ["Lv"], "monster", "monsters/:id/stats"),
  route("monster-skills", "몬스터 스킬 수치", [], "detail", "monster-skills/:id"),
  route("covers", "레벨별 엄폐물 수치", ["Lv"]),
  route("favorite-probabilities", "소장품 강화 재료와 대성공 수치", ["NeedItemId"], "references", "favorites/:id/probabilities"),
  route("favorite-exp", "소장품 레벨별 필요 경험치", ["Level"], "references", "favorites/:id/exp"),
  route("equip-exp", "장비 강화 경험치", ["ItemRare", "GradeCoreId", "Level"], "list", "equips/exp"),
  route("reverse", "내부 ID를 참조한 필드와 레코드", ["target"], "references", "references/:id"),
  meta("effect-enums", "효과 코드와 관측된 설명 키"),
  meta("coverage", "수록 기준과 결측 정보"),
  route("skills", "스킬 원본 계수와 발동 설정", ["id", "characterId", "favoriteId", "group_id", "functionId"]),
  route("skills", "스킬 내부 설정 상세", [], "detail", "skills/:id"),
  route("skills", "스킬을 참조하는 캐릭터와 소장품", [], "references", "skills/:id/references"),
  route("effects", "효과 코드 또는 한국어 분류명(쉼표로 구분)을 모두 가진 니케", ["effects", "buff", "level"], "search", "effect-nikkes"),
  route("effects", "수집 버전별 스킬 효과와 발동 조건", ["id", "characterId", "favoriteId", "functionId", "functionType", "buff", "level"]),
  route("effects", "발동 조건별 시작 효과와 연쇄 연결", ["level"], "chain", "skills/:id/chain"),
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

export const syncTables = new Set(catalogRoutes.flatMap(({ file }) =>
  file.includes("/") ? [] : file === "effects" ? Array.from({ length: 10 }, (_, i) => "effects-" + (i + 1)) : [file]));

const numeric = new Set(["ArenaType", "MinRank", "MaxRank", "Grade", "ItemType", "ItemSubType",
  "UseType", "GroupId", "ConditionType", "ConditionId", "MonsterModelId", "UiGrade", "Lv", "Level", "ItemRare", "GradeCoreId", "NeedItemId", "id", "functionId", "functionType", "buff", "characterId", "favoriteId", "variantId", "group_id", "resource_id",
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
    const comparison = scope === "changes" || scope === "history";
    const paged = scope !== "detail" && scope !== "chain" && scope !== "meta";
    const parameters = [
      ...(path.includes(":id") ? [{ name: "id", in: "path", required: true,
        example: file === "monster-skills" ? 111001 : file === "reverse" ? 201010101 : undefined, schema: { type: "integer", minimum: 1 } }] : []),
      { name: "snapshot", in: "query", schema: { type: "string", pattern: "^[0-9]{17}$" }, description: "/api/meta/manifest의 수집 버전" },
      ...filters.map(name => ({
        name, in: "query",
        required: name === "effects" || name === "table" || scope === "history",
        schema: name === "table" ? { type: "string", enum: [...syncTables] }
          : name === "from" ? { type: "string", pattern: "^[0-9]{17}$" }
          : file === "effects" && name === "level"
          ? { type: "integer", minimum: 1, maximum: 10, default: 1 }
          : numeric.has(name) ? { type: "integer", minimum: 0 } : { type: "string" },
      })),
      ...(scope === "meta" || comparison ? [] : [{ name: "fields", in: "query", schema: { type: "string" } }]),
      ...(scope === "history" ? pagination.map(p => (p as { name: string }).name === "limit"
        ? { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 10, default: 5 } } : p)
        : paged ? pagination : []),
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

export function effectChain(row: CatalogRow) {
  const { id, level, levelSkillId, triggers: roots, missing } = row;
  const edges: { from: number; to: number }[] = [];
  for (const { Id: from, ConnectedFunction } of row.functions as { Id: number; ConnectedFunction: number[] }[]) {
    for (const to of new Set(ConnectedFunction)) if (to > 0) edges.push({ from, to });
  }
  return { id, level, levelSkillId, roots, edges, missing };
}
