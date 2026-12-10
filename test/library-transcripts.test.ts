import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dedupKeys,
  libraryEventId,
  readTranscribedStories,
  selectLibraryScenes,
  selectNewScripts,
  TRANSCRIPT_DUP_CUTOFF,
  TRANSCRIPT_FILE_DUP_CUTOFF,
  type LibraryScene,
} from "../scripts/library-stories.js";

const all = await readTranscribedStories();
const acpu = all.filter((s) => s.collection === "A.C.P.U.! HO HO HOLD IT!");

const makeLine = (id: string, text: string) => ({ id, text, window: "Speech" as const, speakerName: "마리안", voice: null });
const makeScene = (groupId: string, texts: string[], sourceVideo = "https://youtu.be/example"): LibraryScene => ({
  groupId,
  type: "library",
  name: groupId,
  collection: "TEST EVENT",
  libraryCategory: "event_stories",
  sourceVideo,
  lines: texts.map((t, i) => makeLine(`${groupId}_${i + 1}`, t)),
});

const sampleTexts = Array.from({ length: 10 }, (_, i) => `테스트 대사 번호 ${i + 1} 충분히 긴 문장입니다`);
const sampleTranscript = [
  makeScene("lib_tr_00", sampleTexts.slice(0, 5), "https://youtu.be/part1"),
  makeScene("lib_tr_01", sampleTexts.slice(5, 10), "https://youtu.be/part1"),
  makeScene("lib_tr_02", Array.from({ length: 10 }, (_, i) => `이부 테스트 대사 ${i + 1} 충분히 긴 문장입니다`), "https://youtu.be/part2"),
];

test("content/library-stories only holds A.C.P.U.! HO HO HOLD IT! Part 1 OCR transcript", () => {
  assert.equal(all.length, 14);
  assert.equal(acpu.length, 14);
});

test("A.C.P.U.! HO HO HOLD IT! Part 1 has its 14 album scenes in order, ready for the API", () => {
  assert.equal(acpu.length, 14);
  assert.equal(acpu.reduce((n, s) => n + s.lines.length, 0), 1337);
  assert.equal(libraryEventId("A.C.P.U.! HO HO HOLD IT!"), "lib_a_c_p_u_ho_ho_hold_it");
  assert.equal(acpu[0].groupId, "lib_a_c_p_u_ho_ho_hold_it_1_00");
  assert.equal(acpu[0].name, "지상의 폭설");
  assert.equal(acpu[0].libraryCategory, "event_stories");
  assert.equal(acpu[0].sourceVideo, "https://youtu.be/3ZQXPpyAC-I");
  assert.equal(acpu[0].lines[0].text, "우와…! 진짜 추워!");
  assert.equal(acpu[7].name, "루돌프가 루돌프에게");
  assert.equal(acpu[13].groupId, "lib_a_c_p_u_ho_ho_hold_it_1_13");
  assert.equal(acpu[13].name, "잊혀진 곳 : B");
  assert.equal(acpu[13].lines.at(-1)?.text, "A.C.P.U.! HO HO HOLD IT! : To Be Continued….");
  assert.ok(acpu.every((s) => s.lines.every((l) => l.id.startsWith(`${s.groupId}_`) && l.text.length > 0 && l.voice === null)));
});

test("A.C.P.U.! HO HO HOLD IT! keeps @UserName, short lines, numbers, and its two choice branches", () => {
  const lines = acpu.flatMap((s) => s.lines);
  assert.equal(lines.filter((l) => l.text.includes("@UserName")).length, 2);
  assert.ok(!lines.some((l) => l.text.includes("당청") || l.text.includes("단탈리온")));
  assert.equal(lines.filter((l) => l.text === "…….").length, 54);
  assert.ok(lines.some((l) => l.text.includes("12시간 이내로")));
  assert.ok(lines.some((l) => l.text.includes("12시간 뒤에")));
  assert.equal(acpu[9].lines[0].text, "♬~ ♪~");
  assert.equal(acpu[10].lines[0].text, "포옥-");

  const c1 = acpu[3].lines.filter((l) => l.window === "Choice");
  assert.deepEqual(c1.map((l) => [l.branch, l.text]), [
    ["1.1", "권총이라고 쓴다."],
    ["1.2", "여자친구라고 쓴다."],
  ]);
  const b1 = acpu[3].lines.filter((l) => l.window !== "Choice" && l.branch);
  assert.equal(b1.length, 11);
  assert.ok(b1.every((l) => l.branch === "1.2"));

  const c2 = acpu[6].lines.filter((l) => l.window === "Choice");
  assert.deepEqual(c2.map((l) => [l.branch, l.text]), [
    ["1.1", "냄새나…."],
    ["1.2", "좋은 것 같아."],
  ]);
  const b2 = acpu[6].lines.filter((l) => l.window !== "Choice" && l.branch);
  assert.equal(b2.length, 2);
  assert.ok(b2.every((l) => l.branch === "1.1"));
});

test("a transcript replaying main-story lines stays until nearly all of it is published", () => {
  const recap = sampleTranscript[2];
  const freshInSameFile = makeScene(
    "lib_tr_03",
    Array.from({ length: 15 }, (_, i) => `이부 새로운 대사 ${i + 1} 충분히 긴 문장입니다`),
    recap.sourceVideo,
  );
  const keys = dedupKeys(recap.lines);
  // 60% of the recap scene overlaps (< 0.9), while the whole file stays under 0.5
  const partialOverlap = new Set(keys.slice(0, Math.floor(keys.length * 0.6)));
  assert.ok(0.6 < TRANSCRIPT_DUP_CUTOFF);
  const kept = selectLibraryScenes([], [recap, freshInSameFile], partialOverlap);
  assert.equal(kept.length, 2);
  assert.ok(!selectLibraryScenes([], [recap, freshInSameFile], new Set(keys)).includes(recap));
});

test("a published copy removes the whole transcript file, even where its lines differ", () => {
  const part1 = sampleTranscript.filter((s) => s.sourceVideo === "https://youtu.be/part1");
  const keys = dedupKeys(part1.flatMap((s) => s.lines));
  // 70% overlap >= TRANSCRIPT_FILE_DUP_CUTOFF (0.5), while each scene stays under TRANSCRIPT_DUP_CUTOFF (0.9)
  const copy = new Set(keys.filter((_, i) => i % 10 < 7));
  assert.ok(copy.size / keys.length >= TRANSCRIPT_FILE_DUP_CUTOFF);
  assert.deepEqual(
    selectLibraryScenes([], sampleTranscript, copy).map((s) => s.groupId),
    ["lib_tr_02"],
  );
});

test("archive scenes win over a transcript of the same story", () => {
  const part1 = sampleTranscript.filter((s) => s.sourceVideo === "https://youtu.be/part1");
  const archive = part1.map((s) => ({
    ...s,
    groupId: s.groupId.replace("lib_tr_", "lib_arch_"),
    sourceVideo: undefined,
  }));
  const kept = selectLibraryScenes(archive, sampleTranscript, new Set());
  assert.ok(!kept.some((s) => s.groupId.startsWith("lib_tr_00") || s.groupId.startsWith("lib_tr_01")));
  assert.equal(kept.length, sampleTranscript.length);
  assert.equal(libraryEventId("MARIA-n"), "lib_maria_n");
});

test("a transcript drops out once the same story is published elsewhere", () => {
  const published = new Set<string>();
  selectNewScripts(sampleTranscript, published);
  assert.deepEqual(selectNewScripts(sampleTranscript, published), []);
});
