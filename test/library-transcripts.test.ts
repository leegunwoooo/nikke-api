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

test("content/library-stories currently has no OCR transcripts left", async () => {
  const all = await readTranscribedStories();
  assert.deepEqual(all, []);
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
