# MCP 연결 가이드

nikke-api는 `/mcp`에서 [MCP(Model Context Protocol)](https://modelcontextprotocol.io) 서버를 제공합니다. ChatGPT, Claude 같은 AI 클라이언트에 연결하면 니케 캐릭터·스토리·소장품·유저 데이터를 대화 중에 바로 조회할 수 있습니다.

```
https://nikke-api.pages.dev/mcp
```

- 인증이 없습니다. URL만 넣으면 됩니다.
- 세션을 저장하지 않는 Streamable HTTP 방식입니다. SSE 전용 주소는 따로 없습니다.
- 2025년 프로토콜(`initialize` 방식)과 2026-07-28 프로토콜(요청마다 `_meta` 봉투를 붙이는 방식)을 같은 주소에서 모두 받습니다.
- URL은 반드시 `/mcp`로 끝나야 합니다. 끝에 `/`를 붙이지 마세요.

> 각 서비스의 메뉴 이름과 위치는 자주 바뀝니다. 아래 경로가 화면과 다르면 "커넥터", "MCP", "개발자 모드" 같은 이름의 메뉴를 찾아보세요.

## 목차

- [개인 커넥터](#개인-커넥터--자기-프로필-바인딩)
- [Claude (웹·데스크톱 앱)](#claude-웹데스크톱-앱)
- [Claude Code](#claude-code)
- [ChatGPT](#chatgpt)
- [Cursor](#cursor)
- [VS Code (GitHub Copilot)](#vs-code-github-copilot)
- [원격 MCP를 지원하지 않는 클라이언트](#원격-mcp를-지원하지-않는-클라이언트)
- [연결 확인](#연결-확인)
- [제공 도구](#제공-도구)
- [문제 해결](#문제-해결)

## 개인 커넥터 — 자기 프로필 바인딩

BlablaLink 공유 링크를 한 번 등록하면, `get_user_*` 도구에서 링크 입력을 생략할 수 있는 개인 URL을 받습니다.

```
POST https://nikke-api.pages.dev/mcp/register
Content-Type: application/json

{"url": "https://www.blablalink.com/user?openid=<공유 링크의 openid>"}
→ {"key": "u_…", "url": "https://nikke-api.pages.dev/mcp/u/u_…"}
```

반환된 URL을 아래 가이드의 공용 `/mcp` 주소 대신 커넥터에 넣으면 됩니다. 등록되는 건 공개 프로필의 openid뿐이고 게임 토큰은 저장되지 않습니다. 링크가 실제 프로필로 조회되는지 확인한 뒤 발급되며, 등록과 개인 커넥터 연결은 각각 접속 IP 기준 분당 60회로 제한됩니다. 등록 JSON은 최대 4,096바이트, `url`과 `blablaid`는 각각 최대 1,024자(JS UTF-16 기준)입니다. 사용자 도구는 업스트림에서 현재 공개된 데이터를 조회합니다. 자체 호스팅의 공개 연결 및 안내 주소는 서버 설정 `PUBLIC_ORIGIN`에서 가져옵니다.

## Claude (웹·데스크톱 앱)

개인 계정(Free·Pro·Max)은 이렇게 추가합니다.

1. **설정 → 커넥터**에서 **커스텀 커넥터 추가**를 누릅니다.
2. 이름(예: `NIKKE`)을 정하고, URL에 `https://nikke-api.pages.dev/mcp`를 넣습니다.
3. OAuth 설정은 비워 두고 **추가**를 누릅니다.
4. 대화 입력창의 **+** 메뉴에서 커넥터를 켜고 질문합니다.

- Free 플랜은 커스텀 커넥터를 하나만 추가할 수 있습니다.
- Team·Enterprise는 조직 관리자가 **조직 설정 → 커넥터**에서 먼저 추가해야 하고, 그다음 멤버가 각자 연결합니다.
- Claude는 내 PC가 아니라 Anthropic 서버에서 이 주소로 접속합니다. 그래서 로컬 주소(`localhost`)는 쓸 수 없습니다.

공식 문서: [Custom connectors](https://claude.com/docs/connectors/custom)

## Claude Code

```bash
claude mcp add --transport http nikke https://nikke-api.pages.dev/mcp
```

- 기본은 현재 프로젝트에만 추가됩니다. 모든 프로젝트에서 쓰려면 `--scope user`를 붙입니다.
- `claude mcp list`로 연결 상태를 확인하고, 세션 안에서는 `/mcp`로 도구 목록을 볼 수 있습니다.

## ChatGPT

ChatGPT는 개발자 모드에서 커스텀 MCP 서버를 연결합니다. 무료 플랜에서는 쓸 수 없고, Business·Enterprise는 관리자가 커스텀 커넥터를 허용해야 할 수 있습니다.

1. **설정 → 앱 및 커넥터 → 고급 설정**에서 **개발자 모드**를 켭니다.
2. 커넥터 화면에서 **만들기**를 누릅니다.
3. 이름(예: `NIKKE`)과 설명을 적고, URL에 `https://nikke-api.pages.dev/mcp`를 넣습니다.
4. 인증은 **없음**을 고르고, 신뢰 확인에 체크한 뒤 만듭니다.
5. 새 대화에서 **+ → 더보기 → 개발자 모드**를 고르고 이 커넥터를 켭니다.

이 서버의 도구는 모두 조회 전용이라 데이터를 바꾸지 않습니다.

## Cursor

`~/.cursor/mcp.json`(모든 프로젝트) 또는 프로젝트의 `.cursor/mcp.json`에 추가합니다.

```json
{
  "mcpServers": {
    "nikke": {
      "url": "https://nikke-api.pages.dev/mcp"
    }
  }
}
```

## VS Code (GitHub Copilot)

프로젝트의 `.vscode/mcp.json`에 추가한 뒤, Copilot Chat을 에이전트 모드로 바꿔서 씁니다.

```json
{
  "servers": {
    "nikke": {
      "type": "http",
      "url": "https://nikke-api.pages.dev/mcp"
    }
  }
}
```

## 원격 MCP를 지원하지 않는 클라이언트

로컬(stdio) MCP 서버만 받는 클라이언트는 [`mcp-remote`](https://www.npmjs.com/package/mcp-remote)로 원격 주소를 감싸서 연결합니다. Node.js가 필요합니다.

```json
{
  "mcpServers": {
    "nikke": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://nikke-api.pages.dev/mcp"]
    }
  }
}
```

## 연결 확인

**MCP Inspector**로 브라우저에서 도구를 직접 호출해 볼 수 있습니다.

```bash
npx @modelcontextprotocol/inspector
```

Transport를 `Streamable HTTP`로 고르고 URL을 넣은 뒤 **Connect → Tools → List Tools**를 누릅니다.

**curl**로는 이렇게 확인합니다. 응답은 SSE 형식(`event: message` / `data: {...}`)으로 옵니다.

```bash
curl -X POST https://nikke-api.pages.dev/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## 제공 도구

| 도구 | 하는 일 |
|------|---------|
| `search_nikkes` | 캐릭터 검색 (이름·속성·클래스·버스트·기업·무기·레어) |
| `get_nikke` | 캐릭터 상세: 스킬(Lv10 기준), 배경, 스쿼드, CV, 호감도 씬, 애장품 스토리. 레벨별 스탯·음성·코스튬·스킬 강화 비용(`skillCosts`) 등은 `include`로 추가 (예: `["statsPerLevel"]`). 이름이 정확히(공백·대소문자 무시, 전 언어) 일치하는 캐릭터가 있으면 그 캐릭터를 반환하고 나머지 후보는 `alsoMatched`로 알려줍니다. 부분 일치만 있으면 후보 목록이 옵니다 |
| `get_nikke_burst` | 전용 Spine 없이 GIF만 있으면 `burstViewerUrl`을 우선 사용. 외형별 버스트 리소스, `playback.layers`와 배경·캐릭터를 함께 재생하는 `viewerUrl`, 미리 렌더된 컷신 `gif` URL (jsDelivr, 없는 스킨은 생략). 통합 애니메이션 우선, 분리형은 독립 Skeleton을 같은 시간·좌표로 합성. `voice.burst`/`ready`/`full`에 외형별 버스트 대사와 한국어 음성 URL (뷰어가 컷신과 함께 재생). 미수록은 `null`. `get_nikke`의 `include: ["burstCutscene"]`로도 기본 컷신 조회 가능 |
| `get_nikke_spine` | 전용 Spine 없이 GIF만 있으면 `burstViewerUrl` 제공. 기본 외형·코스튬별 스탠딩·사격·엄폐 Spine 리소스와 `burstCutscene`. 각 `stand.gif`(idle)와 `stand.gifs`(idle·action 터치 리액션 등 렌더된 전체 맵)에 미리 렌더된 로비 애니메이션 GIF URL (없는 스킨은 생략) |
| `search_scenes` / `get_scene` | 스토리 씬 검색 / 대본 읽기 (한국어, 호감도·애장품·`library` 스토리 포함. 기본은 화자·대사만, 선택지에는 `window`·`chosen`·`branch` 표시 — 음성·아이콘 URL은 `includeMedia`. `window:"SubScenario"`는 컷신 연출 마커로 `text`가 null이며 읽기 출력에서는 빠지고 `includeMedia`로만 보임. `/api/lines`의 `line`은 이 마커를 포함한 씬 `lines[]` 위치 그대로. 대사의 `@UserName`은 지휘관 이름 자리표시자) |
| `list_events` / `get_event` | 스토리 이벤트 목록 / 에피소드 씬 목록 |
| `search_favorites` / `get_favorite` | 애장품·소장품 목록(애장품 주인 포함, 니케 이름으로 필터) / 레벨별 스탯·스킬 |
| `get_user_profile` | 유저 프로필 (BlablaLink 공유 링크로 조회) |
| `get_user_nikkes` / `get_user_nikke` | 유저 보유 니케 목록(레벨·전투력·돌파·코어, 전투력순. 길면 `offset`으로 이어 받기) / 한 캐릭터의 육성 상태. 이름이 정확히 일치하면 그 니케를 반환하고 나머지 버전은 `alsoMatched`로 알려줍니다 |
| `get_user_nikke_builds` | 유저 보유 니케 여러 명의 육성 상태를 한 번에. `nikkes`를 생략하면 보유 전원을 전투력순으로 줍니다. 1명씩 여러 번 호출하면 조회 제한에 걸리므로 이쪽을 씁니다. 찾지 못한 이름은 `notFound`, 후보가 여럿이면 `ambiguous`로 알려줍니다. 일부 항목만 필요하면 `fields`(예: `character.name,favoriteItem`)로 응답을 줄일 수 있습니다 |
| `get_user_roster` | 유저 보유 니케 **전원** (서버별 name_code·레벨·전투력·돌파·코어로 축약 — 5개 서버 순회, `area`로 한 곳만 지정 가능). 장비·옵션 등 원시 필드 전체는 REST `/api/user/:id/roster`에서 |
| `get_stage_lineups` | 스테이지 클리어 라인업 랭킹 — 공개(opt-in)된 플레이어들의 클리어 스쿼드 (크로스서버, 라이브). `sort` low(기본)/high, `nikke`로 특정 캐릭터 포함 라인업만 필터. 스테이지는 id 또는 `'44-36'` 번호로 지정 (`api_get /api/stages`로 조회). `area` 생략 시 조회 계정 서버 |
| `get_redeem_codes` | CDK 리딤 코드 목록 (공개 라이브, 세션 불필요) — 코드·대상 서버·유효기간·현재 사용 가능 여부(`active`) |
| `api_get` | `/api/maps?chapter=50&mode=Normal`의 지도 ID로 `/api/maps/fcbg_cityforest_013`과 하위 `/relics`, `/gates`, `/switches`, `/stages` 조회. `/api/towers`의 stage_id로 `/api/towers/10001/enemies`, `/waves`, `/battle`, `/rewards` 조회 |
| `api_get` | `/api/raids/seasons?kind=solo`에서 받은 ID로 `/api/raids/solo-1000045/bosses` 조회. `/api/overload/options`, `/api/overload/costs`, `/api/outpost/levels?level=1` 지원 |
| `api_get` | `/api/stages/50-36/enemies`에서 비공식 한국어명 `nameKo`, 분류 `ko`, 이미지 `imageUrl`을 조회하고, 얻은 ID로 `/api/monsters/4520060131/stages` 역조회. 모델의 `imageFallback: true`는 대체 이미지입니다. 같은 스테이지의 `/waves`, `/battle`, `/rewards`와 `/api/monster-models`, `/api/monster-models/452006`도 지원합니다. 목록은 `limit`, `offset`으로 나눠 읽습니다. |
| `api_get` | `/api/effect-nikkes?effects=1,2&level=1`로 두 효과를 모두 가진 니케와 근거 스킬 조회. `/api/meta/effect-enums`의 한국어 분류명도 사용 가능. 애장품 교체 조건은 matches에서 확인 |
| `api_get` | `/api/arena`, `/api/arena/rewards`, `/api/infra-core`, `/api/consumables`, `/api/boost-buffs`에서 설정과 조건을 조회합니다. 효과 연결은 `/api/skills/1012201/chain`, 증분 동기화는 `/api/catalog/changes?table=skills`, 계수 이력은 `/api/catalog/history?table=skills&key=1010301&field=/skill_value_data/0/skill_value`로 조회합니다. 몬스터·엄폐물·강화 수치, ID 역참조, 효과 사전과 결측 정보도 지원합니다. 예시 경로는 `/api/monsters/1120010111/stats?Lv=1`, `/api/references/111001`, `/api/meta/coverage`입니다. [전투 원본·내부 테이블·메타데이터](https://github.com/leegunwoooo/nikke-api/blob/main/API.md#전투-원본과-내부-테이블)도 지원합니다. 예시 `{ "path": "/api/skills?characterId=201001&limit=3" }`. 레벨별 효과는 `/api/skills/2010101/effects?level=10`, 효과 역조회는 `/api/effects?functionId=201010101`입니다. 과거 수집본은 `/api/meta/manifest`의 `history`에서 ID를 골라 `?snapshot=아이디`를 붙입니다. 전용 도구가 없는 조회: 스테이지, 코스튬, 장비, 큐브, 아바타, 필터 값, 기록실(archives), 유실물(`relics`), 원본 테이블, `/api/nikkes/:id/spine.gif`·`/api/nikkes/:id/burst.gif`(리다이렉트는 `{redirect}`로 반환) (`/api/user`와 `/api/stages/:id/lineups`는 막혀 있음. 전용 도구 사용) |
| `search` / `fetch` | 캐릭터·이벤트·씬·소장품 통합 검색 / id로 문서 가져오기 (ChatGPT 커넥터 규격, id 형식 `nikke:201601`·`event:event_claymore`) |
| `read_event` | 이벤트 하나의 대본 전체를 에피소드 순서대로 (`화자: 대사`). 요약·다시 들려주기용. 긴 이벤트는 여러 페이지로 오니 `truncated.nextOffset`으로 이어 받습니다 |
| `search_lines` | 한 줄당 한 건. `compact: true`로 장면 설명을 빼고 `groupId`, `line`, `speaker`, `text`만 받습니다. `exactSpeaker`로 이격 제외, `withSpeaker`로 같은 씬의 다른 화자 지정. 화자와 문장부호 검색 가능 |
| `get_character_voice` | 한국어 `speaker`의 씬별 표본, 호칭·말끝 빈도 추정. `family` 기본 false. 이격 전체 이름(`라피 : 레드 후드`)은 그 이격의 호감도 씬만 집계. `withSpeaker`는 바로 앞 줄 화자 |
| `list_snapshots` / `get_snapshot` | 관측 버전 목록과 캐릭터별 수치. 목록의 문자열 `id`와 숫자 `nikke` 사용 |
| `compare_snapshots` | `from`·`to` 버전 사이의 변경 필드. 기본 최근 두 버전 |
| `search_voice_actors` / `get_voice_actor` | 원본 다국어 표기 검색과 배역 목록. `search_nikkes`에서도 `cv`와 음성 언어 `voiceLang` 사용 가능 |
| `get_cv_history` | 캐릭터 숫자 ID별 첫 관측과 성우 표기 변경. 실제 교체 여부는 별도 확인 |
| `search_recruitments` | 한국 공지의 기간·캐릭터별 확률(%)·출처. `year`는 시작 연도, `rerun`은 수록된 앞선 기록 기준 |
| `get_data_changes` | 직전 배포 이후 신규 캐릭터·씬·추가 대사 수. `limit`·`offset` 지원 |
| `nikke_appearances` | 캐릭터가 나오는 씬과 이벤트를 대사 수 순으로 조회합니다. 다음 페이지부터 `includeEvents: false`로 반복되는 이벤트 집계를 생략할 수 있습니다. `truncated.nextOffset`은 씬 기준입니다. |
| `compare_nikkes` | 2–4명의 프로필·스킬을 한 번에 (이름이 정확히 맞는 캐릭터 우선) |
| `story_route` / `next_story` | 스토리 감상 순서 (커뮤니티 가이드 기준, 50챕터까지. 가이드에 없는 애장품 스토리는 맨 끝) / 지금 진행 위치에서 다음에 볼 스토리 |

- 모든 도구는 기본으로 한국어(`lang=ko`)로 응답합니다. 다른 언어는 `lang`에 `en`·`ja`·`zh-TW`를 넣습니다.
- 리소스도 제공합니다: `nikke://filters`(필터 값 전체), `nikke://nikke/{id}`(캐릭터 상세, id 자동완성 지원). Claude에서 컨텍스트로 첨부할 때 씁니다.
- 이격은 원본과 묶여서 검색됩니다. `홍련`을 찾으면 `홍련 : 흑영`·`홍련 : 신살`도 나오고, 호감도 씬·대사 검색·등장 씬도 같은 묶음으로 찾습니다. 끄려면 `family: false`.
- 필터는 영문 값만 받습니다. 한글 대응은 각 파라미터 설명에 있습니다 (예: 철갑 = `Iron`, 화력형 = `Attacker`).
- 응답이 60,000자(`read_event`는 페이지당 20,000자, `compare_nikkes`는 70,000자)를 넘으면 목록 뒤쪽을 덜어내고 `truncated`(`returned`·`omitted`·`nextOffset`)를 붙여 돌려줍니다. 나머지는 `offset`으로 이어서 받습니다. `nextOffset`이 없으면 이어 받을 수 없는 응답이니 조건이나 필드를 줄입니다.
- 유저 도구는 공유 계정으로 게임 API를 실시간 호출하므로 서버 인스턴스당 분당 30회로 제한됩니다. 장비·옵션까지 담긴 전체 로스터 원본(`/api/user/:blablaid/roster`)은 너무 무거워 REST로만 제공하고, `get_user_roster`는 축약본을 돌려줍니다.
- 유저 도구에는 BlablaLink 공유 ID나 공유 URL 전체(`https://www.blablalink.com/user?openid=...`)를 넣습니다.
- `get_user_profile`·`get_user_nikkes`·`get_user_nikke`·`get_user_nikke_builds`는 대상의 서버를 자동 감지합니다. 같은 openid가 여러 서버에 실제 계정으로 존재하면 후보 `areas`와 함께 오류가 오니 `area`(83 KR · 81 JP · 84 Global · 82 NA · 85 SEA)로 지정하세요.

질문 예시:

- "라피 : 레드 후드 스킬 정리해줘"
- "에반게리온 콜라보 이벤트 스토리 순서대로 알려줘"
- "철갑 속성 버스트 3 공격형 니케 목록"
- "BUNNY X 777 이벤트 스토리 요약해줘"
- "라피가 '방주의 영웅'이라는 말 나온 장면 찾아줘"
- "아니스가 제일 많이 나오는 이벤트 뭐야?"
- "메인 24챕터까지 깼는데 다음에 뭐 봐?"
- "이 공유 링크 유저가 가진 SSR 니케 보여줘: https://www.blablalink.com/user?openid=..."

## 문제 해결

| 증상 | 원인과 해결 |
|------|-------------|
| 연결 실패 | URL 끝이 `/mcp`인지, 끝에 `/`가 붙지 않았는지 확인합니다. |
| 브라우저로 열면 연결 안내문이 표시됨 | 정상입니다. MCP 클라이언트의 `GET`(SSE)에는 405로 응답합니다. 세션을 저장하지 않는 방식이라 `POST`만 씁니다. |
| 유저 도구가 503 `blabla credentials not configured` | 서버에 BlablaLink 조회 계정이 설정돼 있지 않습니다. 직접 배포했다면 `BLA_*` 환경변수를 설정합니다. |
| 유저 도구가 502 | 업스트림(BlablaLink) 오류이거나 조회 계정의 토큰이 만료된 경우입니다. |
| 응답에 `truncated`가 있음 | 목록이 커서 일부만 왔습니다. `truncated.nextOffset`을 `offset`으로 넣어 이어서 받습니다. |
| 유저 도구가 `rate limited — retry in Ns` | 분당 호출 한도에 걸렸습니다. 안내된 초만큼 기다린 뒤 다시 호출합니다. |

직접 배포한 서버를 쓴다면 위 URL의 도메인만 자기 주소로 바꾸면 됩니다. 로컬에서는 `npm run dev` 후 `http://localhost:3000/mcp`로 MCP Inspector에서 확인할 수 있습니다.


### 목록 정렬과 필드 선택

`search_nikkes`, `search_scenes`, `list_events`, `search_favorites`는 `sort`, `order`와 `fields`를 지원합니다. 예를 들어 `list_events`에 `{"sort":"totalLines","order":"desc","limit":5,"fields":"id,title"}`를 주면 대사가 많은 이벤트 5개를 ID와 제목만 받습니다. 전용 도구는 허용된 정렬 키와 방향만 입력받습니다. 정렬 키는 [REST 목록 정렬](https://github.com/leegunwoooo/nikke-api/blob/main/API.md#목록-정렬)과 같습니다.

`get_data_changes`, `search_lines`, `nikke_appearances`에서도 `fields`로 각 행을 줄일 수 있습니다. 등장 씬의 이벤트 집계는 별도로 `includeEvents: false`로 생략합니다. 대사를 이어 읽을 때는 `groupId,line`을 선택에 포함하세요.

### 이력 조회에서 필드 선택

`list_snapshots`, `get_snapshot`, `compare_snapshots`, `get_cv_history`, `search_voice_actors`, `search_recruitments`는 `fields`로 각 행의 필드를 선택할 수 있습니다. 예를 들어 `search_recruitments`에 `{"fields":"nikkeId,name,start"}`를 지정해도 `count`와 `offset`은 유지됩니다.

### 대사 이어 읽기와 스포일러 제한

`search_lines`에 `{"speaker":"라피","previousSpeaker":"아니스","context":2}`를 주면 직전 줄이 아니스인 결과와 앞뒤 2줄을 받습니다. `nextSpeaker`는 직후 줄을 검사합니다. 인접 화자는 이름 전체로 비교합니다. `context`는 0~5이며 1 이상이면 `compact: true`에서도 `before`와 `after`를 유지합니다. 같은 씬의 원본 순서이며 컷신 표시를 건너뛰거나 분기를 해석하지 않습니다.

`search_lines`의 `groupId`와 `line`을 `get_scene`의 `groupId`와 `around`에 넣습니다. `radius`는 기본 5입니다. 전체 대본은 `around` 없이 `limit`과 `offset`으로 읽고, 다음 요청의 `offset`에는 `truncated.nextOffset` 또는 `nextOffset`을 넣습니다. `includeMedia`를 유지하면 컷신 마커와 음성 링크도 이어집니다.

`search_scenes`, `get_scene`, `search_lines`, `nikke_appearances`, `get_character_voice`에 `maxChapter`를 지정하면 해당 장까지의 메인 스토리만 나옵니다. 호출별 옵션입니다.
