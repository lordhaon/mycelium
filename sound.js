// Mycelium's sound: every sound effect and the music are synthesized live from fungal "speech".
//
// Fungi make no sound. What they do have is slow electrical spiking, which Adamatzky (2022, "Language of fungi
// derived from their electrical spiking activity", R. Soc. Open Sci. 9:211926) grouped into "words": spikes
// that come closer together than the species' mean interval. Each species here speaks in spike trains with that
// paper's statistics (mean interval between spikes, mean amplitude, mean word length), sped up from hours to
// fractions of a second. A spike becomes a syllable: its amplitude picks the pitch, its interval the timing.
//
// Real recordings can replace the model: put voices/<species>.json beside the page (made by
// tools/fungal_spikes.py from a recording) and that species replays its real spikes instead.

export const SPECIES = {
  commune: { name: "Schizophyllum commune", common: "split gill", a: 41, amp: 0.03, l: 4.4 },
  enoki: { name: "Flammulina velutipes", common: "enoki", a: 102, amp: 0.3, l: 3.6 },
  cordyceps: { name: "Cordyceps militaris", common: "caterpillar fungus", a: 116, amp: 0.2, l: 4.7 },
  ghost: { name: "Omphalotus nidiformis", common: "ghost fungus", a: 92, amp: 0.007, l: 3.3 },
};

// which fungus speaks for each tier, and in what voice and register
const TIERS = [
  { sp: "commune", voice: "chirp", oct: 2 }, // spore
  { sp: "commune", voice: "click", oct: 1 }, // hypha
  { sp: "enoki", voice: "bloop", oct: 1 }, // mushroom
  { sp: "enoki", voice: "bell", oct: 2 }, // fairy ring
  { sp: "cordyceps", voice: "knock", oct: 0 }, // root web
  { sp: "cordyceps", voice: "flute", oct: 1 }, // old grove
  { sp: "ghost", voice: "drone", oct: -1 }, // deep mat
  { sp: "ghost", voice: "shimmer", oct: 1 }, // world bloom
];
const HERO = { sp: "enoki", voice: "bloop", oct: 1 };

/* ---------- spike streams: modelled, or replayed from a recording ---------- */
const expo = () => -Math.log(1 - Math.random());
class Stream {
  constructor(sp) { this.sp = SPECIES[sp]; this.key = sp; this.real = null; this.pos = 0; }
  // a word: [{ gap (in units of the species' mean interval, before this spike), amp (0..1) }]
  word() {
    if (this.real && this.real.length) {
      const w = this.real[this.pos++ % this.real.length];
      return w;
    }
    const n = Math.max(1, Math.round(1 + expo() * (this.sp.l - 1)));
    return Array.from({ length: n }, (_, i) => ({ gap: i ? 0.25 + Math.random() * 0.7 : 2 + expo(), amp: Math.min(1, Math.exp((Math.random() * 2 - 1) * 0.8) / 2.3) }));
  }
  // load real spikes: [[t seconds, amplitude, channel], ...]; split into words at the species' mean interval
  load(spikes) {
    const byCh = {};
    for (const [t, amp, ch] of spikes) (byCh[ch ?? 0] ??= []).push([t, Math.abs(amp)]);
    const all = Object.values(byCh).flatMap((list) => list.map((x) => x[1])).sort((a, b) => a - b);
    const hi = all[Math.floor(all.length * 0.95)] || 1;
    const words = [];
    for (const list of Object.values(byCh)) {
      list.sort((a, b) => a[0] - b[0]);
      const gaps = list.slice(1).map((x, i) => x[0] - list[i][0]), mean = gaps.reduce((s, g) => s + g, 0) / Math.max(1, gaps.length) || 1;
      let cur = [];
      list.forEach(([t, amp], i) => {
        const gap = i ? (t - list[i - 1][0]) / mean : 2;
        if (gap > 1 && cur.length) { words.push(cur); cur = []; }
        cur.push({ gap: Math.min(gap, 6), amp: Math.min(1, amp / hi) });
      });
      if (cur.length) words.push(cur);
    }
    // start somewhere different each visit
    this.real = words; this.pos = Math.floor(Math.random() * words.length);
  }
}
const streams = {};
for (const k of Object.keys(SPECIES)) streams[k] = new Stream(k);
export const realVoices = [];
// voices/index.json lists which species have a real recording: { "species": ["enoki", ...] }
export async function loadVoices(base = "voices/") {
  let list = [];
  try { const r = await fetch(base + "index.json"); if (r.ok) list = (await r.json()).species || []; } catch {}
  await Promise.all(list.filter((k) => SPECIES[k]).map(async (k) => {
    try {
      const r = await fetch(`${base}${k}.json`);
      if (!r.ok) return;
      const d = await r.json();
      if (Array.isArray(d.spikes) && d.spikes.length > 10) { streams[k].load(d.spikes); realVoices.push({ key: k, ...SPECIES[k], source: d.source, license: d.license, count: d.spikes.length }); }
    } catch {}
  }));
}

/* ---------- the synth ---------- */
let ac = null, out, sfxBus, musBus, wet;
const pref = (() => { try { return JSON.parse(localStorage.getItem("mycelium-audio")) || {}; } catch { return {}; } })();
export const audio = { sfx: pref.sfx !== false, music: pref.music !== false };
function savePref() { try { localStorage.setItem("mycelium-audio", JSON.stringify(audio)); } catch {} }

function impulse(sec, decay) {
  const n = Math.floor(ac.sampleRate * sec), b = ac.createBuffer(2, n, ac.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** decay; }
  return b;
}
let noiseBuf;
/** Start audio. Call from a click or key press: browsers only allow sound after one. */
export function unlock() {
  try {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const comp = ac.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
      out = ac.createGain(); out.gain.value = 0.8; out.connect(comp).connect(ac.destination);
      const rev = ac.createConvolver(); rev.buffer = impulse(2.6, 3);
      wet = ac.createGain(); wet.gain.value = 0.32; wet.connect(rev).connect(out);
      sfxBus = ac.createGain(); sfxBus.gain.value = audio.sfx ? 0.55 : 0; sfxBus.connect(out); sfxBus.connect(wet);
      const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2600;
      musBus = ac.createGain(); musBus.gain.value = audio.music ? 0.3 : 0; musBus.connect(lp).connect(out); lp.connect(wet);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      startMusic();
    }
    if (ac.state === "suspended") ac.resume().catch(() => {});
  } catch { ac = null; }
}
export function setSfx(on) { audio.sfx = on; savePref(); if (ac) sfxBus.gain.setTargetAtTime(on ? 0.55 : 0, ac.currentTime, 0.05); }
export function setMusic(on) { audio.music = on; savePref(); if (ac) musBus.gain.setTargetAtTime(on ? 0.3 : 0, ac.currentTime, 0.3); }
const live = () => ac && ac.state === "running";

function env(g, t, a, peak, dur) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}
function osc(type, f, t, dur, peak, dest, { a = 0.005, slide = 0, slideT = dur, det = 0 } = {}) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = det;
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t + slideT);
  env(g, t, a, peak, dur);
  o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.05);
  return o;
}
function noise(t, dur, peak, dest, freq, q = 1, type = "bandpass") {
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf; f.type = type; f.frequency.value = freq; f.Q.value = q;
  env(g, t, 0.002, peak, dur);
  s.connect(f).connect(g).connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}
// one syllable in a voice. f in Hz, v loudness 0..1
const VOICES = {
  chirp(t, f, v, d) { osc("sine", f, t, 0.09, 0.35 * v, d, { slide: 1.7, slideT: 0.06 }); osc("sine", f * 2, t, 0.05, 0.08 * v, d, { slide: 1.7, slideT: 0.04 }); },
  click(t, f, v, d) { osc("triangle", f, t, 0.07, 0.3 * v, d, { slide: 0.8 }); noise(t, 0.015, 0.25 * v, d, 3200, 2); },
  bloop(t, f, v, d) {
    const o = osc("sine", f * 0.7, t, 0.16, 0.42 * v, d, { slide: 1.45, slideT: 0.04 });
    o.frequency.exponentialRampToValueAtTime(f * 0.92, t + 0.15);
    const g = ac.createGain(), bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 900; bp.Q.value = 3;
    g.connect(bp).connect(d); osc("square", f * 0.7, t, 0.12, 0.06 * v, g, { slide: 1.4, slideT: 0.04 });
  },
  bell(t, f, v, d) {
    const c = ac.createOscillator(), m = ac.createOscillator(), mg = ac.createGain(), g = ac.createGain();
    c.frequency.value = f; m.frequency.value = f * 3.5; mg.gain.setValueAtTime(f * 2, t); mg.gain.exponentialRampToValueAtTime(1, t + 0.8);
    m.connect(mg).connect(c.frequency); env(g, t, 0.003, 0.22 * v, 1.1); c.connect(g).connect(d);
    c.start(t); m.start(t); c.stop(t + 1.2); m.stop(t + 1.2);
  },
  knock(t, f, v, d) { osc("sine", f * 0.5, t, 0.14, 0.5 * v, d, { slide: 0.5, slideT: 0.1 }); noise(t, 0.05, 0.2 * v, d, 650, 4); },
  flute(t, f, v, d) {
    const o = osc("triangle", f, t, 0.5, 0.22 * v, d, { a: 0.06 }), l = ac.createOscillator(), lg = ac.createGain();
    l.frequency.value = 5.2; lg.gain.value = f * 0.012; l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + 0.55);
    noise(t, 0.12, 0.04 * v, d, f * 2, 1);
  },
  drone(t, f, v, d) {
    const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(180, t); lp.frequency.linearRampToValueAtTime(520, t + 0.7); lp.frequency.linearRampToValueAtTime(200, t + 1.6); lp.Q.value = 6;
    lp.connect(d); osc("sawtooth", f * 0.5, t, 1.7, 0.22 * v, lp, { a: 0.35 }); osc("sawtooth", f * 0.5, t, 1.7, 0.15 * v, lp, { a: 0.35, det: 9 });
  },
  shimmer(t, f, v, d) { for (const [r, det] of [[1, -6], [1.5, 4], [2, 8], [3, -3]]) osc("sine", f * r, t, 1.3, 0.09 * v, d, { a: 0.12, det }); },
};
// A minor pentatonic, so any fungal sentence lands in key
const PENTA = [0, 3, 5, 7, 10];
const note = (deg, oct = 0, root = 0) => 220 * 2 ** ((root + PENTA[((deg % 5) + 5) % 5] + 12 * (oct + Math.floor(deg / 5))) / 12);

// say one fungal word: its spikes as syllables, sped up so a mean interval lasts `beat` seconds
function speak(tier, { beat = 0.11, v = 1, lift = 0, t0 = 0, words = 1, dest } = {}) {
  if (!live() || !audio.sfx) return 0;
  const T = typeof tier === "object" ? tier : TIERS[tier], s = streams[T.sp];
  let t = ac.currentTime + 0.01 + t0, prev = 0;
  for (let w = 0; w < words; w++) {
    const word = s.word();
    word.forEach((sy, i) => {
      if (i || w) t += Math.min(2, Math.max(0.35, sy.gap)) * beat * (i ? 1 : 1.6);
      // pitch: louder spikes sit higher; a word drifts like a phrase
      const deg = Math.round(sy.amp * 6) + lift + (i % 2 ? 1 : 0) - (prev > sy.amp ? 1 : 0);
      VOICES[T.voice](t, note(deg, T.oct), v * (0.6 + 0.4 * sy.amp), dest ?? sfxBus);
      prev = sy.amp;
    });
  }
  return t - ac.currentTime;
}

/* ---------- game events ---------- */
let lastAbsorb = 0, absorbN = 0;
export const sfx = {
  absorb(frenzy) {
    if (!live() || ac.currentTime - lastAbsorb < 0.045) return;
    lastAbsorb = ac.currentTime;
    // the hero says one syllable of its current word, climbing as you keep tapping
    const w = streams.enoki.word()[0], deg = (absorbN++ % 7) + Math.round(w.amp * 2) + (frenzy ? 5 : 0);
    if (audio.sfx) VOICES.bloop(ac.currentTime + 0.005, note(deg, 1), 0.8, sfxBus);
  },
  buy(tier, first) { speak(tier, { beat: first ? 0.12 : 0.07, v: first ? 1 : 0.7, words: first ? 2 : 1 }); if (first && live() && audio.sfx) VOICES.shimmer(ac.currentTime + 0.02, note(7, 1), 0.7, sfxBus); },
  milestone(tier) {
    if (!live() || !audio.sfx) return;
    const t = ac.currentTime + 0.01;
    [0, 2, 4, 7].forEach((d, i) => VOICES.bell(t + i * 0.09, note(d, 2), 0.8, sfxBus));
    speak(tier, { beat: 0.08, t0: 0.4, lift: 3 });
  },
  upgrade() { if (!live() || !audio.sfx) return; const t = ac.currentTime + 0.01; VOICES.bell(t, note(4, 2), 0.7, sfxBus); VOICES.bell(t + 0.08, note(7, 2), 0.6, sfxBus); },
  perk() { if (!live() || !audio.sfx) return; const t = ac.currentTime + 0.01; [0, 4, 7, 9].forEach((d, i) => VOICES.shimmer(t + i * 0.07, note(d, 1), 0.6, sfxBus)); },
  truffleSpawn() { if (!live() || !audio.sfx) return; const t = ac.currentTime + 0.01; [9, 11, 14].forEach((d, i) => VOICES.chirp(t + i * 0.11, note(d, 1), 0.35, sfxBus)); },
  truffle() {
    if (!live() || !audio.sfx) return;
    const t = ac.currentTime + 0.01;
    osc("square", note(7, 2), t, 0.08, 0.12, sfxBus); osc("square", note(9, 2), t + 0.07, 0.3, 0.12, sfxBus);
    speak({ sp: "commune", voice: "chirp", oct: 2 }, { beat: 0.05, t0: 0.15, lift: 4 });
  },
  achievement() {
    if (!live() || !audio.sfx) return;
    const t = ac.currentTime + 0.25;
    [0, 2, 4, 5].forEach((d, i) => VOICES.bell(t + i * 0.1, note(d + 3, 1), 0.7, sfxBus));
    VOICES.shimmer(t + 0.42, note(5, 1), 0.8, sfxBus);
  },
  fruit() {
    if (!live() || !audio.sfx) return;
    // the swell while the chibi strains, the puff, then every species answers at once
    const t = ac.currentTime + 0.01, o = ac.createOscillator(), lp = ac.createBiquadFilter(), g = ac.createGain();
    o.type = "sawtooth"; o.frequency.setValueAtTime(note(0, -1), t); o.frequency.exponentialRampToValueAtTime(note(5, 0), t + 0.8);
    lp.type = "lowpass"; lp.frequency.setValueAtTime(200, t); lp.frequency.exponentialRampToValueAtTime(2400, t + 0.8);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.75); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.connect(lp).connect(g).connect(sfxBus); o.start(t); o.stop(t + 1);
    noise(t + 0.8, 0.7, 0.4, sfxBus, 1400, 0.7);
    VOICES.bloop(t + 0.8, note(5, 1), 1, sfxBus);
    [0, 2, 3, 7].forEach((tier, i) => speak(tier, { beat: 0.09, t0: 1.1 + i * 0.25, v: 0.7, lift: 2 }));
  },
  // each tool speaks in the fungus it calls on: can for enoki, trowel for caterpillar fungus, lantern for ghost fungus, bellows for split gill
  tool(i) {
    if (!live() || !audio.sfx) return;
    const t = ac.currentTime + 0.01;
    if (i === 0) { noise(t, 0.6, 0.18, sfxBus, 2400, 0.6); speak(3, { beat: 0.07, t0: 0.1, lift: 2 }); }
    else if (i === 1) { noise(t, 0.12, 0.35, sfxBus, 500, 2); VOICES.knock(t + 0.12, note(0, 0), 1, sfxBus); speak(4, { beat: 0.06, t0: 0.25 }); }
    else if (i === 2) { VOICES.shimmer(t, note(4, 1), 0.8, sfxBus); speak(7, { beat: 0.09, t0: 0.2, lift: 3 }); }
    else { noise(t, 0.35, 0.25, sfxBus, 900, 0.8); speak(0, { beat: 0.04, t0: 0.15, words: 2, lift: 2 }); }
  },
  // a pet's happy chatter, in the voice of the fungus it lives beside
  pet(i) {
    if (!live() || !audio.sfx) return;
    const v = [["commune", "chirp", 2], ["cordyceps", "knock", 1], ["ghost", "shimmer", 2], ["cordyceps", "knock", 0], ["enoki", "bloop", 1], ["ghost", "flute", 1], ["enoki", "chirp", 1]][i] || ["enoki", "chirp", 2];
    speak({ sp: v[0], voice: v[1], oct: v[2] }, { beat: 0.06, lift: 3, v: 0.8 });
  },
  // fighting: thwacks, bites, little death squeaks, and a fanfare or a sigh at the end
  hit(big) { if (!live() || !audio.sfx) return; const t = ac.currentTime + 0.005; noise(t, 0.05, big ? 0.35 : 0.25, sfxBus, big ? 700 : 1600, 2); osc("triangle", big ? 160 : 320, t, 0.08, 0.25, sfxBus, { slide: 0.5 }); },
  bite() { if (!live() || !audio.sfx) return; const t = ac.currentTime + 0.005; VOICES.knock(t, note(0, -1), 1, sfxBus); noise(t, 0.12, 0.2, sfxBus, 400, 3); },
  foeDie(big) { if (!live() || !audio.sfx) return; const t = ac.currentTime + 0.01; osc("square", big ? 400 : 900, t, big ? 0.6 : 0.18, 0.1, sfxBus, { slide: 0.25 }); noise(t, 0.15, 0.2, sfxBus, 2000, 1); },
  fightStart(boss) {
    if (!live() || !audio.sfx) return;
    const t = ac.currentTime + 0.01;
    if (boss) { VOICES.drone(t, note(0, -1), 1, sfxBus); [0, 3, 6].forEach((d, i) => VOICES.knock(t + 0.3 + i * 0.25, note(d, 0), 1, sfxBus)); }
    else [0, 2].forEach((d, i) => VOICES.knock(t + i * 0.12, note(d, 0), 0.8, sfxBus));
  },
  fightWon(boss) { if (!live() || !audio.sfx) return; const t = ac.currentTime + 0.05; (boss ? [0, 2, 4, 7, 9] : [4, 7]).forEach((d, i) => VOICES.bell(t + i * 0.1, note(d, 1), 0.7, sfxBus)); },
  fightLost() { if (!live() || !audio.sfx) return; const t = ac.currentTime + 0.01; [4, 2, 0].forEach((d, i) => VOICES.flute(t + i * 0.2, note(d, 0), 0.6, sfxBus)); },
  click() { if (live() && audio.sfx) osc("triangle", 1300, ac.currentTime + 0.002, 0.03, 0.08, sfxBus, { slide: 0.7 }); },
  dialog() { if (!live() || !audio.sfx) return; const t = ac.currentTime + 0.01; VOICES.bloop(t, note(2, 1), 0.6, sfxBus); VOICES.bloop(t + 0.12, note(4, 1), 0.6, sfxBus); },
};

/* ---------- music: the colony talking, quantized to a slow groove ---------- */
let owned = [0, 0, 0, 0, 0, 0, 0, 0], boost = false;
export function setColony(o, feast) { owned = o.slice(); boost = feast; }
const BPM = 68, EIGHTH = 60 / BPM / 2, BAR = EIGHTH * 8;
const CHORDS = [0, 8, 3, 10]; // Am, F, C, G as roots in semitones over A
let mStart = 0, chans = [], timer = 0;
function startMusic() {
  mStart = ac.currentTime + 0.2;
  chans = [HERO, ...TIERS].map((T, i) => ({ T, i: i - 1, next: mStart + i * EIGHTH, word: [], k: 0 }));
  clearInterval(timer);
  timer = setInterval(schedule, 100);
}
function schedule() {
  if (!live()) return;
  const now = ac.currentTime, ahead = now + 0.4;
  // the pad: a soft ghost-fungus drone on each bar's chord
  while (mStart < ahead) {
    const bar = Math.floor((mStart + 1e-6) / BAR), root = CHORDS[Math.floor(bar / 2) % 4];
    if (mStart > now - 0.05) VOICES.drone(mStart, 220 * 2 ** ((root - 12) / 12), 0.55, musBus);
    mStart += BAR * 2;
  }
  for (const c of chans) {
    const n = c.i < 0 ? 1 : owned[c.i];
    if (!n) { c.next = Math.max(c.next, now + EIGHTH); continue; }
    while (c.next < ahead) {
      if (c.k >= c.word.length) { c.word = streams[c.T.sp].word(); c.k = 0; }
      const sy = c.word[c.k++], bar = Math.floor(c.next / BAR), root = CHORDS[Math.floor(bar / 2) % 4];
      // a busy colony speaks more and louder; between words it rests
      const busy = Math.min(1, Math.log10(n + 1) / 2.5), v = (c.i < 0 ? 0.35 : 0.3 + 0.5 * busy) * (boost ? 1.2 : 1);
      if (c.next > now - 0.02) VOICES[c.T.voice](c.next, note(Math.round(sy.amp * 5), c.T.oct, root), v, musBus);
      const steps = c.k === 1 ? Math.round(4 + sy.gap * (6 - 4 * busy)) : Math.max(1, Math.round(sy.gap * 2));
      c.next = Math.ceil((c.next + steps * EIGHTH) / EIGHTH - 1e-6) * EIGHTH;
    }
  }
}

/** For the record tab and debugging: whether sound is running and which voices are real. */
export const status = () => ({ state: ac ? ac.state : "off", sfx: audio.sfx, music: audio.music, real: realVoices.map((v) => v.key) });
