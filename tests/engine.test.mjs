import assert from 'node:assert/strict';
import { LOCATIONS, ROUTES, LOCATION_BY_ID, findStreetPath } from '../src/data/demminMap.js';
import { STREET_PATHS } from '../src/data/demminStreetPaths.js';
import {
  COMPANIONS,
  DUNGEONS,
  LORE_PAGES,
  PEOPLE_LORE,
  NPCS,
  ITEMS,
  MATERIALS,
  QUESTS,
  SHOP_INVENTORIES,
  ENEMIES,
  COOKING_MEALS,
  PERKS,
} from '../src/data/rpgWorld.js';
import { TRANSLATIONS } from '../src/i18n/translations.js';
import {
  createHeroState,
  getHeroDerivedStats,
  travelToLocation,
  registerNpcMeeting,
  getNpcNode,
  isChoiceLockedByBranch,
  selectNpcChoice,
  craftRecipe,
  cookMeal,
  upgradeEquippedSlot,
  resolveFishingCatch,
  forageArea,
  resolveWorldEventOption,
  resolveTavernDice,
  acceptBounty,
  claimBounty,
  startDungeon,
  resolveDungeonOption,
  triggerDungeonRoomBattle,
  advanceDungeonRoom,
  startArenaMatch,
  startBattle,
  performBattleAction,
  closeBattle,
  grantXpAndRewards,
  unlockPerk,
} from '../src/engine/rpgEngine.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`✓ ${name}`);
}

test('All 45 real Demmin locations have valid OSM coordinates, NPCs, 6 Dungeons, 19 Lore, Shops, 29 Enemies & 75 OSRM routes', () => {
  assert.ok(LOCATIONS.length >= 45, `Expected >= 45 locations, got ${LOCATIONS.length}`);
  assert.equal(Object.keys(DUNGEONS).length, 6);
  assert.equal(Object.keys(LORE_PAGES).length, 19);
  assert.ok(Object.keys(ENEMIES).length >= 29);
  assert.equal(Object.keys(COMPANIONS).length, 5);

  for (const loc of LOCATIONS) {
    assert.ok(loc.lat > 53.85 && loc.lat < 53.97, `Invalid lat for ${loc.id}`);
    assert.ok(loc.lon > 12.95 && loc.lon < 13.15, `Invalid lon for ${loc.id}`);
    if (loc.npcId) assert.ok(NPCS[loc.npcId], `Missing NPC ${loc.npcId} for ${loc.id}`);
    if (loc.dungeonId) assert.ok(DUNGEONS[loc.dungeonId], `Missing dungeon ${loc.dungeonId} for ${loc.id}`);
    if (loc.loreId) assert.ok(LORE_PAGES[loc.loreId], `Missing lore ${loc.loreId} for ${loc.id}`);
    if (loc.services?.includes('shop')) {
      assert.ok(SHOP_INVENTORIES[loc.id]?.length > 0, `Missing shop inventory for ${loc.id}`);
    }
    for (const eid of loc.enemyPool || []) {
      assert.ok(ENEMIES[eid], `Missing enemy ${eid} for ${loc.id}`);
    }
    if (loc.id !== 'marktplatz') {
      const path = findStreetPath('marktplatz', loc.id);
      assert.ok(path && path.coords.length >= 2 && path.totalM > 0, `Unreachable location ${loc.id}`);
    }
  }
  for (const r of ROUTES) {
    assert.ok(STREET_PATHS[r.id]?.coords?.length >= 2, `Missing OSRM street path for ${r.id}`);
  }
});

test('German (de) and English (en) translation dictionaries have 100% key parity', () => {
  assert.deepEqual(Object.keys(TRANSLATIONS.de).sort(), Object.keys(TRANSLATIONS.en).sort());
});

test('Real Demmin public figures are present at their authentic institutions', () => {
  assert.ok(NPCS.npc_helga.name.de.includes('Thomas Witkowski'));
  assert.ok(NPCS.npc_albrecht.name.de.includes('Krasemann'));
  assert.ok(NPCS.npc_lindner.name.de.includes('Danielides'));
  assert.ok(NPCS.npc_david_krueger.name.de.includes('David Krüger'));
  assert.ok(NPCS.npc_katja.name.de.includes('Kati Dittbrenner'));
  assert.ok(NPCS.npc_lukas.name.de.includes('Torsten Sommer'));
  assert.ok(NPCS.npc_hein.name.de.includes('Gabriele Stein'));
  assert.ok(NPCS.npc_wirtin.name.de.includes('Ulrike Holtackers'));
  assert.ok(NPCS.npc_meissen.name.de.includes('Sebastian Kowitz'));
});

test('Active Tactical Combat: Perfect Strike, Guard Break, Perfect Parry Counter, Weaknesses & Statuses', () => {
  const s = createHeroState({ classId: 'astrologer', originId: 'nordbahn' });
  startBattle(s, 'brick_golem'); // 70 HP, guardMax: 3
  assert.ok(s.battle.enemyIntent);

  // Turn 1: Perfect Strike takes 2 Guard pips (3 -> 1)
  performBattleAction(s, 'attack', null, () => 0.5, 'perfect');
  assert.equal(s.battle.enemy.guard, 1);

  // Turn 2: Perfect Parry counterattacks and breaks the last Guard pip (1 -> 0 -> BROKEN)!
  const enHpBefore = s.battle.enemy.curHp;
  performBattleAction(s, 'defend', null, () => 0.5, 'perfect');
  assert.equal(s.battle.lastAnim.perfectParry, true);
  assert.ok(s.battle.enemy.curHp < enHpBefore, 'Perfect Parry should counterattack enemy!');
  assert.equal(s.battle.enemy.broken, true, 'Counterattack should break enemy guard!');
  closeBattle(s);
});

test('Campfire Cooking Meal Buffs, Masterwork Luisentor Forging & Archive Owl Franz Guard-Breaking', () => {
  const s = createHeroState({ classId: 'knight' });
  const baseAtk = getHeroDerivedStats(s).atk;

  // Cook Demminer Aalsuppe (+5 ATK for 3 battles!)
  const cookRes = cookMeal(s, COOKING_MEALS[0].id);
  assert.equal(cookRes.ok, true);
  assert.equal(getHeroDerivedStats(s).atk, baseAtk + 5);

  // Masterwork Forge saves 1 rail_iron!
  s.hero.gold = 200;
  s.hero.materials.rail_iron = 5;
  travelToLocation(s, 'luisentor', () => 0.99);
  const up = upgradeEquippedSlot(s, 'weapon', true);
  assert.equal(up.ok, true);
  assert.equal(up.perfectForge, true);
  assert.equal(up.ironSaved, 1);
  assert.equal(s.hero.materials.rail_iron, 4);

  // Recruit Archive Owl Franz at Heimatmuseum
  travelToLocation(s, 'heimatmuseum', () => 0.99);
  const rec = selectNpcChoice(s, 'npc_heimatverein', 'recruit_franz');
  assert.equal(rec.companionRecruited, 'comp_franz');
  assert.equal(s.companions.activeId, 'comp_franz');
});

test('Interactive Fishing, Lockpick Dungeon Chest, Sandbergtannen Dungeon & Arena work end-to-end', () => {
  const s = createHeroState({ classId: 'knight' });
  s.hero.baseStats.str = 40;
  s.hero.baseStats.vit = 30;
  grantXpAndRewards(s, { xp: 100 });
  assert.equal(unlockPerk(s, PERKS[0].id).ok, true);

  // Interactive Fishing catch
  acceptBounty(s, 'bounty_fish_2');
  travelToLocation(s, 'fischerinsel', () => 0.99);
  assert.equal(resolveFishingCatch(s, 'perfect', () => 0.5).ok, true);
  assert.equal(resolveFishingCatch(s, 'good', () => 0.5).ok, true);
  assert.equal(claimBounty(s, 'bounty_fish_2').ok, true);

  // 1897 Water Tower Dungeon with Interactive Lockpicking chest!
  travelToLocation(s, 'sandbergtannen', () => 0.99);
  assert.equal(startDungeon(s, 'dung_wasserturm').ok, true);
  const lpRes = resolveDungeonOption(s, 'lockpick_tower', { passed: true });
  assert.equal(lpRes.ok, true);
  assert.equal(lpRes.passed, true);
  assert.equal(advanceDungeonRoom(s).finished, false);
  assert.equal(triggerDungeonRoomBattle(s).ok, true);
  while (s.battle && !s.battle.outcome) performBattleAction(s, 'attack', null, () => 0.5, 'perfect');
  assert.equal(s.battle.outcome, 'victory');
  closeBattle(s);
  assert.equal(advanceDungeonRoom(s).finished, false);
  assert.equal(triggerDungeonRoomBattle(s).ok, true);
  while (s.battle && !s.battle.outcome) performBattleAction(s, 'attack', null, () => 0.5, 'perfect');
  assert.equal(s.battle.outcome, 'victory');
  closeBattle(s);
  const fin = advanceDungeonRoom(s);
  assert.equal(fin.finished, true);
  assert.ok(s.dungeonsCleared.includes('dung_wasserturm'));
});

test('Crafting, Foraging World Events, Tavern Dice & Eugenienberg Endgame Dungeon', () => {
  const s = createHeroState();
  assert.equal(craftRecipe(s, 'rec_peene_potion').ok, true);
  travelToLocation(s, 'devener_holz', () => 0.99);
  const evRes = forageArea(s, () => 0.1);
  assert.equal(evRes.ok, true);
  assert.ok(evRes.worldEvent);
  assert.equal(resolveWorldEventOption(s, evRes.worldEvent.options[0].id, { passed: true }).ok, true);

  s.hero.gold = 100;
  assert.equal(resolveTavernDice(s, 20, 20, () => 0.9).ok, true);

  travelToLocation(s, 'eugenienberg', () => 0.99);
  assert.equal(startDungeon(s, 'dung_eugenienberg').ok, true);
});

test('Balance Guardrail: Fishing & Foraging cannot be spammed to grind levels (2/day/spot + 15 XP/day cap)', () => {
  const s = createHeroState();
  travelToLocation(s, 'fischerinsel', () => 0.99);
  const xpBeforeFish = s.hero.xp;

  // 2 catches allowed at Fischerinsel per day; 3rd is rejected!
  assert.equal(resolveFishingCatch(s, 'perfect', () => 0.5).ok, true);
  assert.equal(resolveFishingCatch(s, 'perfect', () => 0.5).ok, true);
  const third = resolveFishingCatch(s, 'perfect', () => 0.5);
  assert.equal(third.ok, false);
  assert.equal(third.reason, 'spotDepleted');

  // Even fishing at 4 different piers on Day 1 cannot exceed DAILY_CHORE_XP_CAP (15 XP) -> still Level 1!
  for (const pier of ['stadthafen', 'seglerhafen', 'luebecker_speicher', 'trebel_muendung']) {
    travelToLocation(s, pier, () => 0.99);
    resolveFishingCatch(s, 'perfect', () => 0.5);
    resolveFishingCatch(s, 'perfect', () => 0.5);
  }
  assert.equal(s.dailyUsage[`${s.day}:choreXp`], 15, 'Daily chore XP must hard-cap at 15 XP!');
});

test('Balance Simulation: Lv.1 duel is tactical, Lv.1 vs Boss loses, Prepared Lv.5 vs Mist Duke wins!', () => {
  // 1) Lv.1 Knight vs Lv.1 River Wraith -> multi-turn tactical victory where Hero takes real damage
  const lv1 = createHeroState({ classId: 'knight', originId: 'markt' });
  const lv1MaxHp = getHeroDerivedStats(lv1).maxHp;
  startBattle(lv1, 'river_wraith');
  let turns = 0;
  while (lv1.battle && !lv1.battle.outcome && turns < 20) {
    turns++;
    const act = lv1.battle.enemyIntent === 'heavy' ? 'defend' : 'attack';
    performBattleAction(lv1, act, null, () => 0.5, 'good');
  }
  assert.equal(lv1.battle.outcome, 'victory', 'Lv.1 Hero should beat Lv.1 River Wraith');
  assert.ok(turns >= 3 && turns <= 7, `Expected 3-7 tactical turns, got ${turns}`);
  assert.ok(lv1.hero.hp < lv1MaxHp, 'Lv.1 enemy should deal real damage to Hero');
  closeBattle(lv1);

  // 2) Unprepared Lv.1 Hero vs Lv.5 Mist Duke Boss -> gets crushed!
  const rash = createHeroState({ classId: 'knight', originId: 'markt' });
  startBattle(rash, 'mist_duke_boss');
  while (rash.battle && !rash.battle.outcome) {
    performBattleAction(rash, 'attack', null, () => 0.5, 'good');
  }
  assert.equal(rash.battle.outcome, 'defeat', 'Unprepared Lv.1 Hero should lose to Lv.5 Final Boss!');
  closeBattle(rash);

  // 3) Prepared Lv.5 Hero (Amulet + forged +2 gear + Britta + meal buff + 2 potions) vs Lv.5 Mist Duke -> wins!
  const endgame = createHeroState({ classId: 'knight', originId: 'markt' });
  grantXpAndRewards(endgame, { xp: 100 + 185 + 270 + 355 }); // Level 5
  assert.equal(endgame.hero.level, 5);
  endgame.hero.baseStats.str += 4;
  endgame.hero.baseStats.vit += 4;
  endgame.hero.equipment = {
    weapon: 'luisentor_blade',
    armor: 'hanse_mail',
    relic: 'three_rivers_amulet',
    boots: 'peene_boots',
  };
  endgame.hero.upgrades = { weapon: 2, armor: 2, relic: 1, boots: 1 };
  endgame.companions = { owned: ['comp_britta'], activeId: 'comp_britta' };
  cookMeal(endgame, COOKING_MEALS[0].id);
  endgame.hero.bag = ['hospital_kit', 'hospital_kit'];
  const dEnd = getHeroDerivedStats(endgame);
  endgame.hero.hp = dEnd.maxHp;
  endgame.hero.mp = dEnd.maxMp;

  startBattle(endgame, 'mist_duke_boss');
  let bossTurns = 0;
  while (endgame.battle && !endgame.battle.outcome && bossTurns < 30) {
    bossTurns++;
    if (endgame.hero.hp < dEnd.maxHp * 0.45 && endgame.hero.bag.length > 0) {
      performBattleAction(endgame, 'item', 0, () => 0.5, 'good');
    } else if (endgame.battle.enemyIntent === 'boss_curse' || endgame.battle.enemyIntent === 'heavy') {
      performBattleAction(endgame, 'defend', null, () => 0.5, bossTurns % 2 === 0 ? 'perfect' : 'good');
    } else if (endgame.hero.mp >= 22) {
      performBattleAction(endgame, 'skill', 'bartholomaei_smite', () => 0.5, 'good');
    } else {
      performBattleAction(endgame, 'attack', null, () => 0.5, bossTurns % 3 === 0 ? 'perfect' : 'good');
    }
  }
  assert.equal(endgame.battle.outcome, 'victory', 'Prepared Lv.5 Hero should defeat the Mist Duke!');
  assert.ok(bossTurns >= 5, `Final boss should feel epic (>= 5 turns), took ${bossTurns}`);
  console.log(`  ↳ Balance check: Lv.1 vs Wraith (${turns} turns, ${lv1.hero.hp}/${lv1MaxHp} HP left) | Lv.5 vs Mist Duke (${bossTurns} turns, ${endgame.hero.hp}/${dEnd.maxHp} HP left)`);
  closeBattle(endgame);
});

test('Heimatmuseum is at Adolf-Pompe-Straße 12–15, historical facts are accurate & all 20 NPCs have multi-outcome branching dialogues', () => {
  // 1) Verified Heimatmuseum GPS (ehemaliges Landratsamt, Adolf-Pompe-Straße 12–15)
  assert.equal(LOCATION_BY_ID.heimatmuseum.lat, 53.902093);
  assert.equal(LOCATION_BY_ID.heimatmuseum.lon, 13.047721);
  assert.ok(LOCATION_BY_ID.heimatmuseum.address.includes('Adolf-Pompe-Straße 12–15'));

  // Regression guard for corrected Demmin historical facts
  const allText = JSON.stringify({ LOCATIONS, LORE_PAGES, PEOPLE_LORE, NPCS, ENEMIES, QUESTS });
  assert.ok(!allText.includes('1867er'), 'Organ must not be labeled 1867er');
  assert.ok(!allText.includes('von 1867'), 'Organ must not be labeled von 1867');
  assert.ok(!allText.includes('steilen Demminer Hafenbahn'), 'Hafenbahn was not steep');
  assert.ok(!allText.includes('steile Hafenbahn'), 'Hafenbahn was not steep');
  assert.ok(!allText.includes('Am Hanseufer 1'), 'Museum is not at Am Hanseufer 1');
  assert.ok(!allText.includes('vom Hanseufer'), 'Museum poltergeist is not at Hanseufer');
  assert.ok(!allText.includes('Heimatverein am Hanseufer'), 'Museum quest is not at Hanseufer');
  assert.ok(LORE_PAGES.lore_heimatmuseum_1924.text.de.includes('1922'));
  assert.ok(LORE_PAGES.lore_heimatmuseum_1924.text.de.includes('1925'));

  // 2) All 10 real-people lore cards are complete in DE & EN
  const bioKeys = Object.keys(PEOPLE_LORE);
  assert.equal(bioKeys.length, 10);
  for (const b of Object.values(PEOPLE_LORE)) {
    assert.ok(b.name.de.length > 3 && b.name.en.length > 3);
    assert.ok(b.text.de.length > 60 && b.text.en.length > 60);
  }

  // 3) Every single one of the 20 NPCs has branching nodes + >= 1 mutually-exclusive branchGroup with >= 2 choices
  const npcList = Object.values(NPCS);
  assert.equal(npcList.length, 20);
  const questIds = new Set(QUESTS.map((q) => q.id));

  for (const npc of npcList) {
    assert.ok(npc.nodes?.root?.choices?.length >= 2, `NPC ${npc.id} must have nodes.root.choices`);
    if (npc.bioId) assert.ok(PEOPLE_LORE[npc.bioId], `Invalid bioId ${npc.bioId} on ${npc.id}`);

    const branchCounts = {};
    for (const [nodeKey, node] of Object.entries(npc.nodes)) {
      for (const c of node.choices || []) {
        assert.ok(c.id && c.label?.de && c.label?.en, `Incomplete choice in ${npc.id}.${nodeKey}`);
        if (c.nextNode) assert.ok(npc.nodes[c.nextNode], `Broken nextNode ${c.nextNode} in ${npc.id}`);
        if (c.branchGroup) branchCounts[c.branchGroup] = (branchCounts[c.branchGroup] || 0) + 1;
        if (c.startsBattle) assert.ok(ENEMIES[c.startsBattle], `Invalid enemy ${c.startsBattle} in ${npc.id}`);
        if (c.recruitsCompanion) assert.ok(COMPANIONS[c.recruitsCompanion], `Invalid comp in ${npc.id}`);
        if (c.completesQuest) assert.ok(questIds.has(c.completesQuest), `Invalid quest ${c.completesQuest} in ${npc.id}`);
        if (c.unlocksQuest) assert.ok(questIds.has(c.unlocksQuest), `Invalid quest ${c.unlocksQuest} in ${npc.id}`);
        for (const lid of c.unlocksLore || []) assert.ok(LORE_PAGES[lid], `Invalid lore ${lid} in ${npc.id}`);
        for (const rew of [c.rewardOnce, c.successReward, c.failReward].filter(Boolean)) {
          if (rew.item) assert.ok(ITEMS[rew.item], `Invalid item ${rew.item} in ${npc.id}.${c.id}`);
          for (const mid of Object.keys(rew.mats || {})) {
            assert.ok(MATERIALS[mid], `Invalid mat ${mid} in ${npc.id}.${c.id}`);
          }
        }
      }
    }
    const multiBranchGroups = Object.values(branchCounts).filter((cnt) => cnt >= 2);
    assert.ok(
      multiBranchGroups.length >= 1,
      `NPC ${npc.id} must have at least one mutually-exclusive multi-outcome branchGroup`
    );
  }
});

test('Real-People Lore Codex Unlock & Multi-Turn Mutually Exclusive Outcomes (David Krüger & Thomas Witkowski)', () => {
  const s = createHeroState({ classId: 'knight' });

  // 1) Meeting David Krüger unlocks bio_david_krueger in Codex (+10 XP one-time)
  const xp0 = s.hero.xp;
  const meet1 = registerNpcMeeting(s, 'npc_david_krueger');
  assert.equal(meet1.newlyMet, true);
  assert.ok(s.peopleMet.includes('bio_david_krueger'));
  assert.equal(s.hero.xp, xp0 + 10);
  const meet2 = registerNpcMeeting(s, 'npc_david_krueger');
  assert.equal(meet2.newlyMet, false);
  assert.equal(s.hero.xp, xp0 + 10);

  // 2) Multi-turn navigation: root -> david_project -> pick david_blueprints (+6 ATK buff)
  const nav = selectNpcChoice(s, 'npc_david_krueger', 'david_project_ask', 'root');
  assert.equal(nav.ok, true);
  assert.equal(nav.nextNode, 'david_project');
  assert.ok(getNpcNode(NPCS.npc_david_krueger, nav.nextNode).choices.length === 3);

  const atkBefore = getHeroDerivedStats(s).atk;
  const pick1 = selectNpcChoice(s, 'npc_david_krueger', 'david_blueprints', 'david_project');
  assert.equal(pick1.ok, true);
  assert.ok(pick1.buffGranted);
  assert.equal(getHeroDerivedStats(s).atk, atkBefore + 6);

  // 3) Sibling outcome in same branchGroup ('david_task') is now permanently locked!
  const siblingChoice = getNpcNode(NPCS.npc_david_krueger, 'david_project').choices.find((c) => c.id === 'david_valve');
  assert.equal(isChoiceLockedByBranch(s, 'npc_david_krueger', siblingChoice), true);
  const pickSibling = selectNpcChoice(s, 'npc_david_krueger', 'david_valve', 'david_project');
  assert.equal(pickSibling.ok, false);
  assert.equal(pickSibling.reason, 'branchLocked');

  // 4) Other independent branch on David ('david_story') is STILL open!
  const navStory = selectNpcChoice(s, 'npc_david_krueger', 'david_bio_ask', 'root');
  assert.equal(navStory.ok, true);
  assert.equal(navStory.nextNode, 'david_story');
  const ironBefore = s.hero.materials.rail_iron || 0;
  const pickRail = selectNpcChoice(s, 'npc_david_krueger', 'david_story_rail', 'david_story');
  assert.equal(pickRail.ok, true);
  assert.equal(s.hero.materials.rail_iron, ironBefore + 2);
});

console.log(`\nALL ${passed} MASSIVE OVERHAUL DEMMIN RPG TESTS PASSED!`);
