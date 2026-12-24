import assert from "node:assert/strict";
import { test } from "node:test";
import { addCredits, filterActors, type VoiceActor } from "../src/voice-actors.js";
import type { RawRoleData } from "../src/types.js";

test("voice tracks remain separate, source spellings match and role IDs accumulate", () => {
  const actors = new Map<string, VoiceActor>();
  const roles = [
    { cv_localkey_ja: "CV : 이시카와 유이", cv_localkey_ko: "-" },
    { cv_localkey_ja: "CV：石川由依" },
    { cv_localkey_ja: "CV: Yui Ishikawa" },
  ] as RawRoleData[];
  for (const id of [201001, 201601]) addCredits(actors, id, ["ko", "ja", "en"], roles);
  assert.equal(actors.size, 1);
  const all = [...actors.values()];
  for (const query of ["石川由依", "이시카와유이", "yui ishikawa"])
    assert.deepEqual(filterActors(all, query, "ja")[0].characterIds, [201001, 201601]);
  assert.equal(filterActors(all, "石川", "ko").length, 0);
});

test("decomposed (NFD) Hangul finds the same voice actor", () => {
  const actors: VoiceActor[] = [{ id: "ko-김하나", voiceLang: "ko", name: { ko: "김하나" }, characterIds: [1] }];
  assert.equal(filterActors(actors, "김하나".normalize("NFD")).length, 1);
});
