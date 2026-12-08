/**
 * CHRONIKEN VON DEMMIN — Deep Interactive Open-World RPG Engine (v3)
 *
 * Powers:
 *  - Active Tactical Combat: Timing Strikes (Perfect/Good/Weak), Perfect Parry Counterattacks,
 *    Telegraphed Enemy Intents, Elemental Weaknesses, Guard-Break Stagger Bar, Burn/Poison/Bleed
 *  - 45 Real Demmin Locations, 6 Multi-Room Dungeons (with Interactive Lockpicking!), 29 Enemies
 *  - 5 Recruitable Companions (including Archive Owl Franz), Campfire Cooking Buffs,
 *    Interactive Peene Fishing, Luisentor Anvil Masterwork Forging, Factions, Bounties & Perks
 */

import { LOCATION_BY_ID, findStreetPath } from '../data/demminMap.js';
import {
  CLASSES,
  ORIGINS,
  SKILLS,
  PERKS,
  ITEMS,
  MATERIALS,
  RECIPES,
  COOKING_MEALS,
  COMPANIONS,
  ENEMIES,
  DUNGEONS,
  ARENA_TIERS,
  BOUNTIES,
  WORLD_EVENTS,
  QUESTS,
  NPCS,
  PEOPLE_LORE,
  SHOP_INVENTORIES,
  WEATHER_TYPES,
  LORE_PAGES,
  ELEMENTS,
} from '../data/rpgWorld.js';

export const STAT_KEYS = ['str', 'dex', 'int', 'cha', 'vit'];
export const EQUIP_SLOTS = ['weapon', 'armor', 'relic', 'boots'];
export const DAILY_SPOT_LIMIT = 2;
export const DAILY_DICE_LIMIT = 5;
export const DAILY_CHORE_XP_CAP = 15;

export function xpForNextLevel(level) {
  return 100 + (level - 1) * 85;
}

export function getRemainingSpotUses(state, locId, type) {
  const key = `${state.day}:${locId}:${type}`;
  const used = state.dailyUsage?.[key] || 0;
  return Math.max(0, DAILY_SPOT_LIMIT - used);
}

export function getRemainingDiceGames(state) {
  const key = `${state.day}:dice`;
  const used = state.dailyUsage?.[key] || 0;
  return Math.max(0, DAILY_DICE_LIMIT - used);
}

function recordSpotUse(state, locId, type) {
  if (!state.dailyUsage) state.dailyUsage = {};
  const key = `${state.day}:${locId}:${type}`;
  state.dailyUsage[key] = (state.dailyUsage[key] || 0) + 1;
}

function grantCappedChoreXp(state, amount) {
  if (!state.dailyUsage) state.dailyUsage = {};
  const key = `${state.day}:choreXp`;
  const used = state.dailyUsage[key] || 0;
  const allowed = Math.max(0, Math.min(amount, DAILY_CHORE_XP_CAP - used));
  if (allowed > 0) {
    state.dailyUsage[key] = used + allowed;
    grantXpAndRewards(state, { xp: allowed });
  }
  return allowed;
}

export function createHeroState(config = {}) {
  const {
    name = 'Hannes vom Bollwerk',
    avatar = '🛡️',
    classId = 'knight',
    originId = 'markt',
    bonusStats = { str: 2, dex: 1, int: 0, cha: 1, vit: 1 },
  } = config;

  const cls = CLASSES.find((c) => c.id === classId) || CLASSES[0];
  const origin = ORIGINS.find((o) => o.id === originId) || ORIGINS[0];

  const baseStats = {};
  for (const k of STAT_KEYS) {
    baseStats[k] =
      (cls.baseStats[k] || 4) +
      (origin.statBonus?.[k] || 0) +
      (bonusStats[k] || 0);
  }

  const bag = ['peene_potion', 'peene_potion'];
  if (origin.itemBonus) {
    bag.push(origin.itemBonus);
    if (origin.itemBonus === 'smoked_eel') bag.push('smoked_eel');
  }

  const state = {
    version: 8,
    hero: {
      name: name.trim() || 'Hannes vom Bollwerk',
      avatar,
      classId: cls.id,
      originId: origin.id,
      level: 1,
      xp: 0,
      unspentPoints: 0,
      unspentPerks: 0,
      perks: [],
      baseStats,
      hp: 100,
      mp: 50,
      gold: 45 + (origin.goldBonus || 0),
      equipment: {
        weapon: cls.startWeapon,
        armor: cls.startArmor,
        relic: origin.itemBonus && ITEMS[origin.itemBonus]?.slot === 'relic' ? origin.itemBonus : null,
        boots: null,
      },
      upgrades: { weapon: 0, armor: 0, relic: 0, boots: 0 },
      bag: bag.filter((id) => !(origin.itemBonus === id && ITEMS[id]?.slot === 'relic')),
      materials: {
        peene_herb: 2,
        devener_oak: 1,
        rail_iron: 2,
        baltic_amber: 0,
        star_dust: 0,
        peene_eel_raw: 1,
      },
    },
    activeBuff: null, // Cooked meal buff for next 3 battles!
    companions: { owned: [], activeId: null },
    factions: { hanse: 10, peene: 5, scholars: 5 },
    locationId: 'marktplatz',
    visited: ['marktplatz'],
    loreFound: ['lore_hanse_1283'],
    peopleMet: [],
    bestiary: {},
    dungeonsCleared: [],
    activeDungeon: null,
    activeWorldEvent: null,
    arenaRank: 0,
    activeBounties: [],
    minutesOfDay: 9 * 60,
    day: 1,
    dailyUsage: {},
    weather: 'clear',
    weatherShiftAt: 12 * 60,
    activeQuests: [
      'mq_1',
      'sq_biber',
      'sq_train',
      'sq_library',
      'sq_hospital',
      'sq_archive',
      'sq_hound',
      'sq_fire',
      'sq_wotenick',
      'sq_arena',
    ],
    completedQuests: [],
    dialogFlags: {},
    bossDefeated: false,
    battle: null,
    statsLog: {
      metersWalked: 0,
      battlesWon: 0,
      fishCaught: 0,
      itemsCrafted: 0,
      perfectStrikes: 0,
      perfectParries: 0,
    },
    fxQueue: [],
  };

  const derived = getHeroDerivedStats(state);
  state.hero.hp = derived.maxHp;
  state.hero.mp = derived.maxMp;
  return state;
}

export function pushFx(state, fx) {
  state.fxQueue.push({ id: `${Date.now()}_${Math.random()}`, ...fx });
}

export function getHeroClass(state) {
  return CLASSES.find((c) => c.id === state.hero.classId) || CLASSES[0];
}

export function hasPerk(state, perkId) {
  return Boolean(state.hero.perks?.includes(perkId));
}

export function getActiveCompanion(state) {
  const cid = state.companions?.activeId;
  return cid && COMPANIONS[cid] ? COMPANIONS[cid] : null;
}

export function getFactionTier(rep = 0) {
  if (rep >= 100) return { tier: 3, label: { de: 'Ehrenbürger', en: 'Honored Hero' } };
  if (rep >= 50) return { tier: 2, label: { de: 'Verbündet', en: 'Allied' } };
  if (rep >= 20) return { tier: 1, label: { de: 'Freundlich', en: 'Friendly' } };
  return { tier: 0, label: { de: 'Neutral', en: 'Neutral' } };
}

export function getHeroDerivedStats(state) {
  const h = state.hero;
  const totals = { ...h.baseStats };
  let bonusAtk = 0;
  let bonusDef = 0;
  const up = h.upgrades || { weapon: 0, armor: 0, relic: 0, boots: 0 };

  for (const slot of EQUIP_SLOTS) {
    const itemId = h.equipment[slot];
    if (!itemId || !ITEMS[itemId]) continue;
    const st = ITEMS[itemId].stats || {};
    for (const k of STAT_KEYS) {
      if (st[k]) totals[k] += st[k];
    }
    if (st.atk) bonusAtk += st.atk;
    if (st.def) bonusDef += st.def;

    const lv = up[slot] || 0;
    if (lv > 0) {
      if (slot === 'weapon') bonusAtk += lv * 3;
      else if (slot === 'armor') bonusDef += lv * 2;
      else if (slot === 'relic') {
        bonusAtk += lv;
        bonusDef += lv;
      } else if (slot === 'boots') {
        totals.dex += lv;
        bonusDef += lv;
      }
    }
  }

  if (hasPerk(state, 'perk_pack_leader')) totals.cha += 2;
  if (state.activeBuff?.atkBonus) bonusAtk += state.activeBuff.atkBonus;
  if (state.activeBuff?.defBonus) bonusDef += state.activeBuff.defBonus;

  const cls = getHeroClass(state);
  const primaryStat =
    cls.id === 'knight'
      ? totals.str
      : cls.id === 'astrologer'
      ? totals.int
      : totals.dex;

  const bastionHp = hasPerk(state, 'perk_brick_bastion') ? 25 : 0;
  const bastionDef = hasPerk(state, 'perk_brick_bastion') ? 4 : 0;
  const striderCrit = hasPerk(state, 'perk_river_strider') ? 0.12 : 0;
  const mealCrit = state.activeBuff?.critBonus || 0;
  const traderDisc = hasPerk(state, 'perk_hanse_trader') ? 0.15 : 0;
  const hanseRepDisc = Math.min(0.12, Math.floor((state.factions?.hanse || 0) / 25) * 0.03);

  const maxHp = 44 + totals.vit * 7 + (h.level - 1) * 10 + bastionHp;
  const maxMp = 24 + totals.int * 4 + (h.level - 1) * 4;
  const atk = 4 + Math.round(primaryStat * 1.15) + bonusAtk + (h.level - 1) * 2;
  const def = 1 + Math.floor(totals.vit * 0.4) + bonusDef + bastionDef;
  const critChance = Math.min(0.6, 0.06 + totals.dex * 0.02 + striderCrit + mealCrit);
  const shopDiscount = Math.min(0.42, totals.cha * 0.018 + traderDisc + hanseRepDisc);

  return {
    ...totals,
    maxHp,
    maxMp,
    atk,
    def,
    critChance,
    shopDiscount,
  };
}

export function getTimePhase(state) {
  const hr = Math.floor((state.minutesOfDay % 1440) / 60);
  if (hr >= 6 && hr < 10) return 'morning';
  if (hr >= 10 && hr < 17) return 'day';
  if (hr >= 17 && hr < 21) return 'sunset';
  return 'night';
}

export function formatClock(state) {
  const m = state.minutesOfDay % 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function addMaterials(state, matsObj = {}) {
  if (!state.hero.materials) state.hero.materials = {};
  for (const [k, qty] of Object.entries(matsObj)) {
    if (MATERIALS[k] && qty > 0) {
      state.hero.materials[k] = (state.hero.materials[k] || 0) + qty;
    }
  }
}

export function addFactionRep(state, repObj = {}) {
  if (!state.factions) state.factions = { hanse: 0, peene: 0, scholars: 0 };
  for (const [fid, val] of Object.entries(repObj)) {
    if (state.factions[fid] !== undefined && val) {
      state.factions[fid] = Math.max(0, state.factions[fid] + val);
    }
  }
}

export function grantXpAndRewards(
  state,
  { xp = 0, gold = 0, item = null, statBoost = null, mats = null, rep = null } = {}
) {
  const h = state.hero;
  let leveledUp = false;

  if (gold) h.gold += gold;
  if (item && ITEMS[item]) h.bag.push(item);
  if (mats) addMaterials(state, mats);
  if (rep) addFactionRep(state, rep);
  if (statBoost) {
    for (const [k, v] of Object.entries(statBoost)) {
      if (h.baseStats[k] !== undefined) h.baseStats[k] += v;
    }
  }
  if (xp) {
    h.xp += xp;
    while (h.xp >= xpForNextLevel(h.level)) {
      h.xp -= xpForNextLevel(h.level);
      h.level += 1;
      h.unspentPoints += 2;
      if (h.level % 2 === 0) h.unspentPerks = (h.unspentPerks || 0) + 1;
      leveledUp = true;
      const d = getHeroDerivedStats(state);
      h.hp = d.maxHp;
      h.mp = d.maxMp;
      pushFx(state, { type: 'levelup', level: h.level });
      pushFx(state, { type: 'sound', sound: 'levelup' });
    }
  }
  return { leveledUp };
}

export function spendStatPoint(state, statKey) {
  if (!STAT_KEYS.includes(statKey)) return { ok: false };
  if (state.hero.unspentPoints <= 0) return { ok: false };
  state.hero.unspentPoints -= 1;
  state.hero.baseStats[statKey] += 1;
  const d = getHeroDerivedStats(state);
  if (statKey === 'vit') state.hero.hp = Math.min(d.maxHp, state.hero.hp + 10);
  if (statKey === 'int') state.hero.mp = Math.min(d.maxMp, state.hero.mp + 5);
  pushFx(state, { type: 'sound', sound: 'coin' });
  return { ok: true };
}

export function unlockPerk(state, perkId) {
  if (!PERKS.some((p) => p.id === perkId)) return { ok: false };
  if ((state.hero.unspentPerks || 0) <= 0) return { ok: false };
  if (state.hero.perks.includes(perkId)) return { ok: false };
  state.hero.unspentPerks -= 1;
  state.hero.perks.push(perkId);
  const d = getHeroDerivedStats(state);
  state.hero.hp = Math.min(d.maxHp, state.hero.hp + (perkId === 'perk_brick_bastion' ? 25 : 0));
  pushFx(state, { type: 'sound', sound: 'quest' });
  return { ok: true };
}

function advanceTimeAndWeather(state, mins, rng = Math.random) {
  state.minutesOfDay += mins;
  while (state.minutesOfDay >= 1440) {
    state.minutesOfDay -= 1440;
    state.day += 1;
    state.weatherShiftAt = 6 * 60;
  }
  if (state.minutesOfDay >= (state.weatherShiftAt || 0)) {
    const keys = Object.keys(WEATHER_TYPES);
    const roll = rng();
    state.weather = roll < 0.45 ? 'clear' : roll < 0.7 ? 'rain' : roll < 0.9 ? 'fog' : 'storm';
    if (!keys.includes(state.weather)) state.weather = 'clear';
    state.weatherShiftAt = state.minutesOfDay + 180;
  }
}

export function travelToLocation(state, targetLocId, rng = Math.random, customPath = null) {
  if (state.battle) return { ok: false, reason: 'Finish battle first.' };
  if (state.activeDungeon) return { ok: false, reason: 'Leave dungeon first.' };
  if (targetLocId === state.locationId) return { ok: false, reason: 'Already here.' };

  const pathInfo =
    customPath && customPath.coords?.length >= 2
      ? { coords: customPath.coords, totalM: customPath.totalM || customPath.distanceM || 400 }
      : findStreetPath(state.locationId, targetLocId);

  if (!pathInfo || pathInfo.coords.length < 2) return { ok: false, reason: 'No street path.' };

  state.locationId = targetLocId;
  state.statsLog.metersWalked += pathInfo.totalM;

  const mins = Math.max(4, Math.round(pathInfo.totalM / 80));
  advanceTimeAndWeather(state, mins, rng);

  const d = getHeroDerivedStats(state);
  const mpGain = hasPerk(state, 'perk_river_strider') ? 10 : 5;
  state.hero.mp = Math.min(d.maxMp, state.hero.mp + mpGain);

  let discoveredNew = false;
  if (!state.visited.includes(targetLocId)) {
    state.visited.push(targetLocId);
    discoveredNew = true;
    grantXpAndRewards(state, { xp: 14 });
    pushFx(state, { type: 'popup', locId: targetLocId, text: '📍 +14 EP', color: '#86efac' });
  }

  const destLoc = LOCATION_BY_ID[targetLocId];
  let discoveredLore = null;
  if (destLoc.loreId && LORE_PAGES[destLoc.loreId] && !state.loreFound.includes(destLoc.loreId)) {
    state.loreFound.push(destLoc.loreId);
    discoveredLore = destLoc.loreId;
    grantXpAndRewards(state, { xp: 15 });
    pushFx(state, { type: 'popup', locId: targetLocId, text: '📜 Chronik!', color: '#fde047' });
  }

  pushFx(state, {
    type: 'walkPolyline',
    coords: pathInfo.coords,
    distanceM: pathInfo.totalM,
    targetLocId,
  });
  pushFx(state, { type: 'sound', sound: 'step' });

  let ambushEnemyId = null;
  if (destLoc.danger >= 2 && destLoc.enemyPool.length > 0) {
    const nightBoost = getTimePhase(state) === 'night' ? 0.12 : 0;
    const fogBoost = state.weather === 'fog' ? 0.08 : 0;
    const chance = (destLoc.danger >= 3 ? 0.24 : 0.14) + nightBoost + fogBoost;
    if (rng() < chance) {
      ambushEnemyId = destLoc.enemyPool[Math.floor(rng() * destLoc.enemyPool.length)];
    }
  }

  return { ok: true, pathInfo, discoveredNew, discoveredLore, ambushEnemyId };
}

/**
 * COMPANIONS
 */
export function recruitCompanion(state, compId) {
  if (!COMPANIONS[compId]) return { ok: false };
  if (!state.companions.owned.includes(compId)) {
    state.companions.owned.push(compId);
    if (!state.companions.activeId) state.companions.activeId = compId;
    pushFx(state, { type: 'burst', locId: state.locationId, color: '#38bdf8', big: false });
    pushFx(state, { type: 'sound', sound: 'quest' });
    return { ok: true, newlyRecruited: true };
  }
  return { ok: true, newlyRecruited: false };
}

export function setActiveCompanion(state, compId) {
  if (compId !== null && !state.companions.owned.includes(compId)) return { ok: false };
  state.companions.activeId = compId;
  pushFx(state, { type: 'sound', sound: 'equip' });
  return { ok: true };
}

/**
 * EQUIPMENT, CRAFTING, COOKING & LUISENTOR ANVIL FORGE
 */
export function equipItem(state, bagIndex) {
  const itemId = state.hero.bag[bagIndex];
  const item = ITEMS[itemId];
  if (!item || item.slot === 'consumable') return { ok: false };

  const prev = state.hero.equipment[item.slot];
  state.hero.equipment[item.slot] = itemId;
  state.hero.bag.splice(bagIndex, 1);
  if (prev) state.hero.bag.push(prev);

  const d = getHeroDerivedStats(state);
  state.hero.hp = Math.min(d.maxHp, state.hero.hp);
  state.hero.mp = Math.min(d.maxMp, state.hero.mp);
  pushFx(state, { type: 'sound', sound: 'equip' });
  return { ok: true };
}

export function useInventoryItem(state, bagIndex) {
  const itemId = state.hero.bag[bagIndex];
  const item = ITEMS[itemId];
  if (!item || item.slot !== 'consumable') return { ok: false };
  if (item.effect?.battleDmg && !state.battle) return { ok: false, reason: 'Battle only.' };

  state.hero.bag.splice(bagIndex, 1);
  const d = getHeroDerivedStats(state);
  if (item.effect?.hp) state.hero.hp = Math.min(d.maxHp, state.hero.hp + item.effect.hp);
  if (item.effect?.mp) state.hero.mp = Math.min(d.maxMp, state.hero.mp + item.effect.mp);
  pushFx(state, { type: 'sound', sound: 'heal' });
  return { ok: true, item };
}

export function canCraftRecipe(state, recipeId) {
  const rec = RECIPES.find((r) => r.id === recipeId);
  if (!rec) return false;
  if (state.hero.gold < rec.goldCost) return false;
  for (const [mat, qty] of Object.entries(rec.ingredients)) {
    if ((state.hero.materials?.[mat] || 0) < qty) return false;
  }
  return true;
}

export function craftRecipe(state, recipeId) {
  const rec = RECIPES.find((r) => r.id === recipeId);
  if (!rec || !canCraftRecipe(state, recipeId)) return { ok: false };

  state.hero.gold -= rec.goldCost;
  for (const [mat, qty] of Object.entries(rec.ingredients)) {
    state.hero.materials[mat] -= qty;
  }
  state.hero.bag.push(rec.resultItem);
  state.statsLog.itemsCrafted = (state.statsLog.itemsCrafted || 0) + 1;
  const gainedXp = grantCappedChoreXp(state, 4);
  pushFx(state, { type: 'sound', sound: 'equip' });
  pushFx(state, { type: 'popup', locId: state.locationId, text: gainedXp ? `⚒️ +${gainedXp} EP` : '⚒️ Gefertigt!', color: '#fbbf24' });
  return { ok: true, item: ITEMS[rec.resultItem] };
}

export function canCookMeal(state, mealId) {
  const meal = COOKING_MEALS.find((m) => m.id === mealId);
  if (!meal) return false;
  for (const [mat, qty] of Object.entries(meal.ingredients)) {
    if ((state.hero.materials?.[mat] || 0) < qty) return false;
  }
  return true;
}

export function cookMeal(state, mealId) {
  const meal = COOKING_MEALS.find((m) => m.id === mealId);
  if (!meal || !canCookMeal(state, mealId)) return { ok: false };
  for (const [mat, qty] of Object.entries(meal.ingredients)) {
    state.hero.materials[mat] -= qty;
  }
  state.activeBuff = {
    ...meal.buff,
    battlesLeft: meal.buff.battles,
    icon: meal.icon,
    name: meal.name,
  };
  const d = getHeroDerivedStats(state);
  if (meal.healHp) state.hero.hp = Math.min(d.maxHp, state.hero.hp + meal.healHp);
  if (meal.healMp) state.hero.mp = Math.min(d.maxMp, state.hero.mp + meal.healMp);
  grantCappedChoreXp(state, 4);
  addFactionRep(state, { peene: 4 });
  pushFx(state, { type: 'sound', sound: 'heal' });
  pushFx(state, { type: 'popup', locId: state.locationId, text: `${meal.icon} Buff aktiv!`, color: '#fbbf24' });
  return { ok: true, meal };
}

export function getForgeUpgradeCost(state, slot) {
  const cur = state.hero.upgrades?.[slot] || 0;
  if (cur >= 3) return null;
  const nextLv = cur + 1;
  return { nextLv, gold: nextLv * 25, iron: nextLv * 2 };
}

export function upgradeEquippedSlot(state, slot, perfectForge = false) {
  const loc = LOCATION_BY_ID[state.locationId];
  if (!loc?.services?.includes('forge')) return { ok: false, reason: 'Luisentor only' };
  if (!state.hero.equipment[slot]) return { ok: false, reason: 'Empty slot' };
  const cost = getForgeUpgradeCost(state, slot);
  if (!cost) return { ok: false, reason: 'Maxed' };
  if (state.hero.gold < cost.gold || (state.hero.materials.rail_iron || 0) < cost.iron) {
    return { ok: false, reason: 'Not enough resources' };
  }
  const actualIron = perfectForge ? Math.max(1, cost.iron - 1) : cost.iron;
  state.hero.gold -= cost.gold;
  state.hero.materials.rail_iron -= actualIron;
  state.hero.upgrades[slot] = cost.nextLv;
  grantXpAndRewards(state, { xp: perfectForge ? 35 : 20, rep: { hanse: perfectForge ? 15 : 8 } });
  pushFx(state, { type: 'sound', sound: 'levelup' });
  pushFx(state, { type: 'burst', locId: state.locationId, color: '#fb923c', big: perfectForge });
  return { ok: true, newLevel: cost.nextLv, perfectForge, ironSaved: cost.iron - actualIron };
}

export function getShopPrice(state, itemId) {
  const item = ITEMS[itemId];
  if (!item) return 999;
  const d = getHeroDerivedStats(state);
  return Math.max(5, Math.round(item.price * (1 - d.shopDiscount)));
}

export function buyShopItem(state, itemId) {
  const locShop = SHOP_INVENTORIES[state.locationId] || [];
  if (!locShop.includes(itemId)) return { ok: false, reason: 'Not sold here.' };
  const price = getShopPrice(state, itemId);
  if (state.hero.gold < price) return { ok: false, reason: 'Not enough gold.' };

  state.hero.gold -= price;
  state.hero.bag.push(itemId);
  pushFx(state, { type: 'sound', sound: 'coin' });
  return { ok: true, item: ITEMS[itemId], price };
}

export function getRestCost(state) {
  const loc = LOCATION_BY_ID[state.locationId];
  if (!loc) return 15;
  if (loc.services.includes('healer') || loc.id === 'maria_rosenkranz' || loc.id === 'bartholomaei') return 0;
  if (loc.services.includes('rest')) return 10;
  return 15;
}

export function restAtLocation(state) {
  const cost = getRestCost(state);
  if (state.hero.gold < cost) return { ok: false, reason: 'notEnoughGold' };

  state.hero.gold -= cost;
  const d = getHeroDerivedStats(state);
  state.hero.hp = d.maxHp;
  state.hero.mp = d.maxMp;
  // Resting takes 4 hours — advances day/night cleanly so refreshing spots has real world pacing!
  advanceTimeAndWeather(state, 240);
  pushFx(state, { type: 'sound', sound: 'heal' });
  pushFx(state, { type: 'popup', locId: state.locationId, text: '💚 Ausgeruht (+4h)!', color: '#4ade80' });
  return { ok: true, cost };
}

/**
 * ACTIVITIES: INTERACTIVE FISHING, FORAGING & WORLD EVENTS
 */
export function advanceBounties(state, type, amount = 1) {
  if (!state.activeBounties) return;
  for (const b of state.activeBounties) {
    const def = BOUNTIES.find((x) => x.id === b.id);
    if (def && def.type === type && b.progress < def.goal) {
      b.progress = Math.min(def.goal, b.progress + amount);
    }
  }
}

export function resolveFishingCatch(state, quality = 'good', rng = Math.random) {
  const loc = LOCATION_BY_ID[state.locationId];
  if (!loc?.activities?.includes('fish')) return { ok: false };
  if (getRemainingSpotUses(state, state.locationId, 'fish') <= 0) {
    return {
      ok: false,
      reason: 'spotDepleted',
      message: {
        de: '🎣 Dieser Angelsteg ist für heute abgefischt – probiere ein anderes Ufer oder ruhe bis morgen!',
        en: '🎣 This fishing spot is fished out for today—try another Peene pier or rest until tomorrow!',
      },
    };
  }

  recordSpotUse(state, state.locationId, 'fish');
  advanceTimeAndWeather(state, 35, rng);
  const mult = hasPerk(state, 'perk_master_angler') ? 2 : 1;

  if (quality === 'miss') {
    return {
      ok: true,
      message: {
        de: '🎣 Der Fisch entkam ins Peene-Schilf – nächstes Mal klappt’s!',
        en: '🎣 The fish slipped back into the Peene reeds—try again!',
      },
    };
  }

  state.statsLog.fishCaught = (state.statsLog.fishCaught || 0) + 1;
  advanceBounties(state, 'fish', 1);

  const rainBonus = state.weather === 'rain' ? 0.15 : 0;
  const roll = quality === 'perfect' ? 0.95 : rng() + rainBonus;

  let result;
  if (roll > 0.82) {
    const gold = 16 * mult;
    const xpGained = grantCappedChoreXp(state, 4);
    grantXpAndRewards(state, {
      gold,
      mats: { baltic_amber: mult, peene_eel_raw: mult },
      rep: { peene: 6 },
    });
    result = {
      de: `🎣 PERFEKTER FANG! ${mult}× 🐟 Peene-Aal, ${mult}× 🔶 Bernstein & ${gold}🪙${xpGained ? ` (+${xpGained} EP)` : ''}!`,
      en: `🎣 PERFECT CATCH! ${mult}× 🐟 Peene Eel, ${mult}× 🔶 Amber & ${gold}🪙${xpGained ? ` (+${xpGained} XP)` : ''}!`,
    };
  } else if (roll > 0.35) {
    const xpGained = grantCappedChoreXp(state, 2);
    grantXpAndRewards(state, { mats: { peene_eel_raw: mult }, rep: { peene: 4 } });
    result = {
      de: `🎣 Petri Heil! Du landest ${mult}× 🐟 Frischen Peene-Aal${xpGained ? ` (+${xpGained} EP)` : ''}!`,
      en: `🎣 Nice catch! You reel in ${mult}× 🐟 Fresh Peene Eel${xpGained ? ` (+${xpGained} XP)` : ''}!`,
    };
  } else {
    const xpGained = grantCappedChoreXp(state, 2);
    grantXpAndRewards(state, { gold: 8, mats: { peene_herb: mult }, rep: { peene: 3 } });
    result = {
      de: `🎣 Du fischst ${mult}× 🌿 Peene-Heilkraut und 8🪙 aus dem Schilf${xpGained ? ` (+${xpGained} EP)` : ''}!`,
      en: `🎣 You hook ${mult}× 🌿 Peene Healing Herb and 8🪙 from the reeds${xpGained ? ` (+${xpGained} XP)` : ''}!`,
    };
  }

  pushFx(state, { type: 'sound', sound: 'coin' });
  pushFx(state, { type: 'popup', locId: state.locationId, text: '🎣 Fang!', color: '#38bdf8' });
  return { ok: true, message: result };
}

export function goFishing(state, rng = Math.random) {
  return resolveFishingCatch(state, 'good', rng);
}

export function forageArea(state, rng = Math.random) {
  const loc = LOCATION_BY_ID[state.locationId];
  if (!loc?.activities?.includes('forage')) return { ok: false };
  if (getRemainingSpotUses(state, state.locationId, 'forage') <= 0) {
    return {
      ok: false,
      reason: 'spotDepleted',
      message: {
        de: '🌿 Hier ist heute alles abgesucht – erkunde andere Orte in Demmin oder ruhe bis morgen!',
        en: '🌿 Everything here is foraged for today—explore another part of Demmin or rest until tomorrow!',
      },
    };
  }

  recordSpotUse(state, state.locationId, 'forage');
  advanceTimeAndWeather(state, 35, rng);
  advanceBounties(state, 'forage', 1);

  if (rng() < 0.45) {
    const ev = WORLD_EVENTS[Math.floor(rng() * WORLD_EVENTS.length)];
    state.activeWorldEvent = { eventId: ev.id, resolved: false, outcomeText: null };
    pushFx(state, { type: 'sound', sound: 'quest' });
    return { ok: true, worldEvent: ev };
  }

  const mult = hasPerk(state, 'perk_master_angler') ? 2 : 1;
  const pool =
    state.locationId.includes('eisen') || state.locationId.includes('ulanen') || state.locationId.includes('muehle')
      ? ['rail_iron', 'baltic_amber']
      : state.locationId.includes('devener') || state.locationId.includes('tannen') || state.locationId.includes('schweiz') || state.locationId.includes('eugenien')
      ? ['devener_oak', 'peene_herb', 'baltic_amber']
      : ['peene_herb', 'star_dust', 'devener_oak'];

  const matId = pool[Math.floor(rng() * pool.length)];
  const mat = MATERIALS[matId];
  const bonusGold = state.weather === 'storm' ? 12 : 6;
  const xpGained = grantCappedChoreXp(state, 3);
  grantXpAndRewards(state, { gold: bonusGold, mats: { [matId]: mult } });
  pushFx(state, { type: 'sound', sound: 'coin' });
  pushFx(state, { type: 'popup', locId: state.locationId, text: `${mat.icon} +${mult}`, color: '#86efac' });

  return {
    ok: true,
    message: {
      de: `🌿 Gefunden: ${mult}× ${mat.icon} ${mat.name.de} & ${bonusGold}🪙${xpGained ? ` (+${xpGained} EP)` : ''}!`,
      en: `🌿 Found: ${mult}× ${mat.icon} ${mat.name.en} & ${bonusGold}🪙${xpGained ? ` (+${xpGained} XP)` : ''}!`,
    },
  };
}

export function resolveWorldEventOption(state, optionId, miniGameResult = null) {
  if (!state.activeWorldEvent) return { ok: false };
  const ev = WORLD_EVENTS.find((e) => e.id === state.activeWorldEvent.eventId);
  if (!ev) return { ok: false };
  const opt = ev.options.find((o) => o.id === optionId);
  if (!opt) return { ok: false };

  let passed = true;
  if (miniGameResult && typeof miniGameResult.passed === 'boolean') {
    passed = miniGameResult.passed;
  } else if (opt.check) {
    const d = getHeroDerivedStats(state);
    passed = (d[opt.check.stat] || 5) >= opt.check.dc;
  }

  const reward = passed ? opt.successReward : opt.failReward;
  if (reward) grantXpAndRewards(state, reward);
  const outcomeText = passed ? opt.successText : opt.failText;
  state.activeWorldEvent.resolved = true;
  state.activeWorldEvent.outcomeText = outcomeText;
  pushFx(state, { type: 'sound', sound: passed ? 'quest' : 'coin' });
  return { ok: true, passed, outcomeText };
}

export function closeWorldEvent(state) {
  state.activeWorldEvent = null;
}

/**
 * TAVERN DICE ("Peene 17+4" at Kleine Hafenklause)
 */
export function resolveTavernDice(state, wager, playerScore, rng = Math.random) {
  if (getRemainingDiceGames(state) <= 0) return { ok: false, reason: 'diceLimit' };
  if (state.hero.gold < wager) return { ok: false, reason: 'notEnoughGold' };
  if (!state.dailyUsage) state.dailyUsage = {};
  state.dailyUsage[`${state.day}:dice`] = (state.dailyUsage[`${state.day}:dice`] || 0) + 1;
  let dealerScore = 0;
  while (dealerScore < 16) dealerScore += 1 + Math.floor(rng() * 6);
  const playerBust = playerScore > 21;
  const dealerBust = dealerScore > 21;
  let win = false;
  let draw = false;

  if (!playerBust && (dealerBust || playerScore > dealerScore)) {
    win = true;
    state.hero.gold += wager;
    addFactionRep(state, { peene: 3 });
    pushFx(state, { type: 'sound', sound: 'coin' });
  } else if (!playerBust && playerScore === dealerScore) {
    draw = true;
  } else {
    state.hero.gold = Math.max(0, state.hero.gold - wager);
    pushFx(state, { type: 'sound', sound: 'hit' });
  }

  return { ok: true, win, draw, playerScore, dealerScore, wager };
}

/**
 * BOUNTY BOARD
 */
export function acceptBounty(state, bountyId) {
  if (!BOUNTIES.some((b) => b.id === bountyId)) return { ok: false };
  if (state.activeBounties.some((b) => b.id === bountyId)) return { ok: false };
  state.activeBounties.push({ id: bountyId, progress: 0 });
  pushFx(state, { type: 'sound', sound: 'quest' });
  return { ok: true };
}

export function claimBounty(state, bountyId) {
  const idx = state.activeBounties.findIndex((b) => b.id === bountyId);
  if (idx === -1) return { ok: false };
  const def = BOUNTIES.find((b) => b.id === bountyId);
  if (!def || state.activeBounties[idx].progress < def.goal) return { ok: false };

  state.activeBounties.splice(idx, 1);
  grantXpAndRewards(state, {
    xp: def.reward.xp,
    gold: def.reward.gold,
    mats: def.reward.mats || null,
    rep: def.reward.rep ? { [def.faction]: def.reward.rep } : null,
  });
  pushFx(state, { type: 'burst', locId: state.locationId, color: '#fbbf24', big: false });
  pushFx(state, { type: 'sound', sound: 'quest' });
  return { ok: true, bounty: def };
}

/**
 * MULTI-ROOM DUNGEONS (with Interactive Lockpicking support!)
 */
export function startDungeon(state, dungeonId) {
  const d = DUNGEONS[dungeonId];
  if (!d || state.battle) return { ok: false };
  state.activeDungeon = {
    dungeonId,
    roomIdx: 0,
    roomResolved: false,
    lastMsg: null,
    clearedNow: false,
  };
  pushFx(state, { type: 'sound', sound: 'battle' });
  return { ok: true, dungeon: d };
}

export function resolveDungeonOption(state, optionId, miniGameResult = null) {
  const ad = state.activeDungeon;
  if (!ad || ad.roomResolved) return { ok: false };
  const dung = DUNGEONS[ad.dungeonId];
  const room = dung.rooms[ad.roomIdx];
  const opt = room?.options?.find((o) => o.id === optionId);
  if (!opt) return { ok: false };

  let passed = true;
  if (miniGameResult && typeof miniGameResult.passed === 'boolean') {
    passed = miniGameResult.passed;
  } else if (opt.check) {
    const d = getHeroDerivedStats(state);
    passed = (d[opt.check.stat] || 5) >= opt.check.dc;
  }

  if (passed) {
    if (opt.heal) {
      const d = getHeroDerivedStats(state);
      state.hero.hp = Math.min(d.maxHp, state.hero.hp + (opt.heal.hp || 0));
      state.hero.mp = Math.min(d.maxMp, state.hero.mp + (opt.heal.mp || 0));
      pushFx(state, { type: 'sound', sound: 'heal' });
    }
    if (opt.successReward) grantXpAndRewards(state, opt.successReward);
    ad.lastMsg = opt.successText;
  } else {
    if (opt.failDamage) {
      state.hero.hp = Math.max(1, state.hero.hp - opt.failDamage);
      pushFx(state, { type: 'sound', sound: 'hit' });
    }
    if (opt.failReward) grantXpAndRewards(state, opt.failReward);
    ad.lastMsg = opt.failText;
  }

  ad.roomResolved = true;
  return { ok: true, passed, msg: ad.lastMsg };
}

export function triggerDungeonRoomBattle(state) {
  const ad = state.activeDungeon;
  if (!ad) return { ok: false };
  const dung = DUNGEONS[ad.dungeonId];
  const room = dung.rooms[ad.roomIdx];
  if (!room?.battleEnemy) return { ok: false };
  return startBattle(state, room.battleEnemy, null, { dungeon: true });
}

export function advanceDungeonRoom(state) {
  const ad = state.activeDungeon;
  if (!ad) return { ok: false };
  const dung = DUNGEONS[ad.dungeonId];
  if (ad.roomIdx + 1 < dung.rooms.length) {
    ad.roomIdx += 1;
    ad.roomResolved = false;
    ad.lastMsg = null;
    pushFx(state, { type: 'sound', sound: 'step' });
    return { ok: true, finished: false };
  }
  if (!state.dungeonsCleared.includes(ad.dungeonId)) {
    state.dungeonsCleared.push(ad.dungeonId);
  }
  grantXpAndRewards(state, dung.clearReward || {});
  advanceBounties(state, 'dungeon', 1);
  ad.clearedNow = true;
  pushFx(state, { type: 'burst', locId: state.locationId, color: '#fde047', big: true });
  pushFx(state, { type: 'sound', sound: 'victory' });
  return { ok: true, finished: true, reward: dung.clearReward };
}

export function leaveDungeon(state) {
  state.activeDungeon = null;
}

export function startArenaMatch(state) {
  if (state.battle || state.arenaRank >= ARENA_TIERS.length) return { ok: false };
  const tier = ARENA_TIERS[state.arenaRank];
  return startBattle(state, tier.enemyId, null, { arenaTier: tier.rank });
}

/**
 * QUESTS & NPC DIALOGUE
 */
export function completeQuest(state, questId) {
  if (state.completedQuests.includes(questId)) return { ok: false };
  const q = QUESTS.find((item) => item.id === questId);
  if (!q) return { ok: false };

  state.activeQuests = state.activeQuests.filter((id) => id !== questId);
  state.completedQuests.push(questId);

  const res = grantXpAndRewards(state, q.reward || {});
  pushFx(state, { type: 'burst', locId: state.locationId, color: '#fbbf24', big: true });
  pushFx(state, { type: 'sound', sound: 'quest' });
  return { ok: true, quest: q, ...res };
}

export function unlockQuest(state, questId) {
  if (!state.activeQuests.includes(questId) && !state.completedQuests.includes(questId)) {
    state.activeQuests.unshift(questId);
  }
}

export function registerNpcMeeting(state, npcId) {
  const npc = NPCS[npcId];
  if (!npc || !npc.bioId || !PEOPLE_LORE[npc.bioId]) return { newlyMet: false };
  if (!state.peopleMet) state.peopleMet = [];
  if (!state.peopleMet.includes(npc.bioId)) {
    state.peopleMet.push(npc.bioId);
    grantXpAndRewards(state, { xp: 10 });
    return { newlyMet: true, bio: PEOPLE_LORE[npc.bioId] };
  }
  return { newlyMet: false, bio: PEOPLE_LORE[npc.bioId] };
}

export function getNpcNode(npc, nodeId = 'root') {
  if (!npc) return null;
  if (npc.nodes && npc.nodes[nodeId]) return npc.nodes[nodeId];
  return { text: npc.greeting, choices: npc.choices || [] };
}

export function findNpcChoice(npc, choiceId, nodeId = null) {
  if (!npc) return null;
  if (nodeId && npc.nodes?.[nodeId]) {
    const found = npc.nodes[nodeId].choices.find((c) => c.id === choiceId);
    if (found) return found;
  }
  if (npc.nodes) {
    for (const node of Object.values(npc.nodes)) {
      const found = (node.choices || []).find((c) => c.id === choiceId);
      if (found) return found;
    }
  }
  return (npc.choices || []).find((c) => c.id === choiceId) || null;
}

export function isChoiceLockedByBranch(state, npcId, choice) {
  if (!choice?.branchGroup) return false;
  const key = `branch:${npcId}:${choice.branchGroup}`;
  return Boolean(state.dialogFlags[key]);
}

export function selectNpcChoice(state, npcId, choiceId, nodeId = null) {
  const npc = NPCS[npcId];
  if (!npc) return { ok: false };
  const choice = findNpcChoice(npc, choiceId, nodeId);
  if (!choice) return { ok: false };

  // Pure conversation navigation node (no reward/branch lock)
  if (choice.nextNode && !choice.branchGroup && !choice.rewardOnce && !choice.check && !choice.completesQuest && !choice.recruitsCompanion && !choice.startsBattle) {
    const nextN = getNpcNode(npc, choice.nextNode);
    return {
      ok: true,
      nextNode: choice.nextNode,
      reply: nextN?.text || npc.greeting,
    };
  }

  const flagKey = `${npcId}:${choiceId}`;
  const branchKey = choice.branchGroup ? `branch:${npcId}:${choice.branchGroup}` : null;
  const alreadyDone = Boolean(state.dialogFlags[flagKey]);
  const branchUsed = Boolean(branchKey && state.dialogFlags[branchKey]);

  if (branchUsed && !alreadyDone) {
    return { ok: false, reason: 'branchLocked' };
  }

  if (choice.costGold && !alreadyDone) {
    if (state.hero.gold < choice.costGold) return { ok: false, reason: 'notEnoughGold' };
    state.hero.gold -= choice.costGold;
  }

  if (branchKey) {
    state.dialogFlags[branchKey] = choiceId;
    state.dialogFlags[flagKey] = true;
  }

  let replyObj = choice.reply;
  let checkPassed = null;
  let questCompleted = null;
  let battleEnemyId = null;
  let companionRecruited = null;
  let buffGranted = null;

  if (choice.check && !alreadyDone) {
    const d = getHeroDerivedStats(state);
    const heroStat = d[choice.check.stat] || 5;
    checkPassed = heroStat >= choice.check.dc;
    state.dialogFlags[flagKey] = true;
    if (checkPassed) {
      replyObj = choice.successReply;
      grantXpAndRewards(state, choice.successReward || {});
      pushFx(state, { type: 'sound', sound: 'quest' });
    } else {
      replyObj = choice.failReply;
      grantXpAndRewards(state, choice.failReward || {});
    }
  } else if (choice.rewardOnce && !alreadyDone) {
    state.dialogFlags[flagKey] = true;
    grantXpAndRewards(state, choice.rewardOnce);
    pushFx(state, { type: 'sound', sound: 'coin' });
  }

  if (choice.fullHeal && !alreadyDone) {
    state.dialogFlags[flagKey] = true;
    const d = getHeroDerivedStats(state);
    state.hero.hp = d.maxHp;
    state.hero.mp = d.maxMp;
    pushFx(state, { type: 'sound', sound: 'heal' });
  }

  if (choice.grantBuff && !alreadyDone && (checkPassed !== false)) {
    state.dialogFlags[flagKey] = true;
    state.activeBuff = {
      ...choice.grantBuff,
      battlesLeft: choice.grantBuff.battles || 3,
      name: choice.grantBuff.label,
    };
    buffGranted = choice.grantBuff;
    pushFx(state, { type: 'sound', sound: 'quest' });
  }

  if (choice.unlocksLore && !alreadyDone) {
    state.dialogFlags[flagKey] = true;
    for (const lid of choice.unlocksLore) {
      if (LORE_PAGES[lid] && !state.loreFound.includes(lid)) {
        state.loreFound.push(lid);
      }
    }
  }

  if (choice.recruitsCompanion) {
    state.dialogFlags[flagKey] = true;
    recruitCompanion(state, choice.recruitsCompanion);
    companionRecruited = choice.recruitsCompanion;
    if (!replyObj) replyObj = choice.successReply;
  }

  if (choice.startsBattle && (!choice.completesQuest || !state.completedQuests.includes(choice.completesQuest))) {
    state.dialogFlags[flagKey] = true;
    battleEnemyId = choice.startsBattle;
    startBattle(state, choice.startsBattle, choice.completesQuest || null);
  } else if (choice.completesQuest && !state.completedQuests.includes(choice.completesQuest)) {
    completeQuest(state, choice.completesQuest);
    questCompleted = choice.completesQuest;
    if (choice.unlocksQuest) unlockQuest(state, choice.unlocksQuest);
  }

  return {
    ok: true,
    nextNode: choice.nextNode || null,
    reply: replyObj,
    checkPassed,
    questCompleted,
    battleEnemyId,
    companionRecruited,
    buffGranted,
  };
}

/**
 * ACTIVE TACTICAL RPG BATTLE SYSTEM (Timing Strikes, Perfect Parry, Weaknesses, Guard Break, Statuses!)
 */
function pickEnemyIntent(en, turn) {
  if (en.stunned > 0) return 'stunned';
  if (en.isBoss && turn % 3 === 0) return 'boss_curse';
  if (turn % 2 === 0 && en.special) return en.special;
  return 'attack';
}

export function startBattle(state, enemyId, linkedQuestId = null, meta = {}) {
  const tpl = ENEMIES[enemyId];
  if (!tpl) return { ok: false };

  const en = {
    ...tpl,
    maxHp: tpl.hp,
    curHp: tpl.hp,
    guardMax: tpl.guardMax || 3,
    guard: tpl.guardMax || 3,
    broken: false,
    stunned: 0,
    shielded: false,
    statuses: {}, // { burn: turns, poison: turns, bleed: turns }
  };

  state.battle = {
    enemyId: tpl.id,
    enemy: en,
    enemyIntent: pickEnemyIntent(en, 1),
    linkedQuestId,
    meta,
    heroShield: false,
    heroStatuses: {},
    turn: 1,
    log: [],
    outcome: null,
    rewards: null,
    lastAnim: null,
  };
  pushFx(state, { type: 'sound', sound: tpl.isBoss || tpl.isMiniBoss ? 'boss' : 'battle' });
  return { ok: true, battle: state.battle };
}

export function performBattleAction(
  state,
  action,
  payload = null,
  rng = Math.random,
  timingQuality = 'good'
) {
  const b = state.battle;
  if (!b || b.outcome) return { ok: false };

  const h = state.hero;
  const d = getHeroDerivedStats(state);
  const en = b.enemy;
  const comp = getActiveCompanion(state);
  const compMult = hasPerk(state, 'perk_pack_leader') ? 1.5 : 1.0;

  b.heroShield = false;
  en.shielded = false;
  const turnMsgs = [];

  const anim = {
    seq: Date.now() + Math.random(),
    heroAct: action,
    element: 'steel',
    enemyDmg: 0,
    enemyCrit: false,
    weaknessHit: false,
    guardBroken: false,
    perfectHit: timingQuality === 'perfect',
    perfectParry: false,
    compAct: null,
    heroDmg: 0,
    heroHealed: 0,
  };

  const timingMult = timingQuality === 'perfect' ? 1.30 : timingQuality === 'weak' ? 0.72 : 1.0;
  if (timingQuality === 'perfect' && (action === 'attack' || action === 'skill')) {
    state.statsLog.perfectStrikes = (state.statsLog.perfectStrikes || 0) + 1;
  }

  // Meal Regen Buff at start of turn
  if (state.activeBuff?.regenHp) {
    h.hp = Math.min(d.maxHp, h.hp + state.activeBuff.regenHp);
    anim.heroHealed += state.activeBuff.regenHp;
    turnMsgs.push({
      de: `${state.activeBuff.icon} Mahlzeit-Regeneration: +${state.activeBuff.regenHp} LP!`,
      en: `${state.activeBuff.icon} Meal regeneration: +${state.activeBuff.regenHp} HP!`,
    });
  }

  // Helper to apply guard break & weakness scaling cleanly
  const applyDamageToEnemy = (baseDmg, element, guardDmg, statusToApply = null) => {
    const isWeak = Boolean(element && en.weakness && element === en.weakness);
    const rainWaterBoost = element === 'water' && state.weather === 'rain' ? 1.2 : 1.0;
    const brokenMult = en.broken ? 1.5 : 1.0;
    const weakMult = isWeak ? 1.4 : 1.0;
    const finalDmg = Math.max(4, Math.round(baseDmg * weakMult * brokenMult * rainWaterBoost));
    en.curHp = Math.max(0, en.curHp - finalDmg);
    anim.enemyDmg += finalDmg;
    anim.element = element || 'steel';
    if (isWeak) anim.weaknessHit = true;

    // Reduce enemy Guard pips!
    const totalGuardDmg = guardDmg + (isWeak ? 1 : 0) + (timingQuality === 'perfect' ? 1 : 0);
    if (!en.broken && totalGuardDmg > 0) {
      en.guard = Math.max(0, en.guard - totalGuardDmg);
      if (en.guard === 0) {
        en.broken = true;
        en.brokenTurns = 2; // Stays broken through enemy skip + hero's next punish turn!
        en.stunned = Math.max(1, en.stunned);
        anim.guardBroken = true;
        turnMsgs.push({
          de: `💥 DECKUNG GEBROCHEN! ${en.name.de} taumelt (betäubt & +50% Schaden)!`,
          en: `💥 GUARD BROKEN! ${en.name.en} is staggered (stunned & +50% dmg)!`,
        });
      }
    }

    if (statusToApply) {
      en.statuses[statusToApply] = 3;
    }
    return { finalDmg, isWeak };
  };

  // === 1. HERO ACTION ===
  let defendBlockMult = 1.0;
  if (action === 'attack') {
    const isCrit = rng() < d.critChance + (timingQuality === 'perfect' ? 0.15 : 0);
    const raw = (d.atk + Math.floor(rng() * 4) - Math.floor(en.def * 0.6)) * timingMult;
    const { finalDmg, isWeak } = applyDamageToEnemy(raw * (isCrit ? 1.4 : 1), 'steel', 1);
    const mpBonus = timingQuality === 'perfect' ? 9 : 6;
    h.mp = Math.min(d.maxMp, h.mp + mpBonus);
    anim.enemyCrit = isCrit;
    pushFx(state, { type: 'sound', sound: isCrit ? 'crit' : 'hit' });
    const tagDe = timingQuality === 'perfect' ? '⚡ PERFEKTER TREFFER! ' : timingQuality === 'weak' ? '💨 Streifschuss: ' : isCrit ? '💥 KRITISCH! ' : '⚔️ ';
    const tagEn = timingQuality === 'perfect' ? '⚡ PERFECT STRIKE! ' : timingQuality === 'weak' ? '💨 Glancing hit: ' : isCrit ? '💥 CRITICAL! ' : '⚔️ ';
    turnMsgs.push({
      de: `${tagDe}${finalDmg} Schaden${isWeak ? ' (SCHWÄCHE!)' : ''} (+${mpBonus} MP)!`,
      en: `${tagEn}${finalDmg} damage${isWeak ? ' (WEAKNESS!)' : ''} (+${mpBonus} MP)!`,
    });
  } else if (action === 'skill') {
    const sk = SKILLS[payload];
    const mpCost = sk ? Math.max(4, sk.mpCost - (hasPerk(state, 'perk_astral_focus') ? 3 : 0)) : 99;
    if (!sk || h.mp < mpCost || h.level < sk.unlockLv) {
      return { ok: false, reason: 'Cannot use skill.' };
    }
    h.mp -= mpCost;
    const scaleVal = d[sk.scaleStat] || 6;
    const focusMult = hasPerk(state, 'perk_astral_focus') ? 1.2 : 1.0;

    if (sk.type === 'heal_shield') {
      const heal = Math.round((16 + scaleVal * sk.mult) * focusMult);
      h.hp = Math.min(d.maxHp, h.hp + heal);
      b.heroShield = true;
      defendBlockMult = 0.55;
      b.heroStatuses = {};
      anim.heroHealed += heal;
      anim.element = sk.element;
      pushFx(state, { type: 'sound', sound: 'heal' });
      turnMsgs.push({
        de: `${sk.icon} ${sk.name.de}: +${heal} LP, gereinigt & Schild aktiv!`,
        en: `${sk.icon} ${sk.name.en}: +${heal} HP, cleansed & shield active!`,
      });
    } else {
      const isCrit =
        rng() <
        d.critChance +
          (sk.type === 'crit_damage' ? 0.25 : 0) +
          (timingQuality === 'perfect' ? 0.12 : 0);
      const raw =
        (d.atk * (0.78 + sk.mult * 0.34) + scaleVal * 0.45 - Math.floor(en.def * 0.45)) *
        focusMult *
        timingMult;
      const { finalDmg, isWeak } = applyDamageToEnemy(
        raw * (isCrit ? 1.32 : 1),
        sk.element,
        sk.guardBreak || 1,
        sk.applyStatus || null
      );
      anim.enemyCrit = isCrit;
      if (sk.type === 'stun') {
        en.stunned = 1;
        if (sk.id === 'hanse_bribe') h.gold += 8;
      }
      if (sk.type === 'lifesteal') {
        const leach = Math.max(6, Math.round(finalDmg * 0.45));
        h.hp = Math.min(d.maxHp, h.hp + leach);
        anim.heroHealed += leach;
      }
      pushFx(state, { type: 'sound', sound: 'crit' });
      turnMsgs.push({
        de: `${sk.icon} ${sk.name.de}: ${finalDmg} Schaden${isWeak ? ' (SCHWÄCHE!)' : ''}${
          timingQuality === 'perfect' ? ' ⚡PERFEKT!' : ''
        }!`,
        en: `${sk.icon} ${sk.name.en}: ${finalDmg} dmg${isWeak ? ' (WEAKNESS!)' : ''}${
          timingQuality === 'perfect' ? ' ⚡PERFECT!' : ''
        }!`,
      });
    }
  } else if (action === 'defend') {
    b.heroShield = true;
    const isParry = timingQuality === 'perfect';
    anim.perfectParry = isParry;
    defendBlockMult = isParry ? 0.25 : timingQuality === 'weak' ? 0.75 : 0.55;
    const mpGain = isParry ? 16 : timingQuality === 'weak' ? 8 : 12;
    h.mp = Math.min(d.maxMp, h.mp + mpGain);
    if (isParry) {
      state.statsLog.perfectParries = (state.statsLog.perfectParries || 0) + 1;
      const counter = Math.max(6, Math.round(d.atk * 0.55));
      applyDamageToEnemy(counter, 'steel', 1);
      pushFx(state, { type: 'sound', sound: 'crit' });
      turnMsgs.push({
        de: `⚡ PERFEKTE PARADE! 75% Block, +${mpGain} MP & ${counter} Konterschaden!`,
        en: `⚡ PERFECT PARRY! 75% block, +${mpGain} MP & ${counter} counter damage!`,
      });
    } else if (timingQuality === 'weak') {
      pushFx(state, { type: 'sound', sound: 'equip' });
      turnMsgs.push({
        de: `🛡️ Späte Deckung (25% Block & +${mpGain} MP)!`,
        en: `🛡️ Late Guard (25% block & +${mpGain} MP)!`,
      });
    } else {
      pushFx(state, { type: 'sound', sound: 'equip' });
      turnMsgs.push({
        de: `🛡️ Deckung erhoben (45% Block & +${mpGain} MP)!`,
        en: `🛡️ Guard raised (45% block & +${mpGain} MP)!`,
      });
    }
  } else if (action === 'item') {
    const idx = Number(payload);
    const itemId = h.bag[idx];
    const item = ITEMS[itemId];
    if (!item || item.slot !== 'consumable') return { ok: false };
    h.bag.splice(idx, 1);

    if (item.effect.battleDmg) {
      const { finalDmg, isWeak } = applyDamageToEnemy(
        item.effect.battleDmg,
        item.effect.element || 'fire',
        item.effect.guardBreak || 2,
        item.effect.applyStatus || null
      );
      if (item.effect.stun) en.stunned = 1;
      pushFx(state, { type: 'sound', sound: 'crit' });
      turnMsgs.push({
        de: `${item.icon} ${item.name.de}: ${finalDmg} Schaden${isWeak ? ' (SCHWÄCHE!)' : ''}!`,
        en: `${item.icon} ${item.name.en}: ${finalDmg} dmg${isWeak ? ' (WEAKNESS!)' : ''}!`,
      });
    } else {
      if (item.effect.hp) {
        h.hp = Math.min(d.maxHp, h.hp + item.effect.hp);
        anim.heroHealed += item.effect.hp;
      }
      if (item.effect.mp) h.mp = Math.min(d.maxMp, h.mp + item.effect.mp);
      if (item.effect.cleanse) b.heroStatuses = {};
      pushFx(state, { type: 'sound', sound: 'heal' });
      turnMsgs.push({
        de: `${item.icon} ${item.name.de} benutzt!`,
        en: `${item.icon} Used ${item.name.en}!`,
      });
    }
  } else if (action === 'flee') {
    if (en.isBoss || b.meta?.arenaTier) {
      turnMsgs.push({
        de: '👑 Aus diesem Ehrenkampf kann man nicht fliehen!',
        en: '👑 You cannot flee from this decisive fight!',
      });
    } else {
      b.outcome = 'fled';
      pushFx(state, { type: 'sound', sound: 'step' });
      b.log.unshift(...turnMsgs);
      b.lastAnim = anim;
      return { ok: true, outcome: 'fled' };
    }
  }

  // === 2. COMPANION AUTOMATIC ASSIST (Scales smoothly with Hero Level!) ===
  if (comp && en.curHp > 0) {
    const pwr = Math.round((comp.power + Math.floor(h.level * 1.1)) * compMult);
    anim.compAct = comp.icon;
    if (comp.battleAction === 'heal') {
      h.hp = Math.min(d.maxHp, h.hp + pwr);
      h.mp = Math.min(d.maxMp, h.mp + Math.round(4 * compMult));
      anim.heroHealed += pwr;
      turnMsgs.push({
        de: `${comp.icon} ${comp.name.de} heilt +${pwr} LP & +${Math.round(4 * compMult)} MP!`,
        en: `${comp.icon} ${comp.name.en} restores +${pwr} HP & +${Math.round(4 * compMult)} MP!`,
      });
    } else if (comp.battleAction === 'break_guard') {
      applyDamageToEnemy(pwr, 'arcane', 1);
      turnMsgs.push({
        de: `${comp.icon} ${comp.name.de} späht eine Lücke: ${pwr} Schaden & -1 Deckung!`,
        en: `${comp.icon} ${comp.name.en} spots a gap: ${pwr} dmg & -1 Guard!`,
      });
    } else if (comp.battleAction === 'swoop') {
      applyDamageToEnemy(pwr, 'water', 1);
      if (rng() < 0.18) en.stunned = 1;
      turnMsgs.push({
        de: `${comp.icon} ${comp.name.de} stürzt sich auf den Gegner: ${pwr} Schaden!`,
        en: `${comp.icon} ${comp.name.en} swoops down for ${pwr} damage!`,
      });
    } else {
      en.curHp = Math.max(0, en.curHp - pwr);
      anim.enemyDmg += pwr;
      turnMsgs.push({
        de: `${comp.icon} ${comp.name.de} hilft für ${pwr} Schaden!`,
        en: `${comp.icon} ${comp.name.en} assists for ${pwr} damage!`,
      });
    }
  }

  // === 3. ENEMY STATUS TICKS (Burn / Poison / Bleed) ===
  if (en.curHp > 0) {
    for (const st of ['burn', 'poison', 'bleed']) {
      if (en.statuses[st] > 0) {
        const dot = st === 'burn' ? 9 : 7;
        en.curHp = Math.max(0, en.curHp - dot);
        en.statuses[st] -= 1;
        anim.enemyDmg += dot;
        const icon = st === 'burn' ? '🔥' : st === 'poison' ? '☠️' : '🩸';
        turnMsgs.push({
          de: `${icon} Statuseffekt schadet ${en.name.de} für ${dot}!`,
          en: `${icon} Status effect deals ${dot} to ${en.name.en}!`,
        });
      }
    }
  }

  // === 4. CHECK ENEMY DEFEAT ===
  if (en.curHp <= 0) {
    b.outcome = 'victory';
    state.statsLog.battlesWon += 1;
    state.bestiary[en.id] = (state.bestiary[en.id] || 0) + 1;
    advanceBounties(state, 'battles', 1);

    if (state.activeBuff) {
      state.activeBuff.battlesLeft -= 1;
      if (state.activeBuff.battlesLeft <= 0) state.activeBuff = null;
    }

    const isNightFight = getTimePhase(state) === 'night' && !b.meta?.arenaTier;
    const goldMult =
      1 +
      d.cha * 0.04 +
      (hasPerk(state, 'perk_hanse_trader') ? 0.25 : 0) +
      (comp?.id === 'comp_bello' ? 0.2 : 0) +
      (state.weather === 'storm' ? 0.25 : 0) +
      (isNightFight ? 0.2 : 0);
    const xpMult = (state.weather === 'fog' ? 1.15 : 1.0) * (isNightFight ? 1.2 : 1.0);

    const totalGold = Math.round(en.gold * goldMult);
    const totalXp = Math.round(en.xp * xpMult);
    const droppedItem = en.loot && rng() < (en.isBoss || en.isMiniBoss ? 1 : 0.45) ? en.loot : null;
    const droppedMat = en.matDrop && rng() < 0.72 ? en.matDrop : null;

    const lvlRes = grantXpAndRewards(state, {
      xp: totalXp,
      gold: totalGold,
      item: droppedItem,
      mats: droppedMat ? { [droppedMat]: 1 } : null,
    });

    b.rewards = { xp: totalXp, gold: totalGold, item: droppedItem, mat: droppedMat, leveledUp: lvlRes.leveledUp };
    if (b.linkedQuestId) completeQuest(state, b.linkedQuestId);
    if (en.isBoss) {
      state.bossDefeated = true;
      completeQuest(state, 'mq_5');
    }
    if (b.meta?.dungeon && state.activeDungeon) state.activeDungeon.roomResolved = true;
    if (b.meta?.arenaTier) {
      const tier = ARENA_TIERS.find((t) => t.rank === b.meta.arenaTier);
      if (tier && state.arenaRank < tier.rank) {
        state.arenaRank = tier.rank;
        grantXpAndRewards(state, {
          gold: tier.bonusGold,
          item: tier.bonusItem || null,
          rep: { hanse: tier.rep },
        });
        if (state.arenaRank >= ARENA_TIERS.length) completeQuest(state, 'sq_arena');
      }
    }

    pushFx(state, { type: 'burst', locId: state.locationId, color: '#fbbf24', big: Boolean(en.isBoss || en.isMiniBoss) });
    pushFx(state, { type: 'sound', sound: en.isBoss ? 'victory' : 'quest' });
    b.log.unshift(...turnMsgs);
    b.lastAnim = anim;
    return { ok: true, outcome: 'victory', rewards: b.rewards, bossWin: Boolean(en.isBoss) };
  }

  // === 5. ENEMY TELEGRAPHED TURN ===
  if (en.stunned > 0) {
    en.stunned -= 1;
    turnMsgs.push({
      de: `💫 ${en.name.de} ist betäubt und verliert den Zug!`,
      en: `💫 ${en.name.en} is stunned and loses its turn!`,
    });
  } else {
    const intent = b.enemyIntent || 'attack';
    if (intent === 'shield') {
      en.guard = en.guardMax;
      en.shielded = true;
      const healE = Math.round(en.maxHp * 0.08);
      en.curHp = Math.min(en.maxHp, en.curHp + healE);
      turnMsgs.push({
        de: `🛡️ ${en.name.de} erneuert seine Deckung (+${healE} LP)!`,
        en: `🛡️ ${en.name.en} restores its Guard (+${healE} HP)!`,
      });
    } else {
      const hasAmulet = h.equipment.relic === 'three_rivers_amulet';
      const nightAtkMult = getTimePhase(state) === 'night' && !b.meta?.arenaTier ? 1.15 : 1.0;
      let eRaw = Math.round(en.atk * nightAtkMult) + Math.floor(rng() * 5) - Math.floor(d.def * 0.65);
      if (intent === 'boss_curse') eRaw = Math.round(eRaw * (hasAmulet ? 0.95 : 1.55));
      else if (intent === 'heavy') eRaw = Math.round(eRaw * 1.38);

      if (b.heroShield) eRaw = Math.round(eRaw * defendBlockMult);
      if (comp?.id === 'comp_britta') {
        eRaw = Math.round(eRaw * (hasPerk(state, 'perk_pack_leader') ? 0.72 : 0.80));
      }

      const eDmg = Math.max(anim.perfectParry ? 2 : 4, eRaw);
      h.hp = Math.max(0, h.hp - eDmg);
      anim.heroDmg = eDmg;
      pushFx(state, { type: 'sound', sound: 'hit' });

      if (!anim.perfectParry && ['burn', 'poison', 'bleed'].includes(intent)) {
        b.heroStatuses[intent] = 2;
      }

      turnMsgs.push({
        de:
          intent === 'boss_curse'
            ? `🌊 ${en.name.de} entfesselt den Fluch der Drei Ströme (${eDmg} Schaden${hasAmulet ? ' – durch Amulett abgeschwächt!' : ''})!`
            : intent === 'heavy'
            ? `💢 ${en.name.de} schlägt mit voller Wucht zu (${eDmg} Schaden)!`
            : `💥 ${en.name.de} greift an (${eDmg} Schaden)!`,
        en:
          intent === 'boss_curse'
            ? `🌊 ${en.name.en} unleashes the Curse of the Three Rivers (${eDmg} dmg${hasAmulet ? ' — softened by Amulet!' : ''})!`
            : intent === 'heavy'
            ? `💢 ${en.name.en} lands a heavy blow (${eDmg} dmg)!`
            : `💥 ${en.name.en} attacks (${eDmg} dmg)!`,
      });
    }
  }

  // Hero status ticks (real pressure — rewards cleansing water / shield skills!)
  for (const st of ['burn', 'poison', 'bleed']) {
    if (b.heroStatuses[st] > 0 && h.hp > 1) {
      const dot = 6;
      h.hp = Math.max(1, h.hp - dot);
      b.heroStatuses[st] -= 1;
      anim.heroDmg += dot;
    }
  }

  // === 6. CHECK HERO DEFEAT ===
  if (h.hp <= 0) {
    b.outcome = 'defeat';
    h.gold = Math.max(0, h.gold - 15);
    state.activeDungeon = null;
    state.locationId = 'wollweberviertel';
    h.hp = d.maxHp;
    h.mp = d.maxMp;
    pushFx(state, { type: 'sound', sound: 'defeat' });
  }

  if (en.broken) {
    en.brokenTurns = (en.brokenTurns || 1) - 1;
    if (en.brokenTurns <= 0) {
      en.broken = false;
      en.guard = en.guardMax;
    }
  }

  b.turn += 1;
  b.enemyIntent = pickEnemyIntent(en, b.turn);
  b.lastAnim = anim;
  b.log.unshift(...turnMsgs.reverse());
  return { ok: true, outcome: b.outcome };
}

export function closeBattle(state) {
  state.battle = null;
}

export { ELEMENTS };
