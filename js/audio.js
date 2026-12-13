// Synthetische Sounds mit WebAudio – keine Dateien nötig
let ctx = null, master = null, muted = localStorage.getItem('ct_muted') === '1';
let musicOn = localStorage.getItem('ct_music') !== '0', musicTimer = null;

function ac() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur = 0.15, type = 'sine', vol = 0.3, delay = 0, slide = 0) {
  const c = ac(); const t = c.currentTime + delay;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur = 0.08, vol = 0.2, delay = 0, freq = 2000) {
  const c = ac(); const t = c.currentTime + delay;
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
  const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const s = c.createBufferSource(); s.buffer = buf;
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq;
  const g = c.createGain(); g.gain.value = vol;
  s.connect(f); f.connect(g); g.connect(master); s.start(t);
}

export const sfx = {
  click() { tone(880, 0.05, 'square', 0.08); },
  dice() { for (let i = 0; i < 9; i++) noise(0.04, 0.35, i * 0.07 + Math.random() * 0.03, 1500 + Math.random() * 2500); },
  step(n = 0) { tone(320 + n * 40, 0.08, 'triangle', 0.18); },
  coin() { tone(1318, 0.08, 'square', 0.12); tone(1760, 0.25, 'square', 0.12, 0.07); },
  cash(n = 5) { for (let i = 0; i < n; i++) { tone(1318 + i * 60, 0.06, 'square', 0.08, i * 0.06); tone(2093, 0.1, 'square', 0.06, i * 0.06 + 0.03); } },
  pay() { tone(600, 0.12, 'sawtooth', 0.12, 0, -300); tone(400, 0.2, 'sawtooth', 0.12, 0.1, -200); },
  buy() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.18, 'square', 0.12, i * 0.08)); },
  build() { [392, 523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.12, 'triangle', 0.2, i * 0.05)); noise(0.3, 0.1, 0, 400); },
  card() { noise(0.25, 0.25, 0, 3000); tone(700, 0.2, 'sine', 0.15, 0.1, 500); },
  jail() { tone(150, 0.4, 'sawtooth', 0.2); tone(110, 0.6, 'sawtooth', 0.2, 0.3); noise(0.2, 0.2, 0.1, 300); },
  doubles() { [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.15, 'square', 0.12, i * 0.06)); },
  fail() { tone(300, 0.3, 'square', 0.12, 0, -150); },
  turn() { tone(660, 0.1, 'sine', 0.2); tone(990, 0.2, 'sine', 0.2, 0.1); },
  jackpot() {
    const notes = [523, 659, 784, 1046, 784, 1046, 1318, 1568, 2093];
    notes.forEach((f, i) => { tone(f, 0.2, 'square', 0.12, i * 0.09); tone(f / 2, 0.2, 'triangle', 0.15, i * 0.09); });
    this.cash(12);
  },
  win() {
    const m = [523, 523, 523, 659, 784, 659, 784, 1046];
    m.forEach((f, i) => { tone(f, 0.35, 'square', 0.13, i * 0.16); tone(f * 1.5, 0.35, 'triangle', 0.08, i * 0.16); });
  },
  boom() { noise(0.6, 0.4, 0, 150); tone(80, 0.5, 'sine', 0.3, 0, -40); },
  pop() { tone(500 + Math.random() * 600, 0.08, 'sine', 0.15, 0, 400); },
  emote() { tone(1200, 0.08, 'sine', 0.15); tone(1600, 0.1, 'sine', 0.12, 0.06); },
};

// Kleiner Chill-Beat
const chords = [[220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7], [164.8, 207.7, 246.9]];
function playBar(i) {
  if (!musicOn || muted || !ctx) return;
  const ch = chords[i % 4];
  ch.forEach(f => tone(f, 1.6, 'triangle', 0.035));
  tone(ch[0] / 2, 0.4, 'sine', 0.12); tone(ch[0] / 2, 0.4, 'sine', 0.1, 0.9);
  for (let k = 0; k < 4; k++) noise(0.03, 0.04, k * 0.45, 8000);
  [0, 0.45, 0.9, 1.35].forEach((d, k) => tone(ch[(k + i) % 3] * 2, 0.2, 'sine', 0.04, d));
}
export function startMusic() {
  if (musicTimer) return;
  let i = 0; ac();
  musicTimer = setInterval(() => playBar(i++), 1800);
}
export function toggleMusic() { musicOn = !musicOn; localStorage.setItem('ct_music', musicOn ? '1' : '0'); return musicOn; }
export function toggleMute() {
  muted = !muted; localStorage.setItem('ct_muted', muted ? '1' : '0');
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}
export const isMuted = () => muted;
export const isMusicOn = () => musicOn;
export function unlockAudio() { ac(); }
