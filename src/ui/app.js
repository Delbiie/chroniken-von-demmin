/**
 * CHRONIKEN VON DEMMIN — Extensive Interactive Open-World RPG UI Controller (v3)
 */

import { LOCATIONS, LOCATION_BY_ID } from '../data/demminMap.js';
import {
  AVATARS,
  RANDOM_NAMES,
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
  FACTIONS,
  LORE_PAGES,
  PEOPLE_LORE,
  WORLD_EVENTS,
  WEATHER_TYPES,
  ELEMENTS,
  QUESTS,
  NPCS,
  SHOP_INVENTORIES,
} from '../data/rpgWorld.js';
import { t, pickLang } from '../i18n/translations.js';
import {
  STAT_KEYS,
  EQUIP_SLOTS,
  xpForNextLevel,
  createHeroState,
  getHeroClass,
  getHeroDerivedStats,
  getActiveCompanion,
  getFactionTier,
  getTimePhase,
  formatClock,
  spendStatPoint,
  unlockPerk,
  travelToLocation,
  setActiveCompanion,
  equipItem,
  useInventoryItem,
  canCraftRecipe,
  craftRecipe,
  canCookMeal,
  cookMeal,
  getForgeUpgradeCost,
  upgradeEquippedSlot,
  getShopPrice,
  buyShopItem,
  getRestCost,
  restAtLocation,
  getRemainingSpotUses,
  getRemainingDiceGames,
  DAILY_SPOT_LIMIT,
  DAILY_DICE_LIMIT,
  resolveFishingCatch,
  forageArea,
  resolveWorldEventOption,
  closeWorldEvent,
  resolveTavernDice,
  acceptBounty,
  claimBounty,
  startDungeon,
  resolveDungeonOption,
  triggerDungeonRoomBattle,
  advanceDungeonRoom,
  leaveDungeon,
  startArenaMatch,
  registerNpcMeeting,
  getNpcNode,
  isChoiceLockedByBranch,
  selectNpcChoice,
  startBattle,
  performBattleAction,
  closeBattle,
} from '../engine/rpgEngine.js';
import { DemminRpgMapRenderer } from '../render/boardRenderer.js';
import {
  BattleStageCanvas,
  runTimingMeter,
  runFishingMiniGame,
  runLockpickMiniGame,
} from '../render/battleAndMiniGames.js';
import { soundEngine } from '../audio/soundEngine.js';

const SAVE_KEY = 'chroniken_demmin_rpg_save_v3';
const PREFS_KEY = 'chroniken_demmin_rpg_prefs_v2';
const $ = (id) => document.getElementById(id);

let prefs = { lang: 'de', mapStyle: 'streets', activeTiming: true };
let state = null;
let renderer = null;
let battleStage = null;
let cancelActiveTiming = null;
let cancelFishing = null;
let cancelLockpick = null;
let codexTab = 'lore';
let activeNpcNodeId = 'root';
let diceSession = null;

let draft = {
  avatar: '🛡️',
  classId: 'knight',
  originId: 'markt',
  bonusStats: { str: 2, dex: 1, int: 0, cha: 1, vit: 1 },
};

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) prefs = { ...prefs, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
}

function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

function loadSavedCampaign() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.version === 8 && parsed.hero && LOCATION_BY_ID[parsed.locationId]) {
        parsed.fxQueue = [];
        parsed.battle = null;
        parsed.activeDungeon = null;
        parsed.activeWorldEvent = null;
        if (!parsed.dailyUsage) parsed.dailyUsage = {};
        if (!parsed.peopleMet) parsed.peopleMet = [];
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function saveCampaign() {
  if (!state) return;
  try {
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({ ...state, fxQueue: [], battle: null, activeDungeon: null, activeWorldEvent: null })
    );
  } catch {
    // ignore
  }
}

function showToast(msg) {
  const host = $('toastStack');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 3000);
}

function drainFx() {
  if (!state || !state.fxQueue || state.fxQueue.length === 0) return;
  const batch = state.fxQueue.splice(0, state.fxQueue.length);
  renderer.ingestFx(batch);
  for (const fx of batch) {
    if (fx.type === 'sound') soundEngine.play(fx.sound);
    else if (fx.type === 'levelup') {
      showToast(t(prefs.lang, 'levelUpToast', { lv: fx.level }));
    }
  }
}

/* ==========================================================================
   CHARACTER CREATOR
   ========================================================================== */
function getCreatorFreePoints() {
  const spent = STAT_KEYS.reduce((s, k) => s + (draft.bonusStats[k] || 0), 0);
  return 5 - spent;
}

function renderCreator() {
  const L = prefs.lang;
  $('uiCreatorTitle').textContent = t(L, 'creatorTitle');
  $('uiCreatorLead').textContent = t(L, 'creatorLead');
  $('uiHeroNameLbl').textContent = t(L, 'heroNameLabel');
  $('btnRandomName').textContent = t(L, 'randomNameBtn');
  $('uiAvatarLbl').textContent = t(L, 'avatarLabel');
  $('uiOriginLbl').textContent = t(L, 'originLabel');
  $('uiClassLbl').textContent = t(L, 'classLabel');
  $('uiStatsLbl').textContent = t(L, 'statsLabel');
  $('btnBeginAdventure').textContent = t(L, 'startAdventureBtn');
  $('btnResumeSave').textContent = t(L, 'resumeAdventureBtn');
  $('btnResumeSave').classList.toggle('hidden', !loadSavedCampaign());

  $('avatarPicker').innerHTML = AVATARS.map(
    (av) => `<button type="button" class="av-btn ${draft.avatar === av ? 'active' : ''}" data-av="${av}">${av}</button>`
  ).join('');

  $('originPicker').innerHTML = ORIGINS.map(
    (o) => `
      <button type="button" class="origin-card ${draft.originId === o.id ? 'active' : ''}" data-origin="${o.id}">
        <strong>${o.icon} ${pickLang(o.name, L)}</strong>
        <span>${pickLang(o.bonusText, L)}</span>
      </button>
    `
  ).join('');

  $('classPicker').innerHTML = CLASSES.map((c) => {
    const skNames = c.skills.map((sid) => `${SKILLS[sid].icon} ${pickLang(SKILLS[sid].name, L)}`).join(' · ');
    return `
      <button type="button" class="class-card ${draft.classId === c.id ? 'active' : ''}" data-class="${c.id}">
        <div class="class-head">
          <strong>${c.icon} ${pickLang(c.name, L)}</strong>
          <span style="font-size:11px;color:#cab99a;">${pickLang(c.subtitle, L)}</span>
        </div>
        <p>${pickLang(c.desc, L)}</p>
        <div class="class-skills">${skNames}</div>
      </button>
    `;
  }).join('');

  const free = getCreatorFreePoints();
  $('uiCreatorPts').textContent = t(L, 'pointsLeft', { n: free });
  const cls = CLASSES.find((c) => c.id === draft.classId) || CLASSES[0];
  const orig = ORIGINS.find((o) => o.id === draft.originId) || ORIGINS[0];

  const statIcons = { str: '💪', dex: '🏃', int: '🧠', cha: '💬', vit: '❤️' };
  $('statAllocList').innerHTML = STAT_KEYS.map((k) => {
    const val = cls.baseStats[k] + (orig.statBonus?.[k] || 0) + draft.bonusStats[k];
    return `
      <div class="stat-row">
        <span>${statIcons[k]} ${t(L, k)}</span>
        <div class="stat-ctrls">
          <button type="button" class="mini-btn" data-stat-dec="${k}" ${draft.bonusStats[k] <= 0 ? 'disabled' : ''}>−</button>
          <span class="stat-val">${val}</span>
          <button type="button" class="mini-btn" data-stat-inc="${k}" ${free <= 0 ? 'disabled' : ''}>＋</button>
        </div>
      </div>
    `;
  }).join('');

  const previewState = createHeroState({
    name: $('inputHeroName').value,
    avatar: draft.avatar,
    classId: draft.classId,
    originId: draft.originId,
    bonusStats: draft.bonusStats,
  });
  const d = getHeroDerivedStats(previewState);
  $('creatorPreview').innerHTML = `
    <span>❤️ ${d.maxHp} ${t(L, 'hp')}</span>
    <span>🔮 ${d.maxMp} ${t(L, 'mp')}</span>
    <span>⚔️ ${d.atk} ${t(L, 'atk')}</span>
    <span>🛡️ ${d.def} ${t(L, 'def')}</span>
    <span>🪙 ${previewState.hero.gold}</span>
  `;

  document.querySelectorAll('[data-set-lang]').forEach((b) =>
    b.classList.toggle('active', b.dataset.setLang === L)
  );
}

/* ==========================================================================
   MAIN WORLD HUD RENDER
   ========================================================================== */
function renderAll() {
  if (!state) return;
  const L = prefs.lang;
  document.documentElement.lang = L;
  renderer.setLanguage(L);
  renderer.setMapStyle(prefs.mapStyle);

  const h = state.hero;
  const d = getHeroDerivedStats(state);
  const nextXp = xpForNextLevel(h.level);
  const loc = LOCATION_BY_ID[state.locationId];
  const comp = getActiveCompanion(state);

  $('uiHeroAvatar').textContent = h.avatar;
  $('uiHeroName').textContent = h.name;
  $('uiHeroLevel').textContent = `${t(L, 'levelShort')} ${h.level}`;
  $('uiHeroGold').textContent = `${h.gold} 🪙`;

  if (comp) {
    $('uiCompChip').classList.remove('hidden');
    $('uiCompChip').textContent = `${comp.icon} ${pickLang(comp.name, L).split(' ').slice(-1)[0]}`;
  } else {
    $('uiCompChip').classList.add('hidden');
  }

  if (state.activeBuff) {
    $('uiBuffChip').classList.remove('hidden');
    $('uiBuffChip').textContent = `${state.activeBuff.icon} (${state.activeBuff.battlesLeft})`;
    $('uiBuffChip').title = pickLang(state.activeBuff.label, L);
  } else {
    $('uiBuffChip').classList.add('hidden');
  }

  $('barHp').style.width = `${Math.round((h.hp / d.maxHp) * 100)}%`;
  $('lblHp').textContent = `${h.hp}/${d.maxHp} ${t(L, 'hp')}`;
  $('barMp').style.width = `${Math.round((h.mp / d.maxMp) * 100)}%`;
  $('lblMp').textContent = `${h.mp}/${d.maxMp} ${t(L, 'mp')}`;
  $('barXp').style.width = `${Math.min(100, Math.round((h.xp / nextXp) * 100))}%`;
  $('lblXp').textContent = `${h.xp}/${nextXp} ${t(L, 'xp')}`;

  const phaseKey = { morning: 'timeMorning', day: 'timeDay', sunset: 'timeSunset', night: 'timeNight' }[
    getTimePhase(state)
  ];
  const wx = WEATHER_TYPES[state.weather] || WEATHER_TYPES.clear;
  $('uiClockPill').textContent = `${L === 'de' ? 'Tag' : 'Day'} ${state.day} · ${formatClock(state)} · ${t(
    L,
    phaseKey
  )} · ${wx.icon}`;
  $('uiClockPill').title = `${pickLang(wx.name, L)} — ${pickLang(wx.effect, L)}`;

  $('uiNavChar').textContent = t(L, 'navCharacter');
  $('uiNavComp').textContent = t(L, 'navCompanions');
  $('uiNavCraft').textContent = t(L, 'navCrafting');
  $('uiNavQuests').textContent = t(L, 'navQuests');
  $('uiNavCodex').textContent = t(L, 'navCodex');
  $('uiNavSettings').textContent = t(L, 'navSettings');
  $('uiFindHeroLbl').textContent = t(L, 'centerHeroBtn').replace('📍 ', '');

  const totalPts = (h.unspentPoints || 0) + (h.unspentPerks || 0);
  $('statPtBadge').textContent = String(totalPts);
  $('statPtBadge').classList.toggle('hidden', totalPts <= 0);
  $('uiCompCount').textContent = `${state.companions.owned.length}/${Object.keys(COMPANIONS).length}`;

  if (!renderer.isWalking()) {
    $('walkBannerText').textContent = t(L, 'promptExplore', { loc: pickLang(loc.shortName, L) });
  }

  // Main Quest Tracker
  const mainQ = QUESTS.find((q) => q.isMain && state.activeQuests.includes(q.id));
  if (mainQ) {
    const qLoc = LOCATION_BY_ID[mainQ.targetLoc];
    $('questTracker').classList.remove('hidden');
    $('qtChapter').textContent = `${L === 'de' ? 'Kapitel' : 'Chapter'} ${mainQ.chapter} / 5`;
    $('qtTitle').textContent = pickLang(mainQ.title, L);
    $('qtDesc').textContent = pickLang(mainQ.desc, L);
    $('qtLoc').textContent = `📍 ${pickLang(qLoc.shortName, L)}`;
    $('uiLocateQ').textContent = t(L, 'locateQuest');
  } else {
    $('questTracker').classList.add('hidden');
  }

  $('uiStyleAntique').textContent = t(L, 'mapStyleAntique');
  $('uiStyleStreets').textContent = t(L, 'mapStyleStreets');
  $('uiStyleSat').textContent = t(L, 'mapStyleSat');
  document.querySelectorAll('#mapStyleBar .seg-btn').forEach((b) =>
    b.classList.toggle('active', b.dataset.style === prefs.mapStyle)
  );
  $('btnLabels').style.borderColor = renderer.showAllLabels ? '#fef08a' : '';

  // Location Action Hub
  $('hubDistrict').textContent = `${loc.icon} ${pickLang(loc.district, L)}`;
  $('hubName').textContent = pickLang(loc.name, L);
  $('hubAddr').textContent = loc.address;
  $('hubDesc').textContent = pickLang(loc.desc, L);

  const btns = [];
  if (loc.npcId && NPCS[loc.npcId]) {
    const npc = NPCS[loc.npcId];
    btns.push(
      `<button class="hub-btn primary" data-hub="npc" data-npc="${npc.id}">${t(L, 'actTalk', {
        name: pickLang(npc.name, L),
      })}</button>`
    );
  }
  if (loc.dungeonId && DUNGEONS[loc.dungeonId]) {
    const dng = DUNGEONS[loc.dungeonId];
    const clearedMark = state.dungeonsCleared.includes(loc.dungeonId) ? ' ✅' : '';
    btns.push(
      `<button class="hub-btn dungeon" data-hub="dungeon" data-dung="${loc.dungeonId}">${t(L, 'actDungeon', {
        name: pickLang(dng.name, L).split(' ')[0],
      })} (${t(L, 'levelShort')} ${dng.recLv})${clearedMark}</button>`
    );
  }
  if (loc.services?.includes('arena')) {
    btns.push(
      `<button class="hub-btn danger" data-hub="arena">${t(L, 'actArena', {
        r: Math.min(4, state.arenaRank + 1),
      })}</button>`
    );
  }
  if (loc.activities?.includes('tavern_dice')) {
    const diceRem = getRemainingDiceGames(state);
    btns.push(
      `<button class="hub-btn primary" data-hub="dice" ${diceRem <= 0 ? 'disabled style="opacity:0.45"' : ''}>${t(
        L,
        'actTavernDice'
      )} (${diceRem}/${DAILY_DICE_LIMIT})</button>`
    );
  }
  if (loc.activities?.includes('fish')) {
    const fishRem = getRemainingSpotUses(state, loc.id, 'fish');
    btns.push(
      `<button class="hub-btn activity" data-hub="fish" ${fishRem <= 0 ? 'disabled style="opacity:0.45"' : ''}>${t(
        L,
        'actFish'
      )} (${fishRem}/${DAILY_SPOT_LIMIT})</button>`
    );
  }
  if (loc.activities?.includes('forage')) {
    const forRem = getRemainingSpotUses(state, loc.id, 'forage');
    btns.push(
      `<button class="hub-btn activity" data-hub="forage" ${forRem <= 0 ? 'disabled style="opacity:0.45"' : ''}>${t(
        L,
        'actForage'
      )} (${forRem}/${DAILY_SPOT_LIMIT})</button>`
    );
  }
  if (loc.services?.includes('bounty')) {
    btns.push(`<button class="hub-btn" data-hub="bounty">${t(L, 'actBounty')}</button>`);
  }
  if (loc.services?.includes('forge')) {
    btns.push(`<button class="hub-btn primary" data-hub="craft">${t(L, 'actForge')}</button>`);
  } else if (loc.services?.includes('craft') || loc.services?.includes('tavern')) {
    btns.push(`<button class="hub-btn" data-hub="craft">${t(L, 'actCraft')}</button>`);
  }
  if (loc.enemyPool?.length > 0) {
    const isNight = getTimePhase(state) === 'night';
    btns.push(
      `<button class="hub-btn danger" data-hub="explore">${t(L, 'actExplore')}${isNight ? ' 🌙+15%' : ''}</button>`
    );
  }
  if (SHOP_INVENTORIES[loc.id]) {
    btns.push(`<button class="hub-btn" data-hub="shop">${t(L, 'actShop')}</button>`);
  }
  if (loc.services?.includes('rest') || loc.services?.includes('healer')) {
    const rCost = getRestCost(state);
    const restLbl =
      rCost === 0
        ? `${t(L, 'actRest')} (+4h)`
        : `${t(L, 'actHealPaid', { cost: rCost })} (+4h)`;
    btns.push(`<button class="hub-btn heal" data-hub="rest">${restLbl}</button>`);
  }
  $('hubActions').innerHTML = btns.join('');

  syncSettingsModal();
}

/* ==========================================================================
   INTERACTIVE MINI-GAME LAUNCHERS (Fishing & Lockpicking!)
   ========================================================================== */
function openFishingMiniGame() {
  const L = prefs.lang;
  $('uiFishTitle').textContent = L === 'de' ? '🎣 Peene-Angeln · Interaktiv' : '🎣 Peene River Fishing · Interactive';
  $('btnFishHold').textContent =
    L === 'de' ? '🎣 HALTEN / ZIEHEN (Leertaste oder Gedrückt halten)' : '🎣 HOLD / REEL (Hold Button or Spacebar)';
  $('fishingDialog').showModal();
  if (cancelFishing) cancelFishing();
  cancelFishing = runFishingMiniGame({
    canvas: $('fishingCanvas'),
    statusEl: $('fishStatus'),
    holdBtn: $('btnFishHold'),
    lang: L,
    onFinish: (quality) => {
      cancelFishing = null;
      $('fishingDialog').close();
      const res = resolveFishingCatch(state, quality);
      if (res.ok) {
        drainFx();
        saveCampaign();
        showToast(pickLang(res.message, prefs.lang));
        renderAll();
      }
    },
  });
}

function openLockpickMiniGame(onResult) {
  const L = prefs.lang;
  $('uiLockTitle').textContent = L === 'de' ? '🗝️ Hanse-Schloss knacken (3 Ringe)' : '🗝️ Pick Hanseatic Lock (3 Rings)';
  $('btnLockStrike').textContent = L === 'de' ? '🗝️ EINRASTEN! (Leertaste / Klick)' : '🗝️ LOCK RING! (Spacebar / Click)';
  $('lockpickDialog').showModal();
  if (cancelLockpick) cancelLockpick();
  cancelLockpick = runLockpickMiniGame({
    canvas: $('lockpickCanvas'),
    statusEl: $('lockStatus'),
    pickBtn: $('btnLockStrike'),
    lang: L,
    onFinish: (result) => {
      cancelLockpick = null;
      $('lockpickDialog').close();
      soundEngine.play(result.passed ? 'quest' : 'hit');
      onResult(result);
    },
  });
}

/* ==========================================================================
   MODALS: NPC, DUNGEON, ARENA, DICE, WORLD EVENT, COMPANIONS, CRAFTING, CODEX
   ========================================================================== */
function openNpcModal(npcId) {
  const npc = NPCS[npcId];
  if (!npc) return;
  const L = prefs.lang;
  activeNpcNodeId = 'root';

  const meet = registerNpcMeeting(state, npcId);
  if (meet.newlyMet && meet.bio) {
    drainFx();
    saveCampaign();
    showToast(`👤 ${L === 'de' ? 'Kodex freigeschaltet' : 'Codex unlocked'}: ${pickLang(meet.bio.name, L)} (+10 EP)!`);
    renderAll();
  }

  $('npcIcon').textContent = npc.icon;
  $('npcName').textContent = pickLang(npc.name, L);
  $('npcRole').textContent = pickLang(npc.role, L);

  const bio = npc.bioId ? PEOPLE_LORE[npc.bioId] : null;
  if (bio) {
    $('npcBioBox').classList.remove('hidden');
    $('npcBioBox').innerHTML = `<div class="npc-bio-title">${t(L, 'npcBioBadge')}</div>${pickLang(bio.text, L)}`;
  } else {
    $('npcBioBox').classList.add('hidden');
    $('npcBioBox').innerHTML = '';
  }

  $('npcSpeech').textContent = pickLang(npc.greeting, L);
  renderNpcChoices(npc);
  $('npcDialog').showModal();
}

function renderNpcChoices(npc) {
  const L = prefs.lang;
  const node = getNpcNode(npc, activeNpcNodeId);
  const choices = node?.choices || [];
  const hasExplicitBack = choices.some((c) => c.nextNode === 'root');

  const buttonsHtml = choices
    .map((c) => {
      const alreadyDone =
        (c.completesQuest && state.completedQuests.includes(c.completesQuest)) ||
        (c.recruitsCompanion && state.companions.owned.includes(c.recruitsCompanion)) ||
        Boolean(state.dialogFlags[`${npc.id}:${c.id}`]);
      const lockedOther = !alreadyDone && isChoiceLockedByBranch(state, npc.id, c);
      const isDisabled = alreadyDone || lockedOther;
      const suffix = alreadyDone
        ? ' ✅'
        : lockedOther
        ? L === 'de'
          ? ' 🔒 (Anderer Weg gewählt)'
          : ' 🔒 (Other path chosen)'
        : '';
      const isPrimary = !isDisabled && (c.completesQuest || c.recruitsCompanion || c.branchGroup || c.nextNode);
      return `<button class="hub-btn ${isPrimary ? 'primary' : ''}" data-npc-id="${npc.id}" data-choice-id="${
        c.id
      }" ${isDisabled ? 'disabled style="opacity:0.45"' : ''}>${pickLang(c.label, L)}${suffix}</button>`;
    })
    .join('');

  const backHtml =
    activeNpcNodeId !== 'root' && !hasExplicitBack
      ? `<button class="pill-btn" data-npc-back="${npc.id}" type="button">${t(L, 'npcBackBtn')}</button>`
      : '';

  $('npcChoices').innerHTML =
    buttonsHtml +
    `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:6px;">
      <span>${backHtml}</span>
      <button class="pill-btn" data-close="npcDialog" type="button">${t(L, 'close')}</button>
    </div>`;
}

function renderDungeonModal() {
  const ad = state.activeDungeon;
  if (!ad) return;
  const L = prefs.lang;
  const dung = DUNGEONS[ad.dungeonId];
  const room = dung.rooms[ad.roomIdx];

  $('uiDungTitle').textContent = t(L, 'dungeonTitle', {
    name: pickLang(dung.name, L),
    room: ad.roomIdx + 1,
  });

  $('dungProgress').innerHTML = dung.rooms
    .map((r, idx) => {
      const cls = idx < ad.roomIdx || ad.clearedNow ? 'done' : idx === ad.roomIdx ? 'active' : '';
      return `<div class="dung-step ${cls}">${idx + 1}. ${pickLang(r.title, L).split(':')[0]}</div>`;
    })
    .join('');

  if (ad.clearedNow) {
    const rew = dung.clearReward || {};
    const itemTxt = rew.item ? ` · 🎁 ${ITEMS[rew.item].icon} ${pickLang(ITEMS[rew.item].name, L)}` : '';
    $('dungRoomDesc').textContent = `${t(L, 'dungeonCleared')} (+${rew.xp || 0} EP · +${rew.gold || 0}🪙${itemTxt})`;
    $('dungActions').innerHTML = `<button class="cta-gold" id="btnDungFinish">${t(L, 'dungeonLeave')}</button>`;
  } else if (ad.roomResolved) {
    $('dungRoomDesc').textContent = ad.lastMsg
      ? pickLang(ad.lastMsg, L)
      : L === 'de'
      ? '✅ Kammer gesichert! Der Weg tiefer ins Verlies ist frei.'
      : '✅ Chamber cleared! The passage deeper into the dungeon opens.';
    const nextLbl =
      ad.roomIdx + 1 < dung.rooms.length
        ? L === 'de'
          ? '➡️ Weiter in die nächste Kammer'
          : '➡️ Advance to Next Chamber'
        : L === 'de'
        ? '🏆 Schatzkammer plündern & Verlies abschließen!'
        : '🏆 Claim Dungeon Treasure & Complete!';
    $('dungActions').innerHTML = `<button class="cta-gold" id="btnDungAdvance">${nextLbl}</button>`;
  } else if (room.battleEnemy) {
    const en = ENEMIES[room.battleEnemy];
    $('dungRoomDesc').textContent = pickLang(room.desc, L);
    $('dungActions').innerHTML = `
      <button class="hub-btn danger" id="btnDungFight">⚔️ ${en.icon} ${pickLang(en.name, L)} (${t(L, 'levelShort')} ${en.lv})</button>
      <button class="pill-btn" id="btnDungRetreat">${t(L, 'dungeonLeave')}</button>
    `;
  } else {
    $('dungRoomDesc').textContent = pickLang(room.desc, L);
    $('dungActions').innerHTML = room.options
      .map(
        (opt) =>
          `<button class="hub-btn primary" data-dung-opt="${opt.id}" data-lockpick="${opt.lockpick ? '1' : '0'}">${pickLang(
            opt.label,
            L
          )}</button>`
      )
      .join('');
  }

  if (!$('dungeonDialog').open) $('dungeonDialog').showModal();
}

function openArenaModal() {
  const L = prefs.lang;
  $('uiArenaTitle').textContent = t(L, 'arenaTitle');
  $('uiArenaLead').textContent = t(L, 'arenaLead');

  $('arenaLadder').innerHTML =
    ARENA_TIERS.map((tier) => {
      const en = ENEMIES[tier.enemyId];
      const cleared = state.arenaRank >= tier.rank;
      const isNext = state.arenaRank + 1 === tier.rank;
      return `
        <div class="quest-item ${cleared ? 'done' : ''}">
          <div>
            <strong>${en.icon} ${pickLang(tier.title, L)} — ${pickLang(en.name, L)} (${t(L, 'levelShort')} ${en.lv})</strong>
            <div style="font-size:11.5px;color:#cab99a;">+${tier.bonusGold}🪙 · +${tier.rep} Hanse-Ruf${
        tier.bonusItem ? ` · 🏆 ${pickLang(ITEMS[tier.bonusItem].name, L)}` : ''
      }</div>
          </div>
          ${
            cleared
              ? `<span style="color:#86efac;font-weight:800;">✅</span>`
              : isNext
              ? `<button class="hub-btn danger" style="flex:0 0 auto;" id="btnArenaFight">${t(L, 'arenaStartBtn', {
                  rank: `Rang ${tier.rank}`,
                })}</button>`
              : `<span style="opacity:0.45;">🔒</span>`
          }
        </div>
      `;
    }).join('') +
    (state.arenaRank >= ARENA_TIERS.length
      ? `<div class="unspent-banner" style="margin-top:10px;text-align:center;">${t(L, 'arenaAllCleared')}</div>`
      : '');

  if (!$('arenaDialog').open) $('arenaDialog').showModal();
}

function openDiceModal() {
  const L = prefs.lang;
  $('uiDiceTitle').textContent = t(L, 'diceTitle');
  $('uiDiceLead').textContent = t(L, 'diceLead');
  diceSession = null;
  renderDiceState();
  if (!$('diceDialog').open) $('diceDialog').showModal();
}

function renderDiceState() {
  const L = prefs.lang;
  if (!diceSession) {
    $('diceTable').innerHTML = `
      <div style="font-size:28px;margin-bottom:6px;">🎲🍺🎲</div>
      <div>${L === 'de' ? 'Dein Gold:' : 'Your Gold:'} <strong>${state.hero.gold} 🪙</strong></div>
      <div style="font-size:12px;color:#cab99a;margin-top:4px;">${
        L === 'de' ? 'Wähle deinen Einsatz gegen Ulrike Holtackers:' : 'Choose your wager against Ulrike Holtackers:'
      }</div>
    `;
    $('diceControls').innerHTML = [10, 25, 50]
      .map(
        (bet) =>
          `<button class="hub-btn primary" data-dice-bet="${bet}" ${
            state.hero.gold < bet ? 'disabled style="opacity:0.4"' : ''
          }>${t(L, 'diceBetBtn', { bet })}</button>`
      )
      .join('');
    return;
  }

  $('diceTable').innerHTML = `
    <div style="font-size:13px;color:#cab99a;">${L === 'de' ? 'Einsatz:' : 'Wager:'} <strong>${diceSession.wager} 🪙</strong></div>
    <div style="font-size:28px;font-weight:900;color:#fde047;margin:8px 0;">${diceSession.score} / 21</div>
    <div style="font-size:13px;">${diceSession.rolls.map((r) => `🎲${r}`).join(' ')}</div>
    ${diceSession.resultMsg ? `<div style="margin-top:10px;font-weight:800;color:#86efac;">${diceSession.resultMsg}</div>` : ''}
  `;

  if (diceSession.finished) {
    $('diceControls').innerHTML = `
      <button class="cta-gold" id="btnDiceAgain">${L === 'de' ? '🎲 Noch eine Runde!' : '🎲 Play Again!'}</button>
      <button class="pill-btn" data-close="diceDialog">${t(L, 'close')}</button>
    `;
  } else {
    $('diceControls').innerHTML = `
      <button class="hub-btn primary" id="btnDiceRoll">${t(L, 'diceRollBtn')}</button>
      <button class="hub-btn heal" id="btnDiceHold" ${diceSession.score === 0 ? 'disabled style="opacity:0.4"' : ''}>${t(
      L,
      'diceHoldBtn'
    )}</button>
    `;
  }
}

function renderWorldEventModal() {
  const awe = state.activeWorldEvent;
  if (!awe) return;
  const L = prefs.lang;
  const ev = WORLD_EVENTS.find((e) => e.id === awe.eventId);
  if (!ev) return;

  $('evIcon').textContent = ev.icon;
  $('evTitle').textContent = pickLang(ev.title, L);
  $('evDesc').textContent = awe.resolved ? pickLang(awe.outcomeText, L) : pickLang(ev.desc, L);

  if (awe.resolved) {
    $('evChoices').innerHTML = `<button class="cta-gold" id="btnCloseEvent">${t(L, 'close')}</button>`;
  } else {
    $('evChoices').innerHTML = ev.options
      .map(
        (opt) =>
          `<button class="hub-btn primary" data-ev-opt="${opt.id}" data-lockpick="${opt.lockpick ? '1' : '0'}">${pickLang(
            opt.label,
            L
          )}</button>`
      )
      .join('');
  }
  if (!$('eventDialog').open) $('eventDialog').showModal();
}

function openCompanionsModal() {
  const L = prefs.lang;
  $('uiCompTitle').textContent = t(L, 'companionsTitle');
  $('uiCompLead').textContent = t(L, 'companionsLead');

  $('companionsGrid').innerHTML = Object.values(COMPANIONS)
    .map((c) => {
      const owned = state.companions.owned.includes(c.id);
      const active = state.companions.activeId === c.id;
      const loc = LOCATION_BY_ID[c.locId];
      return `
        <div class="shop-item" style="border-color:${active ? '#38bdf8' : 'rgba(217,173,89,0.3)'}">
          <div style="font-weight:800;font-size:14px;">${c.icon} ${pickLang(c.name, L)}</div>
          <div style="font-size:11px;color:#fde68a;margin:2px 0;">${pickLang(c.role, L)}</div>
          <div style="font-size:11.5px;color:#cab99a;margin:5px 0 9px;">${pickLang(c.desc, L)}</div>
          ${
            owned
              ? active
                ? `<span style="color:#38bdf8;font-weight:800;font-size:12px;">${t(L, 'compActive')}</span>`
                : `<button class="mini-btn" data-set-comp="${c.id}">${t(L, 'compSetActive')}</button>`
              : `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <span style="font-size:11px;color:#cab99a;">${t(L, 'compLocked', {
                    loc: pickLang(loc.shortName, L),
                  })}</span>
                  <button class="mini-btn" data-locate-comp="${loc.id}">📍</button>
                </div>`
          }
        </div>
      `;
    })
    .join('');

  if (!$('companionsDialog').open) $('companionsDialog').showModal();
}

function openCraftingModal() {
  const L = prefs.lang;
  const loc = LOCATION_BY_ID[state.locationId];
  const atForge = Boolean(loc?.services?.includes('forge'));

  $('uiCraftTitle').textContent = t(L, 'craftingTitle');
  $('craftGoldBadge').textContent = `${state.hero.gold} 🪙`;
  $('uiMatHead').textContent = t(L, 'materialsHeader');
  $('uiForgeHead').textContent = t(L, 'forgeHeader');
  $('uiCookHead').textContent = L === 'de' ? '🍲 Demmin-Küche (Koche 3-Kampf-Buffs!)' : '🍲 Demmin Campfire Cooking (3-Battle Buffs!)';
  $('uiRecipeHead').textContent = t(L, 'recipesHeader');
  $('forgeTimingHost').innerHTML = '';

  $('matStrip').innerHTML = Object.values(MATERIALS)
    .map(
      (m) =>
        `<div class="mat-pill">${m.icon} ${pickLang(m.name, L)}: <strong style="color:#fde047;">${
          state.hero.materials?.[m.id] || 0
        }</strong></div>`
    )
    .join('');

  if (!atForge) {
    $('forgeGrid').innerHTML = `<div class="shop-item" style="grid-column:span 2;color:#cab99a;">${t(
      L,
      'forgeOnlyAtLuisentor'
    )} <button class="mini-btn" style="margin-left:8px;" data-locate-forge="luisentor">📍 Luisentor</button></div>`;
  } else {
    $('forgeGrid').innerHTML = EQUIP_SLOTS.map((slot) => {
      const itemId = state.hero.equipment[slot];
      const it = itemId ? ITEMS[itemId] : null;
      const curLv = state.hero.upgrades?.[slot] || 0;
      const cost = getForgeUpgradeCost(state, slot);
      const canUp =
        it && cost && state.hero.gold >= cost.gold && (state.hero.materials?.rail_iron || 0) >= cost.iron;
      return `
        <div class="equip-slot">
          <strong>${it ? `${it.icon} ${pickLang(it.name, L)}${curLv > 0 ? ` +${curLv}` : ''}` : t(L, 'emptySlot')}</strong>
          <div style="margin-top:6px;">
            ${
              !it
                ? ''
                : !cost
                ? `<span style="color:#86efac;font-weight:800;">${t(L, 'forgeMaxed')}</span>`
                : `<button class="mini-btn" data-forge-slot="${slot}" ${
                    !canUp ? 'disabled style="opacity:0.4"' : ''
                  }>${t(L, 'btnForgeUpgrade', { lv: cost.nextLv, gold: cost.gold, iron: cost.iron })}</button>`
            }
          </div>
        </div>
      `;
    }).join('');
  }

  // Campfire Cooking Meals!
  $('cookGrid').innerHTML = COOKING_MEALS.map((meal) => {
    const ok = canCookMeal(state, meal.id);
    const ingTxt = Object.entries(meal.ingredients)
      .map(([mId, q]) => `${MATERIALS[mId].icon}${q} ${pickLang(MATERIALS[mId].name, L)}`)
      .join(' · ');
    return `
      <div class="shop-item" style="border-color:rgba(251,146,60,0.45);">
        <div style="font-weight:800;font-size:13px;">${meal.icon} ${pickLang(meal.name, L)}</div>
        <div style="font-size:11px;color:#fed7aa;margin:2px 0;">${pickLang(meal.desc, L)}</div>
        <div style="font-size:10.5px;color:#cab99a;margin:4px 0 8px;">${ingTxt}</div>
        <button class="mini-btn" data-cook-id="${meal.id}" ${!ok ? 'disabled style="opacity:0.4"' : ''}>🍲 ${
      L === 'de' ? 'Kochen & Essen' : 'Cook & Eat'
    }</button>
      </div>
    `;
  }).join('');

  $('recipeGrid').innerHTML = RECIPES.map((rec) => {
    const it = ITEMS[rec.resultItem];
    const ok = canCraftRecipe(state, rec.id);
    const ingTxt = Object.entries(rec.ingredients)
      .map(([mId, q]) => `${MATERIALS[mId].icon}${q} ${pickLang(MATERIALS[mId].name, L)}`)
      .join(' · ');
    return `
      <div class="shop-item">
        <div style="font-weight:800;font-size:13px;">${it.icon} ${pickLang(it.name, L)}</div>
        <div style="font-size:11px;color:#fde68a;margin:2px 0;">${pickLang(it.desc, L)}</div>
        <div style="font-size:10.5px;color:#cab99a;margin:4px 0 8px;">${ingTxt} · ${rec.goldCost}🪙</div>
        <button class="mini-btn" data-craft-id="${rec.id}" ${!ok ? 'disabled style="opacity:0.4"' : ''}>⚒️ ${t(
      L,
      'btnCraft'
    )}</button>
      </div>
    `;
  }).join('');

  if (!$('craftingDialog').open) $('craftingDialog').showModal();
}

function openCodexModal() {
  const L = prefs.lang;
  $('uiCodexTitle').textContent = t(L, 'codexTitle');
  const loreKeys = Object.keys(LORE_PAGES);
  const peopleKeys = Object.keys(PEOPLE_LORE);
  const enemyKeys = Object.keys(ENEMIES);
  const metList = state.peopleMet || [];

  $('tabCodexLore').textContent = t(L, 'codexLoreTab', {
    found: state.loreFound.length,
    total: loreKeys.length,
  });
  $('tabCodexPeople').textContent = t(L, 'codexPeopleTab', {
    found: metList.length,
    total: peopleKeys.length,
  });
  $('tabCodexBestiary').textContent = t(L, 'codexBestiaryTab', {
    found: Object.keys(state.bestiary || {}).length,
    total: enemyKeys.length,
  });
  $('tabCodexLore').classList.toggle('active', codexTab === 'lore');
  $('tabCodexPeople').classList.toggle('active', codexTab === 'people');
  $('tabCodexBestiary').classList.toggle('active', codexTab === 'bestiary');

  if (codexTab === 'lore') {
    $('codexGrid').innerHTML = loreKeys
      .map((id) => {
        const page = LORE_PAGES[id];
        const found = state.loreFound.includes(id);
        return `
          <div class="shop-item" style="opacity:${found ? 1 : 0.45}">
            <div style="font-weight:800;font-size:13px;">${page.icon} ${
          found ? `${pickLang(page.title, L)} (${page.year})` : '???'
        }</div>
            <div style="font-size:11.5px;color:#cab99a;margin-top:4px;line-height:1.4;">${
              found ? pickLang(page.text, L) : t(L, 'codexUndiscovered')
            }</div>
          </div>
        `;
      })
      .join('');
  } else if (codexTab === 'people') {
    $('codexGrid').innerHTML = peopleKeys
      .map((id) => {
        const person = PEOPLE_LORE[id];
        const met = metList.includes(id);
        return `
          <div class="shop-item" style="opacity:${met ? 1 : 0.45};border-color:${met ? 'rgba(230,184,76,0.55)' : 'rgba(217,173,89,0.22)'}">
            <div style="font-weight:800;font-size:13px;color:${met ? '#fde68a' : 'inherit'};">${person.icon} ${
          met ? pickLang(person.name, L) : '???'
        }</div>
            <div style="font-size:10.5px;color:#e6b84c;margin-top:2px;">${pickLang(person.role, L)}</div>
            <div style="font-size:11.5px;color:#dfd2b6;margin-top:5px;line-height:1.45;">${
              met ? pickLang(person.text, L) : t(L, 'codexPersonUndiscovered')
            }</div>
          </div>
        `;
      })
      .join('');
  } else {
    $('codexGrid').innerHTML = enemyKeys
      .map((id) => {
        const en = ENEMIES[id];
        const kills = state.bestiary?.[id] || 0;
        const wk = ELEMENTS[en.weakness];
        return `
          <div class="shop-item" style="opacity:${kills > 0 ? 1 : 0.4}">
            <div style="font-weight:800;font-size:13px;">${en.icon} ${
          kills > 0 ? pickLang(en.name, L) : '???'
        } (${t(L, 'levelShort')} ${en.lv})</div>
            <div style="font-size:11px;color:#cab99a;margin-top:4px;">${
              kills > 0
                ? `❤️ ${en.hp} · ⚔️ ${en.atk} · 🛡️ ${en.def} · ${L === 'de' ? 'Schwäche' : 'Weak'}: ${wk?.icon || ''} · ${kills}×`
                : t(L, 'codexUndiscovered')
            }</div>
          </div>
        `;
      })
      .join('');
  }

  if (!$('codexDialog').open) $('codexDialog').showModal();
}

function openShopModal() {
  const L = prefs.lang;
  const loc = LOCATION_BY_ID[state.locationId];
  const ids = SHOP_INVENTORIES[loc.id] || [];
  $('uiShopTitle').textContent = t(L, 'shopTitle', { loc: pickLang(loc.shortName, L) });
  $('shopGoldBadge').textContent = `${state.hero.gold} 🪙`;

  $('shopGrid').innerHTML = ids
    .map((id) => {
      const item = ITEMS[id];
      const price = getShopPrice(state, id);
      const canBuy = state.hero.gold >= price;
      return `
        <div class="shop-item">
          <div style="font-weight:800;font-size:13px;">${item.icon} ${pickLang(item.name, L)}</div>
          <div style="font-size:11px;color:#cab99a;margin:3px 0 8px;">${pickLang(item.desc, L)}</div>
          <button class="mini-btn" data-buy-item="${id}" ${!canBuy ? 'disabled style="opacity:0.4"' : ''}>${t(
        L,
        'btnBuy',
        { p: price }
      )}</button>
        </div>
      `;
    })
    .join('');

  if (!$('shopDialog').open) $('shopDialog').showModal();
}

function openSheetModal() {
  const L = prefs.lang;
  const h = state.hero;
  const d = getHeroDerivedStats(state);
  const cls = getHeroClass(state);

  $('uiSheetTitle').textContent = `${h.avatar} ${h.name} · ${pickLang(cls.name, L)} (${t(L, 'levelShort')} ${h.level})`;
  $('uiEquipLbl').textContent = t(L, 'equipSlots');
  $('uiBagLbl').textContent = `${t(L, 'bagTitle')} (${h.bag.length})`;
  $('uiPerksLbl').textContent = t(L, 'perksTitle');

  $('sheetUnspentBanner').classList.toggle('hidden', h.unspentPoints <= 0);
  $('sheetUnspentBanner').textContent = t(L, 'unspentStatPoints', { n: h.unspentPoints });
  $('perkUnspentBanner').classList.toggle('hidden', (h.unspentPerks || 0) <= 0);
  $('perkUnspentBanner').textContent = t(L, 'unspentPerks', { n: h.unspentPerks || 0 });

  const icons = { str: '💪', dex: '🏃', int: '🧠', cha: '💬', vit: '❤️' };
  $('sheetStats').innerHTML = STAT_KEYS.map(
    (k) => `
    <div class="stat-row">
      <span>${icons[k]} ${t(L, k)}</span>
      <div class="stat-ctrls">
        <span class="stat-val">${d[k]}</span>
        ${h.unspentPoints > 0 ? `<button class="mini-btn" data-spend-stat="${k}">+1</button>` : ''}
      </div>
    </div>
  `
  ).join('');

  $('sheetDerived').innerHTML = `
    <span>⚔️ ${d.atk} ${t(L, 'atk')}</span>
    <span>🛡️ ${d.def} ${t(L, 'def')}</span>
    <span>💥 ${Math.round(d.critChance * 100)}% Krit</span>
    <span>📍 ${state.visited.length}/${LOCATIONS.length}</span>
  `;

  $('sheetSkills').innerHTML = cls.skills
    .map((sid) => {
      const sk = SKILLS[sid];
      const locked = h.level < sk.unlockLv;
      return `
        <div class="equip-slot" style="opacity:${locked ? 0.5 : 1}">
          <strong>${sk.icon} ${pickLang(sk.name, L)}</strong> (${sk.mpCost} MP${
        locked ? ` · ${t(L, 'levelShort')} ${sk.unlockLv}` : ''
      })
          <div style="font-size:11px;color:#cab99a;">${pickLang(sk.desc, L)}</div>
        </div>
      `;
    })
    .join('');

  const slotNames = { weapon: t(L, 'slotWeapon'), armor: t(L, 'slotArmor'), relic: t(L, 'slotRelic'), boots: t(L, 'slotBoots') };
  $('equipGrid').innerHTML = EQUIP_SLOTS.map((slot) => {
    const itemId = h.equipment[slot];
    const it = itemId ? ITEMS[itemId] : null;
    const up = h.upgrades?.[slot] || 0;
    return `
      <div class="equip-slot">
        <div style="font-size:10px;text-transform:uppercase;color:#e6b84c;font-weight:800;">${slotNames[slot]}</div>
        <strong>${it ? `${it.icon} ${pickLang(it.name, L)}${up > 0 ? ` +${up}` : ''}` : t(L, 'emptySlot')}</strong>
        <div style="font-size:10.5px;color:#cab99a;">${it ? pickLang(it.desc, L) : ''}</div>
      </div>
    `;
  }).join('');

  if (h.bag.length === 0) {
    $('bagList').innerHTML = `<div class="lead" style="margin:6px 0;">${t(L, 'emptyBag')}</div>`;
  } else {
    $('bagList').innerHTML = h.bag
      .map((itemId, idx) => {
        const it = ITEMS[itemId];
        if (!it) return '';
        const isCons = it.slot === 'consumable';
        const disabled = isCons && it.effect?.battleDmg;
        return `
          <div class="bag-item">
            <div>
              <strong>${it.icon} ${pickLang(it.name, L)}</strong>
              <div style="font-size:11px;color:#cab99a;">${pickLang(it.desc, L)}</div>
            </div>
            <button class="mini-btn" data-bag-idx="${idx}" data-bag-act="${isCons ? 'use' : 'equip'}" ${
          disabled ? 'disabled style="opacity:0.4"' : ''
        }>${isCons ? t(L, 'btnUse') : t(L, 'btnEquip')}</button>
          </div>
        `;
      })
      .join('');
  }

  $('perksGrid').innerHTML = PERKS.map((p) => {
    const unlocked = h.perks.includes(p.id);
    const canUnlock = !unlocked && (h.unspentPerks || 0) > 0;
    return `
      <div class="equip-slot" style="border-color:${unlocked ? '#4ade80' : 'rgba(217,173,89,0.3)'}">
        <strong>${p.icon} ${pickLang(p.name, L)}</strong>
        <div style="font-size:10.5px;color:#cab99a;margin:3px 0 6px;">${pickLang(p.desc, L)}</div>
        ${
          unlocked
            ? `<span style="font-size:11px;color:#86efac;font-weight:800;">${t(L, 'perkUnlocked')}</span>`
            : canUnlock
            ? `<button class="mini-btn" data-unlock-perk="${p.id}">${t(L, 'perkUnlockBtn')}</button>`
            : `<span style="font-size:10.5px;color:#cab99a;">🔒 ${L === 'de' ? 'Ab gerader Stufe' : 'Every 2 levels'}</span>`
        }
      </div>
    `;
  }).join('');

  if (!$('sheetDialog').open) $('sheetDialog').showModal();
}

function openQuestsModal() {
  const L = prefs.lang;
  $('uiQuestsTitle').textContent = t(L, 'questsTitle');
  $('uiFactionsHead').textContent = t(L, 'factionsHeader');
  $('uiBountiesHead').textContent = t(L, 'bountiesHeader');
  $('uiMainQHead').textContent = t(L, 'mainQuestHeader');
  $('uiSideQHead').textContent = t(L, 'sideQuestHeader');

  $('factionsGrid').innerHTML = Object.values(FACTIONS)
    .map((f) => {
      const rep = state.factions?.[f.id] || 0;
      const tier = getFactionTier(rep);
      return `
        <div class="faction-card">
          <strong style="color:${f.color};">${f.icon} ${pickLang(f.name, L)}</strong>
          <div style="font-size:11px;color:#fde68a;margin:2px 0;">${pickLang(tier.label, L)} · ${rep} Ruf</div>
          <div style="font-size:10.5px;color:#cab99a;">${pickLang(f.desc, L)}</div>
        </div>
      `;
    })
    .join('');

  $('bountiesGrid').innerHTML = BOUNTIES.map((b) => {
    const active = state.activeBounties.find((x) => x.id === b.id);
    const ready = active && active.progress >= b.goal;
    return `
      <div class="shop-item" style="border-color:${ready ? '#4ade80' : 'rgba(217,173,89,0.3)'}">
        <strong>${b.icon} ${pickLang(b.title, L)}</strong>
        <div style="font-size:11px;color:#cab99a;margin:3px 0 6px;">${pickLang(b.desc, L)} (+${b.reward.gold}🪙, +${b.reward.xp} EP)</div>
        ${
          ready
            ? `<button class="mini-btn" style="background:#16a34a;color:#fff;" data-bounty-claim="${b.id}">${t(L, 'bountyClaim')}</button>`
            : active
            ? `<span style="font-size:11.5px;color:#fde68a;font-weight:700;">${t(L, 'bountyProgress', {
                cur: active.progress,
                goal: b.goal,
              })}</span>`
            : `<button class="mini-btn" data-bounty-accept="${b.id}">${t(L, 'bountyAccept')}</button>`
        }
      </div>
    `;
  }).join('');

  const renderList = (list) =>
    list
      .map((q) => {
        const done = state.completedQuests.includes(q.id);
        const active = state.activeQuests.includes(q.id);
        if (!done && !active) return '';
        const loc = LOCATION_BY_ID[q.targetLoc];
        return `
          <div class="quest-item ${done ? 'done' : ''}">
            <div>
              <strong>${done ? '✅' : q.isMain ? '⭐' : '❗'} ${pickLang(q.title, L)}</strong>
              <div style="font-size:11.5px;color:#cab99a;margin-top:2px;">${pickLang(q.desc, L)}</div>
            </div>
            ${
              !done
                ? `<button class="mini-btn" data-locate-loc="${loc.id}">📍 ${pickLang(loc.shortName, L)}</button>`
                : `<span style="font-size:11px;color:#86efac;font-weight:800;">${t(L, 'questDone')}</span>`
            }
          </div>
        `;
      })
      .join('');

  $('mainQuestList').innerHTML = renderList(QUESTS.filter((q) => q.isMain));
  $('sideQuestList').innerHTML = renderList(QUESTS.filter((q) => !q.isMain));
  if (!$('questDialog').open) $('questDialog').showModal();
}

/* ==========================================================================
   ACTIVE TACTICAL BATTLE MODAL (60 FPS Stage + Intent + Weaknesses + Timing!)
   ========================================================================== */
function formatEnemyIntent(intent, lang) {
  const map = {
    attack: { de: '⚔️ Standard-Angriff', en: '⚔️ Standard Strike' },
    heavy: { de: '💢 SCHWERER SCHLAG! (Tipp: Parade!)', en: '💢 HEAVY BLOW! (Tip: Parry!)' },
    boss_curse: { de: '🌊 FLUCH DER DREI STRÖME! (Parade!)', en: '🌊 THREE-RIVERS CURSE! (Parry!)' },
    burn: { de: '🔥 Flammenstoß (Brennen)', en: '🔥 Flame Burst (Burn)' },
    poison: { de: '☠️ Giftstich (Gift)', en: '☠️ Venom Strike (Poison)' },
    bleed: { de: '🩸 Klingenriss (Blutung)', en: '🩸 Rending Claw (Bleed)' },
    shield: { de: '🛡️ Deckung aufladen', en: '🛡️ Restoring Guard' },
    stunned: { de: '💫 Betäubt (setzt aus!)', en: '💫 Stunned (skipping turn!)' },
  };
  return pickLang(map[intent] || map.attack, lang);
}

function renderBattleModal() {
  const b = state.battle;
  if (!b) return;
  const L = prefs.lang;
  const h = state.hero;
  const d = getHeroDerivedStats(state);
  const en = b.enemy;
  const cls = getHeroClass(state);
  const comp = getActiveCompanion(state);
  const wk = ELEMENTS[en.weakness];

  if (cancelActiveTiming) {
    cancelActiveTiming();
    cancelActiveTiming = null;
  }
  $('battleTimingHost').innerHTML = '';

  $('batEnemyIntent').textContent = `${L === 'de' ? 'Nächster Zug:' : 'Next Intent:'} ${formatEnemyIntent(
    b.enemyIntent,
    L
  )}`;
  $('batEnemyIcon').textContent = en.icon;
  $('batEnemyName').textContent = `${pickLang(en.name, L)} (${t(L, 'levelShort')} ${en.lv})${en.stunned ? ' 💫' : ''}`;

  const guardPips = en.broken
    ? `<span style="color:#fde047;font-weight:800;">💥 ${L === 'de' ? 'GEBROCHEN!' : 'BROKEN!'}</span>`
    : `<span>${L === 'de' ? 'Deckung:' : 'Guard:'} ${'🛡️'.repeat(en.guard)}${'▫️'.repeat(
        Math.max(0, en.guardMax - en.guard)
      )}</span>`;
  const statusIcons = Object.entries(en.statuses || {})
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${k === 'burn' ? '🔥' : k === 'poison' ? '☠️' : '🩸'}${v}`)
    .join(' ');
  $('batEnemyMeta').innerHTML = `${wk ? `<span>${L === 'de' ? 'Schwäche:' : 'Weak:'} ${wk.icon} ${pickLang(wk.name, L)}</span>` : ''} ${guardPips} ${statusIcons}`;

  $('batEnemyHpBar').style.width = `${Math.round((en.curHp / en.maxHp) * 100)}%`;
  $('batEnemyHpLbl').textContent = `${en.curHp} / ${en.maxHp} ${t(L, 'hp')}`;

  const heroSt = Object.entries(b.heroStatuses || {})
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${k === 'burn' ? '🔥' : k === 'poison' ? '☠️' : '🩸'}${v}`)
    .join(' ');
  $('batHeroIcon').textContent = h.avatar;
  $('batHeroName').textContent = `${h.name}${b.heroShield ? ' 🛡️' : ''} ${heroSt}`;
  $('batHeroHpBar').style.width = `${Math.round((h.hp / d.maxHp) * 100)}%`;
  $('batHeroHpLbl').textContent = `${h.hp} / ${d.maxHp} ${t(L, 'hp')}`;
  $('batHeroMpBar').style.width = `${Math.round((h.mp / d.maxMp) * 100)}%`;
  $('batHeroMpLbl').textContent = `${h.mp} / ${d.maxMp} ${t(L, 'mp')}`;
  $('batCompNote').textContent = comp
    ? `${comp.icon} ${pickLang(comp.name, L)} ${L === 'de' ? 'kämpft mit!' : 'assisting!'}`
    : '';

  $('battleLog').innerHTML = b.log.map((m) => `<div>${pickLang(m, L)}</div>`).join('');

  const ctrls = $('battleControls');
  if (b.outcome) {
    let banner = '';
    if (b.outcome === 'victory') {
      banner = en.isBoss
        ? t(L, 'battleBossWin')
        : t(L, 'battleVictory', { xp: b.rewards.xp, gold: b.rewards.gold });
      if (b.rewards.item) banner += ` · ${t(L, 'battleLoot', { item: pickLang(ITEMS[b.rewards.item].name, L) })}`;
      if (b.rewards.mat) banner += ` · ${t(L, 'battleMatLoot', { mat: pickLang(MATERIALS[b.rewards.mat].name, L) })}`;
    } else if (b.outcome === 'defeat') {
      banner = t(L, 'battleDefeat');
    } else {
      banner = t(L, 'battleFled');
    }
    ctrls.innerHTML = `
      <div style="grid-column:span 2;padding:10px;border-radius:9px;background:rgba(230,184,76,0.18);text-align:center;font-weight:800;">${banner}</div>
      <button class="cta-gold" id="btnCloseBattle" style="grid-column:span 2;">${t(L, 'close')}</button>
    `;
  } else {
    const skillBtns = cls.skills
      .map((sid) => {
        const sk = SKILLS[sid];
        const cost = Math.max(4, sk.mpCost - (h.perks.includes('perk_astral_focus') ? 3 : 0));
        const ok = h.level >= sk.unlockLv && h.mp >= cost;
        const weakStar = sk.element === en.weakness ? ' ⭐' : '';
        return `<button class="hub-btn primary" data-bat="skill" data-payload="${sid}" ${
          !ok ? 'disabled style="opacity:0.4"' : ''
        }>${sk.icon} ${pickLang(sk.name, L)} (${cost} MP)${weakStar}</button>`;
      })
      .join('');

    const consIdx = h.bag.findIndex((id) => ITEMS[id]?.slot === 'consumable');
    const consItem = consIdx !== -1 ? ITEMS[h.bag[consIdx]] : null;
    const noFlee = en.isBoss || Boolean(b.meta?.arenaTier);

    ctrls.innerHTML = `
      <button class="hub-btn danger" data-bat="attack">${t(L, 'battleAttack')}${prefs.activeTiming ? ' ⚡' : ''}</button>
      <button class="hub-btn" data-bat="defend">${L === 'de' ? '🛡️ Parade / Deckung' : '🛡️ Parry / Guard'}${prefs.activeTiming ? ' ⚡' : ''}</button>
      ${skillBtns}
      ${
        consItem
          ? `<button class="hub-btn heal" data-bat="item" data-payload="${consIdx}">${consItem.icon} ${pickLang(
              consItem.name,
              L
            )}</button>`
          : ''
      }
      <button class="hub-btn" data-bat="flee" ${noFlee ? 'disabled style="opacity:0.35"' : ''}>${t(
      L,
      'battleFlee'
    )}</button>
    `;
  }

  if (!$('battleDialog').open) $('battleDialog').showModal();
  if (battleStage) battleStage.start(() => state);
}

function syncSettingsModal() {
  const L = prefs.lang;
  $('uiSettingsTitle').textContent = t(L, 'settingsTitle');
  $('uiLangLbl').textContent = t(L, 'languageLabel');
  $('uiStyleLbl').textContent = t(L, 'mapStyleLabel');
  $('uiSetAntique').textContent = t(L, 'mapStyleAntique');
  $('uiSetStreets').textContent = t(L, 'mapStyleStreets');
  $('uiSetSat').textContent = t(L, 'mapStyleSat');
  $('uiSoundLbl').textContent = t(L, 'soundLabel');
  $('btnToggleSound').textContent = soundEngine.muted ? t(L, 'soundOff') : t(L, 'soundOn');
  $('uiTimingLbl').textContent =
    L === 'de' ? '⚡ Aktives Kampf-Timing (Schlag & Parade)' : '⚡ Active Combat Timing (Strike & Parry)';
  $('btnToggleTiming').textContent = prefs.activeTiming
    ? L === 'de'
      ? '⚡ Aktiviert'
      : '⚡ Enabled'
    : L === 'de'
    ? '⏸️ Automatisch'
    : '⏸️ Auto';
  $('uiNewHeroBtn').textContent = t(L, 'newHeroBtn');
  $('uiSetClose').textContent = t(L, 'close');
  $('uiCampWinTitle').textContent = t(L, 'campaignWinTitle');
  $('uiCampWinSub').textContent = t(L, 'campaignWinSub');
  $('uiKeepExploring').textContent = t(L, 'keepExploring');

  document.querySelectorAll('[data-set-lang]').forEach((b) =>
    b.classList.toggle('active', b.dataset.setLang === L)
  );
  document.querySelectorAll('[data-set-style]').forEach((b) =>
    b.classList.toggle('active', b.dataset.setStyle === prefs.mapStyle)
  );
}

/* ==========================================================================
   EVENT BINDINGS & BOOTSTRAP
   ========================================================================== */
function bindEvents() {
  $('btnRandomName').addEventListener('click', () => {
    $('inputHeroName').value = RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)];
  });

  $('creatorDialog').addEventListener('click', (e) => {
    const av = e.target.closest('[data-av]');
    if (av) { draft.avatar = av.dataset.av; renderCreator(); return; }
    const or = e.target.closest('[data-origin]');
    if (or) { draft.originId = or.dataset.origin; renderCreator(); return; }
    const cl = e.target.closest('[data-class]');
    if (cl) { draft.classId = cl.dataset.class; renderCreator(); return; }
    const inc = e.target.closest('[data-stat-inc]');
    if (inc && getCreatorFreePoints() > 0) {
      draft.bonusStats[inc.dataset.statInc] += 1;
      renderCreator();
      return;
    }
    const dec = e.target.closest('[data-stat-dec]');
    if (dec && draft.bonusStats[dec.dataset.statDec] > 0) {
      draft.bonusStats[dec.dataset.statDec] -= 1;
      renderCreator();
    }
  });

  $('btnBeginAdventure').addEventListener('click', () => {
    state = createHeroState({
      name: $('inputHeroName').value,
      avatar: draft.avatar,
      classId: draft.classId,
      originId: draft.originId,
      bonusStats: draft.bonusStats,
    });
    saveCampaign();
    $('creatorDialog').close();
    renderer.centerOnHero(state, false);
    soundEngine.play('quest');
    renderAll();
  });

  $('btnResumeSave').addEventListener('click', () => {
    const saved = loadSavedCampaign();
    if (saved) {
      state = saved;
      $('creatorDialog').close();
      renderer.centerOnHero(state, false);
      renderAll();
    }
  });

  // Mini-Game Close Buttons
  $('btnCloseFish').addEventListener('click', () => {
    if (cancelFishing) { cancelFishing(); cancelFishing = null; }
    $('fishingDialog').close();
  });
  $('btnCloseLock').addEventListener('click', () => {
    if (cancelLockpick) { cancelLockpick(); cancelLockpick = null; }
    $('lockpickDialog').close();
  });

  // Location Hub Actions
  $('hubActions').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-hub]');
    if (!btn || renderer.isWalking()) return;
    const act = btn.dataset.hub;

    if (act === 'npc') {
      openNpcModal(btn.dataset.npc);
    } else if (act === 'dungeon') {
      const res = startDungeon(state, btn.dataset.dung);
      if (res.ok) { drainFx(); renderDungeonModal(); }
    } else if (act === 'arena') {
      openArenaModal();
    } else if (act === 'dice') {
      openDiceModal();
    } else if (act === 'fish') {
      openFishingMiniGame();
    } else if (act === 'rest') {
      const res = restAtLocation(state);
      if (res.ok) { drainFx(); saveCampaign(); renderAll(); }
      else showToast(t(prefs.lang, 'notEnoughGold'));
    } else if (act === 'forage') {
      const res = forageArea(state);
      if (res.ok) {
        drainFx();
        saveCampaign();
        if (res.worldEvent) renderWorldEventModal();
        else if (res.message) showToast(pickLang(res.message, prefs.lang));
        renderAll();
      } else if (res.message) {
        showToast(pickLang(res.message, prefs.lang));
      }
    } else if (act === 'bounty') {
      openQuestsModal();
    } else if (act === 'craft') {
      openCraftingModal();
    } else if (act === 'shop') {
      openShopModal();
    } else if (act === 'explore') {
      const loc = LOCATION_BY_ID[state.locationId];
      const eId = loc.enemyPool[Math.floor(Math.random() * loc.enemyPool.length)];
      startBattle(state, eId);
      drainFx();
      renderBattleModal();
    }
  });

  // NPC Multi-Turn Branching Dialogue
  $('npcChoices').addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close="npcDialog"]');
    if (closeBtn) { $('npcDialog').close(); return; }

    const backBtn = e.target.closest('[data-npc-back]');
    if (backBtn) {
      const npc = NPCS[backBtn.dataset.npcBack];
      if (npc) {
        activeNpcNodeId = 'root';
        $('npcSpeech').textContent = pickLang(npc.greeting, prefs.lang);
        renderNpcChoices(npc);
      }
      return;
    }

    const btn = e.target.closest('button[data-choice-id]');
    if (!btn || btn.disabled) return;

    const npc = NPCS[btn.dataset.npcId];
    const res = selectNpcChoice(state, btn.dataset.npcId, btn.dataset.choiceId, activeNpcNodeId);
    if (!res.ok) {
      showToast(t(prefs.lang, res.reason || 'notEnoughGold'));
      return;
    }
    if (res.nextNode) activeNpcNodeId = res.nextNode;
    drainFx();
    saveCampaign();
    renderAll();

    if (res.companionRecruited) {
      const c = COMPANIONS[res.companionRecruited];
      showToast(`🤝 ${c.icon} ${pickLang(c.name, prefs.lang)}!`);
    }
    if (res.buffGranted) {
      showToast(`${res.buffGranted.icon} ${pickLang(res.buffGranted.label, prefs.lang)}!`);
    }
    if (res.battleEnemyId) {
      $('npcDialog').close();
      renderBattleModal();
      return;
    }
    if (res.reply) $('npcSpeech').textContent = pickLang(res.reply, prefs.lang);
    renderNpcChoices(npc);
  });

  // Dungeon Controls (with Interactive Lockpicking!)
  $('btnDungClose').addEventListener('click', () => {
    leaveDungeon(state);
    $('dungeonDialog').close();
    renderAll();
  });

  $('dungActions').addEventListener('click', (e) => {
    const optBtn = e.target.closest('[data-dung-opt]');
    if (optBtn) {
      const optId = optBtn.dataset.dungOpt;
      if (optBtn.dataset.lockpick === '1') {
        $('dungeonDialog').close();
        openLockpickMiniGame((res) => {
          resolveDungeonOption(state, optId, res);
          drainFx();
          saveCampaign();
          renderDungeonModal();
          renderAll();
        });
        return;
      }
      resolveDungeonOption(state, optId);
      drainFx();
      saveCampaign();
      renderDungeonModal();
      renderAll();
      return;
    }
    if (e.target.closest('#btnDungFight')) {
      $('dungeonDialog').close();
      triggerDungeonRoomBattle(state);
      drainFx();
      renderBattleModal();
      return;
    }
    if (e.target.closest('#btnDungAdvance')) {
      advanceDungeonRoom(state);
      drainFx();
      saveCampaign();
      renderDungeonModal();
      renderAll();
      return;
    }
    if (e.target.closest('#btnDungFinish') || e.target.closest('#btnDungRetreat')) {
      leaveDungeon(state);
      $('dungeonDialog').close();
      saveCampaign();
      renderAll();
    }
  });

  // Arena Tournament
  $('arenaLadder').addEventListener('click', (e) => {
    if (e.target.closest('#btnArenaFight')) {
      $('arenaDialog').close();
      startArenaMatch(state);
      drainFx();
      renderBattleModal();
    }
  });

  // Tavern Dice Mini-Game
  $('diceControls').addEventListener('click', (e) => {
    const betBtn = e.target.closest('[data-dice-bet]');
    if (betBtn && !betBtn.disabled) {
      diceSession = { wager: Number(betBtn.dataset.diceBet), rolls: [], score: 0, finished: false, resultMsg: '' };
      soundEngine.play('coin');
      renderDiceState();
      return;
    }
    if (e.target.closest('#btnDiceRoll') && diceSession && !diceSession.finished) {
      const r = 1 + Math.floor(Math.random() * 6);
      diceSession.rolls.push(r);
      diceSession.score += r;
      soundEngine.play('step');
      if (diceSession.score >= 21) {
        const res = resolveTavernDice(state, diceSession.wager, diceSession.score);
        diceSession.finished = true;
        diceSession.resultMsg =
          diceSession.score > 21
            ? prefs.lang === 'de'
              ? `💥 Überkauft (${diceSession.score})! Ulrike gewinnt ${diceSession.wager}🪙.`
              : `💥 Bust (${diceSession.score})! Ulrike wins ${diceSession.wager}🪙.`
            : res.win
            ? prefs.lang === 'de'
              ? `🎉 21! Du besiegst Ulrike (${res.dealerScore}) und gewinnst +${diceSession.wager}🪙!`
              : `🎉 21! You beat Ulrike (${res.dealerScore}) and win +${diceSession.wager}🪙!`
            : prefs.lang === 'de'
            ? `🤝 Unentschieden (${res.dealerScore}) – Einsatz zurück!`
            : `🤝 Tie (${res.dealerScore}) — wager returned!`;
        drainFx();
        saveCampaign();
        renderAll();
      }
      renderDiceState();
      return;
    }
    if (e.target.closest('#btnDiceHold') && diceSession && !diceSession.finished) {
      const res = resolveTavernDice(state, diceSession.wager, diceSession.score);
      diceSession.finished = true;
      diceSession.resultMsg = res.win
        ? prefs.lang === 'de'
          ? `🎉 Gewonnen! Du: ${res.playerScore} vs. Ulrike: ${res.dealerScore} (+${res.wager}🪙)!`
          : `🎉 Victory! You: ${res.playerScore} vs. Ulrike: ${res.dealerScore} (+${res.wager}🪙)!`
        : res.draw
        ? prefs.lang === 'de'
          ? `🤝 Unentschieden (${res.playerScore} vs. ${res.dealerScore})!`
          : `🤝 Draw (${res.playerScore} vs. ${res.dealerScore})!`
        : prefs.lang === 'de'
        ? `😅 Ulrike gewinnt (${res.dealerScore} vs. ${res.playerScore}, -${res.wager}🪙).`
        : `😅 Ulrike wins (${res.dealerScore} vs. ${res.playerScore}, -${res.wager}🪙).`;
      drainFx();
      saveCampaign();
      renderAll();
      renderDiceState();
      return;
    }
    if (e.target.closest('#btnDiceAgain')) {
      diceSession = null;
      renderDiceState();
    }
  });

  // World Event (with Interactive Lockpicking!)
  $('evChoices').addEventListener('click', (e) => {
    const optBtn = e.target.closest('[data-ev-opt]');
    if (optBtn) {
      const optId = optBtn.dataset.evOpt;
      if (optBtn.dataset.lockpick === '1') {
        $('eventDialog').close();
        openLockpickMiniGame((res) => {
          resolveWorldEventOption(state, optId, res);
          drainFx();
          saveCampaign();
          renderWorldEventModal();
          renderAll();
        });
        return;
      }
      resolveWorldEventOption(state, optId);
      drainFx();
      saveCampaign();
      renderWorldEventModal();
      renderAll();
      return;
    }
    if (e.target.closest('#btnCloseEvent')) {
      closeWorldEvent(state);
      $('eventDialog').close();
      renderAll();
    }
  });

  // Active Tactical Battle Controls (with Precision Timing Bar!)
  $('battleControls').addEventListener('click', (e) => {
    if (e.target.closest('#btnCloseBattle')) {
      const wonBoss = state.battle?.outcome === 'victory' && state.battle?.enemy?.isBoss;
      const inDungeon = Boolean(state.battle?.meta?.dungeon && state.activeDungeon);
      const fromArena = Boolean(state.battle?.meta?.arenaTier);
      if (battleStage) battleStage.stop();
      if (cancelActiveTiming) { cancelActiveTiming(); cancelActiveTiming = null; }
      closeBattle(state);
      $('battleDialog').close();
      saveCampaign();
      renderAll();
      if (wonBoss) {
        if (state.activeDungeon) {
          advanceDungeonRoom(state);
          leaveDungeon(state);
        }
        $('victoryDialog').showModal();
      } else if (inDungeon) {
        renderDungeonModal();
      } else if (fromArena) {
        openArenaModal();
      }
      return;
    }

    const btn = e.target.closest('button[data-bat]');
    if (!btn || btn.disabled) return;
    const act = btn.dataset.bat;
    const payload = btn.dataset.payload || null;

    const executeTurn = (quality = 'good') => {
      performBattleAction(state, act, payload, Math.random, quality);
      drainFx();
      saveCampaign();
      renderBattleModal();
      renderAll();
    };

    const sk = act === 'skill' ? SKILLS[payload] : null;
    const needsTiming =
      prefs.activeTiming &&
      (act === 'attack' || act === 'defend' || (act === 'skill' && sk && sk.type !== 'heal_shield'));

    if (needsTiming) {
      $('battleControls').innerHTML = '';
      const lbl =
        act === 'defend'
          ? prefs.lang === 'de'
            ? '🛡️ PERFEKTE PARADE: Triff die Mitte für 75% Block & Konter!'
            : '🛡️ PERFECT PARRY: Hit the center for 75% block & counterattack!'
          : prefs.lang === 'de'
          ? '⚡ PRÄZISIONSSCHLAG: Triff die Mitte für +30% Schaden & Deckungsbruch!'
          : '⚡ PRECISION STRIKE: Hit the center for +30% damage & Guard Break!';
      cancelActiveTiming = runTimingMeter({
        containerEl: $('battleTimingHost'),
        label: lbl,
        speed: act === 'defend' ? 2.15 : 1.95,
        onComplete: (quality) => {
          cancelActiveTiming = null;
          executeTurn(quality);
        },
      });
      return;
    }

    executeTurn('good');
  });

  // Shop Purchases
  $('shopGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-buy-item]');
    if (!btn || btn.disabled) return;
    const res = buyShopItem(state, btn.dataset.buyItem);
    if (res.ok) {
      drainFx();
      saveCampaign();
      showToast(t(prefs.lang, 'boughtToast', { item: pickLang(res.item.name, prefs.lang) }));
      openShopModal();
      renderAll();
    }
  });

  // Character Sheet & Perks
  $('sheetDialog').addEventListener('click', (e) => {
    const statBtn = e.target.closest('button[data-spend-stat]');
    if (statBtn) {
      spendStatPoint(state, statBtn.dataset.spendStat);
      drainFx();
      saveCampaign();
      openSheetModal();
      renderAll();
      return;
    }
    const perkBtn = e.target.closest('button[data-unlock-perk]');
    if (perkBtn) {
      unlockPerk(state, perkBtn.dataset.unlockPerk);
      drainFx();
      saveCampaign();
      openSheetModal();
      renderAll();
      return;
    }
    const bagBtn = e.target.closest('button[data-bag-idx]');
    if (bagBtn && !bagBtn.disabled) {
      const idx = Number(bagBtn.dataset.bagIdx);
      if (bagBtn.dataset.bagAct === 'equip') equipItem(state, idx);
      else useInventoryItem(state, idx);
      drainFx();
      saveCampaign();
      openSheetModal();
      renderAll();
    }
  });

  // Companions
  $('companionsDialog').addEventListener('click', (e) => {
    const setBtn = e.target.closest('button[data-set-comp]');
    if (setBtn) {
      setActiveCompanion(state, setBtn.dataset.setComp);
      drainFx();
      saveCampaign();
      openCompanionsModal();
      renderAll();
      return;
    }
    const locBtn = e.target.closest('button[data-locate-comp]');
    if (locBtn) {
      const loc = LOCATION_BY_ID[locBtn.dataset.locateComp];
      if (loc) {
        $('companionsDialog').close();
        renderer.flyTo(loc.lat, loc.lon, 15.4);
      }
    }
  });

  // Crafting, Campfire Cooking & Interactive Luisentor Anvil Forge!
  $('craftingDialog').addEventListener('click', (e) => {
    const cookBtn = e.target.closest('button[data-cook-id]');
    if (cookBtn && !cookBtn.disabled) {
      const res = cookMeal(state, cookBtn.dataset.cookId);
      if (res.ok) {
        drainFx();
        saveCampaign();
        showToast(`${res.meal.icon} ${pickLang(res.meal.name, prefs.lang)} — ${pickLang(res.meal.buff.label, prefs.lang)}!`);
        openCraftingModal();
        renderAll();
      }
      return;
    }
    const craftBtn = e.target.closest('button[data-craft-id]');
    if (craftBtn && !craftBtn.disabled) {
      const res = craftRecipe(state, craftBtn.dataset.craftId);
      if (res.ok) {
        drainFx();
        saveCampaign();
        showToast(`⚒️ ${res.item.icon} ${pickLang(res.item.name, prefs.lang)}!`);
        openCraftingModal();
        renderAll();
      }
      return;
    }
    const forgeBtn = e.target.closest('button[data-forge-slot]');
    if (forgeBtn && !forgeBtn.disabled) {
      const slot = forgeBtn.dataset.forgeSlot;
      runTimingMeter({
        containerEl: $('forgeTimingHost'),
        label:
          prefs.lang === 'de'
            ? '🔥 LUISENTOR-AMBOSS: Schlage den glühenden Stahl in der Mitte (Meisterschmiede spart 1 Eisen + Extra-EP)!'
            : '🔥 LUISENTOR ANVIL: Strike glowing steel in the center (Masterwork saves 1 Iron + Bonus XP)!',
        speed: 1.7,
        onComplete: (quality) => {
          const res = upgradeEquippedSlot(state, slot, quality === 'perfect');
          if (res.ok) {
            drainFx();
            saveCampaign();
            showToast(
              res.perfectForge
                ? `🔥 MEISTERSCHMIEDE +${res.newLevel}! (-1⚙️ gespart & +35 EP!)`
                : `🔥 Geschmiedet auf +${res.newLevel}!`
            );
            openCraftingModal();
            renderAll();
          }
        },
      });
      return;
    }
    const locBtn = e.target.closest('button[data-locate-forge]');
    if (locBtn) {
      const loc = LOCATION_BY_ID.luisentor;
      $('craftingDialog').close();
      renderer.flyTo(loc.lat, loc.lon, 15.6);
    }
  });

  // Quests & Bounties
  $('questDialog').addEventListener('click', (e) => {
    const acc = e.target.closest('button[data-bounty-accept]');
    if (acc) {
      acceptBounty(state, acc.dataset.bountyAccept);
      drainFx();
      saveCampaign();
      openQuestsModal();
      return;
    }
    const clm = e.target.closest('button[data-bounty-claim]');
    if (clm) {
      const res = claimBounty(state, clm.dataset.bountyClaim);
      if (res.ok) {
        drainFx();
        saveCampaign();
        showToast(`🎁 +${res.bounty.reward.gold}🪙 · +${res.bounty.reward.xp} EP!`);
        openQuestsModal();
        renderAll();
      }
      return;
    }
    const btn = e.target.closest('button[data-locate-loc]');
    if (!btn) return;
    const loc = LOCATION_BY_ID[btn.dataset.locateLoc];
    if (loc) {
      $('questDialog').close();
      renderer.flyTo(loc.lat, loc.lon, 15.4);
    }
  });

  // Codex Tabs
  $('tabCodexLore').addEventListener('click', () => { codexTab = 'lore'; openCodexModal(); });
  $('tabCodexPeople').addEventListener('click', () => { codexTab = 'people'; openCodexModal(); });
  $('tabCodexBestiary').addEventListener('click', () => { codexTab = 'bestiary'; openCodexModal(); });

  $('btnLocateMainQuest').addEventListener('click', () => {
    const mainQ = QUESTS.find((q) => q.isMain && state.activeQuests.includes(q.id));
    if (mainQ) {
      const loc = LOCATION_BY_ID[mainQ.targetLoc];
      renderer.flyTo(loc.lat, loc.lon, 15.4);
    }
  });

  // Top Nav
  $('btnQuickSheet').addEventListener('click', openSheetModal);
  $('btnSheet').addEventListener('click', openSheetModal);
  $('btnCompanions').addEventListener('click', openCompanionsModal);
  $('btnCrafting').addEventListener('click', openCraftingModal);
  $('btnQuests').addEventListener('click', openQuestsModal);
  $('btnCodex').addEventListener('click', openCodexModal);
  $('btnSettings').addEventListener('click', () => { syncSettingsModal(); $('settingsDialog').showModal(); });

  $('btnOpenNewHero').addEventListener('click', () => {
    $('settingsDialog').close();
    renderCreator();
    $('creatorDialog').showModal();
  });

  $('btnToggleSound').addEventListener('click', () => {
    soundEngine.setMuted(!soundEngine.muted);
    syncSettingsModal();
  });

  $('btnToggleTiming').addEventListener('click', () => {
    prefs.activeTiming = !prefs.activeTiming;
    savePrefs();
    syncSettingsModal();
  });

  document.addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close]');
    if (closeBtn) {
      const dlg = $(closeBtn.dataset.close);
      if (dlg && dlg.open) dlg.close();
      return;
    }
    const langBtn = e.target.closest('[data-set-lang]');
    if (langBtn) {
      prefs.lang = langBtn.dataset.setLang;
      savePrefs();
      if ($('creatorDialog').open) renderCreator();
      if (state) renderAll();
      return;
    }
    const styleBtn = e.target.closest('[data-set-style], #mapStyleBar .seg-btn');
    if (styleBtn) {
      const st = styleBtn.dataset.setStyle || styleBtn.dataset.style;
      if (st) {
        prefs.mapStyle = st;
        savePrefs();
        if (state) renderAll();
      }
    }
  });

  $('btnFindHero').addEventListener('click', () => state && renderer.centerOnHero(state, false));
  $('btnZoomIn').addEventListener('click', () => renderer.zoomBy(0.65));
  $('btnZoomOut').addEventListener('click', () => renderer.zoomBy(-0.65));
  $('btnCenter').addEventListener('click', () => renderer.centerOnDemmin());
  $('btnLabels').addEventListener('click', () => {
    renderer.showAllLabels = !renderer.showAllLabels;
    renderAll();
  });
}

function init() {
  loadPrefs();
  battleStage = new BattleStageCanvas($('battleStageCanvas'));
  renderer = new DemminRpgMapRenderer($('boardCanvas'), {
    onLocationClick: async (locId) => {
      if (!state || renderer.isWalking() || state.battle || state.activeDungeon) return;
      if (locId === state.locationId) {
        const loc = LOCATION_BY_ID[locId];
        renderer.flyTo(loc.lat, loc.lon, 15.6);
        return;
      }

      const realPath = await renderer.resolveTravelPath(state.locationId, locId);
      const res = travelToLocation(state, locId, Math.random, realPath);
      if (!res.ok) return;

      const dest = LOCATION_BY_ID[locId];
      $('walkBannerText').textContent = t(prefs.lang, 'promptWalking', {
        loc: pickLang(dest.shortName, prefs.lang),
        m: res.pathInfo.totalM,
      });

      const walkFx = state.fxQueue.find((f) => f.type === 'walkPolyline');
      drainFx();

      renderer.startStreetWalk(walkFx?.coords || res.pathInfo.coords, res.pathInfo.totalM, () => {
        saveCampaign();
        if (res.discoveredLore && LORE_PAGES[res.discoveredLore]) {
          showToast(`📜 ${pickLang(LORE_PAGES[res.discoveredLore].title, prefs.lang)}!`);
        }
        renderAll();
        if (res.ambushEnemyId) {
          startBattle(state, res.ambushEnemyId);
          drainFx();
          renderBattleModal();
        }
      });
    },
  });

  bindEvents();
  window.addEventListener('resize', () => renderer.resize());

  state = loadSavedCampaign() || createHeroState();
  renderer.centerOnDemmin(true);
  renderAll();
  renderCreator();
  $('creatorDialog').showModal();

  function frame(ts) {
    renderer.render(state, ts);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

init();
