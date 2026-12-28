# nikke-api

> [!WARNING]
> **저작권 고지 — 반드시 읽어주세요**
>
> 본 프로젝트는 **비공식·비상업적 팬 프로젝트**입니다. 이 API를 통해 제공되는 모든 게임 데이터, 캐릭터 정보, 이미지, 텍스트 등 콘텐츠의 저작권 및 지적재산권은 **© SHIFT UP / Level Infinite**에 있습니다.
>
> 본 프로젝트는 SHIFT UP 및 Level Infinite와 아무런 관련이 없으며, 공인·후원·승인받은 서비스가 아닙니다. 기본 데이터는 공개된 [BlablaLink](https://www.blablalink.com) CDN 리소스를 참조합니다. 다음 데이터는 별도 공개 자료에서 가져옵니다.
>
> - [`content/favorite-stories/`](content/favorite-stories/README.md)의 애장품 스토리: 공개 영상 화면에서 옮겨 적어 이 저장소에 보관합니다.
> - `library` 카테고리의 스토리: 커뮤니티 기록 [Nikke Forbidden Library](https://github.com/VoMiRin/Nikke-Forbidden-Library)에서 가져와 API 형식으로 변환해 제공합니다. 미수록 스토리 임시 대본 규칙은 [`content/library-stories/`](content/library-stories/README.md)에 있습니다.
> - 스킬 효과는 [SkyXMoon/NikkeAssets 글로벌 공개 테이블](https://github.com/SkyXMoon/NikkeAssets/tree/51c01a56d9c3a2962e77f1adf3e582256492c8cf/global/staticdata/json)을 참조합니다. 공개 도감의 스킬과 연결되는 발동 조건·수치·식별자만 제공합니다.
> - 지도·유실물 좌표, 타워 전투, 레이드 목록, 오버로드, 전초기지 생산표, 캠페인 전투·적 편성·웨이브·보상과 랩처 모델은 [Nikke Library 공개 데이터](https://github.com/coolguydlm123/nikke-library/tree/gh-pages/api)에서 필요한 필드를 가져옵니다. 확인한 저장소에는 별도의 재배포 라이선스가 명시되어 있지 않습니다. 출처 표기가 재배포 허락을 의미하지 않습니다. 게임 자료의 권리는 원권리자에게 있으며, 권리자의 요청에 따라 해당 자료를 제외합니다.
> - 랩처 모델과 스테이지 적 목록에 비공식 한국어 표기(`nameKo`, `ko`)와 [Nikke Library 이미지](https://github.com/coolguydlm123/nikke-library/tree/gh-pages/img/icons-monster) 링크(`imageUrl`)를 제공합니다. 한국어는 프로젝트 번역이며 실제 게임 표기와 다를 수 있습니다.
> - 랩처 모델에서 `imageFallback: true`는 다른 변형의 대표 이미지를 사용했다는 뜻입니다. 숫자로 된 원본 표시명은 문자열로 유지합니다.
> - 매일 데이터 갱신 시 Nikke Library의 `gh-pages` 커밋 변경을 확인합니다. 신규 챕터·밸런스 변경은 원본 갱신과 API 빌드가 끝난 뒤 반영되므로 게임과 시차가 생길 수 있습니다. 각 캠페인 응답의 `revision`으로 출처 버전을 확인하세요.
> - 버스트 컷신: [ArtHub](https://github.com/Talors1225/arthub-viewer-web)의 공개 Spine 리소스를 참조합니다. [검증된 URL 메타데이터](content/burst-cutscenes/README.md)를 보관하며, 뷰어는 배경과 캐릭터를 하나의 컷신으로 재생합니다. 원본 게임 파일은 저장소에 포함하지 않고, 뷰어 요청 시 목록에 있는 파일만 중계·캐시합니다.
>
> 상업적 이용을 금지하며, 권리자의 요청이 있을 경우 즉시 서비스를 중단합니다.

---

## 소개

승리의 여신: 니케(GODDESS OF VICTORY: NIKKE) 게임 데이터를 제공하는 REST API입니다.

BlablaLink(공식 위키 도구)의 CDN 데이터를 매일 동기화합니다. 데이터 변경이 감지될 때만 자동 배포되어 항상 최신 상태를 유지합니다.

전체가 Cloudflare 위에서 동작합니다 — Cloudflare Worker가 API를 직접 서빙하고, 데이터는 `nikke-api-data` Pages 프로젝트의 정적 파일로 읽습니다(빌드 산출물은 백업 겸 로컬 개발용으로 [`data-latest`](https://github.com/leegunwoooo/nikke-api/releases/tag/data-latest) 릴리즈 artifact로도 올립니다). GitHub Actions의 일일 리프레시는 sync+build 후 변경분을 Pages로 배포해 즉시 반영합니다.

**라이브 주소**: https://nikke-api.pages.dev
**문서 사이트**: https://nikke-api-docs.pages.dev

- **4개 언어** 지원: 한국어 `ko` / 영어 `en` / 일본어 `ja` / 중국어 번체 `zh-TW`
- 이미지·음성은 BlablaLink CDN URL로 제공 (직접 재호스팅하지 않음)
- 스킬 설명은 **최대 레벨 기준**으로 렌더링된 텍스트 제공 (원본 템플릿·레벨별 수치도 포함)

## 제공 데이터

### 캐릭터 — 209종

| 항목 | 내용 |
|------|------|
| 기본 정보 | ID, 이름(4개 언어), 레어도, 클래스, 버스트 스텝, 기업, 속성, 무기/공격 타입 |
| 이미지 | 아이콘 / 미디엄 / 전신 일러스트 (CDN URL), 등급·클래스·속성 아이콘, 스킬 아이콘 |
| 버스트 컷신 | `burstCutscene`: 외형별 Spine 리소스, `playback` 합성 정보, 외형별 버스트 대사·음성(`voice`)과 배경·캐릭터·음성을 함께 재생하는 뷰어. 코스튬 전용 컷신이 없으면 기본 외형으로 대체하고, 캐릭터 미수록은 `null`. 전용 Spine 없이 GIF만 있는 외형은 `burstViewerUrl`로 재생 |
| 코스튬 | 스킨 캐릭터별 코스튬 목록 + 각 코스튬 이미지 세트. `/api/costumes/:id`는 그 코스튬 전용 대사+음성(`voices`)도 함께 제공 |
| 스킬 | 슬롯별(`skill1`/`skill2`/`burst`) 이름·설명(최대 레벨 렌더링) + 원본 템플릿·레벨별 수치, 버스트 쿨타임 |
| 스탯 | 레벨별 공격력/방어력/HP 배열 (Lv1~최대) |
| 전투 정보 | 치명타 확률·피해, 사거리 보정, 버스트 지연·지속시간 등 |
| 무기 스펙 | 캐릭터별 무기 메카닉 (`details.shot`) — 샷 대미지·차지 시간·연사·재장전·명중률 서클·샷당 버스트 게이지·타겟 우선순위 |
| 돌파·코어 보너스 | 한계돌파 1단계당 + 코어 강화 1단계당 스탯 보너스 (`details.statEnhance`) — 레어도별 공통 테이블 |
| 스킬 강화 비용 | 스킬1·스킬2·버스트의 레벨별(2~10) 재료 — 스킬/버스트 매뉴얼 I~III, 기업별 코드 매뉴얼 (`details.skillCosts`) |
| 스토리 정보 | 배경 스토리(4개 언어), 소속 스쿼드, 성우(CV), 호감도 씬 연결(`details.attractiveScenarios[].sceneGroupId` → `/api/scenes/:groupId`), 애장품 스토리 연결(`details.favoriteStory`), 팀원 목록(캐릭터 이름·이미지로 해석) |
| **보이스** | 캐릭터 대사 목록 (`details.voices`) — 로비 터치, 전투 진입·승리, 호감도 대사 등. 대사별 `label`(종류)·`text`(대사) 4개 언어 + `voice` 음성 mp3 **ko/en/ja 3종**. `conditionAttractiveLevel`로 해금 조건, `costumeIndex`로 코스튬별 대사 구분 (68명이 코스튬 전용 대사 보유) |

### 스토리 씬 — 5,847개 (한국어)

메인/이벤트/돌발 스토리 + 호감도(Attractive) 시나리오의 전체 대본. 애장품 스토리 21편도 영상에서 옮긴 대본으로 함께 제공합니다. 게임 데이터에 없는 메신저·유실물·사이드 스토리·서브 퀘스트·이벤트(MARIA-n, SKY ON THE ROCK 포함) 약 2000편은 `library` 카테고리에 있습니다. 출처는 [Nikke Forbidden Library](https://github.com/VoMiRin/Nikke-Forbidden-Library)입니다. 기록에도 없는 A.C.P.U.! HO HO HOLD IT!(1부)는 영상에서 옮긴 대본으로 넣었습니다.

| 항목 | 내용 |
|------|------|
| 분류 | `main` / `event` / `sudden` / `attractive` / `favorite` / `library` 카테고리 + 니케별·이름 검색, 페이지네이션 |
| 대본 | 대사별 화자 코드·이름·텍스트·말풍선 타입 |
| 화자 정보 | 화자 코드·이름 + 아이콘 이미지 URL (NPC 포함) |
| **씬 보이스** | 풀보이스 챕터·이벤트는 대사별 한국어 음성 mp3 URL 제공, 보이스 없는 라인은 `voice: null` |
| 호감도 씬 | 대상 니케·필요 호감도 레벨 + 배경/BGM 리소스 코드 |

### 소장품 — 33종

| 항목 | 내용 |
|------|------|
| 기본 정보 | 이름·설명(4개 언어), 레어(R/SR/SSR), 무기 타입, 아이콘·프롭 이미지, 소유 니케(`character`) |
| 레벨별 스탯 | `atk`/`def`/`hp`/`power`/`grade` + 해당 레벨의 컬렉션·소장품 스킬 레벨 |
| 스킬 | 수집 효과 스킬(`collection`) + 돌파 슬롯별 전용 스킬(`item`) — 최대 레벨 렌더링 설명 + 원본 수치 |

### 하모니 큐브 — 18종

| 항목 | 내용 |
|------|------|
| 기본 정보 | 이름·설명·획득처(4개 언어), 클래스 |
| 레벨별 스탯 | `atk`/`def`/`hp`/`power` + 해당 레벨의 스킬 레벨 |
| 스킬 | 큐브 스킬 이름·설명(최대 레벨 렌더링) + 원본 수치 |

### 유저 프로필

BlablaLink 공유 링크(`https://www.blablalink.com/user?openid=...`)로 유저의 프로필을 조회합니다. API 사용자는 링크만 붙이면 되고, 조회는 서버의 계정으로 이뤄집니다.

| 항목 | 내용 |
|------|------|
| 프로필 (`/api/user`) | 닉네임, 레벨, 대표 아이콘(캐릭터 이름·이미지로 해석), 팀 전투력, 캠페인/타워 진행도(스테이지명으로 해석), 기업별 보유 수, 오버클럭 기록, 대표 스쿼드 |
| 전진기지 (`/api/user`) | 인프라 코어, 싱크로 레벨, 리사이클 룸 연구, 메모리얼 수집 수 |
| 보유 니케 (`/api/user/<blablaid>/nikke`) | 전투력순 목록 — 니케 이름/이미지, 레벨, 코어·돌파. 필터: `id`(id·resourceId·nameCode 정확 매칭)·`name`(전 언어 부분 일치, `q`는 동일 별칭)·`element`·`class`·`burst`·`corporation`·`weapon`·`rarity` |
| 니케 여러 명 상세 (`/api/user/<blablaid>/nikke-builds?names=`, 전원은 `?all=1`) | 쉼표로 구분한 이름이나 id, 최대 50개. 찾지 못한 이름은 `notFound`, 후보가 여럿이면 `ambiguous` |
| 니케 상세 (`/api/user/<blablaid>/nikke/:nameOrId`) | 이름(부분 일치) 또는 id로 지정 — `/api/nikkes/:id`와 같은 방식. 단일 매칭 시 스킬 레벨, 호감도, 착용 코스튬(이름 포함), 장비(부위별 이름·티어·옵션 수치), 큐브·소장품 반환. 복수 매칭 시 목록 반환 |

```
GET /api/user/<blablaid>                          # 프로필·전진기지 (또는 ?blablaid=)
GET /api/user/<blablaid>/nikke                    # 보유 목록 (경량)
GET /api/user/<blablaid>/nikke?name=아니스         # 아니스 계열 필터 (목록)
GET /api/user/<blablaid>/nikke?id=201601           # id/nameCode로 필터
GET /api/user/<blablaid>/nikke?element=Iron&burst=III   # 속성·버스트 필터 (도감과 동일)
GET /api/user/<blablaid>/nikke/아니스 : 스타         # 단일 상세 (장비·큐브 등)
GET /api/user/<blablaid>/nikke/아니스               # 부분 일치 → 매칭 목록 반환
```

`<blablaid>`는 BlablaLink 공유 링크의 openid 값입니다. 이름에 공백·콜론이 있으면 URL 인코딩이 필요합니다. `?blablaid=` 쿼리 형태와 구형 `?openid=`·`?url=`도 그대로 동작합니다.

유저가 있는 서버는 자동으로 감지합니다 — 후보 서버(83 KR · 81 JP · 84 Global · 82 NA · 85 SEA)를 순회해 찾은 뒤 openid별로 기억하므로 첫 조회만 다소 느립니다. `?area=`로 서버를 직접 지정할 수도 있습니다. 같은 openid가 여러 서버에 실제 계정으로 존재하면 409와 함께 후보 영역을 알려주니 `?area=`로 대상을 지정하세요.

### [전투 원본과 내부 테이블](API.md#전투-원본과-내부-테이블)

- `/api/nikkes/201001/raw`에서 스킬과 발사 설정 ID를 확인한 뒤 `/api/skills/1010301`, `/api/shots/1001001`로 원본 수치를 조회합니다.
- `/api/ids`, `/api/speakers`, `/api/squads`로 내부 ID를 연결합니다. 타워, 성장 비용, 연구, 재료, 표정과 속성도 필터로 조회할 수 있습니다.
- `/api/meta/manifest`에서 버전과 파일별 체크섬을 확인하고 `?snapshot=`으로 해당 수집본을 읽습니다. MCP는 `api_get`을 사용합니다.

### 버프·디버프 조회

라피의 1번 스킬을 레벨별로 비교하려면 도감의 기본 스킬 ID를 그대로 사용합니다.

```http
GET /api/monsters/1120010111/stats?Lv=1
GET /api/references/111001?target=monster-skills.id
GET /api/favorites/100101/probabilities
GET /api/skills/2010101/effects?level=1
GET /api/skills/2010101/effects?level=10
GET /api/effect-nikkes?effects=1,2&level=1
GET /api/effects?functionId=201010101
```

라피가 20회 피격되면 20초간 자신의 공격력이 오릅니다. 원본 `FunctionValue`는 1레벨 1090, 10레벨 2181입니다. 이 효과의 표기값은 각각 10.9%, 21.81%입니다. 효과마다 단위가 다르므로 모든 값에 같은 변환을 적용하면 안 됩니다.

[SkyXMoon/NikkeAssets](https://github.com/SkyXMoon/NikkeAssets/tree/51c01a56d9c3a2962e77f1adf3e582256492c8cf/global/staticdata/json)의 `SkillInfoTable`, `StateEffectTable`, `CharacterSkillTable`, `FunctionTable`을 커밋 `51c01a5`에 고정했습니다. 응답의 `sourceVersion`은 테이블 원본 버전 `qa-261029-10b/579369`입니다. 실제 전투에서의 적용 순서나 최신 패치 동작은 별도 검증이 필요합니다.

2026-12-21 도감 기준 701개 스킬 중 692개가 이 자료와 연결됩니다. 키리 : 블라인드 루돌프, 스카이, 브래디 : 산타 슈톨렌의 스킬 9개는 자료에 없습니다. 1레벨 기준 676개 스킬에 하나 이상의 효과 정의가 있고, 16개는 연결된 정의가 없습니다. 정의가 없는 스킬·레벨은 상세 조회에서 404를 반환하고, 연결된 효과 중 정의를 찾지 못한 ID는 `missing`에 남깁니다.

### 데이터 갱신과 복구

자동 갱신은 고정된 효과 테이블을 캐시하고 SHA-256으로 확인합니다. 원본을 받을 수 없으면 직전 배포본에서 출처 버전과 체크섬이 일치하는 자료를 읽고, 같은 스킬 ID와 그룹에만 연결합니다. 첫 빌드처럼 검증할 자료가 없으면 배포 전에 중단합니다.

카탈로그는 버전마다 파일별 체크섬을 보관합니다. 내용이 같은 파일은 여러 수집본이 공유합니다. 과거 버전도 `GET /api/towers?snapshot=<버전 ID>`처럼 조회합니다.

### 과거 캐릭터 데이터

니케·스테이지 등 12개 목록은 `sort`와 `order`로 정렬한 뒤 페이지와 필드를 선택합니다. REST에서는 유효하지 않은 정렬 조건을 무시하고 기존 순서를 유지합니다. 예를 들어 `GET /api/stages?sort=battlePower&order=desc&limit=10&fields=id,battlePower`는 권장 전투력이 높은 스테이지 10개의 ID와 전투력만 반환합니다. [정렬 키와 공통 규칙](API.md#목록-정렬)을 참고하세요.

이력·성우 검색·모집 목록에서 `fields`로 필요한 항목만 선택할 수 있습니다. 예를 들어 `GET /api/recruitments?fields=nikkeId,name,start`로 모집 캐릭터와 시작일을 조회합니다.

`GET /api/snapshots`에서 수집본을 고른 뒤 두 시점의 캐릭터와 스탯·스킬·성우 표기를 비교할 수 있습니다.

```http
GET /api/patches?from=20261030080410319&to=20261221002730256
```

| 보관 빌드에서 확인한 날짜 | 캐릭터 수 | 변화 |
|---|---:|---|
| 2026-10-30, 11-02, 11-03, 11-04, 11-13 | 206 | 비교 기준 |
| 2026-12-07, 12-21 | 209 | 키리 : 블라인드 루돌프, 스카이, 브래디 : 산타 슈톨렌 추가 |

같은 내용의 연속 빌드는 한 버전으로 묶습니다. 기존 버전 ID와 `syncedAt`은 유지하고 검증한 관측 시각은 `observedAt` 배열에 기록합니다. 날짜는 자료를 확인한 시점이며 공식 패치일이나 캐릭터 출시일을 뜻하지 않습니다. 보관본 사이의 변동은 확인할 수 없습니다.

### 원본 테이블 — 37종

레벨 테이블, 스테이지/타워 목록, 장비 옵션, 아카이브 등 동기화된 게임 데이터 JSON을 가공 없이 그대로 제공.

## 엔드포인트

| 엔드포인트 | 설명 |
|------------|------|
| `GET /api/nikkes` | 캐릭터 목록 — `?q=` 이름 검색(전 언어 부분 일치), `?family=` 이격 포함 확장 검색, `?element=` `?class=` `?burst=` `?corporation=` `?weapon=` `?rarity=` 필터 (AND 결합), `?limit=`/`?offset=`/`?page=` 페이지네이션 (미지정 시 전체, 최대 500, `limit=0`은 400 — `count`는 잘라내기 전 전체 개수). 공백뿐인 `?q=`는 결과 없음 |
| `GET /api/nikkes/:id` | 캐릭터 상세 — 스킬/스탯/배경/CV/보이스 등 `details` 포함. `:id`는 캐릭터 ID·resourceId·이름(부분 일치) 모두 가능 |
| `GET /api/nikkes/:id/burst` | 버스트 컷신 리소스·뷰어 링크 — 기본 외형과 각 코스튬. `burstCutscene.gif`에 미리 렌더된 컷신 GIF(jsDelivr). 정확한 이름 우선, 복수 부분 일치 시 후보 목록 |
| `GET /api/nikkes/:id/burst.gif` | 버스트 컷신 GIF로 302 리다이렉트 — `?skin=` 코스튬 선택 |
| `GET /api/nikkes/:id/spine` | 스탠딩·사격·엄폐 Spine 리소스와 `burstCutscene` — 기본 외형과 각 코스튬. `stand.gif`/`stand.gifs`에 미리 렌더된 로비 애니메이션 GIF 링크(jsDelivr) |
| `GET /api/nikkes/:id/spine.gif` | 로비 애니메이션 GIF로 302 리다이렉트 — `?skin=` 코스튬 선택, `?anim=` 애니메이션(`idle` 대기, `action` 터치 리액션) |
| `GET /api/scenes` | 씬 목록 — `?category=`(`main`/`event`/`sudden`/`attractive`/`favorite`/`library`) `?nikke=` `?q=` `?limit=`/`?offset=`/`?page=` |
| `GET /api/scenes/:groupId` | 씬 대본과 음성. `offset`·`limit`으로 이어 읽거나 `around`·`radius`로 앞뒤 문맥 조회 |
| `GET /api/character-voice` | 화자별(이격은 자기 호감도 씬 기준) 대사 표본·호칭·말끝 빈도. [예시](API.md#get-apicharacter-voice) |
| `GET /api/arena` · `/api/arena/rewards` · `/api/infra-core` · `/api/consumables` · `/api/boost-buffs` | [아레나·인프라 코어·소비 아이템·부스트 조건](API.md#아레나와-성장-조건) |
| `GET /api/skills/:id/chain` | [발동 조건별 시작 ID와 연쇄 효과 관계](API.md#스킬-효과-연결) |
| `GET /api/catalog/changes` · `/api/catalog/history` | [수집본 증분 동기화와 필드 이력](API.md#증분-동기화와-필드-이력) |
| `GET /api/maps` · `/api/maps/:id` | [캠페인·이벤트 지도와 유실물·게이트·스위치·스테이지 좌표](API.md#지도와-타워-레이드-성장-데이터) |
| `GET /api/towers/:id/enemies` · `/waves` · `/battle` · `/rewards` | 타워의 `stage_id`로 적 편성, 등장 시각, 전투 규칙, 보상 조회 |
| `GET /api/raids/seasons` · `/api/raids/:id/bosses` | 레이드 그룹 및 보스·난이도 목록 |
| `GET /api/overload/options` · `/api/overload/costs` · `/api/outpost/levels` | 오버로드 옵션과 변경 비용, 전초기지 레벨별 시간당 생산량 |
| `GET /api/stages/:id/enemies` · `/waves` · `/battle` · `/rewards` | [캠페인 적 편성·등장 시간·전투 규칙·보상](API.md#캠페인-전투-데이터). 예시 `/api/stages/50-36/enemies` |
| `GET /api/monsters/:id/stages` · `/api/monster-models` · `/api/monster-models/:id` | 랩처별 출현 스테이지, 모델 목록과 변형 ID |
| `GET /api/monsters` · `/api/monster-skills/:id` · `/api/covers` | [몬스터·부위·스킬·엄폐물](API.md#몬스터와-강화-데이터) |
| `GET /api/favorites/:id/probabilities` · `/api/favorites/:id/exp` · `/api/equips/exp` | 소장품·장비 강화 원본 수치 |
| `GET /api/references/:id` · `/api/meta/effect-enums` · `/api/meta/coverage` | 내부 ID 역참조, 효과 코드와 미해석·결측 정보 |
| `GET /api/effects` · `/api/skills/:id/effects` | [레벨별 버프·디버프와 효과 ID 역조회](#버프디버프-조회) |
| `GET /api/snapshots` · `/api/snapshots/:id` | 수집 버전과 당시의 캐릭터 스탯·스킬 수치 |
| `GET /api/patches` | 두 버전의 추가·삭제·수정 전후 값 (`from`, `to`, `nikke`) |
| `GET /api/voice-actors` · `/api/voice-actors/:id` | 성우 표기와 배역. `/api/nikkes?cv=김보나&voiceLang=ko`로 역검색 |
| `GET /api/nikkes/:id/cv-history` | 수집 시점별 성우 표기 변경 |
| `GET /api/recruitments` | [한국 공식 라운지](https://game.naver.com/lounge/nikke/board/48) 공지에서 확인한 모집 기간·확률·재등장과 출처 |
| `GET /api/effect-nikkes` | 효과로 니케 찾기. `?effects=공격력,캐릭터 회복`처럼 분류명 또는 코드를 쉼표로 나열하면 모두 가진 캐릭터와 근거 스킬을 반환 |
| `GET /api/changes` | 직전 데이터 배포와 비교한 신규 캐릭터·씬·추가 대사 수 |
| `GET /api/lines` | 대사 검색. MCP `search_lines`에서 `compact: true`로 장면 설명 생략 가능. `q` 또는 `speaker` 필수. `exactSpeaker`·`withSpeaker`·`previousSpeaker`·`nextSpeaker`·`context`(앞뒤 0~5줄)·`maxChapter`·`category`·`family` `?limit=`(기본 50, 최대 500)/`?offset=`/`?page=` |
| `GET /api/nikkes/:id/appearances` | 캐릭터 등장 씬 — 대사 많은 순, 이벤트별 롤업 포함, `?category=` |
| `GET /api/events` | 스토리 이벤트 목록 — `event_*` 씬 그룹 묶음, `?q=` `?limit=`/`?offset=`/`?page=` |
| `GET /api/events/:id` | 이벤트 상세 — 에피소드별 씬 목록 |
| `GET /api/events/:id/script` | 이벤트 전체 대본 — 에피소드 단위 페이지네이션 |
| `GET /api/story/route` | 스토리 감상 순서 — 메인 챕터 사이에 이벤트·호감도를 끼워 넣은 커뮤니티 가이드 순서 |
| `GET /api/story/next` | 다음 볼 스토리 추천 — `?chapter=` `?after=` `?done=` `?required=` `?limit=`(기본 5, 최대 20, 양의 정수만) |
| `GET /api/stages` | 캠페인 스테이지 목록 — `?chapter=` `?mode=` `?q=` `?limit=`/`?offset=`/`?page=` |
| `GET /api/stages/:id` | 스테이지 상세 — 권장 전투력·시나리오 키. id 대신 `44-36` 같은 번호도 가능(이름 앞부분 일치, Normal 우선) |
| `GET /api/stages/:id/lineups` | 스테이지 클리어 라인업 랭킹 — BlablaLink 공유 리더보드(크로스서버), 공유 계정 라이브 조회. id 대신 `44-36` 형태 가능. `?sort=`(`low` 기본·최저 전투력 순 / `high`) `?nikke=`(해당 캐릭터 포함 라인업만 — 이름·id) `?area=` `?fields=` |
| `GET /api/codes` | CDK 리딤 코드 목록 — BlablaLink 공개 피드(무인증 라이브). 코드·대상 서버(`regions`)·유효기간·`active` 플래그. `?fields=` |
| `GET /api/costumes` | 코스튬 목록 — `?q=` `?grade=` `?nikke=` `?limit=`/`?offset=`/`?page=` |
| `GET /api/costumes/:id` | 코스튬 상세 — tid 또는 이름(부분 일치), 소유 니케·이미지·`storyScenes`·`voices`(그 코스튬 전용 대사+음성) 포함 |
| `GET /api/equips` | 장비 목록 — `?q=` `?class=` `?rare=` `?slot=` `?limit=`/`?offset=`/`?page=`. 기본 스탯·옵션슬롯 확률·재련비용·설명 포함 |
| `GET /api/equips/options` | 장비 옵션 목록 — `?q=` `?groupId=` `?rank=` `?limit=`/`?page=` |
| `GET /api/equips/options/:id` | 장비 옵션 상세 |
| `GET /api/equips/:id` | 장비 상세 |
| `GET /api/avatars` | 아바타 아이콘 목록 — `?q=` `?resourceId=` `?orphans=` `?limit=`/`?offset=`/`?page=` |
| `GET /api/avatars/:iconId` | 아바타 상세 — 소유 캐릭터·아이콘 이미지 |
| `GET /api/favorites` | 소장품 목록 — `?q=` `?rare=` `?nikke=` `?limit=`/`?offset=`/`?page=` |
| `GET /api/favorites/:id` | 소장품 상세 — 레벨별 스탯, 컬렉션·전용 스킬 |
| `GET /api/cubes` | 하모니 큐브 목록 — `?q=` `?limit=`/`?offset=`/`?page=` |
| `GET /api/cubes/:id` | 큐브 상세 — 레벨별 스탯, 큐브 스킬 |
| `GET /api/user/<blablaid>` | 유저 프로필·전진기지 조회 — BlablaLink 공유 ID (`?blablaid=`도 가능). 전진기지가 비공개이거나 조회할 수 없으면 `outpost: null`, 숨김 상태면 `outpost.isHidden: true` |
| `GET /api/user/<blablaid>/nikke` | 유저 보유 니케 목록 — `?id=`(id·resourceId·nameCode)·`?name=`(전 언어 부분 일치, `q` 동일)·`element`·`class`·`burst`·`corporation`·`weapon`·`rarity` 필터, 경량 |
| `GET /api/user/<blablaid>/nikke/<nameOrId>` | 보유 니케 상세 — `<nameOrId>`는 이름(부분 일치) 또는 id·resourceId·nameCode. 단일 매칭 시 상세, 복수 매칭 시 목록 |
| `GET /api/user/<blablaid>/roster` | 보유 니케 전원 일괄 — 업스트림 원시 형태(characters·details·stateEffects·outpost), 5개 서버 순회·`?area=`로 지정. 비공개 시 404 `reason=private` |
| `GET /api/archives` / `GET /api/archives/:id` | 기록실(아카이브) 앨범 계층 — 이벤트·기간·씬 목록, `?type=`·`?fields=`·`?lang=` |
| `GET /api/relics` | 유실물(lost relic) 씬 목록 + 컬렉션별 롤업 — `?category=lost_relics\|event_lost_relics`·`?collection=`·`?q=` |
| `GET /api/tables` / `GET /api/tables/:file` | 원본 테이블 목록/조회 — 배열 테이블은 `?offset=&limit=` 페이지네이션·`?fields=` 지원 |
| `GET /api/meta/filters` | 사용 가능한 필터 값 목록 (니케·스테이지·코스튬·장비 전부) |
| `GET /api/cdn?path=` | CDN 리소스 경로 → URL 변환 |

## 공통 기능

목록의 이름·검색어 필터는 빈 값(`?q=`)이면 필터 없음, 공백·구분자뿐이면(`?q=%20`) 결과 없음입니다. 씬·이벤트 목록은 예외로, 공백은 필터 없음이고 문장부호는 그 글자가 든 항목을 찾습니다.

### 필드 선택 — `?fields=`

응답이 큰 엔드포인트에서 필요한 필드만 골라 받을 수 있습니다. 콤마로 여러 개 지정하고, 점(`.`)으로 중첩 필드를 파고듭니다.

**지원 엔드포인트**: `/api/nikkes`, `/api/nikkes/:id`, `/api/favorites`, `/api/favorites/:id`, `/api/scenes`, `/api/scenes/:groupId`, `/api/events`, `/api/events/:id`, `/api/stages`, `/api/stages/:id`, `/api/stages/:id/lineups`, `/api/codes`, `/api/costumes`, `/api/costumes/:id`, `/api/equips`, `/api/equips/options`, `/api/equips/options/:id`, `/api/equips/:id`, `/api/avatars`, `/api/avatars/:iconId`, `/api/cubes`, `/api/cubes/:id`, `/api/user/:blablaid/nikke`, `/api/user/:blablaid/nikke/:nameOrId`, `/api/user/:blablaid/roster` (구형 `?blablaid=`·`?openid=` 쿼리 경로도 동일하게 적용)

```
GET /api/nikkes?fields=id,name.ko,images.icon
GET /api/nikkes/201601?fields=name,details.skills,details.squad.name
GET /api/favorites?fields=id,name.ko,character.name.ko
GET /api/scenes?category=attractive&fields=groupId,name,nikke
GET /api/scenes/d_ex_armory_01?fields=groupId,lines
GET /api/cubes/1000301?fields=id,name,stats
GET /api/user/<blablaid>/nikke?fields=character.name,combat
```

**응답 예시** — `GET /api/nikkes?q=라피&fields=id,name.ko`:

```json
{
  "count": 2,
  "offset": 0,
  "characters": [
    { "id": 201001, "name": { "ko": "라피" } },
    { "id": 201601, "name": { "ko": "라피 : 레드 후드" } }
  ]
}
```

- 목록 응답은 `count` 등 래퍼 필드는 그대로 두고 항목(`characters[]`, `scenes[]` 등)만 잘라냅니다
- 존재하지 않는 필드를 넣어도 에러가 아니라 그냥 빠집니다
- 배열 안쪽의 필드는 지정할 수 없습니다 (예: `details.voices.text`는 안 됨 — 배열 통째로만 선택 가능)
- 미지정 시 전체 응답 그대로 (기존과 동일)

### 언어 선택 — `?lang=`

모든 JSON 응답에 붙일 수 있습니다 (파일 그대로 내려주는 상세 엔드포인트 포함). `name`·`description`·`descriptions` 등 `{ko,en,ja,zh-TW}` 형태의 다국어 객체가 지정한 언어의 문자열 하나로 평탄화됩니다.

```
GET /api/nikkes?lang=ko        → "name": "라피"
GET /api/nikkes?lang=en        → "name": "Rapi"
GET /api/favorites/200101?lang=ja
```

지원 값: `ko`·`en`·`ja`·`zh-TW`. 그 외 값이나 미지정 시 기존 4개 언어 객체 그대로 반환. 해당 언어가 없는 필드는 `ko`→`en`→첫 번째 값 순으로 폴백합니다.

### 캐시

데이터 갱신 중 버전 표식과 캐릭터 파일이 다르면 워커는 캐릭터 파일 기준으로 요청을 처리합니다. 이때 응답은 `Cache-Control: no-store`이며 다음 요청에서 버전을 다시 확인합니다. 백그라운드 갱신은 두 버전이 일치할 때만 기존 앱을 교체합니다.

워커는 지도·타워·캠페인 등 최근 공개 파일 8개와 스킬 효과 1개 레벨을 메모리에서 재사용합니다. 같은 파일의 동시 요청은 한 번만 읽으며 실패하면 다음 요청에서 다시 시도합니다. 데이터 버전이 바뀌어 앱이 교체되면 새 캐시를 사용합니다.

정적 데이터의 200 응답에 `Cache-Control: public, max-age=3600, s-maxage=86400`과 `ETag`가 붙습니다. `If-None-Match`에 쉼표로 구분한 태그 중 하나가 현재 ETag와 일치하면 원본 서버와 워커 모두 본문 없이 304를 반환합니다 — 응답은 배포 시에만 바뀌므로 캐시해도 안전합니다. 엣지 캐시 키와 `ETag`에는 데이터 버전과 워커 번들의 내용 해시가 함께 들어가, 데이터나 코드 중 하나만 배포해도 새 응답을 받습니다. 단 `/burst-assets/<revision>/…`는 경로에 ArtHub 리비전이 고정돼 있어 버전 없이 경로로만 캐시합니다. 304는 실제 200 응답에만 적용되며, 없는 경로는 항상 404입니다.

사용자 API(/api/user 및 하위 경로)는 매번 업스트림의 공개 상태를 확인합니다. 사용자 응답과 /mcp·/llms.txt 안내는 엣지와 클라이언트 모두에서 no-store이며 ETag를 발급하지 않습니다. 공개 피드(/api/codes, 스테이지 클리어 랭킹)는 엣지에서 300초간 캐시합니다.

## MCP (ChatGPT / Claude 연결)

`/mcp`는 MCP 서버입니다. ChatGPT, Claude, Cursor 같은 AI 클라이언트에 아래 URL을 넣으면 이 API를 도구로 쓸 수 있습니다. 인증은 필요 없습니다.

```
https://nikke-api.pages.dev/mcp
```

클라이언트별 연결 방법, 도구 목록, 문제 해결은 [docs/mcp.md](docs/mcp.md)에 있습니다.

자기 BlablaLink 공유 링크를 `POST /mcp/register`에 한 번 등록하면 개인 커넥터 URL(`/mcp/u/<key>`)을 받습니다 — 그 주소로 연결하면 `get_user_*` 도구가 링크 입력 없이 내 프로필을 바로 조회합니다.

자체 호스팅에서는 서버 또는 Worker의 `PUBLIC_ORIGIN`을 공개 HTTPS 주소로 설정합니다. 개인 커넥터 발급은 Cloudflare 엣지에서 지원합니다. Pages를 운영하려면 [배포 순서](docs/edge-rate-limit.md)에 따라 서비스 바인딩의 대상 Worker를 먼저 준비해야 합니다.

## API 문서

- **인터랙티브 문서 (브라우저에서 바로 테스트) → [/docs](https://nikke-api.pages.dev/docs)**
- 요청/응답 형식 전체 문서 → [API.md](API.md)
- Postman 컬렉션 → [nikke-api.postman_collection.json](nikke-api.postman_collection.json) (Import 후 `blablaid` 변수만 설정하면 `/api/user/*`도 바로 사용 가능)

## 문서 사이트

문서 사이트 → **https://nikke-api-docs.pages.dev** (MCP 연결 가이드 + 인터랙티브 API 레퍼런스, Cloudflare Pages)

AI 어시스턴트용으로 [`/llms.txt`](https://nikke-api-docs.pages.dev/llms.txt)와 [`/llms-full.txt`](https://nikke-api-docs.pages.dev/llms-full.txt)도 함께 배포됩니다.

로컬에서 실행하려면:

```bash
cd site && npm i && npm run dev
```

`npm run dev`/`build`는 먼저 실제 앱 응답 예시가 들어간 `openapi.json`과 `llms.txt` 등을 생성합니다(`site/scripts/`). 데이터는 `NIKKE_DATA_DIR`(없으면 `data/dist`, 그다음 `test/fixtures/dist`)을 쓰므로, 실데이터로 빌드하려면 `npm run fetch:data`를 먼저 실행하세요. 빌드 환경변수: `VITE_API_BASE`(API 주소, 기본은 엣지), `VITE_SITE_URL`(canonical 기준 주소), `VITE_BASE`(하위 경로에 배포할 때).

### 배포 (Cloudflare Pages)

`.github/workflows/pages.yml`이 `main` push 때 프로덕션, 이 레포에서 연 PR마다 미리보기를 배포합니다. 처음 한 번만 설정이 필요합니다.

1. Cloudflare 대시보드 → Workers & Pages → 만들기 → Pages → **Direct Upload**로 프로젝트 `nikke-api-docs`를 만듭니다(이름을 바꾸면 레포 변수 `DOCS_PAGES_PROJECT`에 그 이름을 넣습니다). 프로덕션 브랜치는 `main`.
2. API 토큰 만들기 → **Cloudflare Pages: Edit** 권한 토큰을 발급합니다.
3. 레포 Settings → Secrets and variables → Actions에 시크릿 `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`를 넣습니다.
4. 커스텀 도메인을 쓰면 Pages 프로젝트에 연결하고, 레포 변수 `DOCS_SITE_URL`에 그 주소(예: `https://docs.example.com/`)를 넣습니다. canonical·sitemap·llms.txt가 이 주소를 씁니다.

시크릿이 없으면 빌드만 하고 배포는 건너뜁니다(포크 PR도 동일).

## 문의

문의나 요청사항은 **leegunwoo0325@gmail.com**으로 보내주시거나 **[Issues](https://github.com/leegunwoooo/nikke-api/issues)** 기능을 활용해주시면 감사하겠습니다.
