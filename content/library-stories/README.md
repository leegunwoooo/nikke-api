# 영상에서 옮긴 `library` 스토리

CDN에도 커뮤니티 기록([Nikke Forbidden Library](https://github.com/VoMiRin/Nikke-Forbidden-Library))에도 아직 없는 스토리 대본을 임시로 보관하는 폴더입니다. 빌드할 때 `library` 카테고리에 합쳐져 API와 MCP로 제공되며, CDN이나 커뮤니티 기록에 같은 이야기가 올라오면 빌드에서 자동으로 빠집니다. 파일의 대사가 절반 이상 겹치면 파일 전체가, 장면의 대사가 90% 이상 겹치면 그 장면이 빠집니다.

| 파일 | 내용 | 영상 |
|---|---|---|
| `acpu-ho-ho-hold-it-1.json` | A.C.P.U.! HO HO HOLD IT! 1부, 14장면 1,337줄 | <https://youtu.be/3ZQXPpyAC-I> |

이전에 보관하던 **MARIA-n**(1·2부 및 에필로그)과 **SKY ON THE ROCK**은 모두 커뮤니티 기록(`event_stories`)에 수록되어 참조 버전으로 전환되면서 이 폴더에서 제거했습니다.

## 출처와 저작권

공개 유튜브 영상의 화면을 OCR로 읽어 옮겼습니다. 대본의 저작권은 **© SHIFT UP / Level Infinite**에 있습니다. 비상업적 팬 프로젝트의 자료이며, 권리자가 요청하면 즉시 삭제합니다.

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

## 정확도

- 다른 영상의 OCR 결과, 자동 자막과 비교하고 전 줄을 프레임과 대조했지만 오탈자가 남아 있을 수 있습니다.
- 영상에 들어 있던 업로더 닉네임은 `@UserName`으로 바꿨습니다.
- `…….`처럼 글자로 잘 읽히지 않는 침묵 대사는 화자 이름이 표시되는 구간을 기준으로 대조해 넣었습니다.
- 지휘관의 대사는 게임에서 버튼 하나짜리 선택지로 나오지만, 고를 수 있는 다른 항목이 없어 일반 대사(`Self`)로 넣었습니다.
- A.C.P.U.! HO HO HOLD IT! 1부는 [비교 영상](https://youtu.be/NmvmI6ucGLU)의 OCR과 줄 단위로 대조하고 차이·빈 줄 구간을 프레임으로 확인했습니다. 장면 이름과 경계는 [앨범 재생 영상](https://youtu.be/jPVLW9bN9aA)의 제목·"다음 기록" 안내를 참고했습니다. 플레이어 닉네임 자리 2곳은 `@UserName`으로 치환했고, 영상에 나온 선택지 두 곳(`1.2`, `1.1`)은 선택된 분기 대사를 `branch`로 표시했습니다.
- 끝에 문장부호가 없는 줄은 다음 줄로 문장이 이어지는 경우로, 화면에 표시된 그대로입니다.
- 오류를 발견하면 이슈로 알려주세요.
