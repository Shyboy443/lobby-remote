// UI sounds, synthesized with the Web Audio API (no sound files to download or license).
// iPhone Safari only allows audio after a tap, so the first tap anywhere unlocks it.
// On native builds (no Web Audio) every call is a silent no-op.

export type SoundName =
  | 'tap' | 'select' | 'queue' | 'cancel' | 'matchFound' | 'accept' | 'decline'
  | 'turn' | 'hover' | 'lockIn' | 'ban' | 'tick' | 'error' | 'paired' | 'victory' | 'defeat';

const KEY = 'lr.sound';
type Ctx = AudioContext;

let ctx: Ctx | null = null;
let master: GainNode | null = null;
let echo: GainNode | null = null;
let enabled = (() => {
  try {
    return globalThis.localStorage?.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
})();

function audioCtor(): (new () => Ctx) | null {
  const g = globalThis as unknown as { AudioContext?: new () => Ctx; webkitAudioContext?: new () => Ctx };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

function setup(): Ctx | null {
  if (ctx) return ctx;
  const A = audioCtor();
  if (!A) return null;
  ctx = new A();
  // master -> soft limiter -> speakers, plus a quiet echo send for a little space
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.ratio.value = 8;
  master = ctx.createGain();
  master.gain.value = 0.55;
  master.connect(limiter).connect(ctx.destination);
  const delay = ctx.createDelay();
  delay.delayTime.value = 0.16;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.28;
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 2600;
  echo = ctx.createGain();
  echo.gain.value = 0.22;
  echo.connect(delay).connect(tone).connect(feedback).connect(delay);
  tone.connect(master);
  return ctx;
}

/** Call from a tap handler: creates/resumes the audio context inside the user gesture. */
export function unlockAudio(): void {
  const c = setup();
  if (c && c.state !== 'running') void c.resume().catch(() => {});
}

export function soundOn(): boolean {
  return enabled;
}

export function setSoundOn(on: boolean): void {
  enabled = on;
  try {
    globalThis.localStorage?.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // private mode: keep it for this session only
  }
  if (on) play('select');
}

// ---- building blocks ------------------------------------------------------------

interface ToneOpts {
  type?: OscillatorType;
  gain?: number;
  to?: number; // glide to this frequency
  attack?: number;
  wet?: boolean; // send to the echo
}

function tone(freq: number, at: number, dur: number, o: ToneOpts = {}): void {
  const c = ctx!;
  const t = c.currentTime + at;
  const osc = c.createOscillator();
  const env = c.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
  const peak = o.gain ?? 0.3;
  const attack = o.attack ?? 0.008;
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(peak, t + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(env).connect(master!);
  if (o.wet) env.connect(echo!);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function noise(at: number, dur: number, gain: number, filter: number, type: BiquadFilterType = 'lowpass'): void {
  const c = ctx!;
  const t = c.currentTime + at;
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = filter;
  const env = c.createGain();
  env.gain.setValueAtTime(gain, t);
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(env).connect(master!);
  src.start(t);
}

const N = (semitones: number) => 440 * Math.pow(2, semitones / 12); // A4 = 0

const SOUNDS: Record<SoundName, () => void> = {
  tap: () => tone(1250, 0, 0.05, { type: 'triangle', gain: 0.12, to: 900 }),
  hover: () => tone(N(7), 0, 0.09, { type: 'triangle', gain: 0.13, wet: true }),
  select: () => {
    tone(N(3), 0, 0.09, { type: 'triangle', gain: 0.16 });
    tone(N(10), 0.06, 0.14, { type: 'triangle', gain: 0.16, wet: true });
  },
  queue: () => {
    tone(N(-9), 0, 0.5, { type: 'sawtooth', gain: 0.05, to: N(3), attack: 0.05 });
    [0, 4, 7, 12].forEach((s, i) => tone(N(s), 0.08 + i * 0.07, 0.4, { type: 'triangle', gain: 0.14, wet: true }));
  },
  cancel: () => {
    tone(N(5), 0, 0.12, { type: 'triangle', gain: 0.15 });
    tone(N(-2), 0.09, 0.22, { type: 'triangle', gain: 0.15 });
  },
  matchFound: () => {
    // bright fanfare, played twice
    for (const off of [0, 0.62]) {
      [0, 4, 7, 12, 16].forEach((s, i) => tone(N(s + 3), off + i * 0.065, 0.42, { type: 'square', gain: 0.07, wet: true }));
      tone(N(-9), off, 0.5, { type: 'sine', gain: 0.25 });
      noise(off, 0.25, 0.08, 7000, 'highpass');
    }
  },
  accept: () => {
    [0, 4, 7].forEach((s) => tone(N(s + 3), 0, 0.7, { type: 'triangle', gain: 0.13, attack: 0.03, wet: true }));
    tone(N(15), 0.12, 0.6, { type: 'sine', gain: 0.12, wet: true });
  },
  decline: () => {
    tone(N(0), 0, 0.18, { type: 'sawtooth', gain: 0.06, to: N(-5) });
    tone(N(-5), 0.15, 0.32, { type: 'sawtooth', gain: 0.06, to: N(-12) });
  },
  turn: () => {
    tone(N(7), 0, 0.14, { type: 'square', gain: 0.07 });
    tone(N(12), 0.12, 0.3, { type: 'square', gain: 0.07, wet: true });
  },
  lockIn: () => {
    // low impact + rising shimmer
    tone(110, 0, 0.45, { type: 'sine', gain: 0.45, to: 45 });
    noise(0, 0.3, 0.25, 900);
    [12, 16, 19, 24].forEach((s, i) => tone(N(s), 0.05 + i * 0.045, 0.6, { type: 'triangle', gain: 0.08, wet: true }));
  },
  ban: () => {
    tone(160, 0, 0.35, { type: 'sawtooth', gain: 0.12, to: 55 });
    noise(0, 0.35, 0.3, 500);
    tone(N(-14), 0.05, 0.4, { type: 'square', gain: 0.05, to: N(-20) });
  },
  tick: () => tone(1800, 0, 0.03, { type: 'square', gain: 0.05 }),
  error: () => {
    tone(140, 0, 0.12, { type: 'square', gain: 0.08 });
    tone(120, 0.13, 0.18, { type: 'square', gain: 0.08 });
  },
  victory: () => {
    // rising major fanfare with a held chord
    [0, 4, 7, 12].forEach((x, i) => tone(N(x + 3), i * 0.11, 0.35, { type: 'square', gain: 0.07, wet: true }));
    [12, 16, 19, 24].forEach((x) => tone(N(x + 3), 0.48, 1.4, { type: 'triangle', gain: 0.1, attack: 0.04, wet: true }));
    tone(N(-9), 0.48, 1.4, { type: 'sine', gain: 0.25 });
    noise(0.48, 0.4, 0.06, 8000, 'highpass');
  },
  defeat: () => {
    // slow falling minor line
    [7, 3, 0, -2].forEach((x, i) => tone(N(x - 2), i * 0.22, 0.5, { type: 'triangle', gain: 0.12, wet: true }));
    tone(N(-14), 0.66, 1.3, { type: 'sine', gain: 0.25, to: N(-17) });
  },
  paired: () => [0, 7, 12, 19].forEach((s, i) => tone(N(s + 3), i * 0.08, 0.5, { type: 'triangle', gain: 0.12, wet: true })),
};

export function play(name: SoundName): void {
  if (!enabled) return;
  const c = setup();
  if (!c || !master) return;
  if (c.state !== 'running') void c.resume().catch(() => {});
  try {
    SOUNDS[name]();
  } catch {
    // never let a sound break the app
  }
}

// Unlock on the first touch/click anywhere (needed on iPhone).
if (typeof globalThis.addEventListener === 'function' && audioCtor()) {
  const once = () => {
    unlockAudio();
    globalThis.removeEventListener('pointerdown', once);
    globalThis.removeEventListener('touchend', once);
  };
  globalThis.addEventListener('pointerdown', once);
  globalThis.addEventListener('touchend', once);
}
