# API 문서

베이스 URL: `https://nikke-api.pages.dev`

모든 응답은 `application/json`. 캐릭터 이름은 4개 언어(`ko`, `en`, `ja`, `zh-TW`)로 제공되며, 검색은 모든 언어에 대해 부분 일치로 동작합니다.

> [!WARNING]
> 본 문서의 모든 데이터는 **© SHIFT UP / Level Infinite** 소유이며, 비공식·비상업적 용도로만 제공됩니다.

---

## 목차

- [전투 원본과 내부 테이블](#전투-원본과-내부-테이블)

- [GET /api/nikkes](#get-apinikkes) — 캐릭터 목록
- [GET /api/nikkes/:id](#get-apinikkesid) — 캐릭터 상세
- [GET /api/nikkes/:id/burst](#get-apinikkesidburst) — 버스트 컷신
- [GET /api/nikkes/:id/burst.gif](#get-apinikkesidburstgif) — 컷신 GIF 리다이렉트
- [GET /api/nikkes/:id/spine](#get-apinikkesidspine) — Spine 에셋 + 로비 idle GIF 링크
- [GET /api/nikkes/:id/spine.gif](#get-apinikkesidspinegif) — 로비 idle GIF로 리다이렉트
- [GET /api/meta/filters](#get-apimetafilters) — 필터 값 목록
- [GET /api/archives](#get-apiarchives) — 기록실(아카이브) 앨범 계층
- [GET /api/archives/:id](#get-apiarchivesid) — 아카이브 단건
- [GET /api/relics](#get-apirelics) — 유실물(lost relic) 씬 + 컬렉션 롤업
- [GET /api/tables](#get-apitables) — 원본 테이블 목록
- [GET /api/tables/:file](#get-apitablesfile) — 원본 테이블 조회
- [GET /api/scenes](#get-apiscenes) — 스토리 씬 목록 (한국어)
- [GET /api/scenes/:groupId](#get-apiscenesgroupid) — 씬 대본 (한국어)
- [GET /api/events](#get-apievents) — 스토리 이벤트 목록
- [GET /api/events/:id](#get-apieventsid) — 이벤트 상세 (에피소드 씬 목록)
- [GET /api/events/:id/script](#get-apieventsidscript) — 이벤트 전체 대본 (에피소드별)
- [GET /api/character-voice](#get-apicharacter-voice) — 말투 표본
- [GET /api/snapshots](#get-apisnapshots) — 버전별 캐릭터와 변경 비교
- [GET /api/voice-actors](#get-apivoice-actors) — 성우 검색·배역·변경 이력
- [GET /api/recruitments](#get-apirecruitments) — 모집 공지 이력
- [GET /api/changes](#get-apichanges) — 데이터 변경 내역
- [GET /api/lines](#get-apilines) — 대사 검색 (본문·화자)
- [GET /api/nikkes/:id/appearances](#get-apinikkesidappearances) — 캐릭터 등장 씬·이벤트
- [GET /api/story/route](#get-apistoryroute) — 스토리 감상 순서
- [GET /api/story/next](#get-apistorynext) — 다음에 볼 스토리 추천
- [GET /api/stages](#get-apistages) — 캠페인 스테이지 목록
- [GET /api/stages/:id](#get-apistagesid) — 스테이지 상세
- [GET /api/stages/:id/lineups](#get-apistagesidlineups) — 클리어 라인업 랭킹 (라이브)
- [GET /api/codes](#get-apicodes) — CDK 리딤 코드 (공개 라이브)
- [GET /api/costumes](#get-apicostumes) — 코스튬 목록
- [GET /api/costumes/:id](#get-apicostumesid) — 코스튬 상세
- [GET /api/equips](#get-apiequips) — 장비 아이템 목록
- [GET /api/equips/options](#get-apiequipsoptions) — 장비 옵션 목록
- [GET /api/equips/options/:id](#get-apiequipsoptionsid) — 장비 옵션 상세
- [GET /api/equips/:id](#get-apiequipsid) — 장비 아이템 상세
- [GET /api/avatars](#get-apiavatars) — 아바타 아이콘 목록
- [GET /api/avatars/:iconId](#get-apiavatarsiconid) — 아바타 상세
- [GET /api/favorites](#get-apifavorites) — 소장품 목록
- [GET /api/favorites/:id](#get-apifavoritesid) — 소장품 상세 (레벨별 스탯·스킬)
- [GET /api/cubes](#get-apicubes) — 하모니 큐브 목록
- [GET /api/cubes/:id](#get-apicubesid) — 큐브 상세 (레벨별 스탯·스킬)
- [GET /api/user](#get-apiuser) — 유저 프로필 조회 (공유 링크)
- [GET /api/user/:blablaid/nikke](#get-apiuserblablaidnikke) — 유저 보유 니케 목록 (경량)
- [GET /api/user/:blablaid/nikke/:nameOrId](#get-apiuserblablaidnikkenameorid) — 유저 보유 니케 상세 (이름 부분 일치/id)
- [GET /api/user/:blablaid/nikke-builds](#get-apiuserblablaidnikke-builds) — 유저 보유 니케 여러 명의 상세 일괄 조회
- [GET /api/user/:blablaid/roster](#get-apiuserblablaidroster) — 유저 보유 니케 전체 로스터 (업스트림 원시 형태)
- [GET /api/cdn](#get-apicdn) — CDN 경로 → URL 변환
- [MCP `/mcp`](#mcp-mcp) — ChatGPT/Claude 커넥터용 MCP 서버
- [공통: 필드 선택 `?fields=`](#공통-필드-선택-fields)
- [공통: 언어 선택 `?lang=`](#공통-언어-선택-lang)
- [공통: 캐시 헤더](#공통-캐시-헤더)
- [에러 응답](#에러-응답)

---

## 전투 원본과 내부 테이블

라피의 버스트 계수를 찾으려면 먼저 `GET /api/nikkes/201001/raw`에서 `ulti_skill_id`를 읽습니다.
`GET /api/skills/1010301`의 `skill_value_data`에서 첫 항목은 `Percent`와 `32886`입니다.
`GET /api/meta/units`의 변환 규칙을 적용하면 328.86%입니다.
`GET /api/skills/1010301/references`는 이 스킬을 참조하는 캐릭터·소장품과 슬롯을 반환합니다.

목록은 `{count, offset, rows}` 형식입니다. `limit`은 기본 50, 최대 500이며 `offset`은 0부터, `page`는 1부터 시작합니다.
필터는 원본 값과 대소문자까지 일치해야 하며 여러 조건을 함께 쓰면 모두 적용합니다.
목록과 상세에서 `?fields=id,skill_type`으로 필드를 고를 수 있습니다. 경로의 캐릭터 ID는 도감의 숫자 ID입니다.

| 경로 | 응답 | 필터 |
|---|---|---|
| `GET /api/arena` | 아레나 설정 | `id`, `ArenaType` |
| `GET /api/arena/rewards` | 순위 구간별 보상 ID | `MinRank`, `MaxRank` |
| `GET /api/infra-core` | 인프라 코어 경험치와 기능 | `Grade` |
| `GET /api/consumables` | 소비 아이템 사용 조건과 수치 | `id`, `ItemType`, `ItemSubType`, `ItemRare`, `UseType` |
| `GET /api/boost-buffs` | 부스트 버프 조건 | `id`, `GroupId`, `ConditionType`, `ConditionId` |
| `GET /api/skills/:id/chain` | 스킬 효과 연결 관계 | `level` |
| `GET /api/catalog/changes` | 수집본 증분 동기화 | `table`, `from`, `snapshot`, `key` |
| `GET /api/catalog/history` | 필드별 수집 이력 | `table`, `key`, `field`, `snapshot` |
| `GET /api/monsters` | 몬스터 원본 목록 | `MonsterModelId`, `UiGrade`, `id` |
| `GET /api/monsters/:id` | 몬스터 수치와 스킬 연결 | — |
| `GET /api/monsters/:id/skills` | 몬스터 사용 스킬 | — |
| `GET /api/monsters/:id/parts` | 모델별 부위 | — |
| `GET /api/monsters/:id/stats` | 성장 그룹별 스탯 | `Lv` |
| `GET /api/monster-skills/:id` | 몬스터 스킬 수치 | — |
| `GET /api/covers` | 엄폐물 체력과 방어력 | `Lv` |
| `GET /api/favorites/:id/probabilities` | 소장품 강화 재료와 대성공 수치 | `NeedItemId` |
| `GET /api/favorites/:id/exp` | 소장품 필요 경험치 | `Level` |
| `GET /api/equips/exp` | 장비 강화 경험치 | `ItemRare`, `GradeCoreId`, `Level` |
| `GET /api/references/:id` | 내부 ID 역참조 | `target` |
| `GET /api/meta/effect-enums` | 효과 코드별 설명 키와 해석 | — |
| `GET /api/meta/coverage` | 수록 기준과 결측 정보 | — |
| `GET /api/skills` | 스킬 원본 계수와 발동 설정 | `id`, `characterId`, `favoriteId`, `group_id`, `functionId` |
| `GET /api/skills/:id` | 스킬 내부 설정 상세 | — |
| `GET /api/skills/:id/references` | 스킬을 참조하는 캐릭터와 소장품 | — |
| `GET /api/effect-nikkes` | 지정한 효과를 모두 가진 니케 | `effects` 필수, `buff`, `level`, `snapshot`, `limit`, `offset`, `fields` |
| `GET /api/effects` | 기본 스킬 ID별 효과 묶음 | `id`, `characterId`, `favoriteId`, `functionId`, `functionType`, `buff`, `level` |
| `GET /api/skills/:id/effects` | 기본 스킬 ID의 효과 정의 | `level` |
| `GET /api/shots` | 무기 발사 설정 | `id`, `characterId`, `weapon_type`, `functionId` |
| `GET /api/shots/:id` | 발사 설정 상세 | — |
| `GET /api/elements` | 속성 코드와 약점 관계 | `id`, `element` |
| `GET /api/nikkes/:id/raw` | 캐릭터 원본 수치와 식별자 | — |
| `GET /api/towers` | 타워별 층수와 권장 전투력 | `tower_type`, `floor`, `stage_id` |
| `GET /api/materials` | 강화 재료와 스페어 바디 | `id`, `item_type`, `item_rare` |
| `GET /api/level-costs` | 레벨별 성장 비용 | `type`, `level` |
| `GET /api/recycle-research` | 리사이클 룸 연구 효과 | `id`, `recycle_type`, `recycle_sub_type` |
| `GET /api/expressions` | 표정 애니메이션과 적용 예외 | `animation_name`, `name` |
| `GET /api/nikkes/:id/variants` | 등급·돌파·코어별 내부 ID | `grade`, `core` |
| `GET /api/squads` | 스쿼드와 소속 캐릭터 | `id`, `characterId`, `squad` |
| `GET /api/ids` | 캐릭터 ID 대응표 | `characterId`, `resource_id`, `name_code`, `variantId`, `speaker` |
| `GET /api/speakers` | 공개 씬의 화자 키와 리소스 ID | `speaker`, `resource_id`, `characterId` |
| `GET /api/meta/schema` | 데이터 구조와 자료형 | — |
| `GET /api/meta/enums` | 관측된 열거형 값 | — |
| `GET /api/meta/units` | 원본 수치 단위와 변환 규칙 | — |
| `GET /api/meta/sources` | 데이터 출처와 빌드 시각 | — |
| `GET /api/meta/references` | 테이블 간 참조 관계 | — |
| `GET /api/meta/manifest` | 데이터 버전과 체크섬 | — |

### 아레나와 성장 조건

아래 몬스터 자료와 같은 글로벌 고정판을 사용합니다. `arena`는 원본에 있는 스페셜 아레나 설정 한 종류입니다. `arena/rewards`의 `id`는 원본의 구간 시작 순위 `MinRank`입니다. 두 순위 필터는 경계값 일치 조건이며 마지막 구간의 `MaxRank=0`도 유지합니다. 보상은 일일·시즌 보상 ID와 승리 수치로 제공합니다.

`infra-core`의 등급은 0부터 시작합니다. `FunctionList`는 슬롯 순서와 0을 보존합니다. `consumables`에서는 테스트 표시가 있는 항목과 이름·설명·이미지를 제외합니다. `boost-buffs`는 조건 코드와 값만 제공합니다. 공개 자료에 포함된 시점과 실제 게임 적용 시점은 다를 수 있습니다.

### 스킬 효과 연결

`/api/skills/1012201/chain?level=1`은 발동 조건별 시작 ID를 `roots`에, `ConnectedFunction`의 직접 연결을 `edges`에 담습니다. 예를 들어 `101220102`에서 `101220104`로 연결됩니다. 중복 간선과 0은 제외하고 순환과 정의가 없는 대상 ID는 보존합니다. 누락된 ID는 `missing`에서 확인합니다. 레벨 범위는 1~10이며 연결 순서가 실제 전투 실행 순서를 보장하지 않습니다.

### 증분 동기화와 필드 이력

`GET /api/meta/manifest`에서 17자리 `snapshot`과 과거 수집본 목록 `history`를 확인합니다. 게임 패치 시각과 API 수집 시각은 다릅니다. `table`은 필수이며 `files`에 있는 메타데이터 이외의 이름을 사용합니다. 효과는 `effects-1`부터 `effects-10`까지 레벨별로 구분합니다.

- `GET /api/catalog/changes?table=skills`는 직전 수집본부터 최신까지 비교합니다. `from`에 마지막으로 반영한 수집본, `snapshot`에 목표 수집본을 지정하세요. 여러 페이지를 읽는 동안 두 값을 고정하고 모든 행을 반영한 후에만 목표 수집본을 저장합니다. 기준 수집본에 테이블이 없거나 첫 수집이면 `initial=true`와 전체 행을 반환합니다. 알 수 없는 수집본과 목표보다 새로운 기준은 404입니다.
- `rows[].key`는 문자열입니다. `op`가 `add` 또는 `update`이면 `row` 전체로 교체하고 `remove`이면 키를 삭제합니다. `fields`는 변경된 JSON Pointer 목록이며 빈 문자열은 행 전체입니다. 선택 필터 `key`를 쓰면 해당 키만 비교합니다.
- 기본 키는 `id`입니다. 예외는 `towers.stage_id`, `level-costs.level`, `ids.characterId`, `speakers.speaker`입니다. `expressions`는 `animation_name`별로 묶은 `{animation_name, rows}`를 교체합니다.
- `GET /api/catalog/history?table=skills&key=1010301&field=/skill_value_data/0/skill_value`는 지정한 필드의 수집 시점별 값을 최신순으로 반환합니다. `key`와 `field`는 필수입니다. JSON Pointer에서 배열은 0부터 세고 필드 이름의 `~`는 `~0`, `/`는 `~1`로 씁니다. 값이 그대로인 시점도 포함합니다. `snapshot`으로 시작 시점을 고정할 수 있습니다. 기본 5건, 최대 10건입니다.
- 이력의 `status`는 `present`, `no-table`, `no-row`, `no-field`로 구분합니다. `null`도 존재하는 값입니다. 수집 파일 검증 실패는 503입니다.

### 지도와 타워, 레이드, 성장 데이터

[Nikke Library 공개 자료](https://github.com/coolguydlm123/nikke-library/tree/gh-pages/api)의 수집 버전은 응답의 `revision`입니다. 목록은 `rows`, `count`, `offset`을 반환하며 `page`, `limit`(기본 50, 최대 500), `offset`, `fields`를 지원합니다. 필터가 잘못된 숫자이면 400, 없는 ID는 404, 자료 준비 전에는 503입니다. 이 경로들은 현재 수집본만 조회합니다.

| GET | 내용 |
|---|---|
| `/api/maps?chapter=50&mode=Normal` | 지도 목록. `kind=campaign` 또는 `event`, `chapter`(0부터), `mode`(Normal, Hard, Story)로 필터링합니다. |
| `/api/maps/fcbg_cityforest_013` | `map`에 지도 요약과 난이도별 연결 정보 `versions`를 담습니다. |
| `/api/maps/:id/relics` | 유실물 좌표, 종류, 보상과 원본에 있는 경우 씬 키. 대본은 기존 `/api/relics`에서 조회합니다. |
| `/api/maps/:id/gates` | 게이트 번호 `no`와 개방 스위치의 `pid` 목록 `openedBy` |
| `/api/maps/:id/switches` | 스위치 `pid`, 반복 여부와 열리는 게이트 번호 목록 `opens` |
| `/api/maps/:id/stages` | 표시된 스테이지의 ID와 좌표. `/api/stages/:id`와 연결합니다. |
| `/api/towers/:id/enemies` · `/waves` | `/api/towers?tower_type=elysion&floor=1`의 `stage_id`(예: 20001)를 사용합니다. 캠페인과 같은 적·웨이브 형식입니다. |
| `/api/towers/:id/battle` · `/rewards` | `battle`은 제한 시간과 전투 규칙, `rewards`는 경험치와 아이템을 담습니다. `powerMismatch`는 타워 목록과 전투 원본의 권장 전투력 차이 여부입니다. |
| `/api/raids/seasons?kind=solo` | `union`, `solo`, `intercept`, `museum`, `overclock` 그룹. 종류가 다른 동일 번호를 구별하기 위해 `id`에 종류를 붙이며 원본 ID는 `sourceId`입니다. |
| `/api/raids/solo-1000045/bosses` | 보스와 원본에 수록된 난이도·단계·레벨. 요격전 등은 그룹별 필드가 다릅니다. |
| `/api/overload/options` | 옵션별 확률·단계별 수치와 전투력. `slots`는 슬롯별 등장 확률(%)입니다. |
| `/api/overload/costs` | `costs`에 개조(`modify`), 변경(`change`), 잠금(`lock`) 재료표를 담습니다. |
| `/api/outpost/levels?level=1` | 전초기지 방어 레벨별 시간당 크레디트·배틀 데이터·지휘관 경험치·코어 더스트, 아이템 지급 주기(초), 최대 저장 시간 `storageHours`. 필터를 빼면 전체 레벨입니다. |

지도 `pos`는 원본 공간 좌표 `[x,y,z]`입니다. 지도 이미지의 픽셀 좌표로 변환하지 않습니다. 원본 `ed25788b`에서 스테이지 6001005, 7001005, 8050041의 좌표는 미수록입니다.

### 캠페인 전투 데이터

[Nikke Library](https://github.com/coolguydlm123/nikke-library/tree/gh-pages/api)의 최신 수집본을 사용합니다. 모든 응답의 `revision`은 해당 저장소의 커밋입니다. 아래 경로는 카탈로그의 과거 `snapshot`을 지원하지 않습니다. 스테이지는 표시 번호(노말 우선) 또는 숫자 ID로 조회합니다. `powerMismatch`가 참이면 두 출처의 권장 전투력이 다릅니다. 목록은 `count`, `offset`, `rows`로 반환하며 `page`, `limit`, `offset`, `fields`를 지원합니다.

| GET | 내용 |
|---|---|
| `/api/stages/50-36/enemies` | 등장하는 적 종류 목록. `id`는 몬스터 ID, `modelId`는 모델 ID입니다. 영문명·등급·속성과 원본에서 계산한 능력치 추정값을 제공합니다. |
| `/api/stages/50-35/waves` | 웨이브 목록. `wave`는 1부터 시작하며 `spawns`에 몬스터별 `monsterId`, 수량 `count`, 최초·최종 등장 초 `from`·`to`를 담습니다. |
| `/api/stages/6050044/battle` | `battle`에 레벨, 전투 방식, 제한 시간(초), 거리별 수, 반복·빠른 전투 여부와 목표 ID를 담습니다. |
| `/api/stages/6050044/rewards` | `rewards`에 경험치, 아이템 수량과 원본 확률을 담습니다. 보상 자료가 없으면 `null`입니다. |
| `/api/monsters/4520060131/stages` | 정확히 해당 변형이 등장한 스테이지 목록. `missingStages`는 편성 미수록 스테이지 수입니다. |
| `/api/monster-models` | 영문명·분류·이동 방식·역할과 변형 ID 목록을 담은 모델 목록 |
| `/api/monster-models/452006` | `model.monsterIds`로 개별 몬스터, 스킬, 부위, 성장표를 조회할 수 있습니다. |

모델 152013의 `name`과 `nameKo`는 [원본 표시명](https://github.com/coolguydlm123/nikkecsvlibrary/blob/ea26fce6d5/Locale/Locale_Monster.csv) `"9810811510911663"`입니다. 숫자로 변환하면 정밀도를 잃을 수 있습니다. 모델 452092는 자체 아이콘이 없을 때 프로비던스 모델 452002의 아이콘을 사용합니다. 모델 목록·상세의 `imageFallback`은 대체 이미지를 사용한 경우에만 `true`입니다.

모델 목록·상세와 스테이지 적 목록은 기존 영문 `name` 외에 비공식 한국어 `nameKo`와 해당 수집 커밋의 WebP 주소 `imageUrl`을 제공합니다. 이름이나 아이콘을 확인하지 못하면 해당 필드는 `null`입니다. `ko`에는 모델의 분류·세대·재질·크기·이동·역할 또는 적의 등급·속성 배열을 한국어로 담습니다. 예를 들어 `/api/stages/50-36/enemies?fields=nameKo,ko,imageUrl`로 표시용 필드만 조회할 수 있습니다.

대상이 없으면 404, 데이터 갱신 전이거나 도감에 추가된 스테이지의 편성이 아직 없으면 503입니다. 신규 랩처의 수치 표가 미수록이면 `modelId`는 `null`입니다. 웨이브에 기록되지 않은 전투 중 소환물은 포함되지 않을 수 있습니다.

### 몬스터와 강화 데이터

[SkyXMoon/NikkeAssets 글로벌 자료](https://github.com/SkyXMoon/NikkeAssets/tree/51c01a56d9c3a2962e77f1adf3e582256492c8cf/global/staticdata)의 수치와 식별자를 제공합니다. 원저작권은 SHIFT UP 등 권리자에게 있습니다. `/api/meta/sources`의 `growth`와 `effects`에서 고정한 버전과 커밋을 확인하세요. `syncedAt`은 API 빌드 시각이며 게임 최신 패치를 보장하지 않습니다.

- `/api/monsters/1120010111`에서 `SkillData[].SkillId`를 찾아 `/api/monster-skills/111001`로 조회합니다. 고정한 글로벌 MonsterTable의 모든 ID를 수록합니다. 실제 출시 여부는 별도로 확인되지 않았습니다. 빈 슬롯은 제외하며 `skills`는 중복을 제거한 스킬 목록입니다. `PassiveSkillId`는 별도 원본 값입니다.
- `parts`는 `MonsterModelId`, `stats`는 `StatenhanceId`와 `GroupId`로 연결합니다. `?Lv=1`로 성장표의 1레벨을 찾습니다. 몬스터별 배율 적용 전 값입니다.
- 소장품은 도감과 일치하는 ID만 수록합니다. `probabilities`는 `ProbabilityGroup`, `exp`는 `FavoriteRare` 기준입니다. `GreatSuccessRate`는 원본 정수이며 0도 그대로 제공합니다. 애장품 표시 단계는 `Level + 1`, 인형은 `Level`입니다.
- `/api/references/111001?target=monster-skills.id`는 `/api/meta/references`에 등록된 양의 정수 참조를 조회합니다. 같은 숫자가 여러 대상에 쓰일 수 있어 `target`으로 구분합니다. `field`는 참조한 필드, `sourceId`는 해당 행의 식별자입니다. 효과는 `level`도 제공합니다.
- `/api/meta/effect-enums`의 `FunctionType[].label`은 관측된 `descriptionKeys`를 바탕으로 붙인 분류입니다. 미해석 코드는 `null`입니다. `/api/meta/coverage`는 레벨별 정의가 없는 스킬 수(최대 레벨 차이 포함), 참조된 효과 중 누락된 ID, 미해석 코드와 미수록 소장품 ID를 구분합니다.

### 효과 정의

`GET /api/skills/2010101/effects?level=10`은 라피 1번 스킬의 10레벨 원본 레코드 `levelSkillId=2010110`을 찾습니다. `level`은 1~10이며 기본 1입니다. 스킬마다 최대 레벨이 다릅니다. `id`는 기본 스킬 ID, `table`은 연결된 원본 테이블입니다.

- `triggers`에 발동 단계별 참조 ID가 있고 `functions`에는 직접 연결된 효과와 `ConnectedFunction`으로 이어지는 효과가 각각 한 번씩 들어갑니다. 참조 0은 제외합니다. `missing`은 정의가 없는 참조 ID입니다. 빈 효과 배열만으로 직접 공격이 없다고 판단할 수 없습니다.
- `GET /api/effect-nikkes?effects=공격력,2&level=1`은 공격력과 캐릭터 회복을 모두 가진 니케를 찾습니다. `/api/meta/effect-enums`의 정수 코드와 한국어 분류명(정확히 일치)을 섞어 쓸 수 있습니다. 미분류 효과는 코드로 지정합니다. 빈 항목·알 수 없는 이름은 400, 일치하는 캐릭터가 없으면 빈 목록입니다.
- 응답은 `{ count, offset, rows }`이고 각 행은 `characterId`, 현재 도감의 `name`, 근거 목록 `matches`를 담습니다. 근거에는 `skillId`, `slot`, `level`(1~10, 기본 1), `functionId`, `functionType`, `label`, `buff` 및 해당 시 `favoriteId`, `skill_change_slot`이 있습니다. `buff` 필터는 각 효과의 원본 Buff 값에 적용합니다.
- 캐릭터별로 기본·소장품·애장품 스킬을 합쳐 검색합니다. 교체 전후의 효과가 함께 검색될 수 있으며 동시 발동, 효과 방향, 아군 적용 여부를 보장하지 않습니다. 조건은 `/api/skills/:id/effects`로 확인하세요.
- `GET /api/effects?characterId=201001&functionType=1&buff=0`은 같은 효과 레코드가 두 조건을 모두 충족하는 스킬을 찾습니다. 선택한 스킬에 속한 다른 효과도 응답에 포함합니다. `FunctionType`, `Buff`, `FunctionTarget`, `TimingTriggerType` 등은 원본 숫자 코드입니다. `DescriptionLocalkey`는 원본 설명 키이며 비어 있을 수 있습니다. `FunctionValue`가 가리키는 추가 동작은 추론하지 않습니다.
- [SkyXMoon/NikkeAssets 글로벌 테이블](https://github.com/SkyXMoon/NikkeAssets/tree/51c01a56d9c3a2962e77f1adf3e582256492c8cf/global/staticdata/json) 버전은 `sourceVersion`, 고정 커밋은 `/api/meta/sources`의 `effects.revision`에서 확인합니다. 수집 시각과 효과 자료의 버전은 다를 수 있습니다.

### 수집 버전과 출처

과거 버전은 파일을 공유하므로 `/api/meta/manifest`의 버전 ID를 쿼리에 사용하세요. 서버는 과거 수집본의 파일을 읽을 때 해당 버전의 SHA-256과 대조합니다. 검증에 실패하면 503을 반환합니다.

- BlablaLink 한국어 공개 자료에서 수치·식별자·일부 명칭만 추립니다. `raw`는 캐릭터별 원본 단위를 유지합니다. `source_id`는 원본 ID, `id`는 도감 ID입니다.
- `/api/meta/manifest`의 `snapshot`과 `history`에서 버전 문자열을 고른 뒤 위 경로에 `?snapshot=...`을 붙입니다. 예를 들어 서로 다른 두 버전의 `files.skills.sha256`을 비교하면 스킬 파일이 바뀌었는지 알 수 있습니다. 체크섬은 페이지로 자르기 전 JSON 파일의 SHA-256입니다.
- `syncedAt`은 해당 버전을 처음 빌드한 시각입니다. 목록은 최신순이며 직전 버전과 내용이 같으면 새 버전을 만들지 않습니다. 이 버전은 캐릭터 스탯·스킬·성우를 추적하는 `/api/snapshots`와 별도로 누적됩니다.
- 스킬별로 원본에 있는 필드가 다릅니다. `description_value_list`는 설명에 들어가는 값이며 `*_function_id_list`는 효과 참조입니다. `/api/skills?functionId=101030101`로 효과 ID가 있는 스킬을 역조회합니다. 0은 제외합니다. 레벨별 효과 정의는 `/api/effects`에서 조회합니다. `/api/meta/enums`는 수집본에서 관측한 분류 값입니다.
- `/api/ids?variantId=201001`로 등급별 ID를 도감 ID에 연결하고 `/api/speakers?speaker=rapi`로 공개 씬의 화자 키를 찾습니다. `characterIds`는 같은 리소스를 쓰는 후보입니다. 빈 배열만으로 NPC 여부를 판단할 수 없습니다.
- 잘못된 형식은 400, 없는 상세 ID·버전은 404, 데이터 배포 전이나 파일 읽기 실패는 503입니다.

## GET /api/nikkes

캐릭터 목록을 반환합니다. 응답은 경량이며 `details` 필드는 포함되지 않습니다.

### 쿼리 파라미터

| 파라미터 | 설명 | 예시 |
|----------|------|------|
| `q` | 이름 부분 일치 검색 (전 언어 대상). 공백·구분자만 있으면(`?q=%20`) 결과 없음, 빈 값(`?q=`)은 필터 없음 | `?q=아니스` |
| `family` | `1`이면 검색된 캐릭터의 다른 버전(원본·이격)까지 함께 반환 — 아래 [이격 연결](#이격-연결) | `?q=레드 후드&family=1` |
| `element` | 속성 | `Electronic`, `Iron`, `Fire`, `Wind`, `Water` |
| `class` | 클래스 | `Attacker`, `Defender`, `Supporter` |
| `burst` | 버스트 스텝 | `I`, `II`, `III`, `All` |
| `corporation` | 소속 | `MISSILIS`, `ELYSION`, `TETRA`, `PILGRIM`, `ABNORMAL` |
| `weapon` | 무기 종류 | `RL`, `SMG`, `SG`, `SR`, `AR`, `MG` |
| `rarity` | 레어도 | `SSR`, `SR`, `R` |
| `limit` | 반환 개수 제한 (최대 500, 미지정 시 전체) | `?limit=50` |
| `page` | 페이지 번호 (1부터, `offset` 대신 사용 — page와 offset 동시 지정 시 page 우선) | `?page=2` |
| `offset` | 시작 위치 (페이지네이션) | `?offset=50` |
| `fields` | 응답 필드 선택 (각 항목에 적용) | `?fields=id,name.ko` |

모든 필터는 AND로 결합되며 대소문자를 구분하지 않습니다.

**페이지네이션**: 필터가 먼저 적용된 뒤 `offset`/`limit`으로 잘립니다. `count`는 잘라내기 전 필터링된 전체 개수이고, `offset`은 실제 적용된 시작 위치가 응답에 포함됩니다. `offset`이 범위를 넘으면 빈 배열이 반환됩니다.

`?page=N`(1부터)으로도 페이지를 넘길 수 있습니다 — `offset` 대신 `(page-1) * limit`이 적용되고 응답에 `page`·`totalPages`가 추가됩니다. `limit` 없이 `page`만 주면 페이지 크기 50이 기본 적용됩니다. 페이지네이션 지원 목록(`/api/nikkes`, `/api/scenes`, `/api/events`, `/api/stages`, `/api/costumes`, `/api/equips`, `/api/equips/options`, `/api/avatars`, `/api/favorites`, `/api/cubes`)에서 동일하게 동작합니다.

다른 목록의 이름·검색어 필터(`/api/costumes`의 `q`·`nikke`, `/api/equips`·`/api/equips/options`·`/api/avatars`·`/api/cubes`·`/api/recruitments`·`/api/voice-actors`의 `q`, `/api/favorites`의 `q`·`nikke`, `/api/relics`의 `q`·`collection`, `/api/nikkes`의 `cv`)도 공백·구분자만 있으면 결과가 없습니다.

`page`·`limit`·`offset`이 정수가 아니거나 음수이면(`page`·`limit`은 0 포함, 공백뿐인 값과 정확한 정수로 계산할 수 없는 큰 값도 마찬가지) `400 invalid <param>`이 반환됩니다.

### 요청 예시

```
GET /api/nikkes?q=아니스
GET /api/nikkes?element=Electronic&rarity=SSR
GET /api/nikkes?limit=20&offset=40
```

### 응답

```json
{
  "count": 3,
  "offset": 0,
  "characters": [
    {
      "id": 301201,
      "resourceId": 12,
      "name": { "ko": "아니스", "en": "Anis", "ja": "アニス", "zh-TW": "阿妮斯" },
      "rarity": "SR",
      "class": "Defender",
      "burst": "II",
      "corporation": "TETRA",
      "element": "Iron",
      "weapon": { "type": "RL", "attackType": "Metal", "ammo": 6 },
      "costumes": [],
      "images": {
        "icon": "https://sg-tools-cdn.blablalink.com/.../xxx.webp",
        "medium": "https://sg-tools-cdn.blablalink.com/.../xxx.webp",
        "full": "https://sg-tools-cdn.blablalink.com/.../xxx.webp"
      },
      "icons": {
        "grade": "...",
        "class": "...",
        "element": "..."
      },
      "skillIcons": {
        "skill1": "...",
        "skill2": "...",
        "burst": "..."
      }
    }
  ]
}
```

### 필드 설명

| 필드 | 타입 | 설명 |
|------|------|------|
| `id` | number | 캐릭터 ID |
| `resourceId` | number | 내부 리소스 ID (CDN roledata 파일명에 사용) |
| `name` | object | `{ko, en, ja, zh-TW}` 로컬라이즈된 이름 |
| `weapon.attackType` | string | 내부 공격 타입 (`Metal`, `Energy`, `Bio`) — 공식 UI 미표시 값 |
| `images` | object | `icon` / `medium` / `full` 이미지 (BlablaLink CDN URL) |
| `burstViewerUrl` | string (선택) | 전용 Spine 없이 GIF만 있는 외형의 무음 GIF 뷰어. 기본 외형과 각 코스튬에서 이 링크를 우선 사용합니다. 예를 들어 `/api/nikkes/530/burst`는 `burstCutscene: null`과 함께 링크를 반환하고, 로산나의 `skinIndex=2`는 기본 Spine 정보를 유지하면서 `burstCutscene.viewerUrl`도 코스튬 GIF로 연결합니다. |
| `burstCutscene` | object / null | 해당 외형의 버스트 시각 리소스와 뷰어 링크. `costumes[].burstCutscene`도 같은 형식 |
| `skillIcons` | object | 스킬별 아이콘 URL |

---

## GET /api/nikkes/:id

캐릭터 상세 정보를 반환합니다. 목록 필드 전체 + `details` 포함.

`:id`에는 세 가지 형식이 가능합니다:

- 캐릭터 ID: `/api/nikkes/301201`
- resourceId: `/api/nikkes/12`
- 이름 (부분 일치): `/api/nikkes/아니스` — 복수 매칭 시 목록 형태로 반환 (단일 매칭 시에만 상세 반환)

### 응답 (상세 부분)

```json
{
  "id": 301201,
  "name": { "ko": "아니스", ... },
  "...": "목록 필드와 동일",
  "details": {
    "backstory": { "ko": "...", "en": "...", "ja": "...", "zh-TW": "..." },
    "squad": { ... },
    "cv": { "ko": "김성연", ... },
    "combat": {
      "criticalRatio": "15%",
      "criticalDamage": "150%",
      "bonusRangeMin": 0,
      "bonusRangeMax": 0,
      "burstApplyDelay": 0.01,
      "burstDuration": 10,
      "changeBurstStep": "Step3"
    },
    "skills": [
      {
        "slot": "skill1",
        "id": 1201,
        "icon": "https://...",
        "name": { "ko": "...", ... },
        "descriptionTemplate": { "ko": "{description_value_01} ... 원본 템플릿", ... },
        "descriptions": { "ko": "■ 40회 피격 시 자신에게\n[방어력 120% ▲] [10초 유지]", ... },
        "values": [ ["1레벨 값", ..., "10레벨 값"], ..., null ]
      }
    ],
    "statsPerLevel": {
      "attack": [360, 378, ..., "레벨1~최대"],
      "defence": [...],
      "hp": [...]
    },
    "teammateList": [
      { "nameCode": 5071, "id": 201401, "resourceId": 14,
        "name": { "ko": "네온 : 블루 오션", ... }, "rarity": "SSR", "image": "https://..." }
    ],
    "attractiveScenarios": [
      { "id": 871, "sceneGroupId": "d_nikke_neon_visioneye_01", "level": 1,
        "title": { "ko": "다시 아우터림으로", "...": "..." },
        "costumeTid": null, "rewardId": 50 }
    ],
    "favoriteStory": { "sceneGroupId": "d_favorite_sugar", "name": "파트너", "sourceVideo": "https://youtu.be/cQoTpjl3XjI" },
    "voices": [
      {
        "id": 120001,
        "costumeIndex": 0,
        "categoryGroup": 1,
        "order": 101,
        "isTeaser": true,
        "conditionAttractiveLevel": 1,
        "speechId": "c012_Lobby_Touch_1",
        "label": { "ko": "로비 터치 I", ... },
        "text": { "ko": "믿는 버릇을 들이라고? 하하. 농담도.", ... },
        "voice": { "ko": ".../c012_Lobby_Touch_1.mp3", "en": "...", "ja": "..." }
      }
    ],
    "shot": {
      "id": 1010001,
      "weaponType": "RL",
      "attackType": "Metal",
      "name": { "ko": "런처", "en": "Rocket Launcher", ... },
      "descriptionTemplate": { "ko": "■ 대상에게\n[공격력 {damage}% 대미지] ...", ... },
      "damage": 63.11,
      "shotCount": 1, "maxAmmo": 6,
      "reloadTime": 2.33,
      "rateOfFire": 60, "endRateOfFire": 60,
      "burstEnergyPershot": 14500,
      "targetBurstEnergyPershot": 29000,
      "chargeTime": 1,
      "fullChargeDamage": 250,
      "fullChargeBurstEnergy": 25000,
      "coreDamageRate": 200,
      "accuracyCircle": { "start": 10, "end": 10, "changePershot": 0, "changeSpeed": 0,
        "autoStart": 10, "autoEnd": 10, "autoChangePershot": 0, "autoChangeSpeed": 0 },
      "preferTarget": "TargetGL", "shotTiming": "Concurrence",
      "fireType": "ProjectileDirect", "inputType": "UP",
      "spotFirstDelay": 0.2, "spotLastDelay": 0.2, "spotProjectileSpeed": 300,
      "spotRadius": 50, "spotRadiusObject": 2, "spotExplosionRange": 500
    },
    "statEnhance": {
      "id": 5105,
      "limitBreak": { "ratio": 200, "hp": 3000, "attack": 20, "defence": 100,
        "energyResist": 0, "metalResist": 0, "bioResist": 0 },
      "core": { "hp": 200, "attack": 200, "defence": 200,
        "energyResist": 0, "metalResist": 0, "bioResist": 0 }
    }
  }
}
```

### `skills[]` 필드

| 필드 | 설명 |
|------|------|
| `slot` | `skill1` / `skill2` / `burst` |
| `descriptions` | **Lv10(최대 레벨) 기준 렌더링된 설명** — `{description_value_XX}` 플레이스홀더 치환 + 마크업 제거 완료 |
| `descriptionTemplate` | 원본 템플릿 (플레이스홀더 포함) |
| `values` | 원본 수치 — `[자리표시자 순서][레벨]`. `values[0]`은 `{description_value_01}`에 들어가는 Lv1~Lv10 값이며, 쓰지 않는 자리는 `null` |
| `cooltime` | 버스트 쿨타임, 초 단위 |

### `attractiveScenarios[]` 필드

호감도 시나리오 목록 — `sceneGroupId`가 `/api/scenes/:groupId`의 대본 파일과 1:1 대응합니다. `level`은 해금에 필요한 호감도 레벨, `costumeTid`는 시나리오에서 착용하는 코스튬(`/api/costumes/:id`로 조회, 없으면 `null`).

```
GET /api/nikkes/101801?fields=details.attractiveScenarios
→ sceneGroupId로 GET /api/scenes/d_nikke_neon_visioneye_01 → 대사
```

### `favoriteStory` 필드

애장품 스토리가 있는 니케(21명)에만 있습니다. `sceneGroupId`로 `/api/scenes/:groupId`에서 대본을 읽습니다. 이름이 정확히 같은 니케에만 연결되어, 이격 버전에는 붙지 않습니다.

### `voices[]` 필드

캐릭터 대사/보이스 목록 (로비 터치, 전투 진입·승리, 호감도 구간 대사 등). `label`은 대사 종류(언어별), `text`는 대사 텍스트(언어별), `voice`는 ko/en/ja 음성 mp3 URL (zh-TW 보이스는 존재하지 않음). `conditionAttractiveLevel`은 대사 해금에 필요한 호감도 레벨. `costumeIndex`는 대사가 속한 코스튬 (`0`=기본 외형, `1`이상은 `costumes[].skinIndex`와 대응 — 코스튬별 별도 대사가 있는 캐릭터가 66명 있습니다).

### `shot` 필드

캐릭터별 무기 스펙 (roledata `shot_detail`). 시간 계열은 초, 대미지 계열은 %로 정규화되어 있고, 버스트 게이지 값들은 **게이지 유닛 원시값**입니다 (÷10000 → 게이지 %; 풀 게이지 = 1,000,000 유닛).

| 필드 | 설명 |
|------|------|
| `damage` | 샷당 공격력 % |
| `burstEnergyPershot` / `targetBurstEnergyPershot` | 샷당 버스트 게이지 — «대상» 기준은 `target*` 쪽 (÷10000 → %) |
| `chargeTime` / `fullChargeDamage` / `fullChargeBurstEnergy` | 풀차지 시간(초)·배율·게이지 |
| `rateOfFire` / `endRateOfFire` | 분당 발사 수 |
| `reloadTime` / `reloadBullet` / `reloadStartAmmo` | 재장전 |
| `accuracyCircle` | 명중률 서클 (수동/자동 각각) |
| `coreDamageRate` / `penetration` | 코어 대미지 %·관통 |
| `preferTarget` / `preferTargetCondition` / `shotTiming` / `fireType` / `inputType` | 사격·타겟팅 메타 |
| `spot*` | 발사 지연·탄속·범위 |

### `statEnhance` 필드

돌파(grade)와 코어 강화 보너스 — roledata `stat_enhance_detail`. 값은 **원시 게임 유닛**입니다 (÷100 → 표시값). `limitBreak`는 돌파 1단계당 보너스, `core`는 코어 강화 1단계당 보너스. id는 레어도 대역으로 공유됩니다 (1xxx=R, 3xxx=SR, 5xxx=SSR — 같은 대역 내 값 동일).

### `skillCosts` 필드

스킬 강화 비용 — roledata `skill1_cost_detail`·`skill2_cost_detail`·`ulti_skill_cost_detail`. `skill1`·`skill2`·`burst`는 레벨 2~10 순서이고, 각 항목은 **그 레벨로 올리는 한 단계의 비용**입니다(누적 아님 — 7→10은 level 8·9·10 항목의 합). `costs[].id`는 `materials`의 키로, 재료 이름(4개 언어)과 등급을 담습니다. 코드 매뉴얼은 기업마다 종류가 다릅니다. 빈 재료 슬롯은 생략됩니다. 구 dist 데이터에는 필드가 없습니다.

```
GET /api/nikkes/201001?fields=details.skillCosts
```

```json
{
  "details": {
    "skillCosts": {
      "materials": {
        "7091001": { "name": { "ko": "스킬 매뉴얼 I", "en": "Skill Manual I", "...": "..." }, "rare": "R" },
        "7093001": { "name": { "ko": "...코드 매뉴얼", "...": "..." }, "rare": "SSR" }
      },
      "skill1": [
        { "level": 2, "costs": [{ "id": 7091001, "count": 8 }] },
        { "level": 5, "costs": [{ "id": 7091001, "count": 42 }, { "id": 7091002, "count": 60 }, { "id": 7093001, "count": 10 }] }
      ],
      "skill2": ["..."],
      "burst": ["..."]
    }
  }
}
```

### 복수 매칭 시

이름으로 조회 시 여러 캐릭터가 매칭되면 상세 없이 목록으로 반환됩니다:

```
GET /api/nikkes/아니스
```

```json
{ "count": 3, "characters": [ {"id":301201,...}, {"id":301501,...}, {"id":301701,...} ] }
```

---

## GET /api/nikkes/:id/burst

기본 외형과 코스튬별 버스트 컷신을 조회합니다. `:id`는 캐릭터 ID·resourceId·이름을 받습니다. 정확한 이름이 있으면 우선하며, 부분 일치만 여러 개면 `{ count, characters }`를 반환합니다. `?lang=ko`와 `?fields=`를 지원합니다.

```http
GET /api/nikkes/201001/burst?lang=ko
GET /api/nikkes/511/burst?lang=ko
```

단일 응답은 `{ id, resourceId, name, burstCutscene, costumes }`입니다. `costumes[]`에는 `id`, `skinIndex`, `name`, `burstCutscene`이 있습니다. 캐릭터가 없으면 404, 캐릭터는 있지만 컷신이 미수록이면 200과 `burstCutscene: null`을 반환합니다.

| 컷신 필드 | 설명 |
|---|---|
| `id` / `format` | 출처 리소스 ID / `"spine"` |
| `spineVersion` | 스켈레톤에서 확인한 버전. 현재 `4.1.20`, Spine 4.1 런타임으로 재생 |
| `animation` / `animations[]` | 기본 버스트 트랙과 원본 전체 `{ name, duration }` 목록. `duration`은 초. 전체 컷신 재생에는 `playback` 사용 |
| `playback` | `{ mode, duration, layers }`. 원본 통합 애니메이션은 `single`, 배경·오버레이가 분리된 경우 `composite`. `layers`는 뒤에서 앞으로 그릴 `{ role: background\|main\|overlay, animation, transform? }` 순서. `overlay`는 중간에 등장하는 별도 슬롯 레이어. `transform`은 `[x, y, scale]` 스켈레톤 공간 오프셋 — 같은 스켈레톤을 재사용하는 레이어를 원본 위치에 놓는 출처 메타데이터 |
| `atlas` / `skeleton` | atlas와 binary skeleton의 외부 URL |
| `textures[]` | 모든 atlas 페이지의 `{ name, url }`. `name`으로 atlas의 텍스처 요청을 연결하며, PNG 한 장이라고 가정하지 않음 |
| `viewerUrl` | 배경과 캐릭터를 함께 재생하는 니케 API 뷰어 링크. 재생·정지·탐색은 전체 컷신에 적용되며 대사 음성도 함께 재생 |
| `source` | 출처 이름, 원본 목록 URL, 고정한 Git revision, 원본 ArtHub `viewerUrl` |
| `gif` | 미리 렌더된 컷신 GIF `{url, bytes}` — nikke-api-media repo의 `burst-gif/`를 jsDelivr가 서빙, `<img>`에 바로 사용 가능. 렌더가 없는 스킨은 생략 |
| `voice` | 외형별 버스트 대사·음성. `burst`(컷신 대사)·`ready`(준비)·`full`(풀버스트) 슬롯에 각각 `{ text, audio }` (한국어). 상세 파일을 읽는 경로에서만 제공되며 목록 응답에는 없음. 없는 대사는 `null` |

같은 필드는 캐릭터 목록·상세, `/api/nikkes/:id/spine`, 코스튬 목록·상세에서도 제공됩니다. MCP는 `get_nikke_burst` 또는 `get_nikke`의 `include: ["burstCutscene"]`로 조회합니다. 후자는 기본 외형만 추가하며 코스튬까지 필요하면 `"costumes"`도 추가합니다.

**브라우저 재생은 `viewerUrl`을 사용합니다.** `/burst-viewer?id=<컷신 id>`는 원본의 통합 애니메이션을 우선 사용합니다. 벨로타 : 펌킨 위치처럼 `skillcut_1`과 `bg_skillcut_1`이 분리된 경우에도 한 화면에서 동기화해 재생합니다. 원본의 화면 영역을 유지하고, 배경과 본체의 숨김 키가 충돌하지 않도록 각 레이어의 Skeleton 상태를 분리합니다. 하나의 Skeleton에 여러 트랙을 얹으면 캐릭터나 배경이 사라질 수 있습니다.

```json
"playback": {
  "mode": "composite",
  "duration": 4.7,
  "layers": [
    { "role": "background", "animation": "bg_skillcut_1" },
    { "role": "main", "animation": "skillcut_1" }
  ]
}
```

자체 플레이어는 atlas·텍스처·SkeletonData를 공유하되 `layers`마다 별도의 Skeleton을 만들고, 동일한 시간과 카메라로 순서대로 렌더링합니다. 원본 `.skel` 파일 자체를 변환하거나 연결한 형식은 아닙니다.

기존 `atlas`·`skeleton`·`textures[].url`은 외부 원본 URL입니다. 외부 R2의 CORS는 ArtHub Origin만 허용하므로 자체 뷰어는 `/burst-assets/<revision>/<id>/<파일명>`으로 카탈로그의 파일만 중계합니다. 임의 URL·미등록 파일은 받지 않으며, 성공 응답은 기존 API 엣지 캐시를 사용하고 실패는 캐시하지 않습니다. 경로의 `<revision>`이 내용을 고정하므로 엣지 캐시 키에 데이터·워커 버전을 넣지 않아, 배포해도 캐시가 유지됩니다. `source.viewerUrl`은 단일 원본 트랙을 확인할 때 사용합니다.

자료는 [ArtHub](https://github.com/Talors1225/arthub-viewer-web)의 공개 URL 목록을 검증해 수동 갱신합니다. 게임 전체 컷신의 완전한 목록은 아닙니다. 코스튬 전용 컷신이 없으면 기본 외형의 컷신을 반환하고, 기본 외형도 미수록이면 `null`을 반환합니다. 미수록이라고 해서 게임 안에 컷신이 없다는 뜻은 아닙니다. 영상·음성 합본이 아닌 시각 애니메이션 리소스입니다. 버스트 관련 대사·음성은 `voice`로 제공하고, 나머지 음성은 `details.voices`를 별도로 사용합니다. 외부 호스트의 파일 삭제·주소 변경·CORS 정책은 이 API가 보장하지 않습니다. [수록 범위와 갱신 방법](https://github.com/leegunwoooo/nikke-api/blob/main/content/burst-cutscenes/README.md).

## GET /api/nikkes/:id/burst.gif

미리 렌더된 버스트 컷신 GIF로 바로 리다이렉트합니다 — `?skin=`에 코스튬 `skinIndex`(미지정 시 0=기본 외형).

```http
GET /api/nikkes/라피/burst.gif          # → 302 …/burst-gif/10_0.gif
GET /api/nikkes/로산나/burst.gif?skin=2 # → 302 …/burst-gif/280_2.gif
```

`scripts/render-burst-gifs.ts`가 뷰어와 같은 방식(레이어별 Skeleton·공통 타임라인)으로 렌더합니다 — 배경·메인·오버레이가 합성된 전체 컷신이며 캐릭터가 중간에 등장하는 컷신도 앞부분 배경 장면이 그대로 재생됩니다. 렌더가 없는 스킨이면 404, `skin`이 정수가 아니면 400, gif 매니페스트를 읽지 못하는 짧은 창에는 503입니다. MCP의 `api_get`으로 호출하면 `{ "redirect": "<url>" }`이 반환됩니다.

## GET /api/nikkes/:id/spine

외형별 Spine 뷰어 에셋을 조회합니다. `:id`는 캐릭터 ID·resourceId·이름을 받습니다.

```http
GET /api/nikkes/라피/spine
```

`{ id, resourceId, name, spine, burstCutscene, costumes }`를 반환합니다. `spine`과 `costumes[].spine`은 `stand`(로비)·`aim`(사격 자세)·`cover`(엄폐)의 `{ atlas, skeleton, texture }` 트리플릿이며 Spine 4.1 런타임으로 재생합니다.

각 `stand`에는 미리 렌더한 로비 애니메이션 GIF 링크가 붙습니다 — `gif`는 idle 단축키, `gifs`는 렌더된 애니메이션 전체의 맵입니다:

```json
"stand": {
  "atlas": "…",
  "skeleton": "…",
  "texture": "…",
  "gif": { "url": "https://cdn.jsdelivr.net/gh/leegunwoooo/nikke-api-media@main/spine-gif/10_0.gif", "bytes": 1331238 },
  "gifs": {
    "idle": { "url": "…/spine-gif/10_0.gif", "bytes": 1331238 },
    "action": { "url": "…/spine-gif/10_0_action.gif", "bytes": 2100000 }
  }
}
```

| 애니메이션 | 설명 |
|---|---|
| `idle` | 로비 대기 모션 |
| `action` | 로비 터치 리액션 |

GIF는 [nikke-api-media](https://github.com/leegunwoooo/nikke-api-media) 저장소에 있는 파일이고 jsDelivr가 서빙하므로 `<img>`에 바로 쓸 수 있습니다. URL은 렌더를 올린 미디어 커밋에 고정(`@<sha>`) — 재렌더가 푸시되면 매니페스트와 함께 새 URL이 나가므로 jsDelivr의 7일 브라우저 캐시에 옛 파일이 남는 일이 없습니다. `scripts/render-spine-gifs.ts`가 생성하며, 아직 렌더가 없는 스킨은 `gif`/`gifs` 키가 빠집니다.

## GET /api/nikkes/:id/spine.gif

로비 애니메이션 GIF로 바로 리다이렉트합니다 — `?skin=`에 코스튬 `skinIndex`(미지정 시 0=기본 외형), `?anim=`에 애니메이션 이름(미지정 시 `idle`).

```http
GET /api/nikkes/라피/spine.gif                  # → 302 …/spine-gif/10_0.gif
GET /api/nikkes/라피/spine.gif?skin=1           # → 302 …/spine-gif/10_1.gif
GET /api/nikkes/라피/spine.gif?anim=action      # → 302 …/spine-gif/10_0_action.gif
GET /api/nikkes/라피/spine.gif?skin=1&anim=action
```

렌더가 없는 스킨이면 404, `skin`이 정수가 아니면 400입니다. gif 매니페스트를 읽지 못하는 상태(데이터 배포가 워커보다 늦는 짧은 창)에는 503을 반환하니 잠시 후 재시도하면 됩니다 — `/api/nikkes/:id/spine`는 같은 상황에서 `gif` 필드만 빼고 정상 응답합니다. MCP의 `api_get`으로 호출하면 `{ "redirect": "<url>" }`이 반환됩니다.

## GET /api/meta/filters

`/api/nikkes` 필터에 사용 가능한 값 목록을 반환합니다. 스테이지·코스튬·장비 엔드포인트의 필터 값도 함께 포함됩니다.

```json
{
  "elements": ["Electronic","Iron","Fire","Wind","Water"],
  "classes": ["Attacker","Defender","Supporter"],
  "bursts": ["III","II","I","All"],
  "corporations": ["MISSILIS","ELYSION","TETRA","PILGRIM","ABNORMAL"],
  "weapons": ["RL","SMG","SG","SR","AR","MG"],
  "rarities": ["SSR","SR","R"],
  "stageModes": ["Normal","Hard","Story"],
  "stageChapters": [0, 1, 2, ..., 50],
  "costumeGrades": ["Event","Special","Unique"],
  "equipClasses": ["Attacker","Defender","Supporter","All"],
  "equipRares": ["T1","T2", ..., "T10"],
  "equipSlots": ["head","body","arm","leg"],
  "equipOptionRanks": [1, 2, ..., 15]
}
```

---

## GET /api/archives

인게임 **지휘부 기록실**의 앨범 계층을 반환합니다 — 앨범 카테고리 → 아카이브 이벤트 → 진행 그룹 → 씬 목록. 이벤트 기간(`startDate`/`endDate`)과 `children[].event`(씬 그룹에서 파생한 `/api/events` id)로 기존 이벤트·씬 API와 연결됩니다.

| 파라미터 | 설명 |
|---|---|
| `type` | `event_system_type` 필터 (예: `StoryEvent`) |
| `limit` / `offset` / `page` | 페이지네이션 |
| `fields` | dot 경로 필드 추리기 |
| `lang` | `ko`(기본)·`en`·`ja`·`zh-TW` — 파일별 다국어 |

```json
{
  "count": 65,
  "archives": [{
    "id": 100, "eventId": 40001, "type": "StoryEvent",
    "startDate": "2022-11-10T06:30:00", "endDate": "2022-11-23T19:59:59",
    "children": [{
      "id": 40001, "type": "StoryEvent", "order": 1,
      "album": { "id": 10001, "name": "STORY", "categoryGroup": null },
      "section": { "id": 1000101, "name": "이벤트 앨범", "thumbnail": "img_album_structure_toyshop" },
      "event": "event_nocallerid",
      "scenes": [{ "groupId": "event_nocallerid_prologue", "name": "소문" }]
    }]
  }]
}
```

## GET /api/archives/:id

아카이브 한 건을 반환합니다. `GET /api/archives/100`

목록과 단건 모두 원본 파일을 일시적으로 읽지 못하면 빈 목록 대신 503을 반환합니다.

## GET /api/relics

금서고 유실물 씬(`libraryCategory` `lost_relics`/`event_lost_relics`) 목록을 반환합니다. 게임이 수기·통화기록·데이터 세트로 묶는 **컬렉션별 롤업**(`collections`)도 함께 줍니다.

| 파라미터 | 설명 |
|---|---|
| `q` | groupId·이름·컬렉션 부분 일치 |
| `category` | `lost_relics` 또는 `event_lost_relics` (그 외 값은 400) |
| `collection` | 컬렉션명 부분 일치 |
| `limit` / `offset` / `page` | 페이지네이션 |
| `fields` | dot 경로 필드 추리기 |

```json
{
  "count": 831,
  "collections": [{
    "name": "어느 남자의 수기",
    "libraryCategory": "lost_relics",
    "scenes": 3,
    "lines": 42
  }],
  "relics": [{
    "groupId": "lib_…",
    "name": "XX 년 2월 7일.",
    "collection": "어느 남자의 수기",
    "libraryCategory": "lost_relics",
    "lines": 5
  }]
}
```

## GET /api/tables

동기화된 원본 게임 테이블 JSON 파일 목록을 반환합니다 (레벨 테이블, 장비 옵션, 아카이브, 스토리 목록 등 37종).

```json
{ "files": ["CharacterLevelTable.json", "ItemEquipTable_ko.json", ...] }
```

## GET /api/tables/:file

원본 테이블 JSON을 그대로 반환합니다. 파일명은 `[A-Za-z0-9._-]+\.json` 형식만 허용됩니다.

```
GET /api/tables/CharacterLevelTable.json
```

최상위가 배열 또는 `{records:[]}`인 테이블은 `?offset=`/`?limit=`으로 페이지네이션할 수 있습니다 — 이 경우 `{count, offset, rows[]}`로 응답합니다 (`tower_list.json` 7850행 같은 큰 테이블용). `?fields=a,b.c`로 각 행의 필드를 추릴 수도 있습니다.

```
GET /api/tables/tower_list.json?offset=0&limit=100&fields=stage_id,standard_battle_power
```

## GET /api/scenes

스토리 씬 목록을 반환합니다 (한국어). 메인/이벤트/돌발 스토리 + **호감도(Attractive) 시나리오** + **애장품 스토리 21편** + **게임 데이터에 없는 스토리(`library`) 약 2500편** 포함 — 약 5800개 그룹.

### 쿼리 파라미터

| 파라미터 | 설명 | 예시 |
|----------|------|------|
| `q` | 그룹 ID·씬 이름 부분 일치 | `?q=발신자` |
| `category` | 카테고리 필터 | `main` / `event` / `sudden` / `attractive` / `favorite` / `library` |
| `nikke` | 호감도·애장품 씬과 `library`의 캐릭터 에피소드·개인 메신저 대상 니케 이름 부분 일치 | `?nikke=아니스` |
| `family` | `1`이면 `nikke`를 그 캐릭터의 모든 버전(원본·이격) 이름과 정확히 매칭 | `?nikke=라피 : 레드 후드&family=1` |
| `limit` | 반환 개수 제한 (최대 500) | `?limit=50` |
| `page` | 페이지 번호 (1부터, `offset` 대신 사용 — page와 offset 동시 지정 시 page 우선) | `?page=2` |
| `offset` | 시작 위치 (페이지네이션) | `?offset=50` |
| `fields` | 응답 필드 선택 (각 항목에 적용) | `?fields=groupId,name` |

```
GET /api/scenes?category=attractive&nikke=아니스
GET /api/scenes?category=main&limit=20&offset=0
```

```json
{
  "count": 5,
  "offset": 0,
  "scenes": [
    {
      "groupId": "d_nikke_anis_01",
      "name": "방주 나들이",
      "lines": 128,
      "category": "attractive",
      "type": "attractive",
      "nikke": "아니스",
      "level": 1
    }
  ]
}
```

| 필드 | 설명 |
|------|------|
| `groupId` | 시나리오 그룹 ID (`d_main_*` 메인, `event_*` 이벤트, `d_ex_*` 돌발, `d_nikke_*` 호감도, `d_favorite_*` 애장품, `lib_*` 게임 데이터에 없는 스토리) |
| `name` | 씬 이름 (한국어) |
| `lines` | 대사 수 |
| `category` | `main` / `event` / `sudden` / `attractive` / `favorite` / `library` / `etc` |
| `type` | `"attractive"`이면 호감도 시나리오, `"favorite"`이면 애장품 스토리, `"library"`이면 게임 데이터에 없는 스토리 (일반 스토리는 없음) |
| `nikke` | 대상 니케 (호감도·애장품, `library`의 캐릭터 에피소드·개인 메신저) |
| `level` | 필요 호감도 레벨 (호감도만) |
| `sourceVideo` | 대본을 옮긴 원본 영상 주소 (애장품만) |
| `collection` | 묶음 이름, 예: `ARK RANGER` (`library`만) |
| `libraryCategory` | `blabla`(메신저) / `lost_relics` / `event_lost_relics` / `side_stories` / `sub_quests` / `event_stories` / `special_stories` / `character_episodes` / `main_story` (`library`만) |
| `section` | 묶음 안의 소제목, 예: `단체방` (`library` 일부) |
| `source` | 씬을 찾은 원본 목록 — `scene_list` / `archive_list` / `scene_archive_list` / `sudden_list` (메인·이벤트·돌발만) |
| `chapter` / `chapterStep` | 게임 챕터 번호와 챕터 안 순서 (메인만) |

## GET /api/scenes/:groupId

`?around=93&radius=5`는 0부터 세는 원본 93번 줄과 앞뒤 5줄을 반환합니다. 반경은 0~25이며 페이지 조건과 함께 쓸 수 없습니다. `?offset=0&limit=100`으로 읽으면 다음 원본 줄 번호가 `nextOffset`에 옵니다. 컷신 마커도 줄 번호에 포함됩니다.

씬 목록·상세, 등장 장면, 대사 검색, 말투 표본에서 `maxChapter=10`을 지정하면 챕터가 확인된 메인 0~10장만 조회됩니다. 범위 밖의 상세 조회는 404입니다. 호출마다 지정하세요.

해당 씬의 대본을 반환합니다 (한국어). `?fields=`로 씬 객체를 잘라낼 수 있습니다 (예: `?fields=groupId,name`).

```
GET /api/scenes/d_main_01_01_s
GET /api/scenes/d_main_01_01_s?fields=name,lines
```

```json
{
  "id": 1,
  "groupId": "d_main_01_01_s",
  "name": "첫 번째 접촉 : A",
  "lines": [
    {
      "id": "d_main_01_01_s_1",
      "speaker": "marian",
      "speakerName": "마리안",
      "text": "BA-01다운!\nBA-01다운!",
      "window": "Speech",
      "speakerIcon": "https://sg-tools-cdn.blablalink.com/.../....webp",
      "voice": "https://sg-tools-cdn.blablalink.com/.../....mp3"
    }
  ]
}
```

| 필드 | 설명 |
|------|------|
| `lines[].speaker` | 화자 코드 (내부 식별자) |
| `lines[].speakerName` | 화자 이름 (한국어, 내레이션 등은 코드 그대로일 수 있음) |
| `lines[].text` | 대사 텍스트 — `window`가 `SubScenario`인 연출 마커에서는 `null`. `@UserName`은 지휘관 이름 자리표시자(전체 219줄)이며 `@UserName님`처럼 조사가 붙은 형태도 있음 |
| `lines[].window` | 말풍선 타입 (`Speech`, `Choice`, `Narration` 등) — `SubScenario`는 컷신·영상 등 서브씬 연출 마커 (대사 아님, `id`가 에셋 이름) |
| `lines[].speakerIcon` | 화자 아이콘 이미지 URL (화자가 캐릭터로 매핑될 때 존재, NPC 포함) |
| `lines[].voice` | 해당 대사의 한국어 보이스 mp3 URL. 보이스가 없는 씬에서는 `null` |
| `lines[].background` / `lines[].bgm` | 배경·BGM 리소스 코드 (호감도 씬에만 존재) |

호감도 씬(`groupId`가 `d_nikke_*`)은 상단에 `type: "attractive"`, `nikke`, `attractiveLevel` 필드가 추가로 붙습니다.

캐릭터별 호감도 씬은 `/api/nikkes/:id` 상세의 `details.attractiveScenarios[].sceneGroupId`로 연결됩니다. 스킨 캐릭터(예: `아니스 : 스타`)는 자기 전용 그룹(`d_nikke_anis_star_*`)을 가지며, `?nikke=` 필터는 부분 일치라 `아니스`로 검색하면 모든 스킨 버전이 함께 나옵니다.

애장품 스토리(`d_favorite_*`, `GET /api/scenes/d_favorite_sugar`)는 게임 데이터에 없어 공개 영상 화면을 OCR로 옮긴 대본입니다. 오탈자가 있을 수 있고, 상단에 `type: "favorite"`, `nikke`, `sourceVideo`가 붙습니다. `window`는 `Speech`·`Self`·`Narration`·`Choice`뿐이고, 고른 선택지에만 `chosen: true`가 있으며 그 뒤 대사는 고른 분기만 있습니다. 자세한 내용은 [`content/favorite-stories/README.md`](content/favorite-stories/README.md)에 있습니다.

`library` 스토리(`lib_*`, `GET /api/scenes/lib_ark_ranger_00`)는 게임 데이터에 없는 메신저·유실물·사이드 스토리·서브 퀘스트·이벤트(MARIA-n, SKY ON THE ROCK 포함)로, 커뮤니티 기록에서 가져옵니다. 기록에 아직 없는 `A.C.P.U.! HO HO HOLD IT!` 1부(`lib_a_c_p_u_ho_ho_hold_it_1_*`, 14장면)는 공개 영상 화면을 OCR로 옮겨 상단에 `sourceVideo`가 있고, 선택지 두 곳(`_03`·`_06`)은 영상에서 고른 분기(`1.2`·`1.1`)의 대사를 담았습니다. 이미 게임 데이터에 있는 장면은 빌드할 때 대사를 비교해 제외합니다. `speakerName`만 있고 `speaker`·`speakerIcon`·음성은 없으며, `window`는 `Speech`·`Self`·`Narration`·`Choice`입니다. 선택지 안의 줄에는 `branch`(`"<블록>.<옵션>"`, 중첩되면 이어 붙임)가 있으니 한 분기만 따라 읽습니다. `event_stories`·`side_stories`·`special_stories` 묶음은 `/api/events`에도 `source: "library"`·`libraryCategory`와 함께 나오고, `/api/events/:id/script`에서는 분기 줄 앞에 `[1.1]`, 선택지 앞에 `[선택지 1.1]`이 붙습니다. 다음 장면이 선택에 따라 갈리면 상단 `next`(`ifChoice`·`option`·`groupId`)에, 그 선택지 줄에는 `choiceId`·`optionValue`가 있습니다.

## GET /api/events

스토리 이벤트 카탈로그 — `event_*` 씬 그룹을 이벤트 단위로 묶은 목록입니다 (약 140개). groupId의 에피소드 접미사(`_01`/`_01_e`/`_prologue`/`_intermission` 등)를 제거해 이벤트 id를 만듭니다. 각 이벤트에는 `title`이 붙습니다 — 소스 데이터에 이벤트 이름이 없어 큐레이션 맵(`scripts/event-titles.json`)으로 제공합니다.

### 쿼리 파라미터

| 파라미터 | 설명 | 예시 |
|----------|------|------|
| `q` | 이벤트 id **또는 title** 부분 일치 | `?q=brandnewyear`, `?q=coin rush` |
| `limit` / `offset` / `page` / `fields` / `lang` | 목록 공통 | |

### 응답 예시

```json
{
  "count": 100,
  "events": [
    {
      "id": "event_firstaffection",
      "title": "FIRST AFFECTION",
      "episodes": 8,
      "totalLines": 412,
      "source": "archive_list",
      "scenes": ["event_firstaffection_01", "..."]
    }
  ]
}
```

`source`는 이벤트 씬 그룹을 발견한 출처입니다 — 게임 CDN 씬은 ko 목록 파일(`scene_list` / `sudden_list` / `archive_list` / `scene_archive_list` — scene/ 쪽 archive_list는 `event_ce004` 같은 신규 콜라보 이벤트만 담고 있음), 커뮤니티 기록 묶음은 `source: "library"`와 `libraryCategory`(`event_stories` / `side_stories` / `special_stories`)를 함께 반환합니다. 구 dist 데이터나 목록에 없는 그룹에는 필드가 없습니다.

## GET /api/events/:id

이벤트 상세 — 타이틀과 에피소드별 씬 목록(`groupId`·`name`·`lines`)을 반환합니다.

```
GET /api/events/event_nonsensered
```

```json
{
  "id": "event_nonsensered",
  "title": "NONSENSE RED",
  "episodes": 7,
  "totalLines": 389,
  "source": "archive_list",
  "scenes": [
    { "groupId": "event_nonsensered_1", "name": "추억은 흐르는 음악처럼", "lines": 55 }
  ]
}
```

## GET /api/events/:id/script

이벤트 하나의 대본 전체를 에피소드 순서대로 반환합니다. 대사는 `"화자: 대사"` 문자열이고 내레이션은 대사만 들어갑니다. `SubScenario` 연출 마커 줄은 대사가 아니라 응답에서 빠집니다. 에피소드 단위로 `offset`/`limit`/`page`를 받습니다.

```
GET /api/events/event_BunnyX777/script?limit=1
```

```json
{
  "id": "event_BunnyX777",
  "title": "BUNNY X 777",
  "count": 15,
  "offset": 0,
  "episodes": [
    {
      "groupId": "event_BunnyX777_01_e",
      "name": "토끼들의 부탁 : B",
      "lines": ["쌍둥이들의 부탁을 받고 코인 러시의 게임 마스터, 루주를 찾아갔다.", "루주: 어서 오세요, 플레이어님."]
    }
  ]
}
```

## GET /api/character-voice

`/api/character-voice?speaker=라피&withSpeaker=아니스&limit=12`는 아니스의 다음 줄에 나온 라피 대사를 찾습니다. 대화 상대를 추론하지 않습니다. 기본은 화자 정확히 일치이며 `family=1`은 이격도 포함합니다. 대본은 이격의 대사도 원본 이름(`라피`)으로 표기하므로, `speaker=라피 : 레드 후드`처럼 이격 전체 이름을 넣으면 그 이격의 호감도 씬에서만 모읍니다. 메인·이벤트에 나온 이격 대사는 원본 이름으로 조회합니다. `samples`는 씬마다 36자에 가장 가까운 대사 하나를 골라 카테고리를 번갈아 채웁니다(기본 18개, 최대 60개). `groupId`와 `line`으로 원문을 확인하세요. 전체 일치 대사에서 센 `endings`(말끝 한글 2~3자)와 `addresses`(호칭 후보)는 정규식 기반 추정치입니다.

## GET /api/snapshots

`snapshots`는 최신순이며 각 항목에 버전 문자열 `id`, 관측 시각 `syncedAt`(UTC), 캐릭터 수 `count`가 있습니다. 버전은 공식 패치 번호와 다릅니다. 2026-10-30부터 남아 있는 빌드를 대조해 복원했습니다. `observedAt`은 검증한 보관본의 관측 시각 목록이며 추적 값이 같으면 새 버전을 만들지 않습니다. 과거 모든 패치를 소급하지 않습니다.

- `GET /api/snapshots/:id?nikke=201001`은 해당 버전의 캐릭터 기본 정보, 전투 수치, 레벨별 스탯, 스킬 ID·계수·쿨타임, 음성별 성우 표기를 반환합니다. 원본 대사와 미디어는 저장하지 않습니다.
- `GET /api/patches?from=<이전 ID>&to=<이후 ID>&nikke=201001`은 캐릭터별 `added`, `removed`, `modified`를 반환합니다. 수정은 바뀐 필드의 `before`와 `after`만 담습니다. 기본은 최근 두 버전이고 대상 버전보다 앞선 이력이 없으면 `from: null`과 빈 목록이 옵니다.
- 각 목록은 `limit`(기본 50, 최대 500), `offset` 또는 `page`를 받습니다. `nikke`는 숫자 캐릭터 ID입니다. 스냅샷과 성우 색인은 새 데이터가 배포되기 전에는 503입니다.

## GET /api/voice-actors

`?q=石川&voiceLang=ja`는 일본어 음성의 성우를 원본에 있는 여러 언어 표기로 검색합니다. `voiceActors` 항목의 `id`를 URL 인코딩해 `GET /api/voice-actors/:id`로 조회하면 `name`과 `characters`가 나옵니다. ID는 음성 언어와 정규화한 표기를 묶은 키라서 동명이인을 구분하지 못하며 표기가 바뀌면 달라질 수 있습니다.

`GET /api/nikkes?cv=김보나&voiceLang=ko&lang=en`은 한국어 성우로 필터링한 뒤 캐릭터명을 영어로 표시합니다. `voiceLang`은 ko·ja·en 중 하나이며 `lang`은 표시 언어입니다. 기존 `details.cv`는 그대로입니다.

`GET /api/nikkes/201001/cv-history`는 첫 관측과 이후 표기가 바뀐 시점의 `voices`를 최신순으로 제공합니다. 표기 정정도 포함하므로 실제 성우 교체를 뜻하지 않을 수 있습니다.

## GET /api/recruitments

`?year=2026&kind=limited&rerun=true`처럼 모집 시작 연도, 종류(special 특수·limited 한정·selection 선택), 앞선 기록 유무를 조합합니다. `q`는 캐릭터명, `nikke`는 캐릭터 ID입니다. 기준은 [한국 공식 라운지 공지](https://game.naver.com/lounge/nikke/board/48)입니다.

- 한 행은 한 모집에서 한 캐릭터의 공시 확률입니다. `rate: 2`는 2%이며 `bannerId`가 있으면 다른 캐릭터 모집에 포함된 확률입니다. 선택 모집은 해당 캐릭터를 선택한 경우입니다.
- `start`·`end`는 한국 시간이며 점검 완료 후 시작은 날짜만 기록합니다. `source`는 원 공지, `correction`은 정정 공지입니다.
- `rerun`은 수록된 앞선 기록 기준입니다. 공식 복각 분류나 완전한 전수 목록을 보장하지 않습니다. 신규 공지는 기간과 개별 확률을 확인한 뒤 `content/recruitments.json`에 시작일 순으로 추가합니다. 캐릭터별 확률이 없는 상시·스텝업 모집은 제외합니다.

## GET /api/changes

`?limit=50&offset=0`으로 직전 데이터 배포(`from`)와 이번 배포(`to`) 사이의 추가분을 조회합니다. `changes`의 `kind`는 신규 캐릭터 `character`, 신규 씬 `scene`, 대사가 추가된 기존 씬 `updated`입니다. `addedLines`는 화자와 본문 조합의 순증 건수 합입니다. 이동은 제외하고 수정은 새 대사로 셉니다. 비교 자료가 없는 버전은 503입니다.

## GET /api/lines

`/api/lines?speaker=라피&previousSpeaker=아니스&context=2`는 아니스의 바로 다음 줄에서 라피를 찾습니다. `nextSpeaker`는 직후 줄을 검사합니다. 둘 다 지정하면 두 조건을 모두 만족해야 하며, 인접 화자는 `family`와 무관하게 정규화한 이름 전체로 비교합니다.

`context=1`~`5`는 각 결과에 같은 씬의 앞뒤 원본 행을 시간순 `before`, `after` 배열로 추가합니다. 각 행은 `line`(0부터), `speaker`, `text`를 담습니다. 기본값 0이면 두 배열을 생략합니다. 컷신 표시도 한 줄로 세며 선택지 분기를 해석하지 않습니다. 주변 행은 검색 건수와 페이지 크기에 포함되지 않습니다.

한 줄에서 여러 번 일치해도 한 번만 셉니다. `speaker=라피&q=...`처럼 화자와 함께 문장부호만 검색할 수 있습니다. `…`와 `...`는 같습니다. `exactSpeaker=1`은 정규화한 화자 이름이 같은 줄만 찾으며 `family`보다 우선합니다. `withSpeaker=아니스`를 붙이면 아니스도 말하는 씬에서 다른 화자의 대사를 찾습니다.

Spine·버스트·GIF·등장 씬 조회는 정확한 이름을 우선합니다. 부분 이름에 여러 후보가 있거나 이름이 같은 캐릭터가 둘 이상이면(`사쿠라`, `Rei`) HTTP 200과 `{count, characters}`를 반환하므로 원하는 ID로 다시 조회하세요. 단, GIF 주소는 이미지로 바로 쓰이므로 이름이 완전히 같으면 첫 캐릭터로 연결합니다.

모든 씬(메인·이벤트·돌발·호감도·애장품·`library`)의 대사를 검색합니다. `q`와 `speaker` 중 하나는 필요하고, 둘 다 공백·구분자뿐이면 400입니다. `limit`이 없으면 50건씩 돌려주고 `count`는 전체 일치 수입니다. 처음 호출할 때 대본 전체를 한 번 읽어 메모리에 올립니다.

| 파라미터 | 설명 | 예시 |
|----------|------|------|
| `q` | 대사 본문 부분 일치 (문장부호·공백 무시) | `?q=방주의 영웅` |
| `speaker` | 화자 이름 부분 일치 (한국어, `라피`는 `라피 : 레드 후드`도 잡음) | `?speaker=라피` |
| `family` | `1`이면 `speaker`를 그 캐릭터의 모든 버전 이름으로 확장 | `?speaker=라피&family=1` |
| `category` | 씬 카테고리 | `main` / `event` / `sudden` / `attractive` / `favorite` / `library` |
| `limit` / `page` / `offset` | 페이지네이션 | `?limit=20` |

```json
{
  "count": 5,
  "offset": 0,
  "lines": [
    {
      "groupId": "d_main_34_05",
      "line": 93,
      "speaker": "네온",
      "text": "스승님은 지금 방주의 희망, 방주의 영웅, 방주 최강의 지휘관으로 불리고 있잖아요?",
      "scene": { "name": "계승의 의미", "category": "main" }
    }
  ]
}
```

이벤트 씬이면 `scene.event`(`id`·`title`)가 붙습니다. `line`은 씬 `lines[]` 안의 줄 번호(0부터)입니다 — `/api/events/:id/script`와 MCP 읽기 출력에서 빠지는 `SubScenario` 마커도 자리를 차지하므로 씬 파일의 위치 그대로 가리킵니다.

## GET /api/nikkes/:id/appearances

캐릭터가 대사를 하는 모든 씬을 대사 수가 많은 순으로 반환합니다. 원본과 이격을 한 캐릭터로 묶어 셉니다. `events`는 씬을 이벤트 단위로 합친 순위입니다. `:id`는 `/api/nikkes/:id`처럼 id·resourceId·이름을 받습니다.

| 파라미터 | 설명 |
|----------|------|
| `category` | 씬 카테고리 필터 |
| `limit` / `page` / `offset` | `scenes`의 페이지네이션 (`events`는 항상 전체) |

```json
{
  "family": { "base": "아니스", "members": [{ "id": 301201, "name": { "ko": "아니스" } }] },
  "count": 752,
  "offset": 0,
  "events": [{ "id": "event_staranis1", "title": "STAR ANIS I", "scenes": 13, "lines": 522 }],
  "scenes": [
    { "groupId": "event_staranis1_05_e", "lines": 107, "name": "플라스틱 별 : B", "category": "event", "event": { "id": "event_staranis1", "title": "STAR ANIS I" } }
  ]
}
```

## GET /api/story/route

메인 챕터 사이에 이벤트·사이드 스토리·호감도 스토리를 끼워 넣은 감상 순서입니다. 순서와 필수/선택 구분은 아카라이브 니케 채널에서 쓰이는 커뮤니티 가이드([ssissun.github.io/nikke-storyline](https://ssissun.github.io/nikke-storyline/))를 따르고, 다른 가이드와 배치가 갈리는 곳은 `note`에 적었습니다. 큐레이션 데이터는 [`src/story-route.ts`](src/story-route.ts)에 있습니다.

- 챕터 번호는 게임 기준(0부터)입니다. 씬은 게임의 씬 목록으로 챕터에 연결합니다. `d_main_NN`은 대체로 NN챕터이지만, 0·1챕터는 모두 `d_main_01_*`이고 24·26·28챕터의 후일담 일부는 다음 챕터에 속합니다. 메인 씬의 `chapter`·`chapterStep`이 그 결과입니다.
- 항목 하나가 여러 이벤트 id를 묶을 수 있습니다 (예: `OVER ZONE` → 프롤로그 `event_overzone`, `event_overzone1`, `event_overzone2`).
- `inData: false`인 항목은 이 API에 대본이 없습니다 (사이드 스토리, 아카이브에 없는 최신 이벤트).
- `unplaced`는 가이드가 배치하지 않은 이벤트(주로 시즌 이벤트)입니다.
- 게임 데이터에 없던 이벤트·사이드 스토리는 `library`에 같은 제목이 있으면 `ids`에 그 이벤트(`lib_*`)가 들어가고 `inData: true`입니다. 게임 데이터에 일부만 있는 이벤트(`LAST KINGDOM`)는 양쪽 id가 함께 들어갑니다.
- 애장품 스토리(`kind: "favorite"`, `firstScene`이 대본)는 가이드에 없어 모든 챕터 뒤에 선택 항목으로 붙습니다. 줄거리상 위치를 뜻하지 않습니다.

```json
{
  "sources": { "S": { "title": "NIKKE 스토리 감상 순서 가이드", "url": "https://ssissun.github.io/nikke-storyline/" } },
  "coverageChapter": 50,
  "count": 87,
  "entries": [
    { "step": 0, "kind": "main", "key": "chapter:0", "chapter": 0, "title": "메인 0챕터", "required": true, "scenes": 12, "firstScene": "d_main_01_01_e", "inData": true },
    { "step": 21, "kind": "event", "key": "event_overzone", "ids": ["event_overzone", "event_overzone1", "event_overzone2"], "title": "OVER ZONE", "required": true, "episodes": 28, "inData": true, "note": "0.5주년. ..." }
  ],
  "unplaced": [{ "id": "event_BunnyX777", "title": "BUNNY X 777", "episodes": 15 }]
}
```

## GET /api/story/next

감상 순서에서 다음에 볼 스토리를 돌려줍니다. `chapter`나 `after` 중 하나가 필요합니다.

| 파라미터 | 설명 | 예시 |
|----------|------|------|
| `chapter` | 마지막으로 끝낸 메인 챕터 (게임 기준, `-1`은 처음부터) | `?chapter=24` |
| `after` | 방금 끝낸 항목 — 제목·이벤트 id·챕터 번호 | `?after=LAST KINGDOM` |
| `done` | 이미 본 것 (콤마 구분, 제목·이벤트 id·챕터 번호 — `NEW YEAR, NEW SWORD`처럼 콤마가 든 제목도 그대로) | `?done=RED ASH,event_overzone1` |
| `required` | `1`이면 선택 스토리 제외 | `?required=1` |
| `limit` | 개수 (기본 5, 최대 20). 양의 정수가 아니면 `400 invalid limit` | `?limit=10` |

`next`는 순서대로 다음 항목들이고, `missed`는 `done`을 줬을 때만 채워지는 "현재 위치보다 앞에 있는데 안 본 필수 스토리"입니다.

## GET /api/stages

캠페인 스테이지 목록을 반환합니다 (약 4,600개 — 메인 Normal/Hard + Story 스테이지).

### 쿼리 파라미터

| 파라미터 | 설명 | 예시 |
|----------|------|------|
| `q` | 스테이지 이름 부분 일치 | `?q=0-1` |
| `chapter` | 챕터 번호 필터 — 게임 표기 기준 (프롤로그 `0-x` = 0, `44-x` = 44) | `?chapter=12` |
| `mode` | 난이도 필터 | `Normal` / `Hard` / `Story` |
| `limit` | 반환 개수 제한 (최대 500) | `?limit=100` |
| `page` | 페이지 번호 (1부터) | `?page=3` |
| `offset` | 시작 위치 (페이지네이션) | `?offset=100` |
| `fields` | 응답 필드 선택 (각 항목에 적용) | `?fields=id,name,battlePower` |

```
GET /api/stages?chapter=1&mode=Normal
GET /api/stages?mode=Hard&limit=50
```

```json
{
  "count": 82,
  "offset": 0,
  "stages": [
    {
      "id": 6000001,
      "chapter": 0,
      "mode": "Normal",
      "battlePower": 110,
      "name": "0-1 STAGE",
      "scenarios": { "enter": "d_main_01_01_s", "exit": "d_main_01_01_e" }
    }
  ]
}
```

| 필드 | 설명 |
|------|------|
| `id` | 스테이지 ID |
| `chapter` | 챕터 번호 — 게임 표기 기준 (프롤로그 = 0). 업스트림 `chapter_id`(1-base)보다 1 작음 |
| `mode` | `Normal` / `Hard` / `Story` |
| `battlePower` | 권장 전투력 |
| `name` | 스테이지 표시 이름 (`"0-1 STAGE"` 등) |
| `scenarios.enter` / `scenarios.exit` | 입장·클리어 시나리오 그룹 ID — `/api/scenes/:groupId`로 대본 조회 가능. 없으면 `null` |

**에러**

| 상황 | 상태 |
|------|------|
| `chapter`가 숫자가 아님 | 400 `{"error": "invalid chapter"}` |

## GET /api/stages/:id

스테이지 단건 조회입니다. `id` 자리에는 숫자 id 또는 `"44-36"` 같은 스테이지 번호(이름 앞부분 일치, 하이픈과 숫자 경계를 구분하므로 `1-1`은 `1-10`·`11-1`에 걸리지 않음 — 같은 번호가 Normal/Hard로 겹치면 **Normal 우선**, `"44-36h"`처럼 쓰면 Hard도 지정 가능)를 씁니다. 응답 형태는 목록의 `stages[]` 항목과 동일합니다.

```
GET /api/stages/6000001
GET /api/stages/44-36
GET /api/stages/6000001?fields=id,name,battlePower
```

**에러**

| 상황 | 상태 |
|------|------|
| 해당 스테이지·이름 없음 | 404 `{"error": "not found"}` |

## GET /api/stages/:id/lineups

해당 스테이지의 **클리어 라인업 랭킹**입니다 — BlablaLink에서 공개(opt-in)된 플레이어들의 클리어 스쿼드를 **총 전투력이 낮은 순**으로 반환합니다. 크로스서버 리더보드라 여러 서버의 항목이 섞여 나옵니다.

`/api/user/*`처럼 **라이브 업스트림 데이터**입니다 — 공유 조회 계정 세션으로 BlablaLink에 실시간 요청하며, 응답은 `no-store`이고 엣지에서는 300초간만 캐시됩니다. `id` 자리에는 `"44-36"` 같은 스테이지 번호도 쓸 수 있습니다.

개인 식별 필드(`intl_open_id`, 프로필 아이콘)는 제외하고 **공개 닉네임만** 반환합니다. 캐릭터 이름은 한국어 단일 문자열입니다.

### 쿼리 파라미터

| 파라미터 | 설명 | 예시 |
|----------|------|------|
| `area` | 조회에 쓸 서버 영역 id — 미지정 시 **조회 계정의 서버** (83 KR · 81 JP · 84 Global · 82 NA · 85 SEA). 어떤 값이든 크로스서버 리스트가 내려옴 | `?area=83` |
| `sort` | 총 전투력 정렬 — `low`(기본, 낮은 순) / `high`(높은 순). `rank`는 업스트림 순위 그대로 유지 | `?sort=high` |
| `nikke` | 해당 캐릭터가 포함된 라인업만 — 이름(전 언어 부분 일치) 또는 id·resourceId | `?nikke=신데렐라`, `?nikke=451501` |
| `fields` | `lineups[]` 각 항목에 적용할 필드 선택 | `?fields=rank,totalCombat,squad` |

```
GET /api/stages/6044044/lineups
GET /api/stages/44-36/lineups
GET /api/stages/6044044/lineups?area=81
GET /api/stages/6044044/lineups?nikke=신데렐라&sort=high
```

```json
{
  "stage": { "stageId": 6044044, "chapter": 44, "mode": "Normal", "stage": "44-36 BOSS" },
  "areaId": 83,
  "count": 10,
  "lineups": [
    {
      "rank": 1,
      "nickname": "LZGOVL",
      "areaId": 83,
      "clearedAt": 1785883576,
      "totalCombat": 443418,
      "squad": [
        {
          "slot": 1,
          "character": { "id": 433001, "resourceId": 330, "name": "크라운", "image": "..." },
          "skin": 4,
          "level": 295,
          "combat": 78350
        }
      ],
      "uuid": "4c35562d88c24d80bb5ba507fedd7064"
    }
  ]
}
```

| 필드 | 설명 |
|------|------|
| `stage` | 스테이지 참조 — `stageId`·`chapter`·`mode`·`stage`(표시 이름). 테이블에 없는 id도 `stageId`만 담아 반환 |
| `areaId` | 실제 요청에 쓰인 서버 id (`?area=` 또는 조회 계정의 서버) |
| `lineups[].rank` | 순위 — 총 전투력이 낮을수록 상위 |
| `lineups[].nickname` | 랭커의 공개 닉네임 (사이트에 공개 표시되는 opt-in 데이터) |
| `lineups[].clearedAt` | 클리어 시각 (unix 초) |
| `lineups[].squad[].character` | 캐릭터 참조 — `id`·`resourceId`·`name`(한국어)·`image` (미해결 시 `{id}`만) |
| `lineups[].squad[].skin` | 스킨 슬롯 — 업스트림 `tid` 끝 2자리 변형 (0 = 기본, n = n번째 코스튬 슬롯) |

**에러**

| 상황 | 상태 |
|------|------|
| `sort`가 `low`/`high`가 아님 | 400 `{"error": "invalid sort — low\|high"}` |
| `area`가 숫자가 아님 | 400 `{"error": "unsupported area"}` |
| 스테이지·이름 없음 또는 업스트림이 못 찾음 | 404 `{"error": "not found"}` / `{"error": "unknown stage"}` |
| 업스트림 오류·레이트리밋 | 502 `{"error": ..., "code": <upstream code>}` |
| 조회 계정 미설정 | 503 `{"error": "blabla credentials not configured"}` |

## GET /api/codes

**CDK 리딤 코드 목록**입니다 — BlablaLink의 공개 피드(`/api/game/direct`)라 **인증·공유 계정 없이** 조회됩니다. 라이브 업스트림 데이터라 `no-store`이고 엣지에서는 300초간만 캐시됩니다.

```
GET /api/codes
```

```json
{
  "count": 1,
  "codes": [
    {
      "code": "nikke4ever",
      "regions": ["GLOBAL", "HMT"],
      "status": 0,
      "validStart": 1792844514,
      "validEnd": 1795532399,
      "displayUntil": 1795532399,
      "active": true
    }
  ]
}
```

| 필드 | 설명 |
|------|------|
| `code` | 리딤 코드 문자열 |
| `regions` | 대상 서버 그룹 — `intl_game_id` 그대로 분리 (`GLOBAL`, `HMT` 등) |
| `status` | 업스트림 상태 코드 (0 = 게시됨) |
| `validStart` / `validEnd` | 사용 가능 기간 (unix 초) |
| `displayUntil` | 사이트 노출 종료 시각 (unix 초) |
| `active` | 지금 유효기간 안인지 (`validStart ≤ now ≤ validEnd`) |

`?fields=`로 `codes[]` 항목의 필드를 선택할 수 있습니다.

**에러**

| 상황 | 상태 |
|------|------|
| 업스트림 오류 | 502 `{"error": ..., "code": <upstream code>}` |

## GET /api/costumes

코스튬 목록을 반환합니다 (costume_map 기준 — 191종). 각 항목에 소유 니케 정보와 이미지가 붙습니다.

### 쿼리 파라미터

| 파라미터 | 설명 | 예시 |
|----------|------|------|
| `q` | 코스튬 이름 부분 일치 (전 언어) | `?q=ocean` |
| `grade` | 등급 필터 | `Special` / `Event` / `Unique` |
| `nikke` | 소유 니케 필터 — 이름 부분 일치 또는 id/resourceId | `?nikke=라피`, `?nikke=80` |
| `limit` | 반환 개수 제한 (최대 500) | `?limit=50` |
| `page` | 페이지 번호 (1부터, `offset` 대신 사용 — page와 offset 동시 지정 시 page 우선) | `?page=2` |
| `offset` | 시작 위치 (페이지네이션) | `?offset=50` |
| `fields` | 응답 필드 선택 (각 항목에 적용) | `?fields=id,name.ko,grade` |
| `lang` | 다국어 필드 평탄화 | `?lang=ko` |

```
GET /api/costumes?nikke=센티
GET /api/costumes?grade=Special&limit=20
```

```json
{
  "count": 191,
  "offset": 0,
  "costumes": [
    {
      "id": 10012,
      "name": { "ko": "오션 리페어", "en": "Ocean Repair", "ja": "...", "zh-TW": "..." },
      "description": { "ko": "센티의 코스튬\n미션 패스에서 획득", "...": "..." },
      "grade": "Special",
      "costumeIndex": 2,
      "images": { "icon": "https://...", "medium": "https://...", "full": "https://..." },
      "character": { "id": 108001, "resourceId": 80, "name": { "ko": "센티", "...": "..." }, "rarity": "SSR" },
      "storyScenes": ["event_firstaffection_01", "..."]
    }
  ]
}
```

| 필드 | 설명 |
|------|------|
| `id` | 코스튬 tid — `/api/user/...`의 `costume.id`·`costume_tid`와 같은 값 |
| `costumeIndex` | 아바타/스킨 인덱스 — `/api/avatars`의 `costumeIndex`와 대응 |
| `images` | 코스튬 아이콘/중간/전신 이미지 (캐릭터 데이터에 없으면 `null`) |
| `character` | 소유 니케 요약 — `id`/`resourceId`/`name`/`rarity`. 매칭되는 캐릭터가 없으면 `null` |
| `storyScenes` | 코스튬 사이드 스토리의 씬 `groupId` 배열 — `/api/scenes/:groupId`로 대사 조회. 코스튬 스토리가 없으면 `[]`. 현재 `퍼스트 어펙션`(30018)·`넌센스 레드`(50012)만 매핑됨 — 이벤트 씬 목록에 코스튬 연결 정보가 없어 수동 매핑 |

## GET /api/costumes/:id

코스튬 tid 또는 **이름**으로 조회합니다 (`/api/nikkes/:id`와 동일한 규칙). 응답 형태는 목록의 `costumes[]` 항목과 동일합니다.

- 숫자: 코스튬 tid 조회
- 그 외: 코스튬 이름 부분 일치 (전 언어, 대소문자·공백 무시) — 1건만 매칭되면 상세, 복수 매칭이면 `{count, costumes[]}` 목록

단일 코스튬 응답에는 `voices` 필드가 붙습니다 — 그 코스튬을 입었을 때 나오는 **전용 대사+음성** (`details.voices`에서 `costumeIndex`가 이 코스튬의 `skinIndex`인 항목만). 각 항목은 `label`/`text` 4개 언어 + `voice` ko/en/ja mp3 URL. 코스튬 전용 대사가 없으면 `voices: []`입니다. 기본 외형 대사(`costumeIndex: 0`)는 `/api/nikkes/:id`의 `details.voices`에서 조회하세요.

```
GET /api/costumes/10012
GET /api/costumes/오션리페어
GET /api/costumes/10012?lang=ko
```

**에러**

| 상황 | 상태 |
|------|------|
| 해당 id·이름의 코스튬 없음 | 404 `{"error": "not found"}` |

## GET /api/equips

장비(기어) 아이템 목록을 반환합니다 — 124종.

### 쿼리 파라미터

| 파라미터 | 설명 | 예시 |
|----------|------|------|
| `q` | 장비 이름 부분 일치 (전 언어) | `?q=바이저` |
| `class` | 장착 클래스 | `All` / `Attacker` / `Defender` / `Supporter` |
| `rare` | 등급 | `T1` ~ `T10` |
| `slot` | 부위 | `head` / `body` / `arm` / `leg` (몸통은 `body`) |
| `limit` | 반환 개수 제한 (최대 500) | `?limit=50` |
| `offset` | 시작 위치 | `?offset=50` |
| `page` | 페이지 번호 (1부터) | `?page=2` |
| `fields` | 응답 필드 선택 | `?fields=id,name.ko,icon` |
| `lang` | 다국어 필드 평탄화 | `?lang=ko` |

```json
{
  "count": 124,
  "offset": 0,
  "equips": [
    {
      "id": 3111001, "name": { "ko": "ν 매터 바이저", "...": "..." },
      "class": "Attacker", "rare": "T10", "slot": "head", "icon": "https://...",
      "stats": { "Atk": 6014, "Hp": 49181 },
      "optionSlots": [ { "slot": 1, "success": 1 }, { "slot": 2, "success": 0.5 }, { "slot": 3, "success": 0.3 } ],
      "costs": { "open": 10, "change": 200, "lock": 100 },
      "description": { "ko": "...", "en": "...", "ja": "..." }
    }
  ]
}
```

| 필드 | 설명 |
|------|------|
| `stats` | 장비 기본 스탯 (`Atk`/`Hp`/`Defence`, 없으면 `null`) |
| `optionSlots` | 옵션 슬롯별 부여 확률 — `success`는 0~1 (1=100%). 커스텀 모듈로 1슬롯은 100%, 2슬롯 50%, 3슬롯 30% |
| `costs` | 재련 비용 — `open`(슬롯 개방), `change`(옵션 변경), `lock`(옵션 잠금) 커스텀 모듈 수 |
| `description` | 장비 플레이버 텍스트 (ko/en/ja) |

`stats`·`optionSlots`·`costs`·`description`은 `ItemEquipTable`에서 조인되며, 테이블에 없는 항목은 `null`입니다. **옵션 효과 수치**(공격력 +X% 등)는 정적 데이터에 없어 포함되지 않습니다 — 라이브 유저 장비 조회 응답의 `options[].value`에서만 확인 가능합니다.

`id`는 `/api/user/...` 보유 니케의 `equipment.*.tid`와 같은 값입니다.

## GET /api/equips/options

장비 옵션(재련 옵션) 목록 — 150종, 12개 그룹.

| 파라미터 | 설명 | 예시 |
|----------|------|------|
| `q` | 옵션 이름 부분 일치 | `?q=우월코드` |
| `groupId` | 옵션 그룹 ID | `?groupId=100100` |
| `rank` | 옵션 등급 (1~15) | `?rank=3` |
| `page` / `limit` / `offset` / `fields` / `lang` | 목록 공통 | |

**에러**: `groupId`·`rank`가 숫자가 아니면 400.

## GET /api/equips/options/:id

옵션 ID로 단건 조회합니다.

```
GET /api/equips/options/7000501?lang=ko
```

## GET /api/equips/:id

장비 tid로 단건 조회합니다. 응답은 목록 `equips[]` 항목과 동일합니다.

**에러**: `id`가 숫자가 아니면 400, 없으면 404.

## GET /api/avatars

프로필 아바타 아이콘 목록을 반환합니다 (character_avatar_map 기준 — 403종). 유저 프로필의 `profile.icon.iconId`를 여기서 해석할 수 있습니다.

### 쿼리 파라미터

| 파라미터 | 설명 | 예시 |
|----------|------|------|
| `q` | 소유 캐릭터 이름 부분 일치 (전 언어) | `?q=라피` |
| `resourceId` | 캐릭터 resourceId 필터 | `?resourceId=102` |
| `orphans` | `true`면 캐릭터 미매칭 아이콘만 (NPC/미출시) | `?orphans=true` |
| `page` / `limit` / `offset` / `fields` / `lang` | 목록 공통 | |

```json
{
  "count": 403,
  "offset": 0,
  "avatars": [
    {
      "iconId": 50100,
      "resourceId": 102,
      "costumeIndex": 0,
      "image": "https://...",
      "character": { "id": 110201, "resourceId": 102, "name": { "ko": "...", "...": "..." }, "rarity": "SSR" }
    }
  ]
}
```

| 필드 | 설명 |
|------|------|
| `iconId` | 아바타 아이콘 ID — 유저 프로필 `icon_id`와 같은 값 |
| `resourceId` | 캐릭터 리소스 ID |
| `costumeIndex` | 코스튬 인덱스 — `0`이면 기본 스킨, `/api/costumes`의 `costumeIndex`와 대응 |
| `image` | 해석된 아이콘 URL (`costumeIndex`와 `skinIndex`가 같은 코스튬의 아이콘, 그런 코스튬이 없으면 기본 아이콘, 캐릭터 없으면 `null`) |
| `character` | 소유 캐릭터 요약 — NPC/미출시 아이콘은 `null` |

## GET /api/avatars/:iconId

아이콘 ID로 단건 조회합니다. 응답은 목록 `avatars[]` 항목과 동일합니다.

```
GET /api/avatars/50100
```

**에러**: `iconId`가 숫자가 아니면 400, 없으면 404.

## GET /api/favorites

소장품과 애장품 목록을 반환합니다 — 33종 (R/SR/SSR).

### 쿼리 파라미터

| 파라미터 | 설명 | 예시 |
|----------|------|------|
| `q` | 이름 부분 일치 (전 언어) | `?q=기차` |
| `rare` | 레어 필터 | `R` / `SR` / `SSR` |
| `nikke` | 애장품 주인. 이름 부분 일치(전 언어), 캐릭터 id, nameCode | `?nikke=라피` |
| `limit` | 반환 개수 제한 (최대 500) | `?limit=20` |
| `page` | 페이지 번호 (1부터) | `?page=2` |
| `offset` | 시작 위치 | `?offset=20` |
| `fields` | 응답 필드 선택 (각 항목에 적용) | `?fields=id,name.ko` |

```json
{
  "count": 33,
  "favorites": [
    {
      "id": 200101,
      "rare": "SSR",
      "type": "Favorite",
      "nameCode": 5020,
      "character": { "id": 502001, "name": { "ko": "...", ... } },
      "name": { "ko": "장난감 기차 세트", ... },
      "weaponType": "MG"
    }
  ]
}
```

`type`이 `Favorite`이면 니케 한 명의 애장품(SSR)이고 `nameCode`, `character`가 붙습니다. `Collection`은 주인이 없는 지휘관 인형(R, SR)입니다.

## GET /api/favorites/:id

소장품 상세를 반환합니다.

```json
{
  "id": 200101,
  "nameCode": 5020,
  "character": { "id": 207201, "resourceId": 72,
    "name": { "ko": "디젤", ... }, "rarity": "SSR", "image": "https://..." },
  "rare": "SSR",
  "weaponType": "MG",
  "maxLevel": 3,
  "name": { "ko": "장난감 기차 세트", "en": "Toy Train Set", ... },
  "description": { "ko": "추억에 갇혀있던 장난감 기차는...", ... },
  "images": { "icon": "...", "prop": "..." },
  "stats": [
    { "level": 1, "atk": 9688, "def": 2058, "hp": 301800, "power": 1288,
      "grade": 1, "collectionSkillLevel": 4, "itemSkillLevel": 4 }
  ],
  "skills": [ ... ]
}
```

| 필드 | 설명 |
|------|------|
| `level` / `maxLevel` | 게임 표기 기준 — 애장품(`type: Favorite`)은 **1~3단계**, 소장품(지휘관 인형, `type: Collection`)은 **0~15**. 유저 조회의 `favoriteItem.level`과 같은 기준입니다 |
| `stats[]` | 레벨별 스탯 — `level`, `atk`, `def`, `hp`, `power`, `grade`, `collectionSkillLevel`(컬렉션 스킬 레벨), `itemSkillLevel`(소장품 스킬 레벨) |
| `skills[].kind` | `collection` = 수집 효과 스킬, `item` = 소장품 전용 스킬 (`slot`/`unlocksAt` = 강화 단계 — SSR 전용품 1·2·3단계에서 각각 해금) |
| `skills[].descriptions` | 최대 레벨 기준 렌더링된 설명 (언어별) |
| `skills[].descriptionTemplate` / `skills[].values` | 원본 템플릿 + 수치 (`[자리표시자 순서][레벨]`, 쓰지 않는 자리는 `null`) |
| `skills[].infoLabel` | 연계 스킬 종류 표기 (예: "버스트 스킬", "스킬2") |

## GET /api/cubes

하모니 큐브 목록을 반환합니다 — 18종 (전부 SSR).

| 파라미터 | 설명 | 예시 |
|----------|------|------|
| `q` | 이름 부분 일치 (전 언어) | `?q=어설트` |
| `limit` | 반환 개수 제한 (최대 500) | `?limit=10` |
| `page` | 페이지 번호 (1부터) | `?page=2` |
| `offset` | 시작 위치 | `?offset=10` |
| `fields` | 응답 필드 선택 (각 항목에 적용) | `?fields=id,name.ko` |

```json
{
  "count": 17,
  "cubes": [
    { "id": 1000301, "rare": "SSR", "name": { "ko": "렐릭 어설트 큐브", "en": "Assault Cube", ... } }
  ]
}
```

## GET /api/cubes/:id

큐브 상세를 반환합니다. `?fields=` 지원 (예: `?fields=id,name,stats`).

```json
{
  "id": 1000303,
  "name": { "ko": "렐릭 베어 큐브", ... },
  "description": { "ko": "...", ... },
  "location": { "ko": "로스트 섹터 4에서 획득 가능", ... },
  "rare": "SSR",
  "class": "All",
  "stats": [
    { "level": 1, "atk": 390, "def": 78, "hp": 11800, "power": 184,
      "skillLevels": [1, 0, 0] }
  ],
  "skills": [
    {
      "id": 40091,
      "maxLevel": 3,
      "icon": "https://...",
      "name": { "ko": "퀵 리로드 HC", ... },
      "descriptionTemplate": { "ko": "...{description_value_01}% ...", ... },
      "descriptions": { "ko": "■ 전투 시작 시\n[재장전 속도 29.69% ▲]", ... },
      "values": [ ... ]
    }
  ]
}
```

| 필드 | 설명 |
|------|------|
| `stats[]` | 큐브 레벨별 스탯 — `atk`, `def`, `hp`, `power`, `skillLevels` (스킬 그룹별 레벨) |
| `skills[]` | 큐브 스킬 — `maxLevel`은 큐브 최대 레벨에서 도달하는 스킬 레벨, `descriptions`는 그 레벨 기준 렌더링, `values`는 수치 (`[자리표시자 순서][레벨]`, 쓰지 않는 자리는 `null`, 원본은 `maxLevel`보다 많은 10레벨까지 수록) |

## GET /api/user

BlablaLink 공유 프로필 링크로 유저 프로필을 조회합니다. 서버에 설정된 조회용 계정이 대신 호출하므로, API 사용자는 자격증명 없이 공유 링크만 붙이면 됩니다.

### 쿼리 파라미터

| 파라미터 | 설명 |
|----------|------|
| `blablaid` | BlablaLink 공유 ID (base64 openid), 또는 공유 URL 전체 (`https://www.blablalink.com/user?openid=...` 통째로 넣어도 됨) |
| `url` | `blablaid`와 동일 — 전체 URL. 구형 `openid`도 동작 |
| `area` | 선택. 대상의 서버 영역 id — 83 KR · 81 JP · 84 Global · 82 NA · 85 SEA. 미지정 시 후보 서버를 순회해 자동 감지하고 openid별로 기억합니다. 같은 openid가 여러 서버에 실제 계정으로 존재하면 409와 함께 후보 `areas`를 돌려주니 `?area=`로 지정하세요 |

```
GET /api/user?blablaid=<base64 openid>
GET /api/user?url=<공유 URL 전체>
GET /api/user/<blablaid>                          # 경로로도 가능
```

보유 니케 목록·개별 상세는 [GET /api/user/:blablaid/nikke](#get-apiuserblablaidnikke)를 사용하세요.

숨김 전진기지는 프로필의 `outpost`에 `{"isHidden": true}`만 반환합니다. 전진기지 정보가 비공개이거나 조회할 수 없으면 프로필과 로스터의 `outpost`는 `null`입니다. 기본 프로필 조회의 필수 업스트림 실패는 502 `{"error":"upstream lookup failed"}`로 응답하고 업스트림 숫자 코드가 있으면 `code`도 포함합니다. openid가 여러 서버에서 실제 계정(보유 니케가 있는 계정)으로 확인되면 어느 쪽인지 알 수 없어 409 `{"error":"openid exists on multiple servers — pass ?area=","areas":[...]}`를 반환합니다 — `?area=`로 대상을 지정하세요. 조회 계정이 설정되지 않으면 503 `{"error":"blabla credentials not configured"}`를 반환합니다.

### 응답

```json
{
  "intlOpenId": "6955112070733725602",
  "areaId": 83,
  "profile": {
    "nickname": "둔R",
    "level": 333,
    "icon": { "iconId": 11201, "costumeIndex": 1, "id": 328201, "name": { "ko": "사쿠라", ... }, "image": "https://.../si_cxxx.webp" },
    "teamCombat": 355847,
    "nikkeCount": 111,
    "costumeCount": 6,
    "campaign": {
      "normal": { "stageId": 6040043, "chapter": 40, "mode": "Normal", "stage": "40-35 STAGE" },
      "hard":   { "stageId": 7019014, "chapter": 19, "mode": "Hard", "stage": "19-14 STAGE" },
      "easy":   { "stageId": 8048043, "...": "..." }
    },
    "towers": { "tribe": 289, "tetra": 168, "elysion": 168, "missilis": 146, "pilgrim": 111 },
    "corporations": { "ELYSION": 35, "MISSILIS": 24, "TETRA": 35, "PILGRIM": 13, "ABNORMAL": 4 },
    "currencies": [ { "type": 98, "value": "23" }, ... ],
    "overclock": {
      "currentSubSeasonHighScore": 25,
      "latestSeasonHighScore": 25,
      "history": [ { "season": 10, "optionLevel": 15, "options": [901, ...] } ]
    },
    "profileTeam": [ { "slot": 1, "character": { "nameCode": 5065, "name": {...}, "image": "..." } } ],
    "createdAt": 1777221536,
    "lastActionAt": 1790633032
  },
  "outpost": {
    "infraCoreLevel": 19,
    "outpostBattleLevel": 384,
    "synchroLevel": 248,
    "synchroSlotsUsed": 54,
    "tacticAcademy": { "class": 13000, "lesson": 13003 },
    "recycleRoom": [ { "tid": 1001, "type": "Personal", "subType": "Personal", "level": 91, "exp": 0 }, ... ],
    "memorials": [ { "category": "HandWriting", "count": 88 }, ... ]
  }
}
```

| 필드 | 설명 |
|------|------|
| `profile.icon` | 대표 아이콘 — `iconId`가 캐릭터/코스튬으로 해석되면 이름·이미지 포함, 아니면 `iconId`만 |
| `profile.campaign.*` | 캠페인 진행도 — `stageId`를 stage_list로 해석해 `chapter`/`mode`/`stage`("40-35 STAGE" 등) 제공 |

**참고**

- 대상이 BlablaLink에서 프로필 공유 링크를 만들 수 있는 상태여야 조회됩니다.
- 대상의 공개 설정에 따라 일부 섹션이 비어 있거나 거부될 수 있습니다.

**에러**

| 상황 | 상태 |
|------|------|
| `blablaid` 형식 오류 | 400 `{"error": "invalid blablaid"}` |
| `area`가 숫자가 아님 | 400 `{"error": "unsupported area"}` |
| 서버 조회 계정 미설정 | 503 `{"error": "blabla credentials not configured"}` |
| 업스트림 실패 (토큰 만료, 권한 없음 등) | 502 `{"error": "...", "code": ...}` |

## GET /api/user/:blablaid/nikke

공유 프로필의 보유 니케 **목록**을 조회합니다 — `/api/user`보다 가볍고 상세 호출도 하지 않습니다.

| 파라미터 | 설명 |
|----------|------|
| `:blablaid` (path) | BlablaLink 공유 ID(base64 openid) 또는 URL 전체 |
| `id` | 선택. 숫자 정확 매칭 — 캐릭터 id·resourceId·nameCode |
| `name` | 선택. 이름 부분 일치 (전 언어, 대소문자·공백 무시 — `102`는 N102도 매칭) |
| `q` | 선택(deprecated). `name`과 동일 — 하위 호환 별칭 |
| `element` `class` `burst` `corporation` `weapon` `rarity` | 선택. [GET /api/nikkes](#get-apinikkes)와 동일한 필터 — AND 결합. 상세가 필요하면 [GET /api/user/:blablaid/nikke/:nameOrId](#get-apiuserblablaidnikkenameorid) 사용 |
| `area` | 선택. 대상의 서버 영역 id — 미지정 시 자동 감지 ([GET /api/user](#get-apiuser)와 동일) |
| `fields` | 선택. 응답 필드 선택 (`nikkes[]` 각 항목에 적용) |

```
GET /api/user/<blablaid>/nikke              # 보유 전체 목록
GET /api/user/<blablaid>/nikke?name=아니스   # 아니스 계열만 필터 (목록 형태 유지)
GET /api/user/<blablaid>/nikke?id=201601    # id/nameCode로 필터
GET /api/user/<blablaid>/nikke?name=102     # N102처럼 숫자 이름도 매칭
GET /api/user/<blablaid>/nikke?element=Iron&burst=III  # 도감과 동일한 속성 필터
```

구형 쿼리 형태 `GET /api/user/nikke?blablaid=...`·`?openid=`도 동일하게 동작합니다.

응답 항목 (전투력 내림차순):

```json
{
  "count": 3,
  "nikkes": [
    {
      "character": { "nameCode": 5169, "id": 3017, "name": { "ko": "아니스 : 스타", ... }, "image": "..." },
      "level": 248,
      "combat": 71153,
      "grade": 0,
      "core": 0
    }
  ]
}
```

## GET /api/user/:blablaid/nikke-builds

보유 니케 **여러 명**의 상세를 한 번에 조회합니다. 항목 형태는 [단일 상세](#get-apiuserblablaidnikkenameorid)와 같습니다. 1명씩 조회하면 니케마다 업스트림 호출이 2번씩 들어가 조회 제한에 걸리기 쉬운데, 이 경로는 페이지마다 호출이 2번으로 고정됩니다.

| 파라미터 | 설명 |
|----------|------|
| `names` | 쉼표로 구분한 이름이나 id, 최대 50개. 이름이 정확히 같은 니케를 우선합니다(`exact=1`과 같음) |
| `all` | `all=1`이면 `names` 대신 보유 전원을 전투력순으로 조회합니다. `names`와 함께 쓸 수 없습니다 |
| `offset` `limit` `page` | 찾은 니케 기준 페이지네이션 |
| `area` | 선택. 대상의 서버 영역 id — 미지정 시 자동 감지 ([GET /api/user](#get-apiuser)와 동일) |
| `fields` `lang` | 각 항목에 적용 |

```
GET /api/user/<blablaid>/nikke-builds?names=라피,앵커,3017
GET /api/user/<blablaid>/nikke-builds?all=1&fields=character.name,favoriteItem
```

```json
{
  "count": 2,
  "offset": 0,
  "nikkes": [ { "character": { "id": 1, "name": { "ko": "라피" } }, "level": 200, "alsoMatched": [ { "id": 201601, "name": { "ko": "라피 : 레드 후드" } } ] } ],
  "notFound": ["없는이름"],
  "ambiguous": [ { "query": "라", "candidates": [ { "id": 1, "name": { "ko": "라피" } } ] } ]
}
```

`count`는 찾은 니케 수입니다. `notFound`와 `ambiguous`는 해당 이름이 있을 때만 붙습니다.

## GET /api/user/:blablaid/nikke/:nameOrId

보유 니케 **한 명**의 상세를 조회합니다 — 장비·옵션·큐브·소장품·스킬 레벨까지 포함. 매칭 방식은 [GET /api/nikkes/:id](#get-apinikkesid)와 동일합니다.

| `:nameOrId` | 매칭 방식 |
|--------|----------|
| 니케 이름 | 부분 일치(전 언어, 대소문자·공백·`:` 무시) — `아니스`로 조회하면 보유한 아니스 계열 전부 매칭 |
| 숫자 | 캐릭터 id · resourceId · nameCode 중 일치 **또는** 이름에 그 숫자가 포함 — `102`는 N102도 매칭 |

매칭이 정확히 1명이면 상세 객체를, 복수면 목록(`{count, nikkes[]}`)을 반환합니다. `?fields=`로 상세 객체(또는 목록 항목)를 선택적으로 잘라낼 수 있습니다.

`?exact=1`을 붙이면 복수 매칭 중 이름이 정확히 같은 니케(전 언어, 대소문자·공백·`:` 무시)가 1명일 때 그 니케의 상세를 반환하고, 나머지는 `alsoMatched: [{ id, name }]`에 담습니다. 예를 들어 `드레이크`는 `드레이크 : 그레이트 빌런`이 함께 있어도 `드레이크` 상세가 옵니다. 정확히 같은 이름이 없으면 기본 동작과 같습니다.

`?area=`로 대상의 서버 영역 id를 직접 지정할 수 있습니다 — 미지정 시 자동 감지되며 다른 `/api/user` 경로와 동일합니다.

```
GET /api/user/<blablaid>/nikke/아니스%20%3A%20스타   # 이름 (URL 인코딩)
GET /api/user/<blablaid>/nikke/3017                # 캐릭터 id
```

구형 쿼리 형태 `GET /api/user/nikke/:nameOrId?blablaid=...`·`?openid=`도 동일하게 동작합니다.

`favoriteItem`은 슬롯에 낀 아이템으로, `type`이 `Favorite`이면 애장품, `Collection`이면 지휘관 인형입니다. `level`은 게임 표기 그대로입니다 — 애장품 1~3단계, 인형 0~15 (업스트림 원본은 둘 다 0부터라 애장품만 +1). `ownFavoriteItem`은 그 니케의 애장품이고, 게임에 아직 없으면 `null`입니다. 인형을 낀 니케가 애장품을 안 낀 것인지, 애장품이 없는 것인지는 이 값으로 구분합니다.

응답 항목 형태:

```json
{
  "character": { "nameCode": 1021, "id": 220401, "name": { "ko": "...", ... }, "image": "..." },
  "level": 1,
  "combat": 65721,
  "arenaCombat": 67169,
  "grade": 2,
  "core": 0,
  "costume": null,
  "skills": { "skill1": 7, "skill2": 10, "burst": 10 },
  "attractiveLevel": 30,
  "favoriteItem": { "id": 201701, "level": 3, "name": { "ko": "...", ... }, "type": "Favorite" },
  "ownFavoriteItem": { "id": 201701, "name": { "ko": "...", ... } },
  "cube": { "id": 1000311, "level": 3, "name": { "ko": "...", ... } },
  "arenaCube": null,
  "equipment": {
    "head": {
      "tid": 3121001,
      "name": { "ko": "ν 매터 바이저", "en": "V Matter Visor", ... },
      "class": "Attacker",
      "rare": "T10",
      "icon": "https://.../icn_equipment_head_attacker_t9_3.webp",
      "tier": 10,
      "level": 5,
      "corporation": null,
      "options": [
        {
          "id": 7000514,
          "name": { "ko": "[우월코드 대미지 증가]", ... },
          "rank": 4,
          "value": { "type": "StatAtk", "value": 10.52, "unit": "%" }
        }
      ]
    },
    "body":  { "...": "..." },
    "arm":   { "...": "..." },
    "leg":   { "...": "..." }
  }
}
```

| 필드 | 설명 |
|------|------|
| `costume` | 착용 코스튬 — `id`, `skinIndex`, `name`(4개 언어), 해당 코스튬 아이콘 포함 캐릭터 정보. 미착용 시 `null` |
| `equipment.*` | 부위별 장비 — `name`(4개 언어)·`class`·`rare`·`icon`은 `ItemEquipTable`에서 해석 |
| `equipment.*.corporation` | 기업 장비 여부 (`ELYSION` 등, 비기업 장비는 `null`) |
| `equipment.*.options[]` | 장비 옵션 — `id`, 옵션 종류 `name`(4개 언어), `rank`(같은 종류 내 등급), `value`({type, value, unit}) — 실제 수치는 업스트림 `state_effects`에서 해석 |

- `key`가 매칭되지 않으면 404 `{"error": "not found"}`.
- 이름은 부분 일치입니다 — `라피`는 `라피 : 레드 후드`까지 함께 찾으므로, 이름이 정확히 같은 니케만 원하면 `?exact=1`을 붙입니다.
- 장비 `tid`/옵션 `id`는 내부 아이템 코드입니다 (원본 테이블은 `/api/tables/ItemEquipTable_ko.json` 참고).

## GET /api/user/:blablaid/roster

공유 프로필의 보유 니케 **전원**을 한 번에 조회합니다 — 업스트림 원시 형태(`characters`·`character_details`·`state_effects`·`outpost_info`)를 서버별로 그대로 묶어 반환합니다. 정규화된 이름/이미지가 필요 없고 원시 필드를 직접 해석하는 소비자(예: 데미지 계산기)용입니다.

```
GET /api/user/<blablaid>/roster            # 5개 서버 전부 순회
GET /api/user/<blablaid>/roster?area=83    # 한국 서버만
GET /api/user/roster?blablaid=...          # 구형 쿼리 형태도 동일
```

### 응답 예시

```json
{
  "intlOpenId": "1234567890",
  "areas": [
    {
      "area": 83,
      "characters": [{ "name_code": 1021, "lv": 200, "grade": 2, "core": 0, "combat": 65721 }],
      "details": [{ "name_code": 1021, "skill1_lv": 7, "head_equip_tid": 3121001, "..." : "업스트림 원시 필드" }],
      "stateEffects": [{ "id": 7000514, "function_details": [{ "function_type": "StatAtk", "function_value": 1052 }] }],
      "outpost": { "synchro_level": 400, "recycle_room_researches": [] }
    }
  ]
}
```

| 필드 | 설명 |
|------|------|
| `areas[].characters` | `GetUserCharacters` 원시 행 — `name_code`·`lv`·`grade`·`core`·`combat` 등 |
| `areas[].details` | `GetUserCharacterDetails` 원시 행 (200개씩 배치로 수집) — 스킬 레벨·장비 `*_equip_*` 필드·큐브·소장품 |
| `areas[].stateEffects` | 같은 응답의 `state_effects` — 장비 옵션 id → `function_details` 실제 수치 |
| `areas[].outpost` | `GetUserProfileOutpostInfo`의 `outpost_info` — 전진기지가 비공개면 `null` (실패가 아님) |

에러 정책은 다른 `/api/user/*`와 다릅니다:

| 상황 | 응답 |
|------|------|
| `blablaid` 형식 오류 / 지원하지 않는 `area` | 400 |
| 모든 서버 조회 실패 + 비공개 코드(1301002/1303002) 포함 | 404 `{"error": ..., "reason": "private"}` |
| 조회에 성공했지만 보유 니케가 없음 | 200, `areas`는 빈 배열 |
| 모든 서버 조회 실패 (기타) | 502 `{"error": ..., "code": <업스트림 코드>}` |
| 상세 배치 호출 하나라도 실패 | 502 — 해당 서버를 조용히 버리지 않고 요청 전체를 실패시킴 |
| 서버 조회 계정 미설정 | 503 |

## GET /api/cdn

BlablaLink CDN 리소스 경로를 실제 URL로 변환합니다.

```
GET /api/cdn?path=character/ko/nikke_list_v2.json
```

```json
{
  "path": "character/ko/nikke_list_v2.json",
  "url": "https://sg-tools-cdn.blablalink.com/wi-97/ni-77/ffc69c4074f27bc772acbe869127e616.json"
}
```

`path`에 `..`가 포함되면 400.

---

## MCP `/mcp`

`/mcp`는 [Model Context Protocol](https://modelcontextprotocol.io) 서버입니다. ChatGPT나 Claude에 연결하면 이 API를 도구처럼 쓸 수 있습니다. 세션을 저장하지 않는 Streamable HTTP 방식이라 인증 없이 URL만 넣으면 됩니다.

```
https://nikke-api.pages.dev/mcp
```

- **Claude**: 커스텀 커넥터를 추가하면서 위 URL을 넣습니다. Claude Code는 `claude mcp add --transport http nikke https://nikke-api.pages.dev/mcp`로 추가합니다.
- **ChatGPT**: 개발자 모드를 켠 뒤 커넥터를 추가하면서 위 URL을 넣고, 인증은 '없음'으로 둡니다.

| 도구 | 감싸는 엔드포인트 |
|------|-------------------|
| `search_nikkes` / `get_nikke` | `/api/nikkes`, `/api/nikkes/:id` (상세는 기본으로 음성·레벨별 스탯을 뺌 — `include`로 추가) |
| `search_scenes` / `get_scene` | `/api/scenes`, `/api/scenes/:groupId` (기본은 화자·대사만) |
| `list_events` / `get_event` | `/api/events`, `/api/events/:id` |
| `search_favorites` / `get_favorite` | `/api/favorites`, `/api/favorites/:id` |
| `get_user_profile` / `get_user_nikkes` / `get_user_nikke` | `/api/user/*` (서버에 BlablaLink 계정 필요, 인스턴스당 분당 30회) |
| `read_event` | `/api/events/:id/script` |
| `search_lines` | `/api/lines` · MCP 전용 `compact: true`는 각 행의 `scene`만 생략 |
| `nikke_appearances` | `/api/nikkes/:id/appearances` |
| `compare_nikkes` | `/api/nikkes/:id`를 2–4명에 대해 호출해 한 응답으로 묶음 |
| `story_route` / `next_story` | `/api/story/route`, `/api/story/next` |
| `api_get` | 전용 도구가 없는 조회 (스테이지·코스튬·장비·큐브·아바타·필터 값·기록실·원본 테이블). `/api/user`와 `/api/stages/:id/lineups`는 막혀 있음 (전용 도구 사용) |
| `search` / `fetch` | 통합 검색 / id로 문서 가져오기 (ChatGPT 커넥터 규격) |

모든 도구는 기본 `lang=ko`로 응답합니다. 이름 검색·호감도 씬·대사 검색은 기본으로 이격까지 묶어서 찾습니다(`family`, 끄려면 `false`). 60,000자를 넘는 응답은 목록 뒤쪽을 덜어내고 `truncated`(`nextOffset` 포함)를 붙여 돌려줍니다. 클라이언트별 연결 방법은 [docs/mcp.md](docs/mcp.md)를 보세요.

### 개인 커넥터 등록 `/mcp/u/<key>`

BlablaLink 공유 링크를 한 번 등록하면 개인 커넥터 URL을 발급받습니다. 이 URL로 연결한 세션에서는 `get_user_*` 도구의 `blablaid` 인자를 생략할 수 있습니다 — 등록한 프로필이 자동으로 쓰입니다.

```
POST /mcp/register
Content-Type: application/json

{"url": "https://www.blablalink.com/user?openid=<base64>"}
```

응답: `{"key": "u_…", "url": "https://nikke-api.pages.dev/mcp/u/u_…"}` — 링크가 실제 프로필로 해석되는지 서버가 한 번 조회해 검증한 뒤 발급합니다. 등록 정보만 저장되며 게임 토큰은 받지 않습니다(조회는 서버 계정으로 수행). 본문에는 `url` 또는 `blablaid`(base64 공유 ID 또는 숫자 ID)를 넣습니다. 본문은 최대 4,096바이트(초과 시 413), 각 입력 문자열은 최대 1,024자(JS UTF-16 기준, 초과 시 400)입니다. 등록과 개인 커넥터 연결은 각각 접속 IP별 분당 60회 제한을 적용합니다(초과 시 429). Rate Limit 서비스에 연결할 수 없으면 503을 반환합니다. 발급 URL과 MCP/llms.txt 안내 링크는 배포 시 설정한 공개 HTTPS 주소(`PUBLIC_ORIGIN`, 기본 `https://nikke-api.pages.dev`)를 사용합니다.

## 운영자 엔드포인트 `/admin/token`

엣지(Cloudflare Worker)에만 있는 관리자용 엔드포인트입니다. `x-admin-token` 헤더로 인증합니다.

- `GET /admin/token` — 저장된 조회 계정 상태(설정 여부·open_id·만료 시각, 토큰 값은 비노출)
- `POST /admin/token` — BlablaLink `__ss_storage_ls_cache_login_meta__` JSON(또는 `{open_id, token, uid, channel_id, expires}`)을 받아 업스트림 `/api/user/Login`으로 **검증 성공 시에만** 저장. 이후 `/api/user/*`·MCP 조회에 재배포 없이 반영(다른 엣지 인스턴스에서는 60초 조회 메모와 KV 전파 시간 적용)

엣지는 저장된 자격증명과 등록 프로필을 앱의 요청별 내부 바인딩으로 전달합니다. Node에서 실행할 때는 서버에 설정된 BLA_* 환경변수를 사용합니다.

## 이격 연결

데이터에는 이격(같은 캐릭터의 다른 버전)과 원본을 잇는 필드가 없어서, 모든 언어에서 지키는 이름 규칙 `<원본> : <수식어>`(예: `라피 : 레드 후드`, `Rapi: Red Hood`)로 묶습니다. 규칙에서 벗어나는 경우는 [`src/family.ts`](src/family.ts)의 표에 둡니다 (현재 `모더니아` → `마리안`, 이름이 같은 다른 캐릭터인 WILLE의 `사쿠라`(583601) 분리).

- `/api/nikkes/:id` 상세에 `family`(`base`, `members[]`)가 붙습니다.
- `/api/nikkes`·`/api/scenes`·`/api/lines`는 `family=1`일 때 이 묶음으로 검색합니다. 기본 동작은 그대로입니다.
- `레드 후드`처럼 이름이 비슷해도 별개 캐릭터는 묶지 않습니다. 다만 대본에는 화자 이름만 있어서, 이름이 같은 두 `사쿠라`의 등장 씬과 대사 검색은 구분되지 않습니다.

## 목록 정렬

아래 목록은 필터 → 정렬 → 페이지 선택 → 필드 선택 순서로 처리합니다. `sort`를 생략하면 원래 순서를 유지합니다. `order`는 `sort`와 함께 사용하며 기본은 `asc`, 내림차순은 `desc`입니다. 숫자는 수치순, 문자열은 코드 단위 순이며 등급도 문자열로 비교합니다. 같은 값은 원래 순서를 유지하고 누락값은 양방향 모두 마지막에 둡니다.

| 경로 | sort |
|---|---|
| `/api/nikkes` | id, resourceId, rarity, class, corporation |
| `/api/scenes` | groupId, category, chapter, lines |
| `/api/events` | id, title, episodes, totalLines |
| `/api/stages` | id, chapter, mode, battlePower |
| `/api/costumes` | id, grade, costumeIndex |
| `/api/equips/options` | id, groupId, rank |
| `/api/equips` | id, rare, slot, class |
| `/api/avatars` | iconId, resourceId, costumeIndex |
| `/api/favorites` | id, rare |
| `/api/cubes` | id |
| `/api/archives` | id, eventId, startDate, endDate |
| `/api/relics` | groupId, collection, lines |

`GET /api/stages?sort=battlePower&order=desc&page=2&limit=10&fields=id`는 전투력 순위 11~20번째의 ID를 반환합니다. 위 12개 목록은 `page`와 `limit` 생략 시 전체가 기본입니다. `page`는 1부터 시작하고 `offset`보다 우선합니다. `page`만 지정하면 50개씩, `limit`은 최대 500개입니다. 지원하지 않는 정렬 키는 HTTP 400과 `code=INVALID_SORT`, 잘못된 방향 또는 단독 `order`는 HTTP 400과 `code=INVALID_ORDER`를 반환합니다. 스테이지 클리어 조합은 기존 `sort=low|high`를 사용합니다.

## 공통: 필드 선택 `?fields=`

다음 엔드포인트는 `?fields=`로 응답 객체를 필요한 필드만 남길 수 있습니다. 콤마로 구분하며, 점(`.`)으로 중첩 필드를 지정합니다. 배열은 순번으로 지정하며(`costumes.0.id`), 배열 전체와 그 안의 경로를 함께 쓰면 배열 전체가 옵니다. 목록 응답은 각 항목에 적용되고 `count` 등 래퍼 필드는 유지됩니다.

| 엔드포인트 | 적용 대상 |
|-----------|----------|
| `/api/lines` | `lines[]` 각 항목 |
| `/api/changes` | `changes[]` 각 항목 |
| `/api/nikkes/:id/appearances` | `scenes[]` 각 항목. 이벤트 집계는 유지 |
| `/api/archives` · `/api/archives/:id` | `archives[]` 각 항목 또는 상세 객체 |
| `/api/snapshots` | `snapshots[]` 각 항목 |
| `/api/snapshots/:id` | `characters[]` 각 항목 |
| `/api/patches` | `changes[]` 각 항목 |
| `/api/nikkes/:id/cv-history` | `history[]` 각 항목 |
| `/api/voice-actors` | `voiceActors[]` 각 항목 |
| `/api/recruitments` | `recruitments[]` 각 항목 |
| `/api/nikkes` | `characters[]` 각 항목 |
| `/api/nikkes/:id` | 상세 객체 (복수 매칭 시 `characters[]` 각 항목) |
| `/api/scenes` | `scenes[]` 각 항목 |
| `/api/scenes/:groupId` | 씬 객체 (`groupId`·`lines` 등) |
| `/api/favorites` | `favorites[]` 각 항목 |
| `/api/favorites/:id` | 상세 객체 |
| `/api/cubes` | `cubes[]` 각 항목 |
| `/api/cubes/:id` | 상세 객체 |
| `/api/user/:blablaid/nikke` | `nikkes[]` 각 항목 (구형 `?blablaid=` 경로도 동일) |
| `/api/user/:blablaid/nikke/:nameOrId` | 상세 객체 (복수 매칭 시 `nikkes[]` 각 항목) |
| `/api/user/:blablaid/nikke-builds` | `nikkes[]` 각 항목 |

```
GET /api/nikkes?fields=id,name.ko,element
GET /api/nikkes/201001?fields=id,details.skills
GET /api/scenes/d_ex_armory_01?fields=groupId,lines
GET /api/cubes?fields=id,name.ko
GET /api/user/<blablaid>/nikke/라피?fields=character,level,equipment
```

```json
{ "count": 202, "characters": [{ "id": 1, "name": { "ko": "..." }, "element": "Fire" }] }
```

---

## 공통: 언어 선택 `?lang=`

모든 JSON 응답에 적용됩니다 — `/api/favorites/:id`·`/api/cubes/:id`·`/api/scenes/:groupId`·`/api/tables/:file`처럼 파일을 그대로 내려주는 엔드포인트도 포함입니다. `name`·`description`·`descriptions` 등 `{ko,en,ja,zh-TW}` 형태의 다국어 객체가 지정 언어 문자열 하나로 평탄화됩니다.

| 값 | 결과 |
|----|------|
| `ko` / `en` / `ja` / `zh-TW` | `"name": {ko:"라피",en:"Rapi",...}` → `"name": "라피"` |
| 미지정 또는 지원 외 값 | 4개 언어 객체 그대로 |

해당 언어 값이 없는 필드는 `ko`→`en`→첫 번째 값 순으로 폴백합니다. `?fields=`와 함께 사용하면 먼저 필드를 자른 뒤 평탄화됩니다.

```
GET /api/nikkes?q=라피&lang=ko
GET /api/favorites/200101?lang=en
```

---

## 공통: 캐시 헤더

데이터 갱신 중 버전 표식과 캐릭터 파일이 다르면 워커는 캐릭터 파일 기준으로 요청을 처리합니다. 이때 응답은 `Cache-Control: no-store`이며 다음 요청에서 버전을 다시 확인합니다. 백그라운드 갱신은 두 버전이 일치할 때만 기존 앱을 교체합니다.

같은 층의 전투 정보와 적 목록처럼 공통 파일을 사용하는 조회는 워커에서 읽은 자료를 공유합니다. 각 요청의 필터·페이지·필드 선택은 독립적으로 적용됩니다. 사용자 응답은 공유하지 않습니다.

정적 데이터의 성공(200) 응답에 다음 헤더가 붙습니다.

- `Cache-Control: public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400`
- `ETag: W/"..."` — 데이터 버전(`syncedAt`) + 빌드 ID(배포된 워커 번들의 내용 해시) + 요청 URL 기준. 코드만 배포해도 값이 바뀝니다. `If-None-Match` 목록(쉼표 구분)에 현재 ETag가 있으면 워커 캐시 적중 여부와 관계없이 `304 Not Modified`를 반환합니다.
- 조건부(304) 처리는 리소스가 실제로 존재하는 **200 응답에만** 적용됩니다 — 유효하지 않은 경로는 올바른 태그를내도 `404`를 반환합니다.

`/api/user`와 하위 경로는 매번 업스트림 공개 상태를 확인합니다. 사용자 API와 `/mcp`·`/llms.txt` 안내의 응답에는 `Cache-Control: no-store`가 붙고 엣지 캐시 및 ETag를 사용하지 않습니다. 공개 라이브 피드는 클라이언트에 `no-store`를 보내며 엣지에서 300초간 캐시합니다.

---

## 에러 응답

| 상황 | 상태 | 본문 |
|------|------|------|
| 리소스 없음 | 404 | `{"error": "not found"}` |
| 없는 경로 (라우트 미스매치) | 404 | `{"error": "not found"}` — 모든 404는 JSON |
| 데이터 파일 일시 읽기 실패 (`/api/nikkes/:id`·`/api/costumes/:id`의 상세 데이터, `/api/favorites/:id`, `/api/cubes/:id`, `/api/tables/:file`, `/api/archives`) | 503 | `{"error": "character detail unavailable — retry shortly"}` 등 — 일부만 담은 200이나 404 대신 반환하며 캐시되지 않음 |
| 잘못된 파일명/파라미터 | 400 | `{"error": "invalid file"}` / `{"error": "path required"}` |
