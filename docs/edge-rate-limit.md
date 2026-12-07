# Pages 공유 요청 제한기

Pages는 서비스 바인딩 `RATE_LIMIT_SERVICE`로 같은 Cloudflare 계정의 Worker `nikke-api-rate-limit`을 호출합니다. 대상 Worker가 네이티브 Rate Limiting 바인딩으로 Cloudflare 위치별 카운터를 공유합니다. 카운터는 근사치이며 전 세계를 통틀어 계산하는 단일 한도와는 다릅니다. Pages 설정에는 네이티브 Rate Limiting 바인딩이 필요 없습니다. 독립형 API Worker는 기존 네이티브 바인딩을 사용합니다.

캐시 적중에는 제한기 호출이 없습니다. KV를 사용하는 사용자 조회, 개인 커넥터 조회, 등록, 운영자 경로에는 제한을 먼저 적용합니다. 등록, 개인 커넥터, 운영자는 각각 접속 IP별 별도 버킷을 사용합니다. 한도 초과는 429와 `Retry-After: 60`으로 응답하며, KV 바인딩이 있는 배포에서 공유 제한기를 사용할 수 없으면 503을 반환합니다.

## 운영 반영 순서

1. 운영 API Pages 프로젝트와 같은 Cloudflare 계정에서 `npx wrangler@4 deploy --dry-run --config worker/rate-limit/wrangler.toml`로 번들과 제한 바인딩을 확인합니다.
2. Pages 배포보다 먼저 권한이 있는 운영자가 `npx wrangler@4 deploy --config worker/rate-limit/wrangler.toml`로 제한 Worker를 배포합니다. `workers.dev`, 프리뷰 URL, 공개 라우트 없이 동일 계정의 서비스 바인딩으로 연결합니다.
3. 운영자가 Pages 대시보드의 프로덕션 설정과 저장소의 설정을 먼저 대조합니다. KV·Analytics 바인딩, 호환성 옵션, 운영 변수와 암호화된 시크릿의 설정 여부를 확인합니다. 설정 차이와 대상 Worker 준비를 확인한 뒤 API 변경을 병합합니다. 기존 `Deploy API worker` 워크플로가 pages-proxy 디렉터리에서 Wrangler를 실행해 Pages 프로젝트를 배포하며 `pages-proxy/wrangler.toml`에 선언된 서비스 바인딩을 사용합니다. 배포 권한과 Worker 이름, 계정이 일치해야 합니다. 기본 공개 주소는 `https://nikke-api.pages.dev`입니다. 다른 공개 호스트를 사용하면 API 배포 환경의 `PUBLIC_ORIGIN`에 HTTPS origin을 지정합니다.
4. API 배포에서 서비스 바인딩이 연결된 상태를 확인합니다. 대상 Worker 교체나 제거가 필요하면 API의 이전 버전을 다시 배포한 뒤 진행합니다.

PR에서 문서 사이트 빌드만 실행하려면 PR 본문에 `[skip docs preview]`를 넣습니다.

[Pages 서비스 바인딩](https://developers.cloudflare.com/pages/functions/bindings/#service-bindings) · [Workers Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)

