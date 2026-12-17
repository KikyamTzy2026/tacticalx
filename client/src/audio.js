// Fully synthesised sound effects (no audio files): every weapon has its own shot sound.
let ctx = null, master = null, noiseBuf = null, vol = 0.7;

const PRESET = {
  ak47: { f0: 5200, f1: 500, d: 0.17, g: 0.9, o: 150 },
  m4a1: { f0: 6800, f1: 900, d: 0.12, g: 0.7, o: 190 },
  awp: { f0: 3200, f1: 180, d: 0.7, g: 1.2, o: 85 },
  deagle: { f0: 3600, f1: 260, d: 0.38, g: 1.0, o: 115 },
  glock: { f0: 7200, f1: 1500, d: 0.09, g: 0.5, o: 270 },
  shotgun: { f0: 2600, f1: 150, d: 0.5, g: 1.1, o: 70 },
};

function ensure() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = vol; master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return true;
}

function out(gain, pan) {
  const g = ctx.createGain(); g.gain.value = gain;
  if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(master); }
  else g.connect(master);
  return g;
}

function noise(t, dur, type, f0, f1, gain, dest) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
function tone(t, dur, f0, f1, gain, dest, type = 'triangle') {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
}

export const sfx = {
  unlock() { if (ensure() && ctx.state === 'suspended') ctx.resume(); },
  setVolume(v) { vol = v; if (master) master.gain.value = v; },
  shot(id, gain = 1, pan = 0) {
    if (!ensure()) return;
    const p = PRESET[id] || PRESET.ak47, t = ctx.currentTime, o = out(gain * p.g, pan);
    noise(t, p.d, 'lowpass', p.f0, p.f1, 1, o);
    noise(t, 0.03, 'highpass', 3000, 6000, 0.7, o);
    tone(t, p.d * 0.8, p.o, 35, 0.9, o);
    if (id === 'awp' || id === 'deagle') noise(t + 0.05, p.d * 1.8, 'lowpass', 900, 120, 0.35, o); // tail / echo
  },
  click(gain = 0.5) { if (!ensure()) return; const t = ctx.currentTime, o = out(gain, 0); noise(t, 0.03, 'highpass', 2000, 4000, 1, o); tone(t, 0.03, 1400, 900, 0.3, o, 'square'); },
  reload(dur = 2.2) {
    if (!ensure()) return;
    const t = ctx.currentTime, o = out(0.8, 0);
    for (const [f, k, g] of [[0.12, 0, 0.6], [0.45, 1, 0.9], [0.85, 2, 0.7]]) {
      const at = t + dur * f * 0.9;
      noise(at, 0.05, 'bandpass', 1800 + k * 600, 900, g, o); tone(at, 0.06, 220 - k * 30, 90, 0.5, o, 'square');
    }
  },
  hit(head) {
    if (!ensure()) return;
    const t = ctx.currentTime, o = out(0.7, 0);
    tone(t, 0.08, head ? 1900 : 1300, head ? 1700 : 1100, 0.4, o, 'sine');
    if (head) tone(t + 0.05, 0.12, 2400, 2000, 0.3, o, 'sine');
  },
  hurt() { if (!ensure()) return; const t = ctx.currentTime, o = out(0.9, 0); tone(t, 0.15, 120, 60, 0.9, o, 'sawtooth'); noise(t, 0.12, 'lowpass', 900, 200, 0.5, o); },
  death() { if (!ensure()) return; const t = ctx.currentTime, o = out(0.9, 0); tone(t, 0.7, 220, 40, 0.8, o, 'sawtooth'); noise(t, 0.4, 'lowpass', 600, 80, 0.6, o); },
  step(gain = 0.25, pan = 0) { if (!ensure()) return; const t = ctx.currentTime, o = out(gain, pan); noise(t, 0.07, 'lowpass', 500 + Math.random() * 200, 150, 0.8, o); },
  spawn() { if (!ensure()) return; const t = ctx.currentTime, o = out(0.5, 0); tone(t, 0.25, 500, 900, 0.3, o, 'sine'); },
  kill() { if (!ensure()) return; const t = ctx.currentTime, o = out(0.6, 0); tone(t, 0.1, 880, 880, 0.3, o, 'sine'); tone(t + 0.09, 0.18, 1320, 1320, 0.3, o, 'sine'); },
  ui() { if (!ensure()) return; const t = ctx.currentTime, o = out(0.3, 0); tone(t, 0.05, 900, 700, 0.3, o, 'sine'); },
};
