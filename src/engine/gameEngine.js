/**
 * PHANTOM VON DEMMIN — Core Scotland-Yard Deduction & Heist Engine
 *
 * Supports TWO full playable roles on the 24-location real Demmin map:
 *   - 'detective': Player controls 3 Demmin Investigators hunting an AI Phantom
 *   - 'phantom'  : Player IS the Phantom stealing 3 real Demmin Relics & escaping 3 AI Detectives
 *
 * Includes exact set-based deduction tracking (`possiblePhantomLocs`),
 * bridge/roadblock lockdowns, 2-hop witness radar scans, river sprints,
 * Peene fog cloaks, double moves, and full post-game escape trail replay!
 */

import {
  LOCATIONS,
  LOCATION_BY_ID,
  getEdgesFrom,
  getDistanceMap,
} from '../data/demminMap.js';
import {
  MAX_ROUNDS,
  REVEAL_ROUNDS,
  DETECTIVES,
  PHANTOM_RELICS,
  ESCAPE_POINTS,
} from '../data/gameContent.js';

function shuffle(arr, rng = Math.random) {
  const c = [...arr];
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c;
}

export function createNewGame(options = {}) {
  const { playerRole = 'detective', rng = Math.random } = options;

  const detectives = DETECTIVES.map((d) => ({
    ...d,
    locationId: d.startLocation,
    movedThisRound: false,
    cooldown: 0,
    sprintActive: false,
  }));

  const detStartSet = new Set(detectives.map((d) => d.locationId));

  // Pick a thrilling Phantom starting spot >= 2 hops away from every detective
  const detDists = detectives.map((d) => getDistanceMap(d.locationId));
  const farCandidates = LOCATIONS.filter((loc) => {
    if (detStartSet.has(loc.id)) return false;
    return detDists.every((dm) => (dm[loc.id] ?? 99) >= 2);
  });
  const phantomStart =
    farCandidates.length > 0
      ? farCandidates[Math.floor(rng() * farCandidates.length)].id
      : 'devener_holz';

  // Pick 3 real Demmin Relics for Phantom Mode (not right on start)
  const relicPool = shuffle(
    PHANTOM_RELICS.filter((r) => r.locId !== phantomStart),
    rng
  ).slice(0, 3);

  const state = {
    version: 5,
    playerRole, // 'detective' | 'phantom'
    round: 1,
    maxRounds: MAX_ROUNDS,
    // 'PHANTOM_TURN' | 'DETECTIVE_TURN' | 'GAME_OVER'
    phase: 'PHANTOM_TURN',
    selectedDetectiveIdx: 0,
    detectives,
    phantom: {
      locationId: phantomStart,
      lastSeenLocId: null,
      lastSeenRound: null,
      fogCharges: 2,
      doubleCharges: 2,
      fogArmed: false,
      doubleRemaining: 0,
      history: [{ round: 0, locId: phantomStart, mode: null, revealed: false }],
      clues: [], // { round, mode, revealedLocId }
    },
    relics: relicPool.map((r) => ({ ...r, stolen: false })),
    roadblocks: {}, // locId -> roundsRemaining
    possiblePhantomLocs: farCandidates.map((l) => l.id),
    lastRadar: null, // { locId, hit, round }
    winner: null, // 'detectives' | 'phantom'
    winReason: null, // 'arrest' | 'escaped' | 'time_up'
    arrestDetails: null,
    log: [],
    fxQueue: [],
  };

  addLog(
    state,
    playerRole === 'detective' ? 'logStartDet' : 'logStartPhantom',
    {},
    'system'
  );

  return state;
}

export function pushFx(state, fx) {
  state.fxQueue.push({ id: `${Date.now()}_${Math.random()}`, ...fx });
}

export function addLog(state, key, vars = {}, type = 'info') {
  state.log.unshift({ round: state.round, key, vars, type });
  if (state.log.length > 40) state.log.length = 40;
}

export function isBlockedForPhantom(state, locId) {
  return (state.roadblocks[locId] || 0) > 0;
}

export function getDetectiveAt(state, locId) {
  return state.detectives.find((d) => d.locationId === locId) || null;
}

/**
 * Returns legal target moves for a detective:
 *   { [targetLocId]: { mode, path: [from, ..., to] } }
 */
export function getLegalDetectiveMoves(state, detIdx) {
  const det = state.detectives[detIdx];
  if (!det || det.movedThisRound) return {};

  const occupiedByOther = new Set(
    state.detectives.filter((_, i) => i !== detIdx).map((d) => d.locationId)
  );
  const moves = {};

  // 1-hop moves along any edge
  for (const e of getEdgesFrom(det.locationId)) {
    if (occupiedByOther.has(e.neighborId)) continue;
    // Prefer showing express/water if multiple parallel edges exist
    if (!moves[e.neighborId] || e.mode === 'water' || e.mode === 'express') {
      moves[e.neighborId] = { mode: e.mode, path: [det.locationId, e.neighborId] };
    }
  }

  // If Capt. Peene activated River Sprint (🌊), allow 2-hop water dashes!
  if (det.sprintActive) {
    for (const e1 of getEdgesFrom(det.locationId)) {
      if (e1.mode !== 'water') continue;
      for (const e2 of getEdgesFrom(e1.neighborId)) {
        if (e2.mode !== 'water') continue;
        if (e2.neighborId === det.locationId || occupiedByOther.has(e2.neighborId)) continue;
        if (!moves[e2.neighborId]) {
          moves[e2.neighborId] = {
            mode: 'water',
            path: [det.locationId, e1.neighborId, e2.neighborId],
          };
        }
      }
    }
  }

  return moves;
}

/**
 * Returns legal target moves for the Phantom:
 *   { [targetLocId]: { mode, modes: [...] } }
 */
export function getLegalPhantomMoves(state) {
  const fromId = state.phantom.locationId;
  const detSet = new Set(state.detectives.map((d) => d.locationId));
  const moves = {};

  for (const e of getEdgesFrom(fromId)) {
    if (detSet.has(e.neighborId)) continue;
    if (isBlockedForPhantom(state, e.neighborId)) continue;
    if (!moves[e.neighborId]) {
      moves[e.neighborId] = { mode: e.mode, modes: [e.mode] };
    } else if (!moves[e.neighborId].modes.includes(e.mode)) {
      moves[e.neighborId].modes.push(e.mode);
    }
  }
  return moves;
}

/**
 * Update exact set of mathematically possible Phantom locations after a Phantom move!
 */
function updatePossibleSetAfterPhantomMove(state, clueMode, revealed) {
  if (revealed) {
    state.possiblePhantomLocs = [state.phantom.locationId];
    return;
  }

  const detSet = new Set(state.detectives.map((d) => d.locationId));
  const nextSet = new Set();

  for (const locId of state.possiblePhantomLocs) {
    for (const e of getEdgesFrom(locId)) {
      if (detSet.has(e.neighborId)) continue;
      if (isBlockedForPhantom(state, e.neighborId)) continue;
      if (clueMode === 'fog' || e.mode === clueMode) {
        nextSet.add(e.neighborId);
      }
    }
  }

  // Safety fallback if roadblock edge case empties set
  if (nextSet.size === 0) {
    LOCATIONS.forEach((l) => {
      if (!detSet.has(l.id) && !isBlockedForPhantom(state, l.id)) nextSet.add(l.id);
    });
  }
  state.possiblePhantomLocs = [...nextSet];
}

/**
 * PHANTOM GADGETS (for Phantom Mode or AI Phantom)
 */
export function armPhantomFog(state) {
  if (state.phase !== 'PHANTOM_TURN') return { ok: false };
  if (state.phantom.fogCharges <= 0 || state.phantom.fogArmed) return { ok: false };
  state.phantom.fogCharges -= 1;
  state.phantom.fogArmed = true;
  pushFx(state, { type: 'sound', sound: 'fog' });
  return { ok: true };
}

export function armPhantomDouble(state) {
  if (state.phase !== 'PHANTOM_TURN') return { ok: false };
  if (state.phantom.doubleCharges <= 0 || state.phantom.doubleRemaining > 0) return { ok: false };
  state.phantom.doubleCharges -= 1;
  state.phantom.doubleRemaining = 1; // Grants 1 extra move after this move!
  pushFx(state, { type: 'sound', sound: 'radar' });
  return { ok: true };
}

/**
 * EXECUTE PHANTOM MOVE (Human in Phantom Mode OR AI in Detective Mode)
 */
export function movePhantom(state, targetLocId, chosenMode = null) {
  if (state.phase !== 'PHANTOM_TURN') return { ok: false, reason: 'Not Phantom turn.' };
  const legal = getLegalPhantomMoves(state);
  const info = legal[targetLocId];
  if (!info) return { ok: false, reason: 'Illegal Phantom move.' };

  const actualMode = chosenMode && info.modes.includes(chosenMode) ? chosenMode : info.mode;
  const clueMode = state.phantom.fogArmed ? 'fog' : actualMode;
  state.phantom.fogArmed = false;

  const fromId = state.phantom.locationId;
  state.phantom.locationId = targetLocId;

  const isRevealRound = REVEAL_ROUNDS.includes(state.round);
  state.phantom.history.push({
    round: state.round,
    locId: targetLocId,
    mode: clueMode,
    revealed: isRevealRound,
  });
  state.phantom.clues.push({
    round: state.round,
    mode: clueMode,
    revealedLocId: isRevealRound ? targetLocId : null,
  });

  if (isRevealRound) {
    state.phantom.lastSeenLocId = targetLocId;
    state.phantom.lastSeenRound = state.round;
    pushFx(state, { type: 'reveal', locId: targetLocId });
    pushFx(state, { type: 'sound', sound: 'reveal' });
    addLog(state, 'logPhantomReveal', { r: state.round, locId: targetLocId }, 'reveal');
  } else {
    pushFx(state, { type: 'sound', sound: clueMode === 'water' ? 'splash' : 'step' });
    addLog(state, 'logPhantomMove', { r: state.round, mode: clueMode }, 'clue');
  }

  if (state.playerRole === 'phantom') {
    pushFx(state, { type: 'movePawn', id: 'phantom', path: [fromId, targetLocId] });
  }

  updatePossibleSetAfterPhantomMove(state, clueMode, isRevealRound);

  // In Phantom Mode: check Relic theft & Escape victory!
  if (state.playerRole === 'phantom') {
    const relic = state.relics.find((r) => !r.stolen && r.locId === targetLocId);
    if (relic) {
      relic.stolen = true;
      const got = state.relics.filter((r) => r.stolen).length;
      pushFx(state, { type: 'burst', locId: targetLocId, color: '#38bdf8', big: true });
      pushFx(state, { type: 'popup', locId: targetLocId, text: `💎 ${got}/3!`, color: '#7dd3fc' });
      pushFx(state, { type: 'sound', sound: 'relic' });
      addLog(state, 'logRelicStolen', { relicId: relic.id, locId: targetLocId, got }, 'relic');
    }

    const allStolen = state.relics.every((r) => r.stolen);
    if (allStolen && ESCAPE_POINTS.includes(targetLocId)) {
      state.phase = 'GAME_OVER';
      state.winner = 'phantom';
      state.winReason = 'escaped';
      pushFx(state, { type: 'burst', locId: targetLocId, color: '#f43f5e', big: true });
      pushFx(state, { type: 'sound', sound: 'victory' });
      addLog(state, 'logPhantomEscaped', { locId: targetLocId }, 'victory');
      return { ok: true, gameOver: true };
    }
  }

  // Handle Double Move extra step!
  if (state.phantom.doubleRemaining > 0) {
    state.phantom.doubleRemaining -= 1;
    // Stay in PHANTOM_TURN if Phantom still has a legal move
    if (Object.keys(getLegalPhantomMoves(state)).length > 0) {
      return { ok: true, doubleContinue: true };
    }
  }

  // Hand over turn to the 3 Detectives
  state.phase = 'DETECTIVE_TURN';
  state.detectives.forEach((d) => {
    d.movedThisRound = false;
    d.sprintActive = false;
  });
  state.selectedDetectiveIdx = 0;
  return { ok: true };
}

/**
 * DETECTIVE SPECIAL GADGETS (1 click, usable on that detective's turn!)
 */
export function useDetectiveGadget(state, detIdx) {
  if (state.phase !== 'DETECTIVE_TURN') return { ok: false };
  const det = state.detectives[detIdx];
  if (!det || det.cooldown > 0) return { ok: false, reason: 'Gadget cooling down.' };

  if (det.gadgetId === 'water_sprint') {
    if (det.movedThisRound || det.sprintActive) return { ok: false };
    det.sprintActive = true;
    det.cooldown = det.gadgetCooldown;
    pushFx(state, { type: 'popup', locId: det.locationId, text: '🌊 Fluss-Sprint!', color: '#38bdf8' });
    pushFx(state, { type: 'sound', sound: 'splash' });
    addLog(state, 'logWaterSprint', {}, 'gadget');
    return { ok: true, gadget: 'water_sprint' };
  }

  if (det.gadgetId === 'radar_scan') {
    det.cooldown = det.gadgetCooldown;
    const dists = getDistanceMap(det.locationId);
    const pDist = dists[state.phantom.locationId] ?? 99;
    const hit = pDist <= 2;

    state.lastRadar = { locId: det.locationId, hit, round: state.round };

    // Narrow down exact possiblePhantomLocs mathematically!
    const filtered = state.possiblePhantomLocs.filter((id) =>
      hit ? (dists[id] ?? 99) <= 2 : (dists[id] ?? 99) > 2
    );
    if (filtered.length > 0) {
      state.possiblePhantomLocs = filtered;
    }

    pushFx(state, { type: 'radarPulse', locId: det.locationId, hit });
    pushFx(state, {
      type: 'popup',
      locId: det.locationId,
      text: hit ? '📡 TREFFER (≤2)!' : '📡 Frei (>2)',
      color: hit ? '#f43f5e' : '#4ade80',
    });
    pushFx(state, { type: 'sound', sound: hit ? 'reveal' : 'radar' });
    addLog(state, hit ? 'logRadarHit' : 'logRadarMiss', { locId: det.locationId }, hit ? 'reveal' : 'gadget');
    return { ok: true, gadget: 'radar_scan', hit };
  }

  if (det.gadgetId === 'roadblock') {
    det.cooldown = det.gadgetCooldown;
    state.roadblocks[det.locationId] = 2; // Locked for 2 Phantom moves!
    pushFx(state, { type: 'popup', locId: det.locationId, text: '🚧 Gesperrt (2R)!', color: '#fb923c' });
    pushFx(state, { type: 'sound', sound: 'lock' });
    addLog(state, 'logRoadblock', { locId: det.locationId }, 'gadget');
    return { ok: true, gadget: 'roadblock' };
  }

  return { ok: false };
}

/**
 * MOVE ONE DETECTIVE (or Hold Position if targetLocId === det.locationId)
 */
export function moveDetective(state, detIdx, targetLocId) {
  if (state.phase !== 'DETECTIVE_TURN') return { ok: false, reason: 'Not Detective turn.' };
  const det = state.detectives[detIdx];
  if (!det || det.movedThisRound) return { ok: false, reason: 'Already moved.' };

  const isHold = targetLocId === det.locationId;
  let moveInfo = null;
  if (!isHold) {
    const legal = getLegalDetectiveMoves(state, detIdx);
    moveInfo = legal[targetLocId];
    if (!moveInfo) return { ok: false, reason: 'Destination not reachable.' };
    det.locationId = targetLocId;
    pushFx(state, { type: 'movePawn', id: det.id, path: moveInfo.path });
    pushFx(state, { type: 'sound', sound: moveInfo.mode === 'water' ? 'splash' : 'step' });
  } else {
    pushFx(state, { type: 'sound', sound: 'step' });
  }

  det.movedThisRound = true;
  det.sprintActive = false;

  // CHECK INSTANT ARREST!
  if (det.locationId === state.phantom.locationId) {
    state.phase = 'GAME_OVER';
    state.winner = 'detectives';
    state.winReason = 'arrest';
    state.arrestDetails = { detId: det.id, locId: det.locationId, round: state.round };
    state.possiblePhantomLocs = [det.locationId];
    pushFx(state, { type: 'burst', locId: det.locationId, color: '#38bdf8', big: true });
    pushFx(state, { type: 'burst', locId: det.locationId, color: '#f43f5e', big: true });
    pushFx(state, { type: 'sound', sound: 'victory' });
    addLog(state, 'logDetArrest', { locId: det.locationId, detId: det.id, r: state.round }, 'victory');
    return { ok: true, arrested: true };
  }

  // Eliminate cleared location from possible hideouts!
  state.possiblePhantomLocs = state.possiblePhantomLocs.filter((id) => id !== det.locationId);

  // Select next unmoved detective, or advance round!
  const nextIdx = state.detectives.findIndex((d) => !d.movedThisRound);
  if (nextIdx !== -1) {
    state.selectedDetectiveIdx = nextIdx;
    return { ok: true, roundFinished: false };
  }

  // All 3 Detectives moved -> Finish Round!
  return finishRound(state);
}

function finishRound(state) {
  // Tick cooldowns & roadblocks
  state.detectives.forEach((d) => {
    if (d.cooldown > 0) d.cooldown -= 1;
  });
  for (const locId of Object.keys(state.roadblocks)) {
    state.roadblocks[locId] -= 1;
    if (state.roadblocks[locId] <= 0) delete state.roadblocks[locId];
  }

  if (state.round >= state.maxRounds) {
    state.phase = 'GAME_OVER';
    state.winner = 'phantom';
    state.winReason = 'time_up';
    pushFx(state, { type: 'sound', sound: 'victory' });
    addLog(state, 'logTimeUp', {}, 'victory');
    return { ok: true, roundFinished: true, gameOver: true };
  }

  state.round += 1;
  state.phase = 'PHANTOM_TURN';

  // If Phantom is completely trapped with 0 legal moves -> Detectives win by cornering!
  if (Object.keys(getLegalPhantomMoves(state)).length === 0) {
    state.phase = 'GAME_OVER';
    state.winner = 'detectives';
    state.winReason = 'arrest';
    state.arrestDetails = {
      detId: state.detectives[0].id,
      locId: state.phantom.locationId,
      round: state.round,
    };
    pushFx(state, { type: 'burst', locId: state.phantom.locationId, color: '#38bdf8', big: true });
    pushFx(state, { type: 'sound', sound: 'victory' });
    addLog(
      state,
      'logDetArrest',
      { locId: state.phantom.locationId, detId: state.detectives[0].id, r: state.round },
      'victory'
    );
    return { ok: true, roundFinished: true, arrested: true, gameOver: true };
  }

  return { ok: true, roundFinished: true };
}
