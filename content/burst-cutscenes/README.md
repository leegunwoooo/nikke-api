# 버스트 컷신 URL 목록

[ArtHub](https://github.com/Talors1225/arthub-viewer-web)의 공개 니케 리소스에서 버스트 컷신 URL 메타데이터를 가져옵니다. 원본 Spine·이미지·음성 파일은 이 저장소에 보관하지 않습니다. 합성 뷰어가 요청하면 목록에 등록된 리소스만 중계하고 기존 엣지 캐시를 사용합니다. 원본 게임 콘텐츠의 권리는 © SHIFT UP / Level Infinite에 있습니다.

- 원본 목록: [`nikki/nikki_chars.json`](https://github.com/Talors1225/arthub-viewer-web/blob/dba1ebc764ffd74722afe6ef2acf411931abf47c/nikki/nikki_chars.json)
- 고정 revision: `dba1ebc764ffd74722afe6ef2acf411931abf47c`
- 실제 호스트: `https://pub-bdd986c6ec274f53b01df62ac49e02e2.r2.dev/nikki/spine_carved/`
- 검증: 2026-11-06, 230개 리소스의 atlas·Spine 스켈레톤 전체 파싱·버스트 트랙·전체 texture 페이지 HTTP 응답 확인

## 수록 범위

2026-11-06의 니케 API SSR 177명 중 174명의 기본 버스트가 수록되어 있습니다. 벨로타 : 펌킨 위치(`c063_00_skillcut`, [2026-10-08 출시](https://nikke.gg/characters/belorta-pumpkin-witch/))와 신데렐라의 글라스 커트시(`c511_03_skillcut`)도 있습니다.

| 캐릭터 | 현재 버스트 목록 |
|---|---|
| 마리안 : 퀸 (`19`) | 미수록 |
| 홍련 : 신살 (`472`) | 미수록 — 원본에는 스탠딩만 있음 |
| 라푼젤 : 생츄어리 (`473`) | 미수록 — 원본에는 스탠딩만 있음 |

`null`은 **이 목록에 해당 외형의 컷신이 없다는 뜻**입니다. 게임에 컷신이 없거나 기본 외형을 재사용한다는 판정이 아닙니다. 업데이트는 BlablaLink의 일일 데이터 동기화와 별개입니다. ArtHub 목록의 마지막 수정은 2026-10-17이며, 저장소 전체의 수정일과 다릅니다.

## 갱신

```sh
npm run sync:burst -- <검토한-ArtHub-40자리-commit-SHA>
npm test
npm run typecheck
npm run emit:pages-worker
```

인자 생략 시 스크립트에 고정된 revision을 검증합니다. 원본의 `resourceType: skill` 중 알려진 버스트 파일명만 선택하고, 리소스 ID와 코스튬 인덱스로 연결합니다. 코드 번호가 같아도 스탠딩·전투 모델을 버스트로 취급하지 않습니다. 오타가 있는 실제 파일명, 스킨 번호가 생략되거나 뒤에 붙는 파일명, 기존·catalog 중복을 처리합니다. 알 수 없는 이름은 제외하며, 동일 우선순위 중복과 합성 레이어는 수동 검토가 필요해 실패합니다.

모든 atlas 페이지와 skeleton을 읽어 Spine 4.1 런타임으로 파싱하고, 버스트 애니메이션 트랙과 각 파일의 존재를 확인한 뒤에만 `catalog.json`을 교체합니다. 파일명이 특이한 레드 후드 기본 외형과 에밀리아 클럼지 메이드는 개별 검증한 매핑을 사용합니다. 실패한 갱신은 기존 목록을 덮어쓰지 않습니다. 변경된 URL 목록과 누락 항목을 검토하고 이 문서의 수록 범위를 함께 갱신합니다. 원본 호스트가 바뀌면 스크립트의 `BURST_ASSET_BASE`도 확인해야 합니다.

`@esotericsoftware/spine-core`와 `spine-webgl`은 개발 의존성이며 [Spine Runtimes 라이선스](../../viewer/SPINE-LICENSE.txt)를 따릅니다. 검증은 Node에서 실행하고, 재생 런타임은 `npm run build:burst-player`로 브라우저용 파일에 번들링합니다. 워커는 생성한 플레이어 코드를 전달하며 Spine 파싱·렌더링은 브라우저에서 수행합니다. 플레이어 소스 변경 시 생성물도 커밋하며 CI에서 일치 여부를 검사합니다.

목록은 워커 번들에 포함됩니다. 기존 `data/dist`를 그대로 사용하며, `content/burst-cutscenes/` 변경은 워커 배포 대상입니다. API 요청 중에 ArtHub를 호출하지 않습니다. 외부 파일 자체의 가용성은 해당 호스트에 의존합니다.

2026-11-06에 Range GET으로 확인한 R2 CORS는 `https://talors1225.github.io`를 허용하고 `https://nikke-api.pages.dev`는 허용하지 않았습니다. `viewerUrl`은 자체 합성 뷰어를 열며, `/burst-assets/<revision>/<id>/<파일명>`으로 정확히 등록된 리소스만 읽습니다. 이 경로는 임의 URL이나 다른 파일을 중계하지 않습니다. 원본 URL과 원본 뷰어는 계속 `atlas`·`skeleton`·`textures`·`source.viewerUrl`에 남습니다.

## 배경 합성

`playback`은 하나의 컷신에 필요한 재생 구성을 제공합니다. 원본에 `all_skillcut`·`skillcut_1_all` 같은 통합 애니메이션이 있으면 우선 선택합니다. 아래 6개는 같은 스켈레톤 안에서 배경과 본체의 애니메이션이 나뉘므로 함께 재생합니다.

| 리소스 | 배경 | 본체 |
|---|---|---|
| `c063_00_skillcut` | `bg_skillcut_1` | `skillcut_1` |
| `c103_00_skillcut` | `bg_skillcut_1` | `skillcut_1` |
| `c170_04_skillcut` | `bg_skillcut_1` | `skillcut_1` |
| `c513_01_skillcut` | `skill_cut_bg` | `skill_cut` |
| `catalog-c852_00_skillcut` | `skillcut_bg` | `skillcut` |
| `c872_skillcut_00` | `bg_skillcut_1` | `skillcut_1` |

배경 애니메이션에는 캐릭터 슬롯을 숨기는 키가 있으므로 한 Skeleton의 트랙에 중첩하지 않습니다. atlas·텍스처·SkeletonData를 공유하는 독립 Skeleton을 같은 시간·카메라로 그려 하나의 화면을 만듭니다. 플레이어의 재생·정지·탐색은 모두 함께 동작합니다. 화면은 내보낸 스켈레톤 영역을 기준으로 고정하며, 영역 밖의 이동 효과 때문에 화면 전체가 축소되지 않도록 자릅니다. 게임의 카메라·후처리·음성까지 복원한 영상은 아닙니다.

## 재생 트랙 수동 교정

`animation` 이름만으로는 빈 트랙·병렬 레이어·대체 변형을 구분할 수 없습니다. 전수 슬롯 검증(전 구간 커버리지 + 슬롯 겹침 분석)으로 확인한 결과, 슬롯이 겹치지 않는(`<15%`) 복수 트랙은 **같은 씬의 병렬 레이어**이며 본체 위에 같이 그려야 하고, 슬롯이 크게 겹치는 트랙은 **대체 변형**이라 하나만 재생합니다. 교정된 23개는 `scripts/burst-cutscenes.ts`의 `BURST_OVERRIDES`에 있고 갱신 시에도 유지됩니다. `extraLayers`는 본체 위에 같은 시간축으로 덧그리는 트랙이며, 길이가 본체와 달라도 됩니다(끝나면 그 슬롯은 사라짐).

그 후 ArtHub 목록이 `compositeLayers` 메타데이터를 추가하면서, 메타가 있는 항목은 수동 추정 대신 출처의 레이어 계획을 그대로 씁니다. `compositeLayers`는 각 레이어의 재생 트랙(`animationMap`), z순서(`drawOrder` — 음수는 본체 뒤, 양수는 앞), 위치·크기(`previewTransform` = `[x, y, scale]` 스켈레톤 공간)를 담고, 카탈로그의 `composite`/`compositeMain`으로 저장됩니다. `compositeMain`이 있는 항목은 `BURST_OVERRIDES`보다 메타데이터가 우선입니다.

| 리소스 | 문제 | 재생 구성 |
|---|---|---|
| `c105_00_skillcut` | `skillcut_1` 전체 빈 트랙 | `skillcut_2` |
| `c234_00_skillcut` | `skillcut_1` 사실상 빈 트랙(1슬롯) | `skillcut_2` |
| `c016_00_skillcut` | 본체가 `_2`인데 `_1` 선택 + `_3` 레이어 누락 | `_2` + `_1`,`_3` 오버레이 |
| `c017_01_skillcut` | `_2`가 본체인데 `_1` 선택 | `_2` + `_1` 오버레이 |
| `c073_00_skillcut` | 동일 | `_2` + `_1` |
| `c093_skillcut` | `_0`이 본체(길이 다른 `_1`은 소형 레이어) | `_0` + `_1` |
| `c191_02_skillcut` | `_1` 빈 트랙 | `_2` + `_1` |
| `c200_00_skillcut` | `_2` 레이어 누락 | `_1` + `_2` |
| `c223_01_skillcut` | `_1` 빈 트랙 + `_3` 레이어 | `_2` + `_1`,`_3` |
| `c225_00_skillcut` | `skillcut_3`(15슬롯) 레이어 누락 | `skillcut_all` + `_3` |
| `c262_00_skillcut` | `_0`이 본체 | `_0` + `_1` |
| `c262_01_skillcut` | `_2` 레이어 누락 | `_1` + `_2` |
| `c281_02_skillcut` | `_1` 빈 트랙 | `_2` + `_1` |
| `c315_00_skillcut` | `_2` 후반 이펙트 레이어 미반영 | `_1` + `_2` |
| `c331_00_skillcut` | `_1` 빈 트랙 | `_2` + `_1` |
| `c355_00_skillcut` | `_2` 레이어 누락 | `_1` + `_2` |
| `c411_00_skillcut` | `_1` 빈 트랙 + `_3` 레이어 | `_2` + `_1`,`_3` |
| `c470_02_skillcut` | `_2` 레이어 누락 | `_1` + `_2` |
| `c580_01_skillcut` | `_1` 빈 트랙 + `_3` 오버레이 | `_2` + `_3` |
| `c582_00_skillcut` | `_0`이 본체 | `_0` + `_1` |
| `c620_00_skillcut` | `_2` 레이어 누락 | `_1` + `_2` |
| `c833_00_skillcut` | `_1` 빈 트랙 | `_2` + `_1` |
| `c871_00_skillcut` | `_1`이 전반 빈 후반 날개/이펙트 레이어 | `_0` + `_1` |

슬롯이 15% 이상 겹치는 복수 트랙(`c353`의 `_1`~`_8`, `c094`의 `_OFF` 계열 등)은 대체 변형으로 판정해 단일 트랙을 유지했습니다. 또한 일부 스켈레톤(`c102`·`c210`·`c231`)은 attachment가 `default`가 아닌 명명 스킨(`00` 등)에 있어 `setSkin` 없이는 모든 슬롯이 비어 있습니다. 뷰어와 동기화 검증은 attachment가 없으면 스킨을 적용합니다.

## 공식 시연 영상에서 버스트 GIF 등록

API 저장소 루트에서 오디오가 없는 로컬 MP4·MOV·WebM·MKV와 FFmpeg, ffprobe를 사용합니다. `ffprobe -v error -show_entries stream=codec_type,width,height -of json ./demo.mp4`로 영상 전용 스트림인지 먼저 확인하세요. URL은 출처 표기에만 씁니다. 실행 파일이 PATH에 없으면 `--ffmpeg <경로>`, `--ffprobe <경로>`로 각각 지정합니다.

1. [video-presets.json](video-presets.json)에 키별로 원본 너비와 높이, 초 단위 구간과 원본 픽셀 기준 `crop`을 기록합니다. 예시는 `"999_0": { "width": 1920, "height": 1080, "start": 12.25, "end": 15.75, "crop": [960, 960, 480, 0] }`입니다. 배열 순서는 너비, 높이, 왼쪽에서의 거리, 위에서의 거리입니다. 전체 화면을 확인해 크롭이 필요 없을 때만 `"crop": "full"`을 명시합니다. ffprobe로 읽은 첫 영상 스트림의 해상도가 설정과 다르면 미리보기와 등록을 모두 중단합니다.
2. 두 저장소 밖의 기존 폴더에 새 GIF 이름으로 미리보기를 만듭니다. 미디어의 `burst-gif/`와 그 하위 폴더, 기존 파일 경로는 사용할 수 없습니다. 신규 키는 제목, 공개 URL, 공식 채널을 두 명령 모두에 넣습니다. 기존 키는 세 옵션을 모두 생략하면 README의 기존 링크와 채널 표기를 유지합니다.
3. 모든 프레임에서 NIKKE 로고, 이름 카드, 베타 안내 문구와 다음 장면이 없는지 직접 확인합니다. 특히 처음과 끝의 전환 프레임을 한 장씩 확대해 화살표, 테두리 등 장식 잔상도 확인합니다. 남아 있으면 구간이나 크롭을 바꾸고 새 파일로 다시 검토합니다. `522_0`은 첫 두 프레임의 붉은 화살표 잔상을 제외하기 위해 시작을 42.6초에서 42.7초로 옮겼습니다.
4. 전체 화면과 크롭 모두 검토를 마친 뒤 미리보기의 SHA-256과 `--confirm-no-logo-name-card-or-notice`를 함께 전달해 전 프레임에 세 표기가 없음을 확인합니다. 스크립트는 재생성 결과의 바이트 일치 여부를 검사합니다. 화면 표기를 자동 검출하지 않습니다.

```sh
npx tsx scripts/import-burst-video.ts --media ../nikke-api-media --key 999_0 --input ./demo.mp4 --title "영상 제목" --url "https://example.org/demo" --channel "YouTube · 공식 채널명" --preview ../review.gif
npx tsx scripts/import-burst-video.ts --media ../nikke-api-media --key 999_0 --input ./demo.mp4 --title "영상 제목" --url "https://example.org/demo" --channel "YouTube · 공식 채널명" --reviewed-all-frames "검토한_SHA256" --confirm-no-logo-name-card-or-notice
```

- 첫 영상 스트림에서 선택 영역을 20fps, 512×512로 변환하고 검정 여백을 넣습니다. 20,000,000바이트를 넘으면 등록하지 않습니다.
- `530_0`은 608×1080에서 왼쪽 24px, 위 114px, 아래 334px를 잘라 일부 장면의 머리 위쪽과 하체도 잘립니다. 나머지 세 키는 1920×1080에서 양옆 어두운 영역을 각각 380px, 아래를 86px(`522_0`, `34_0`) 또는 104px(`280_2`) 잘라 하단 의상과 효과 일부가 제외됩니다. `280_2`는 다음 장면이 들어온 마지막 0.05초도 제외했습니다.
- 미디어의 `burst-gif/`와 README 공식 시연 영상 표, API의 `video-gifs.json`과 `manifests/burst-gif-manifest.json`을 함께 갱신합니다. 권리자 표기는 미디어 README의 공통 표기를 따릅니다. 중단되면 같은 인자로 다시 실행하세요. 가져오기와 렌더링은 동시에 실행하지 마세요.
- `video-gifs.json`에 등록한 키는 전체·개별·샤드 렌더와 병합에서 우선 보존합니다. 나머지만 ArtHub Spine으로 렌더합니다. 카탈로그에 없는 옛 키는 자동 등록하지 않습니다.
- 가져오기는 기존 `version.ref`를 유지합니다. 미디어 GIF와 README를 먼저 게시한 뒤 해당 커밋의 깨끗한 미디어 작업트리에서 모든 GIF가 있는지 확인합니다. API 루트에서 `npx tsx scripts/render-burst-gifs.ts --out ../nikke-api-media/burst-gif --resync`로 크기와 미디어 HEAD를 반영하고, 등록 목록과 manifest를 함께 게시합니다.
