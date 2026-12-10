# 영상에서 옮긴 `library` 스토리

CDN에도 커뮤니티 기록([Nikke Forbidden Library](https://github.com/VoMiRin/Nikke-Forbidden-Library))에도 아직 없는 스토리 대본을 임시로 보관하는 폴더입니다. 빌드할 때 `library` 카테고리에 합쳐져 API와 MCP로 제공되며, CDN이나 커뮤니티 기록에 같은 이야기가 올라오면 빌드에서 자동으로 빠집니다. 파일의 대사가 절반 이상 겹치면 파일 전체가, 장면의 대사가 90% 이상 겹치면 그 장면이 빠집니다.

현재 이전에 보관하던 **MARIA-n**(1·2부 및 에필로그)과 **SKY ON THE ROCK**은 모두 커뮤니티 기록(`event_stories`)에 수록되어 참조 버전으로 전환되었으므로, 현재 이 폴더에 남아 있는 영상 OCR 대본은 없습니다.

## 형식

새 미수록 스토리를 임시로 추가할 때는 아래 형식의 JSON 파일을 둡니다.

```json
{
  "collection": "묶음 이름 (감상 순서의 제목과 같아야 연결됨)",
  "libraryCategory": "event_stories",
  "sourceVideo": "원본 영상 주소",
  "scenes": [{ "groupId": "lib_*", "name": "장면 이름", "lines": [] }]
}
```

`lines[]`는 `/api/scenes/:groupId` 응답과 같습니다. `window`는 `Speech`, `Self`(지휘관 대사), `Narration`, `Choice`이고, 화자 코드와 음성은 없습니다.
