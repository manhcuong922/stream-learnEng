// Cấu hình âm thanh (nhạc nền, hiệu ứng, âm lượng) — áp dụng ngay, tách khỏi config game.
import { z } from 'zod';

export const SFX_SLOTS = ['countdown', 'letterReveal', 'correct', 'roundEnd', 'gift', 'seasonEnd'] as const;
export type SfxSlot = (typeof SFX_SLOTS)[number];

export const SFX_LABELS: Record<SfxSlot, string> = {
  countdown: 'Đếm ngược 3-2-1',
  letterReveal: 'Lộ 1 chữ',
  correct: 'Có người trả lời đúng',
  roundEnd: 'Hết giờ',
  gift: 'Có quà',
  seasonEnd: 'Kết thúc mùa',
};

export const ASSET_ID = /^[a-z0-9-]{1,60}\.(mp3|ogg|wav)$/;
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export type AudioType = 'mp3' | 'ogg' | 'wav';
export const AUDIO_MIME: Record<AudioType, string> = { mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav' };

const pct = (fallback: number) => z.number().min(0).max(100).default(fallback);
const assetId = z.string().regex(ASSET_ID);

const sfxSchema = z
  .object({ mode: z.enum(['default', 'custom', 'off']).default('default'), file: assetId.nullable().default(null) })
  .refine((s) => s.mode !== 'custom' || s.file !== null, { message: 'Hiệu ứng "file riêng" phải chọn file' });
const sfxDefault = () => sfxSchema.default({ mode: 'default', file: null });

export const AudioConfigSchema = z
  .object({
    volume: z.object({ master: pct(80), music: pct(35), sfx: pct(70), voice: pct(100) }).strict().default({ master: 80, music: 35, sfx: 70, voice: 100 }),
    /** Âm lượng nhạc khi đang đọc đáp án, % so với bình thường. */
    duckMusicPercent: pct(30),
    music: z
      .object({
        source: z.enum(['off', 'files', 'youtube']).default('off'),
        files: z.array(assetId).max(200).default(() => []),
        shuffle: z.boolean().default(true),
        youtubeUrl: z
          .string()
          .max(500)
          .default('')
          .refine((u) => u === '' || parseYouTube(u) !== null, { message: 'Link YouTube không hợp lệ' }),
      })
      .strict()
      .default({ source: 'off', files: [], shuffle: true, youtubeUrl: '' }),
    sfx: z
      .object({
        countdown: sfxDefault(),
        letterReveal: sfxDefault(),
        correct: sfxDefault(),
        roundEnd: sfxDefault(),
        gift: sfxDefault(),
        seasonEnd: sfxDefault(),
      } satisfies Record<SfxSlot, unknown>)
      .strict()
      .default(() => ({
        countdown: { mode: 'default' as const, file: null },
        letterReveal: { mode: 'default' as const, file: null },
        correct: { mode: 'default' as const, file: null },
        roundEnd: { mode: 'default' as const, file: null },
        gift: { mode: 'default' as const, file: null },
        seasonEnd: { mode: 'default' as const, file: null },
      })),
  })
  .strict()
  .refine((c) => c.music.source !== 'youtube' || c.music.youtubeUrl !== '', { message: 'Chọn YouTube thì phải dán link' });

export type AudioConfig = z.output<typeof AudioConfigSchema>;

export function parseAudioConfig(input: unknown): AudioConfig {
  return AudioConfigSchema.parse(input);
}

export const DEFAULT_AUDIO_CONFIG: AudioConfig = parseAudioConfig({});

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function deepMerge(base: unknown, patch: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(patch)) return patch === undefined ? base : patch;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) out[k] = deepMerge(base[k], v);
  return out;
}

/** Áp patch (lồng nhau) lên config hiện tại; mảng được thay thế. Ném lỗi nếu kết quả không hợp lệ. */
export function mergeAudioConfig(current: AudioConfig, patch: unknown): AudioConfig {
  if (!isPlainObject(patch)) throw new TypeError('Patch âm thanh phải là object');
  const merged = deepMerge(current, patch) as Record<string, unknown>;
  // Chuyển sfx về default/off thì bỏ file cũ để không còn tham chiếu thừa.
  const sfx = merged.sfx as Record<string, { mode?: string; file?: string | null }>;
  for (const slot of Object.keys(sfx)) {
    const s = sfx[slot]!;
    if (s.mode !== 'custom') sfx[slot] = { ...s, file: null };
  }
  return parseAudioConfig(merged);
}

/** Nhận diện định dạng qua byte đầu file — không tin đuôi file hay Content-Type. */
export function detectAudioType(buf: Uint8Array): AudioType | null {
  const ascii = (start: number, end: number) => String.fromCodePoint(...buf.subarray(start, end));
  if (buf.length >= 3 && ascii(0, 3) === 'ID3') return 'mp3';
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1]! & 0xe0) === 0xe0) return 'mp3';
  if (buf.length >= 4 && ascii(0, 4) === 'OggS') return 'ogg';
  if (buf.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'wav';
  return null;
}

/** Tên file an toàn: slug từ tên gốc (bỏ dấu, bỏ ký tự lạ) + hậu tố ngẫu nhiên + đuôi thật. */
export function makeAssetId(originalName: string, type: AudioType, suffix: string): string {
  const base = originalName
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replaceAll('đ', 'd')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join('-')
    .slice(0, 40)
    .replace(/-$/, '');
  return `${base || 'audio'}-${suffix}.${type}`;
}

const YT_ID = /^[A-Za-z0-9_-]{6,64}$/;

/** Lấy videoId / listId từ link YouTube; null nếu không phải link YouTube hợp lệ. */
export function parseYouTube(input: string): { videoId: string | null; listId: string | null } | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  let videoId: string | null = null;
  if (host === 'youtu.be') videoId = url.pathname.slice(1).split('/')[0] ?? null;
  else if (host === 'youtube.com') videoId = url.searchParams.get('v');
  else return null;
  const listId = url.searchParams.get('list');

  const valid = (id: string | null) => id === null || YT_ID.test(id);
  if (!valid(videoId) || !valid(listId) || (!videoId && !listId)) return null;
  return { videoId: videoId || null, listId };
}

/** Thông tin gửi cho overlay/admin. */
export interface AudioFileView {
  readonly id: string;
  readonly name: string;
  readonly size: number;
}

export interface AudioView {
  readonly config: AudioConfig;
  readonly files: readonly AudioFileView[];
}
