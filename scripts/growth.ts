import { archiveTable } from "./effects.js";
import type { CatalogRow } from "../src/catalog.js";

export const growthSources = {
  arena: ["ArenaTable"],
  "arena-rewards": ["ArenaRewardTable"],
  "infra-core": ["InfraCoreGradeTable"],
  "consumables": ["ItemConsumeTable"],
  "boost-buffs": ["BoostBuffTable"],
  monsters: ["MonsterTable", "MonsterCallingListTable"],
  "monster-skills": ["MonsterSkillTable"],
  "monster-parts": ["MonsterPartsTable"],
  "monster-stats": ["MonsterStatEnhanceTable"],
  covers: ["CoverStatEnhanceTable"],
  "favorite-probabilities": ["FavoriteItemTable", "FavoriteItemProbabilityTable"],
  "favorite-exp": ["FavoriteItemTable", "FavoriteItemExpTable"],
  "equip-exp": ["ItemEquipExpTable"],
};

export type Growth = Record<keyof typeof growthSources, CatalogRow[]>;

export async function loadGrowth(cache: string, favorites: Set<number>): Promise<Growth> {
  // Only expose numeric fields and flags from the pinned archive.
  async function select(name: Parameters<typeof archiveTable>[1], keys: string) {
    const rows = await archiveTable<CatalogRow>(cache, name);
    const fields = keys.split(" ");
    const result: CatalogRow[] = [];
    for (const [id, row] of rows) {
      if (name === "ItemConsume" && /test|dummy|temp|dev|debug/i.test(String(row.NameLocalkey))) continue;
      const item: CatalogRow = { id };
      for (const key of fields) {
        if (!(key in row)) throw new Error(name + " missing " + key);
        item[key] = row[key];
      }
      result.push(item);
    }
    return result;
  }
  const calls = await archiveTable<{ MonsterId: number }>(cache, "MonsterCallingList");
  const ids = new Set(Array.from(calls.values(), r => r.MonsterId));
  const monsters = (await select("Monster", "ElementId MonsterModelId UiGrade HpRatio DefenceRatio AttackRatio PassiveSkillId SkillData StatenhanceId"))
    .filter(m => ids.has(Number(m.id)));
  if (monsters.length !== ids.size) throw new Error("Missing called monster");
  for (const monster of monsters) {
    monster.SkillData = (monster.SkillData as CatalogRow[]).filter(slot =>
      slot.SkillId || (slot.UseFunctionIdSkill as number[]).some(Boolean) || (slot.HurtFunctionIdSkill as number[]).some(Boolean));
  }
  const models = new Set(monsters.map(m => m.MonsterModelId));
  const stats = new Set(monsters.map(m => m.StatenhanceId));
  const skills = new Set(monsters.flatMap(m =>
    (m.SkillData as { SkillId: number }[]).map(s => s.SkillId).filter(id => id > 0)));
  const items = await archiveTable<{ Id: number; ProbabilityGroup: number; FavoriteRare: number }>(cache, "FavoriteItem");
  const visible = [...items.values()].filter(item => favorites.has(item.Id));
  function byFavorite(rows: CatalogRow[], key: "ProbabilityGroup" | "FavoriteRare") {
    return visible.map(item => ({ id: item.Id, references: rows.filter(r => r[key] === item[key]) }));
  }
  return {
    arena: await select("Arena", "ArenaType Order FreePlayCount TicketId TicketValue TicketBuyCurrencyType TicketBuyCurrencyValue RecordMaxCount Round TimeLimit Theme ThemeTime ConditionRewardGroup"),
    "arena-rewards": await select("ArenaReward", "MinRank MaxRank DailyRewardId SeasonRewardId WinRewardValue"),
    "infra-core": await select("InfraCoreGrade", "Grade InfraCoreExp RewardId FunctionList"),
    consumables: await select("ItemConsume", "UseConditionType UseConditionValue InventoryFilter Order ItemType ItemSubType ItemRare UseType UseId QuickUseType PercentDisplayType UseValue UseFragCost UseLimitCount UseLimitCountValue StackMax"),
    "boost-buffs": await select("BoostBuff", "GroupId ConditionType ConditionId ConditionValue"),
    monsters,
    "monster-skills": (await select("MonsterSkill", "WeaponType AttackType FireType ShotCount ShotTiming Penetration ProjectileSpeed ProjectileHpRatio ProjectileDefRatio ProjectileRadiusObject ProjectileRadius SpotExplosionRange IsDestroyableProjectile CastingTime DelayTime SkillValueType01 SkillValue01 SkillValueType02 SkillValue02"))
      .filter(s => skills.has(Number(s.id))),
    "monster-parts": (await select("MonsterParts", "MonsterModelId DamageHpRatio HpRatio DefenceRatio DestroyAfterMovable PassiveSkillId VisibleHp LinkedPartsId PartsType IsMainPart IsPartsDamageAble"))
      .filter(p => models.has(p.MonsterModelId)),
    "monster-stats": (await select("MonsterStatEnhance", "GroupId Lv LevelHp LevelAttack LevelDefence LevelStatdamageratio LevelEnergyResist LevelMetalResist LevelBioResist LevelProjectileHp LevelBrokenHp"))
      .filter(s => stats.has(s.GroupId)),
    covers: await select("CoverStatEnhance", "Lv LevelHp LevelDefence"),
    "favorite-probabilities": byFavorite(await select("FavoriteItemProbability", "ProbabilityGroup LevelMin LevelMax NeedItemId NeedItemCount Exp GreatSuccessRate GreatSuccessLevel"), "ProbabilityGroup"),
    "favorite-exp": byFavorite(await select("FavoriteItemExp", "FavoriteRare Level NeedExp"), "FavoriteRare"),
    "equip-exp": await select("ItemEquipExp", "ItemRare GradeCoreId Level Exp"),
  };
}

export function effectDictionary(levels: CatalogRow[][]) {
  const labels: Record<number, string> = {
    1: "공격력", 2: "캐릭터 회복", 3: "엄폐물 회복", 4: "주목", 5: "탄약", 6: "기절",
    8: "조준원", 9: "크리티컬 확률", 10: "발사 수", 13: "재장전 시간", 14: "탄약량",
    15: "방어력", 16: "발사 속도", 37: "피해 면역", 40: "불사", 42: "피해 감소",
    43: "피해 분배", 51: "크리티컬 피해", 52: "회복량", 53: "회복 공유", 54: "관통",
    61: "차지 시간", 62: "체력 흡수", 63: "체력", 75: "피해", 80: "속성 피해 증가",
    89: "디버프 면역", 90: "버스트 지속 시간 증가", 95: "추가 피해", 99: "공격력 복사",
    101: "체력 복사", 105: "현재 체력 변경", 112: "부위 피해", 113: "발사체 피해",
    149: "관통 피해", 155: "보호막 체력", 172: "보호막 피해",
  };
  const keys = new Map<number, Set<string>>();
  for (const rows of levels) for (const row of rows) {
    for (const fn of row.functions as { FunctionType: number; DescriptionLocalkey?: string }[]) {
      const observed = keys.get(fn.FunctionType) ?? new Set<string>();
      if (fn.DescriptionLocalkey) observed.add(fn.DescriptionLocalkey);
      keys.set(fn.FunctionType, observed);
    }
  }
  return [...keys].sort(([a], [b]) => a - b).map(([code, observed]) =>
    ({ code, label: labels[code] ?? null, descriptionKeys: [...observed].sort() }));
}

// Only explicit foreign keys belong here. Equal numbers can identify unrelated entities.
export function reverseIndex(tables: Record<string, CatalogRow[]>, links: Record<string, string>) {
  const index = new Map<number, CatalogRow[]>();
  for (const [field, target] of Object.entries(links)) {
    const [table, ...path] = field.replaceAll("[]", "").split(".");
    for (const row of tables[table]) {
      const values = path.reduce<unknown[]>((items, key) =>
        items.flatMap(item => (item as CatalogRow)?.[key]), [row]);
      for (const id of new Set(values)) {
        if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) continue;
        const refs = index.get(id) ?? [];
        refs.push({ field, target, sourceId: row.id ?? row.characterId ?? row.speaker, level: row.level });
        index.set(id, refs);
      }
    }
  }
  return Array.from(index, ([id, references]) => ({ id, references }));
}
