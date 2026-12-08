/**
 * Smart Cat-and-Mouse AI for PHANTOM VON DEMMIN
 *  - AI Phantom (when player is Detective Squad): evades pincer traps, exploits
 *    Peene river escapes, fires Peene-Nebel when cornered!
 *  - AI Detectives (when player is Phantom): coordinate encirclement around
 *    possible hideouts, drop bridge roadblocks, and fire Witness Radar scans!
 */

import { getDistanceMap, getEdgesFrom } from '../data/demminMap.js';
import { REVEAL_ROUNDS } from '../data/gameContent.js';
import {
  getLegalPhantomMoves,
  getLegalDetectiveMoves,
  armPhantomFog,
  armPhantomDouble,
  movePhantom,
  useDetectiveGadget,
  moveDetective,
} from '../engine/gameEngine.js';

/**
 * Execute one smart AI Phantom move (used in Detective Mode).
 */
export function executeAIPhantomTurn(state, rng = Math.random) {
  if (state.phase !== 'PHANTOM_TURN') return { ok: false };

  const legal = getLegalPhantomMoves(state);
  const targets = Object.keys(legal);
  if (targets.length === 0) return { ok: false };

  const detDists = state.detectives.map((d) => getDistanceMap(d.locationId));

  // Score every legal destination: maximize min distance to nearest detective + mobility!
  let bestTarget = targets[0];
  let bestScore = -999;

  for (const locId of targets) {
    const minDist = Math.min(...detDists.map((dm) => dm[locId] ?? 99));
    const sumDist = detDists.reduce((s, dm) => s + (dm[locId] ?? 5), 0);
    const exits = getEdgesFrom(locId).length;
    const revisitPenalty =
      state.phantom.history.slice(-3).some((h) => h.locId === locId) ? -1.8 : 0;

    const score = minDist * 6 + sumDist * 0.8 + exits * 0.9 + revisitPenalty + rng() * 1.4;
    if (score > bestScore) {
      bestScore = score;
      bestTarget = locId;
    }
  }

  // Clever stealth: use Peene Fog right after a Reveal Round when detectives are close!
  const nearestNow = Math.min(...detDists.map((dm) => dm[state.phantom.locationId] ?? 99));
  const nextIsReveal = REVEAL_ROUNDS.includes(state.round);
  if (!nextIsReveal && nearestNow <= 2 && state.phantom.fogCharges > 0 && rng() < 0.55) {
    armPhantomFog(state);
  } else if (nearestNow === 1 && state.phantom.doubleCharges > 0 && rng() < 0.65) {
    armPhantomDouble(state);
  }

  const modes = legal[bestTarget].modes;
  const chosenMode = modes[Math.floor(rng() * modes.length)];
  return movePhantom(state, bestTarget, chosenMode);
}

/**
 * Execute one smart AI Detective step (used in Phantom Mode).
 */
export function executeAIDetectiveStep(state, rng = Math.random) {
  if (state.phase !== 'DETECTIVE_TURN') return { ok: false };

  const idx = state.detectives.findIndex((d) => !d.movedThisRound);
  if (idx === -1) return { ok: false };

  const det = state.detectives[idx];
  const candidates =
    state.possiblePhantomLocs.length > 0 ? state.possiblePhantomLocs : [state.phantom.locationId];

  // Smart gadget usage!
  if (det.cooldown === 0) {
    if (det.gadgetId === 'radar_scan' && candidates.length > 3) {
      useDetectiveGadget(state, idx);
    } else if (det.gadgetId === 'water_sprint') {
      useDetectiveGadget(state, idx);
    } else if (
      det.gadgetId === 'roadblock' &&
      ['luebecker_speicher', 'meyenkrebs', 'haus_demmin', 'bahnhof'].includes(det.locationId)
    ) {
      useDetectiveGadget(state, idx);
    }
  }

  const legal = getLegalDetectiveMoves(state, idx);
  const targets = Object.keys(legal);
  if (targets.length === 0) {
    return moveDetective(state, idx, det.locationId);
  }

  // Pick a target candidate (spread detectives across different candidates if possible)
  const focusLoc = candidates[idx % candidates.length];
  const distToFocus = getDistanceMap(focusLoc);

  let bestLoc = targets[0];
  let bestScore = -999;

  for (const locId of targets) {
    let score = -(distToFocus[locId] ?? 10) * 4 + rng() * 0.8;
    // Huge bonus if stepping right onto a possible Phantom hideout!
    if (candidates.includes(locId)) score += 6;
    if (score > bestScore) {
      bestScore = score;
      bestLoc = locId;
    }
  }

  return moveDetective(state, idx, bestLoc);
}
