// Voice and tones on one audio clock, so they are exact and never cut each other off.
// (iPhone's own speech interrupts other sound, so the phrases are recorded in voice/voice.mp3.)
import { clipsOf, PAUSE } from './plan.js';
export class Player {
  ctx = null; wanted = false; clips = {}; buf = null; live = new Set(); onstate = () => {}; volume = 1;
  get on() { return this.ctx?.state === 'running' && !!this.buf; }
  async load() { try { this.clips = await (await fetch('voice/voice.json')).json(); } catch {} return this.lengths; }
  get lengths() { return Object.fromEntries(Object.entries(this.clips).map(([k, v]) => [k, v[1]])); }

  // Call from a tap. "playback" is heard even when the silent switch is on.
  async wake() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
    this.wanted = true;
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.out = this.ctx.createGain(); this.out.gain.value = this.volume; this.out.connect(this.ctx.destination);
      this.ctx.onstatechange = () => { this.recover(); this.onstate(); };
    }
    const ctx = this.ctx, from = ctx.currentTime;
    Promise.resolve(ctx.resume()).catch(() => {});
    if (!this.buf) try {
      const data = await (await fetch('voice/voice.mp3')).arrayBuffer();
      this.buf = await new Promise((ok, no) => ctx.decodeAudioData(data, ok, no));
    } catch {}
    for (let i = 0; i < 40; i++) {
      if (this.on && ctx.currentTime > from) return true;
      await new Promise((r) => setTimeout(r, 50));
    }
    return false;
  }
  // Calls and Siri interrupt the sound and iPhone does not always bring it back. Keep asking.
  recover() {
    clearTimeout(this.retry);
    if (!this.wanted || !this.ctx || this.ctx.state === 'running') return;
    this.retry = setTimeout(() => { if (document.visibilityState === 'visible') Promise.resolve(this.ctx?.resume()).catch(() => {}); this.recover(); }, 400);
  }
  setVolume(v) { this.volume = v; if (this.out) this.out.gain.value = v; }
  stop() { this.silence(); this.wanted = false; this.ctx?.suspend().catch(() => {}); }
  silence() { for (const n of this.live) { n.onended = null; try { n.stop(); } catch {} } this.live.clear(); }
  keep(n) { this.live.add(n); n.onended = () => this.live.delete(n); }

  say(id, wait = 0) {
    const c = this.clips[id]; if (!this.on || !c) return;
    const n = this.ctx.createBufferSource(); n.buffer = this.buf; n.connect(this.out);
    n.start(this.ctx.currentTime + Math.max(0, wait), c[0] - 0.03, c[1] + 0.1); this.keep(n);
  }
  tone(freq, len, gain, wait = 0) {
    if (this.ctx?.state !== 'running') return;
    const at = this.ctx.currentTime + Math.max(0, wait), o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(gain, at + 0.006);
    g.gain.setValueAtTime(gain, at + len * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g).connect(this.out); o.start(at); o.stop(at + len + 0.02); this.keep(o);
  }
  play(cue, wait = 0) {
    if (cue.id === 'tick') return this.tone(880, 0.1, 0.5, wait);
    if (cue.id === 'mark') return this.tone(1320, 0.45, 0.45, wait);
    if (cue.id === 'own') { this.tone(660, 0.18, 0.5, wait); return this.tone(990, 0.3, 0.5, wait + 0.2); }
    if (cue.id === 'photo' && cue.mute) return this.tone(1760, 0.06, 0.4, wait);
    for (const id of clipsOf(cue)) { this.say(id, wait); wait += (this.clips[id]?.[1] ?? 0) + PAUSE; }
  }
}

// The screen stays on, and the phone unlocked, the whole time the app is open in front
// (iOS 18.4 or newer for the Home Screen version). iPhone may refuse until the first tap, and drops
// the hold when the app goes to the background, so ask at start, on every tap, on return and every few seconds.
let lock = null, asking = false;
export const awake = () => !!lock && !lock.released;
export async function keepAwake() {
  if (awake() || asking || document.visibilityState !== 'visible') return;
  asking = true;
  try { lock = await navigator.wakeLock.request('screen'); } catch { lock = null; }
  asking = false;
}
keepAwake();
for (const ev of ['click', 'touchend', 'visibilitychange', 'pageshow']) document.addEventListener(ev, keepAwake, { passive: true });
setInterval(keepAwake, 5000);
