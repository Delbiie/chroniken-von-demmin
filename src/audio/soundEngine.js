/**
 * Procedural Web Audio API RPG Soundscape
 * Synthesizes footsteps, sword clashes, critical strikes, healing chimes,
 * level-up fanfares, coin clinks, quest completion bells, and boss stings.
 */

class RpgSoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.volume = 0.34;
  }

  _ensure() {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  play(name) {
    const ctx = this._ensure();
    if (!ctx) return;
    const t = ctx.currentTime;

    switch (name) {
      case 'step':
        this._tone(ctx, t, 'triangle', 190, 95, 0.07, 0.45);
        break;
      case 'hit':
        this._tone(ctx, t, 'sawtooth', 180, 65, 0.11, 0.4);
        break;
      case 'crit':
        this._tone(ctx, t, 'sawtooth', 320, 90, 0.14, 0.48);
        this._tone(ctx, t + 0.05, 'triangle', 680, 260, 0.16, 0.32);
        break;
      case 'heal':
        [523.25, 659.25, 783.99].forEach((f, i) =>
          this._tone(ctx, t + i * 0.07, 'sine', f, f * 1.04, 0.22, 0.28)
        );
        break;
      case 'coin':
        this._tone(ctx, t, 'sine', 1318, 1318, 0.12, 0.26);
        this._tone(ctx, t + 0.06, 'sine', 1760, 1760, 0.18, 0.28);
        break;
      case 'equip':
        this._tone(ctx, t, 'triangle', 420, 620, 0.09, 0.32);
        break;
      case 'battle':
        this._tone(ctx, t, 'sawtooth', 220, 165, 0.2, 0.32);
        this._tone(ctx, t + 0.16, 'sawtooth', 165, 130, 0.28, 0.34);
        break;
      case 'boss':
        [146.8, 138.6, 110].forEach((f, i) =>
          this._tone(ctx, t + i * 0.16, 'sawtooth', f, f * 0.96, 0.35, 0.36)
        );
        break;
      case 'quest':
        [440, 554.37, 659.25].forEach((f, i) =>
          this._tone(ctx, t + i * 0.09, 'triangle', f, f, 0.26, 0.32)
        );
        break;
      case 'levelup':
      case 'victory':
        [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
          this._tone(ctx, t + i * 0.1, 'triangle', f, f, i === 4 ? 0.52 : 0.18, 0.32)
        );
        break;
      case 'defeat':
        [261.6, 220, 174.6].forEach((f, i) =>
          this._tone(ctx, t + i * 0.18, 'sawtooth', f, f * 0.92, 0.28, 0.28)
        );
        break;
      default:
        this._tone(ctx, t, 'sine', 440, 360, 0.08, 0.25);
    }
  }

  _tone(ctx, t, type, f1, f2, dur, amp) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f1, t);
    if (f2 !== f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    g.gain.setValueAtTime(this.volume * amp, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }
}

export const soundEngine = new RpgSoundEngine();
