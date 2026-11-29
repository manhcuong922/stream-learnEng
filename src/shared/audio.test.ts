import { describe, expect, test } from 'vitest';
import {
  DEFAULT_AUDIO_CONFIG,
  SFX_SLOTS,
  detectAudioType,
  makeAssetId,
  mergeAudioConfig,
  parseAudioConfig,
  parseYouTube,
} from './audio.js';

describe('parseAudioConfig', () => {
  test('defaults: music off, every sfx slot uses the built-in sound', () => {
    const config = parseAudioConfig({});

    expect(config).toEqual(DEFAULT_AUDIO_CONFIG);
    expect(config.music.source).toBe('off');
    expect(Object.keys(config.sfx).sort()).toEqual([...SFX_SLOTS].sort());
    expect(Object.values(config.sfx).every((s) => s.mode === 'default')).toBe(true);
  });

  test.each([
    ['volume > 100', { volume: { master: 101 } }],
    ['duck < 0', { duckMusicPercent: -1 }],
    ['unknown music source', { music: { source: 'spotify' } }],
    ['custom sfx without file', { sfx: { correct: { mode: 'custom', file: null } } }],
    ['unknown sfx slot', { sfx: { explode: { mode: 'default', file: null } } }],
    ['youtube url not youtube', { music: { source: 'youtube', youtubeUrl: 'https://evil.com/x' } }],
  ])('rejects %s', (_name, input) => {
    expect(() => parseAudioConfig(input)).toThrow();
  });
});

describe('mergeAudioConfig', () => {
  test('deep-merges a partial patch without touching other fields', () => {
    const next = mergeAudioConfig(DEFAULT_AUDIO_CONFIG, { volume: { music: 10 }, sfx: { correct: { mode: 'off' } } });

    expect(next.volume).toEqual({ ...DEFAULT_AUDIO_CONFIG.volume, music: 10 });
    expect(next.sfx.correct).toEqual({ mode: 'off', file: null });
    expect(next.sfx.gift).toEqual(DEFAULT_AUDIO_CONFIG.sfx.gift);
    expect(DEFAULT_AUDIO_CONFIG.volume.music).not.toBe(10);
  });

  test('replaces arrays instead of merging them', () => {
    const a = mergeAudioConfig(DEFAULT_AUDIO_CONFIG, { music: { files: ['a-1.mp3', 'b-2.mp3'] } });

    expect(mergeAudioConfig(a, { music: { files: ['c-3.mp3'] } }).music.files).toEqual(['c-3.mp3']);
  });
});

describe('detectAudioType', () => {
  const bytes = (...b: (number | string)[]) =>
    Buffer.concat(b.map((x) => (typeof x === 'string' ? Buffer.from(x, 'latin1') : Buffer.from([x]))));

  test.each([
    ['mp3 with ID3 tag', bytes('ID3', 4, 0, 0, 0, 0, 0, 0), 'mp3'],
    ['mp3 frame sync', bytes(0xff, 0xf3, 0x64, 0xc4), 'mp3'],
    ['ogg', bytes('OggS', 0, 2, 0, 0), 'ogg'],
    ['wav', bytes('RIFF', 36, 0, 0, 0, 'WAVEfmt '), 'wav'],
  ])('detects %s', (_name, buf, type) => {
    expect(detectAudioType(buf)).toBe(type);
  });

  test.each([
    ['windows exe', bytes('MZ', 0x90, 0, 3, 0)],
    ['html', bytes('<!doctype html>')],
    ['riff but not wave', bytes('RIFF', 0, 0, 0, 0, 'AVI LIST')],
    ['empty', Buffer.alloc(0)],
  ])('rejects %s', (_name, buf) => {
    expect(detectAudioType(buf)).toBeNull();
  });
});

describe('makeAssetId', () => {
  test('slugs the original name, strips Vietnamese marks and adds the suffix + real extension', () => {
    expect(makeAssetId('Nhạc nền Chill #1.MP3', 'mp3', 'ab12cd')).toBe('nhac-nen-chill-1-ab12cd.mp3');
  });

  test('neutralises path tricks and empty names', () => {
    expect(makeAssetId('../../etc/passwd', 'wav', 'ff00aa')).toBe('etc-passwd-ff00aa.wav');
    expect(makeAssetId('🔥🔥🔥', 'ogg', '000000')).toBe('audio-000000.ogg');
  });
});

describe('parseYouTube', () => {
  test.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', { videoId: 'dQw4w9WgXcQ', listId: null }],
    ['https://youtu.be/dQw4w9WgXcQ?t=42', { videoId: 'dQw4w9WgXcQ', listId: null }],
    ['https://www.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG', { videoId: null, listId: 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG' }],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123abc', { videoId: 'dQw4w9WgXcQ', listId: 'PL123abc' }],
  ])('%s', (url, expected) => {
    expect(parseYouTube(url)).toEqual(expected);
  });

  test.each(['https://vimeo.com/123', 'not a url', 'https://www.youtube.com/watch?v=<script>', ''])('rejects %s', (url) => {
    expect(parseYouTube(url)).toBeNull();
  });
});
