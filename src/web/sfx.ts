// Âm hiệu ứng mặc định — tổng hợp bằng Web Audio (tự tạo, không dùng file của ai → không vướng bản quyền).
import type { SfxSlot } from '../shared/audio.js';

interface Note {
  readonly freq: number;
  readonly at: number;
  readonly dur: number;
  readonly type?: OscillatorType;
  readonly gain?: number;
}

const C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5, E6 = 1318.5, G6 = 1568, C7 = 2093;

const PATTERNS: Record<SfxSlot, readonly Note[]> = {
  countdown: [{ freq: 880, at: 0, dur: 0.12, type: 'square', gain: 0.25 }],
  letterReveal: [{ freq: 1320, at: 0, dur: 0.07, type: 'triangle', gain: 0.5 }],
  correct: [
    { freq: C6, at: 0, dur: 0.1 },
    { freq: E6, at: 0.09, dur: 0.18 },
  ],
  roundEnd: [
    { freq: 660, at: 0, dur: 0.18, type: 'triangle' },
    { freq: 440, at: 0.16, dur: 0.35, type: 'triangle' },
  ],
  gift: [C6, E6, G6, C7].map((freq, i) => ({ freq, at: i * 0.06, dur: 0.12, type: 'triangle' as const, gain: 0.6 })),
  seasonEnd: [
    { freq: C5, at: 0, dur: 0.16 },
    { freq: E5, at: 0.15, dur: 0.16 },
    { freq: G5, at: 0.3, dur: 0.16 },
    { freq: C6, at: 0.45, dur: 0.7 },
  ],
};

/** Phát âm mặc định của `slot` qua `output` (đã gắn gain âm lượng). */
export function playSynth(ctx: AudioContext, output: AudioNode, slot: SfxSlot): void {
  const start = ctx.currentTime + 0.01;
  for (const note of PATTERNS[slot]) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = note.type ?? 'sine';
    osc.frequency.value = note.freq;
    const t0 = start + note.at;
    const peak = note.gain ?? 0.7;
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + note.dur);
    osc.connect(env).connect(output);
    osc.start(t0);
    osc.stop(t0 + note.dur + 0.02);
  }
}
