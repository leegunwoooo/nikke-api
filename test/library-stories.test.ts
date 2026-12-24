import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  assertDistinctIds,
  dedupKeys,
  LIBRARY_KEEP_IDS,
  libraryEventId,
  libraryGroupId,
  parseLibraryCatalog,
  parseLibraryScript,
  selectLibraryScenes,
  selectNewScripts,
  syncLibrary,
} from "../scripts/library-stories.js";

test("speech, commander and narration lines, with CRLF", () => {
  const [s] = parseLibraryScript(
    '@@@SCRIPT_ID: a_00\r\n@@@SUB_TITLE: 제목\r\n[SCENE START]\r\n라피: 문제없습니까?\r\n지휘관: 문제없어.\r\n짜악-!\r\n- 접수: 전화\r\n[SCENE END]\r\n[NEXT_SUBCHAPTER_BUTTON TEXT="다음"]\r\n',
  );
  assert.equal(s.subTitle, "제목");
  assert.deepEqual(
    s.lines.map((l) => [l.window, l.speakerName, l.text]),
    [
      ["Speech", "라피", "문제없습니까?"],
      ["Self", undefined, "문제없어."],
      ["Narration", undefined, "짜악-!"],
      ["Narration", undefined, "- 접수: 전화"],
    ],
  );
});

test("form fields and end cards (label : value) read as narration, not speech", () => {
  const [s] = parseLibraryScript(`@@@SCRIPT_ID: a_00
이름 : 나나
나이 : 20
B-SIDE IDOL : END
REBORN EVIL : TO BE CONTINUED
A : 진짜 대사
보구자 : 그렇습니다
이름: 나나`);
  assert.deepEqual(
    s.lines.map((l) => [l.window, l.speakerName, l.text]),
    [
      ["Narration", undefined, "이름: 나나"],
      ["Narration", undefined, "나이: 20"],
      ["Narration", undefined, "B-SIDE IDOL: END"],
      ["Narration", undefined, "REBORN EVIL: TO BE CONTINUED"],
      ["Speech", "A", "진짜 대사"],
      ["Speech", "보구자", "그렇습니다"],
      // no space before the colon — a real speaker named 이름
      ["Speech", "이름", "나나"],
    ],
  );
});

test("choices keep every branch, nested ones included", () => {
  const warnings: string[] = [];
  const [s] = parseLibraryScript(
    `@@@SCRIPT_ID: a_00
[CHOICE_START]
  [OPTION TEXT="오늘의 날씨 \\"맑음\\""]
    라피: 첫째
    [CHOICE_START]
      [OPTION TEXT="안쪽"]
        라피: 둘째
      [OPTION_END]
    [CHOICE_END]
    라피: 셋째
  [OPTION_END]
  [OPTION TEXT="다른 쪽"]
  [OPTION_END]
[CHOICE_END]
라피: 공통`,
    (m) => warnings.push(m),
  );
  assert.deepEqual(warnings, []);
  assert.deepEqual(
    s.lines.map((l) => [l.text, l.branch]),
    [
      ['오늘의 날씨 "맑음"', "1.1"],
      ["첫째", "1.1"],
      ["안쪽", "1.1.2.1"],
      ["둘째", "1.1.2.1"],
      ["셋째", "1.1"],
      ["다른 쪽", "1.2"],
      ["공통", undefined],
    ],
  );
});

test("messenger: multi-line messages, system lines, choices inside a commander message", () => {
  const warnings: string[] = [];
  const [s] = parseLibraryScript(
    `@@@SCRIPT_ID: blabla_x_001
[MESSENGER_START TITLE="방" PARTICIPANTS="아니스,지휘관"]
  [MSG SENDER="아니스"]
    첫 줄
    둘째 줄
  [MSG_END]
  [MSG SENDER="시스템" IS_SYSTEM="true"]
    대답하고 싶지 않다.
  [MSG_END]
  [MSG SENDER="지휘관" IS_SENDER="true"]
    직접 쓴 말
  [MSG_END]
  [MSG SENDER="지휘관" IS_SENDER="true"]
    [CHOICE_START]
      [OPTION TEXT="골랐다"]
        [MSG SENDER="아니스"]
          답장
        [MSG_END]
      [OPTION_END]
    [CHOICE_END]
  [MSG_END]
[MESSENGER_END]`,
    (m) => warnings.push(m),
  );
  assert.deepEqual(warnings, []);
  assert.deepEqual(
    s.lines.map((l) => [l.window, l.speakerName, l.text, l.branch]),
    [
      ["Speech", "아니스", "첫 줄\n둘째 줄", undefined],
      ["Narration", undefined, "대답하고 싶지 않다.", undefined],
      ["Self", undefined, "직접 쓴 말", undefined],
      ["Choice", undefined, "골랐다", "1.1"],
      ["Speech", "아니스", "답장", "1.1"],
    ],
  );
});

test("routes between scenes survive parsing", () => {
  const [s] = parseLibraryScript(`@@@SCRIPT_ID: love_02
[CHOICE_START ID="route_s1"]
  [OPTION TEXT="옥상." VALUE="s1_a"]
  [OPTION_END]
[CHOICE_END]
[NEXT_ROUTE IF_CHOICE="route_s1" OPTION="s1_a" TARGET="love_03"]
[NEXT_ROUTE DEFAULT TARGET="love_04"]`);
  assert.deepEqual(
    [s.lines[0].choiceId, s.lines[0].optionValue],
    ["route_s1", "s1_a"],
  );
  assert.deepEqual(s.next, [
    { ifChoice: "route_s1", option: "s1_a", target: "love_03" },
    { ifChoice: undefined, option: undefined, target: "love_04" },
  ]);
});

test("broken markup warns instead of failing the build", () => {
  const warnings: string[] = [];
  parseLibraryScript(`@@@SCRIPT_ID: a_00\n[OPTION_END]\n[CHOICE_END]\n[OPTION TEXT="x"]\n[CHOICE_START]`, (m) => warnings.push(m));
  assert.equal(warnings.length, 4);
});

test("scene ids are URL safe and stable", () => {
  assert.equal(libraryGroupId("ark_ranger_00"), "lib_ark_ranger_00");
  assert.match(libraryGroupId("UFO챈.zip_00"), /^lib_[0-9a-f]{12}$/);
  assert.equal(libraryGroupId("UFO챈.zip_00"), libraryGroupId("UFO챈.zip_00"));
  assert.throws(() => assertDistinctIds([{ groupId: "lib_A" }, { groupId: "lib_a" }]), /id clash/);
});

test("event ids are readable when the title is ASCII", () => {
  assert.equal(libraryEventId("BOOM! THE GHOST!"), "lib_boom_the_ghost");
  assert.match(libraryEventId("2X2 LOVE 1부"), /^lib_[0-9a-f]{12}$/);
  assert.notEqual(libraryEventId("2X2 LOVE 1부"), libraryEventId("2X2 LOVE 2부"));
});

test("catalog reads titles and sections from the archive's index", () => {
  const c = parseLibraryCatalog(
    `{ id: 'blabla_x_001', categoryKey: 'blabla', section: '개인', title: '그레이브', subTitle: '001' },
     { id: "q", title: 'Queen\\'s Order' },`,
  );
  assert.deepEqual(c.get("blabla_x_001"), { title: "그레이브", section: "개인" });
  assert.equal(c.get("q")?.title, "Queen's Order");
});

test("dedup drops scenes we already have and copies inside the archive", () => {
  const line = (text: string) => ({ text });
  const inGame = { id: "game", lines: [line("이미 게임에 있는 긴 대사"), line("이것도 게임에 있는 대사")] };
  const fresh = { id: "new", lines: [line("처음 보는 새로운 대사"), line("이것도 처음 보는 대사")] };
  const copy = { id: "copy", lines: fresh.lines };
  const short = { id: "short", lines: [line("응.")] };
  const known = new Set(dedupKeys(inGame.lines));
  assert.deepEqual(selectNewScripts([inGame, fresh, copy, short], known).map((s) => s.id), ["new", "short"]);
});

test("a keep-listed archive scene survives a dedup cutoff it would fail", () => {
  const line = (text: string) => ({ text });
  const inGame = { groupId: "game", lines: [line("이미 게임에 있는 긴 대사"), line("이것도 게임에 있는 대사")] };
  const kept = { groupId: [...LIBRARY_KEEP_IDS][0], lines: inGame.lines };
  const dropped = { groupId: "lib_other_00", lines: inGame.lines };
  const known = new Set(dedupKeys(inGame.lines));
  assert.deepEqual(selectLibraryScenes([kept, dropped], [], known).map((s) => s.groupId), [kept.groupId]);
});

test("the archive's own display markup stays out of the line text", () => {
  const [s] = parseLibraryScript(`@@@SCRIPT_ID: a_00
LIAR'S END [ACTION]: END
제이드[ACTION]: 구조를 요청한다
RE [ACTION]:ㅋㅋㅋ
버섯을 두고 <color=#20B2AA>돌아간다.</color>
[CHOICE_START ID="c"]
[OPTION TEXT="<color=#20B2AA>라푼젤에게로 돌아간다.</color>" VALUE="v"]
[OPTION_END]
[CHOICE_END]`);
  assert.deepEqual(
    s.lines.map((l) => [l.window, l.speakerName, l.text]),
    [
      ["Narration", undefined, "LIAR'S END: END"],
      ["Narration", undefined, "제이드: 구조를 요청한다"],
      ["Narration", undefined, "RE: ㅋㅋㅋ"],
      ["Narration", undefined, "버섯을 두고 돌아간다."],
      ["Choice", undefined, "라푼젤에게로 돌아간다."],
    ],
  );
});

test("syncLibrary unpacks the archive with whichever tar the machine has", async () => {
  // macOS ships bsdtar, which exits on GNU-only flags such as --force-local
  const dir = mkdtempSync(path.join(tmpdir(), "library-sync-"));
  try {
    const repo = path.join(dir, "Library-abc");
    for (const d of ["public/scripts/main", "data/new_scripts"]) mkdirSync(path.join(repo, d), { recursive: true });
    writeFileSync(path.join(repo, "public/scripts/main/a.txt"), "대본");
    writeFileSync(path.join(repo, "data/new_scripts/a.ts"), "index");
    writeFileSync(path.join(repo, "data/mainStoryScripts.ts"), "main");
    execFileSync("tar", ["-czf", "archive.tar.gz", "Library-abc"], { cwd: dir });
    const body = readFileSync(path.join(dir, "archive.tar.gz"));
    const root = path.join(dir, "library");
    assert.equal(await syncLibrary(async () => new Response(body), root, "abc"), true);
    assert.equal(readFileSync(path.join(root, "scripts/main/a.txt"), "utf8"), "대본");
    assert.equal(readFileSync(path.join(root, "catalog/mainStoryScripts.ts"), "utf8"), "main");
    assert.equal(await syncLibrary(async () => assert.fail("already present"), root, "abc"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
