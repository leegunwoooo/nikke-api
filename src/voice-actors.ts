import type { Locale, Localized, RawRoleData } from "./types.js";

export const tracks = ["ko", "ja", "en"] as const;
export type VoiceActor = {
  id: string;
  voiceLang: typeof tracks[number];
  name: Localized<string>;
  characterIds: number[];
};
const normalize = (s: string) => s.normalize("NFC").toLowerCase().replace(/[\s·-]/g, "");

export function addCredits(index: Map<string, VoiceActor>, characterId: number,
  locales: Locale[], roles: (RawRoleData | null)[]) {
  for (const voiceLang of tracks) {
    const names: Localized<string> = {};
    roles.forEach((role, i) => {
      const label = role?.[`cv_localkey_${voiceLang}`] ?? (voiceLang === "ko" ? role?.cv_localkey : undefined);
      const name = label?.replace(/^\s*CV\s*[:：]\s*/i, "").trim();
      if (name && !/^[-?—]+$/.test(name)) names[locales[i]] = name;
    });
    // The source supplies credits, not person IDs. Never merge across audio tracks.
    const label = names.ko ?? names[voiceLang] ?? names.en ?? Object.values(names)[0];
    if (!label) continue;
    const id = voiceLang + "-" + normalize(label);
    const actor = index.get(id);
    if (!actor) index.set(id, { id, voiceLang, name: names, characterIds: [characterId] });
    else {
      actor.characterIds.push(characterId);
      for (const locale of locales) if (names[locale]) actor.name[locale] ??= names[locale];
    }
  }
}

export function filterActors(actors: VoiceActor[], query?: string, voiceLang?: string) {
  const q = normalize(query ?? "");
  return actors.filter(a => (!voiceLang || a.voiceLang === voiceLang) &&
    (!query || !!q && Object.values(a.name).some(name => normalize(name).includes(q))));
}
