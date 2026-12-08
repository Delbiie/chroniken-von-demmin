/**
 * CHRONIKEN VON DEMMIN — 60 FPS Battle Stage Canvas + Tactile Interactive Mini-Games
 *
 * Replaces repetitive button-clicking with genuinely fun, snappy interactive RPG gameplay:
 *  1. BattleStageCanvas: Animated Demmin riverside combat scene with breathing/lunging fighters,
 *     slash arcs, fire/water/arcane/holy FX, floating damage popups, shield domes & screen shake!
 *  2. TimingStrikeController: Precision moving cursor bar (Click or Spacebar!) for:
 *     - Active Perfect Strikes (+45% dmg & Guard Break!)
 *     - Active Perfect Parries (85% block + instant Counterattack!)
 *     - Luisentor Blacksmith Anvil Masterwork Forging!
 *  3. PeeneFishingCanvas: Interactive bobber-splash + fish reel tension bar over shimmering Peene water!
 *  4. LockpickDialCanvas: Interactive 3-ring rotating bronze Hanseatic lockpicking dial!
 */

import { ELEMENTS } from '../data/rpgWorld.js';
import { getTimePhase } from '../engine/rpgEngine.js';

export class BattleStageCanvas {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.time = 0;
    this.lastTs = 0;
    this.lastSeq = null;
    this.shake = 0;
    this.heroLunge = 0;
    this.enemyRecoil = 0;
    this.enemyLunge = 0;
    this.heroRecoil = 0;
    this.slashes = [];
    this.floats = [];
    this.sparks = [];
    this.running = false;
    this._raf = null;
  }

  start(getState) {
    if (this.running) return;
    this.running = true;
    const loop = (ts) => {
      if (!this.running) return;
      const st = getState();
      if (st?.battle) this.render(st, ts);
      this._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
  }

  _ingestAnim(anim) {
    if (!anim || anim.seq === this.lastSeq) return;
    this.lastSeq = anim.seq;

    const elColor = ELEMENTS[anim.element]?.color || '#fbbf24';
    if (anim.enemyDmg > 0) {
      this.heroLunge = 1;
      this.enemyRecoil = 1;
      this.shake = anim.enemyCrit || anim.guardBroken || anim.perfectHit ? 10 : 4;
      this.slashes.push({ x: 470, y: 90, color: elColor, life: 0, maxLife: 0.42, big: anim.perfectHit || anim.weaknessHit });
      const tag = anim.guardBroken
        ? '💥 DECKUNG!'
        : anim.weaknessHit
        ? `⚡ -${anim.enemyDmg} SCHWÄCHE!`
        : anim.perfectHit
        ? `⚡ -${anim.enemyDmg} PERFEKT!`
        : `-${anim.enemyDmg}`;
      this.floats.push({
        x: 470,
        y: 58,
        text: tag,
        color: anim.guardBroken ? '#fde047' : anim.perfectHit ? '#38bdf8' : elColor,
        life: 0,
        maxLife: 1.15,
      });
      for (let i = 0; i < (anim.perfectHit ? 22 : 12); i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 45 + Math.random() * 110;
        this.sparks.push({ x: 470, y: 92, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, color: elColor, life: 0, maxLife: 0.55 });
      }
    }
    if (anim.heroHealed > 0) {
      this.floats.push({ x: 165, y: 58, text: `+${anim.heroHealed} LP`, color: '#4ade80', life: 0, maxLife: 1.1 });
    }
    if (anim.perfectParry) {
      this.floats.push({ x: 165, y: 38, text: '⚡ PARADE!', color: '#38bdf8', life: 0, maxLife: 1.15 });
    }
    if (anim.heroDmg > 0) {
      this.enemyLunge = 1;
      this.heroRecoil = 1;
      this.shake = Math.max(this.shake, 6);
      this.floats.push({ x: 165, y: 78, text: `-${anim.heroDmg}`, color: '#fb7185', life: 0, maxLife: 1.05 });
    }
  }

  render(state, ts) {
    if (!this.lastTs) this.lastTs = ts;
    const dt = Math.min(0.05, (ts - this.lastTs) / 1000);
    this.lastTs = ts;
    this.time += dt;

    const b = state.battle;
    if (!b) return;
    this._ingestAnim(b.lastAnim);

    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;

    this.shake = Math.max(0, this.shake - dt * 28);
    this.heroLunge = Math.max(0, this.heroLunge - dt * 4.2);
    this.enemyRecoil = Math.max(0, this.enemyRecoil - dt * 4.2);
    this.enemyLunge = Math.max(0, this.enemyLunge - dt * 4.2);
    this.heroRecoil = Math.max(0, this.heroRecoil - dt * 4.2);

    ctx.save();
    if (this.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }

    // Scenic Demmin Peene Skyline Backdrop
    const phase = getTimePhase(state);
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    if (phase === 'night') {
      sky.addColorStop(0, '#091229');
      sky.addColorStop(1, '#1e293b');
    } else if (phase === 'sunset') {
      sky.addColorStop(0, '#451a03');
      sky.addColorStop(1, '#7c2d12');
    } else {
      sky.addColorStop(0, '#13283d');
      sky.addColorStop(1, '#1e293b');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Distant St. Bartholomaei spire & Luisentor silhouette
    ctx.fillStyle = 'rgba(10, 14, 24, 0.52)';
    ctx.beginPath();
    ctx.moveTo(0, h - 42);
    ctx.lineTo(95, h - 42);
    ctx.lineTo(105, h - 75);
    ctx.lineTo(118, h - 75);
    ctx.lineTo(126, h - 42);
    ctx.lineTo(288, h - 42);
    ctx.lineTo(300, h - 105);
    ctx.lineTo(312, h - 42);
    ctx.lineTo(w, h - 42);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // Shimmering Peene River foreground strip
    ctx.fillStyle = 'rgba(14, 116, 144, 0.38)';
    ctx.fillRect(0, h - 38, w, 38);
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.22)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 6; i++) {
      const rx = ((i * 120 + this.time * 28) % (w + 80)) - 40;
      const ry = h - 30 + (i % 3) * 10;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + 42, ry);
      ctx.stroke();
    }

    // Cobblestone Duel Platform
    ctx.fillStyle = 'rgba(30, 22, 16, 0.85)';
    ctx.beginPath();
    ctx.ellipse(165, h - 34, 62, 14, 0, 0, Math.PI * 2);
    ctx.ellipse(470, h - 34, 66, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    // HERO SPRITE
    const hx = 165 + Math.sin(this.heroLunge * Math.PI) * 75 - Math.sin(this.heroRecoil * Math.PI) * 16;
    const hy = h - 72 + Math.sin(this.time * 4) * 3;
    ctx.save();
    ctx.translate(hx, hy);
    if (b.heroShield) {
      ctx.beginPath();
      ctx.arc(0, 0, 38 + Math.sin(this.time * 8) * 2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.fillStyle = this.heroRecoil > 0.4 ? '#ef4444' : 'rgba(230, 184, 76, 0.22)';
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.font = '32px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(state.hero.avatar, 0, 2);
    ctx.restore();

    // COMPANION SPRITE
    if (state.companions?.activeId) {
      const compIcons = { comp_bello: '🐶', comp_lukas: '🧙‍♂️', comp_britta: '🛡️', comp_kranich: '🦅', comp_franz: '🦉' };
      const ci = compIcons[state.companions.activeId];
      if (ci) {
        ctx.save();
        ctx.translate(92, h - 54 + Math.sin(this.time * 5 + 1) * 4);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = '20px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ci, 0, 1);
        ctx.restore();
      }
    }

    // ENEMY SPRITE
    const en = b.enemy;
    const ex = 470 - Math.sin(this.enemyLunge * Math.PI) * 75 + Math.sin(this.enemyRecoil * Math.PI) * 20;
    const ey = h - 75 + Math.sin(this.time * 3.4 + 2) * 4;
    ctx.save();
    ctx.translate(ex, ey);
    if (b.enemyIntent === 'heavy' || b.enemyIntent === 'boss_curse') {
      ctx.beginPath();
      ctx.arc(0, 0, 38 + Math.sin(this.time * 10) * 4, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.7)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.fillStyle = this.enemyRecoil > 0.35 ? '#ffffff' : en.broken ? 'rgba(250, 204, 21, 0.25)' : 'rgba(159, 18, 57, 0.3)';
    ctx.strokeStyle = en.broken ? '#fde047' : '#fb7185';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(0, 0, 32, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.font = '38px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(en.icon, 0, 2);
    ctx.restore();

    // Slash Arcs & Sparks
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const sl = this.slashes[i];
      sl.life += dt;
      if (sl.life >= sl.maxLife) { this.slashes.splice(i, 1); continue; }
      const p = sl.life / sl.maxLife;
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = sl.color;
      ctx.lineWidth = sl.big ? 7 : 4.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(sl.x, sl.y, 26 + p * 34, -Math.PI * 0.75, Math.PI * 0.25);
      ctx.stroke();
      ctx.restore();
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.life += dt;
      if (sp.life >= sp.maxLife) { this.sparks.splice(i, 1); continue; }
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vy += 180 * dt;
      ctx.save();
      ctx.globalAlpha = 1 - sp.life / sp.maxLife;
      ctx.fillStyle = sp.color;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (let i = this.floats.length - 1; i >= 0; i--) {
      const fl = this.floats[i];
      fl.life += dt;
      if (fl.life >= fl.maxLife) { this.floats.splice(i, 1); continue; }
      const p = fl.life / fl.maxLife;
      ctx.save();
      ctx.globalAlpha = p < 0.7 ? 1 : (1 - p) / 0.3;
      ctx.font = '900 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 3.5;
      ctx.strokeText(fl.text, fl.x, fl.y - p * 34);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, fl.x, fl.y - p * 34);
      ctx.restore();
    }

    ctx.restore();
  }
}

/**
 * ACTIVE TIMING STRIKE / PARRY / FORGE BAR!
 * Runs a crisp sweeping cursor; returns 'perfect' | 'good' | 'weak' on Click or Spacebar!
 */
export function runTimingMeter({ containerEl, label, speed = 1.65, onComplete }) {
  let pos = 0; // 0..1
  let dir = 1;
  let lastTs = 0;
  let done = false;
  let rafId = null;

  containerEl.innerHTML = `
    <div class="timing-box">
      <div class="timing-label">${label}</div>
      <div class="timing-track">
        <div class="timing-zone good"></div>
        <div class="timing-zone perfect"></div>
        <div class="timing-cursor" id="timingCursor"></div>
      </div>
      <button type="button" class="cta-gold" id="btnTimingHit" style="margin-top:8px;width:100%;">⚡ ZUSCHLAGEN! (Leertaste / Klick)</button>
    </div>
  `;

  const cursorEl = containerEl.querySelector('#timingCursor');
  const hitBtn = containerEl.querySelector('#btnTimingHit');

  const finish = () => {
    if (done) return;
    done = true;
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener('keydown', onKey);
    const dist = Math.abs(pos - 0.5);
    const quality = dist <= 0.068 ? 'perfect' : dist <= 0.23 ? 'good' : 'weak';
    onComplete(quality);
  };

  const onKey = (e) => {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      finish();
    }
  };
  window.addEventListener('keydown', onKey);
  hitBtn.addEventListener('click', finish);

  const step = (ts) => {
    if (done) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    pos += dir * speed * dt;
    if (pos >= 1) { pos = 1; dir = -1; }
    else if (pos <= 0) { pos = 0; dir = 1; }
    if (cursorEl) cursorEl.style.left = `${(pos * 100).toFixed(1)}%`;
    rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);

  return () => {
    done = true;
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener('keydown', onKey);
  };
}

/**
 * INTERACTIVE PEENE FISHING MINI-GAME!
 * Hold mouse/button/Space to keep your green reel bar aligned over the swimming Peene fish!
 */
export function runFishingMiniGame({ canvas, statusEl, holdBtn, lang = 'de', onFinish }) {
  const ctx = canvas.getContext('2d');
  let phase = 'wait'; // 'wait' -> 'reel' -> 'done'
  let waitTimer = 1.0 + Math.random() * 1.1;
  let fishPos = 0.5;
  let fishTarget = 0.7;
  let fishTimer = 0.8;
  let barPos = 0.5;
  let barVel = 0;
  let holding = false;
  let progress = 0.26;
  let overlapSec = 0;
  let reelSec = 0;
  let time = 0;
  let lastTs = 0;
  let rafId = null;

  const setHold = (v) => { holding = v; };
  const onDown = () => {
    if (phase === 'wait') {
      waitTimer = 0; // impatient tap triggers bite faster once ready
    }
    setHold(true);
  };
  const onUp = () => setHold(false);
  const onKeyDown = (e) => { if (e.code === 'Space') { e.preventDefault(); onDown(); } };
  const onKeyUp = (e) => { if (e.code === 'Space') onUp(); };

  holdBtn.addEventListener('pointerdown', onDown);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId);
    holdBtn.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
  };

  statusEl.textContent = lang === 'de' ? '🌊 Warte auf einen Anbiss in der Peene…' : '🌊 Waiting for a bite on the Peene…';

  const loop = (ts) => {
    if (phase === 'done') return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    time += dt;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Peene water gradient
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#0c4a6e');
    g.addColorStop(1, '#082f49');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Shimmer ripples
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.25)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const rx = ((i * 110 + time * 35) % (w + 60)) - 30;
      ctx.beginPath();
      ctx.moveTo(rx, 26 + i * 24);
      ctx.lineTo(rx + 46, 26 + i * 24);
      ctx.stroke();
    }

    if (phase === 'wait') {
      waitTimer -= dt;
      // Bobber floating on Peene
      const bx = w / 2;
      const by = h / 2 + Math.sin(time * 4) * 5;
      ctx.beginPath();
      ctx.arc(bx, by, 14 + Math.sin(time * 5) * 4, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(bx, by, 9, 0, Math.PI * 2);
      ctx.fill();
      if (waitTimer <= 0) {
        phase = 'reel';
        statusEl.textContent =
          lang === 'de'
            ? '🐟 ANBISS! Halte den Button / Leertaste gedrückt, um den grünen Bereich auf dem Fisch zu halten!'
            : '🐟 BITE! Hold button / Spacebar to keep the green zone over the fish!';
      }
    } else if (phase === 'reel') {
      // Fish swims organically with occasional quick Peene-pike darts
      fishTimer -= dt;
      if (fishTimer <= 0) {
        fishTarget = 0.12 + Math.random() * 0.76;
        fishTimer = 0.55 + Math.random() * 0.65;
      }
      fishPos += (fishTarget - fishPos) * Math.min(1, dt * 3.1);

      // Player green reel bar physics
      barVel += (holding ? 2.65 : -2.35) * dt;
      barVel *= 0.90;
      barPos = Math.max(0.13, Math.min(0.87, barPos + barVel * dt));

      const overlapping = Math.abs(fishPos - barPos) <= 0.135;
      reelSec += dt;
      if (overlapping) overlapSec += dt;
      progress += (overlapping ? 0.29 : -0.21) * dt;

      // Draw Horizontal River Track
      const tx = 36;
      const tw = w - 72;
      const ty = 58;
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(tx, ty, tw, 30);
      ctx.strokeStyle = '#38bdf8';
      ctx.strokeRect(tx, ty, tw, 30);

      // Green player zone
      const zoneW = tw * 0.25;
      const zx = tx + barPos * tw - zoneW / 2;
      ctx.fillStyle = overlapping ? 'rgba(74, 222, 128, 0.72)' : 'rgba(251, 191, 36, 0.5)';
      ctx.fillRect(zx, ty + 2, zoneW, 26);

      // Swimming Fish icon
      const fx = tx + fishPos * tw;
      ctx.font = '24px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🐟', fx, ty + 16);

      // Catch Progress Meter
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(tx, 106, tw, 16);
      ctx.fillStyle = progress > 0.7 ? '#4ade80' : '#38bdf8';
      ctx.fillRect(tx, 106, tw * Math.max(0, Math.min(1, progress)), 16);

      if (progress >= 1) {
        phase = 'done';
        cleanup();
        const accuracy = reelSec > 0 ? overlapSec / reelSec : 0;
        onFinish(accuracy >= 0.80 ? 'perfect' : 'good');
        return;
      }
      if (progress <= 0) {
        phase = 'done';
        cleanup();
        onFinish('miss');
        return;
      }
    }

    rafId = requestAnimationFrame(loop);
  };
  rafId = requestAnimationFrame(loop);
  return cleanup;
}

/**
 * INTERACTIVE 3-RING HANSEATIC LOCKPICKING MINI-GAME!
 * Align 3 concentric spinning brass rings to the top golden notch!
 */
export function runLockpickMiniGame({ canvas, statusEl, pickBtn, lang = 'de', onFinish }) {
  const ctx = canvas.getContext('2d');
  const rings = [
    { r: 62, angle: Math.random() * Math.PI * 2, speed: 2.1, locked: false },
    { r: 44, angle: Math.random() * Math.PI * 2, speed: -2.6, locked: false },
    { r: 27, angle: Math.random() * Math.PI * 2, speed: 3.1, locked: false },
  ];
  let activeIdx = 0;
  let attemptsLeft = 5;
  let done = false;
  let lastTs = 0;
  let rafId = null;

  const updateText = () => {
    statusEl.textContent =
      lang === 'de'
        ? `🗝️ Ring ${activeIdx + 1}/3 einrasten, wenn die goldene Kerbe OBEN ist! (Versuche: ${attemptsLeft})`
        : `🗝️ Lock ring ${activeIdx + 1}/3 when its golden notch passes TOP! (Tries left: ${attemptsLeft})`;
  };
  updateText();

  const tryLock = () => {
    if (done) return;
    const ring = rings[activeIdx];
    const norm = ((ring.angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    // Top is 1.5*PI (270 deg)
    const diff = Math.min(Math.abs(norm - Math.PI * 1.5), Math.PI * 2 - Math.abs(norm - Math.PI * 1.5));
    if (diff <= 0.44) {
      ring.locked = true;
      ring.angle = Math.PI * 1.5;
      activeIdx += 1;
      if (activeIdx >= rings.length) {
        done = true;
        cleanup();
        onFinish({ passed: true });
        return;
      }
      updateText();
    } else {
      attemptsLeft -= 1;
      if (attemptsLeft <= 0) {
        done = true;
        cleanup();
        onFinish({ passed: false });
        return;
      }
      updateText();
    }
  };

  const onKey = (e) => {
    if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); tryLock(); }
  };
  pickBtn.addEventListener('click', tryLock);
  window.addEventListener('keydown', onKey);

  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId);
    pickBtn.removeEventListener('click', tryLock);
    window.removeEventListener('keydown', onKey);
  };

  const loop = (ts) => {
    if (done) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2 + 6;
    ctx.clearRect(0, 0, w, h);

    // Top golden target pin
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 78);
    ctx.lineTo(cx - 8, cy - 90);
    ctx.lineTo(cx + 8, cy - 90);
    ctx.closePath();
    ctx.fill();

    rings.forEach((ring, idx) => {
      if (!ring.locked && idx === activeIdx) {
        ring.angle += ring.speed * dt;
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, ring.r, 0, Math.PI * 2);
      ctx.strokeStyle = ring.locked ? '#4ade80' : idx === activeIdx ? '#fbbf24' : 'rgba(202,185,154,0.35)';
      ctx.lineWidth = idx === activeIdx ? 8 : 5;
      ctx.stroke();

      // Golden alignment notch
      const nx = cx + Math.cos(ring.angle) * ring.r;
      const ny = cy + Math.sin(ring.angle) * ring.r;
      ctx.fillStyle = ring.locked ? '#86efac' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(nx, ny, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    rafId = requestAnimationFrame(loop);
  };
  rafId = requestAnimationFrame(loop);
  return cleanup;
}
