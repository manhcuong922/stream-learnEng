import { randomBytes } from 'node:crypto';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ASSET_ID,
  DEFAULT_AUDIO_CONFIG,
  SFX_SLOTS,
  detectAudioType,
  makeAssetId,
  mergeAudioConfig,
  parseAudioConfig,
  type AudioConfig,
  type AudioFileView,
  type AudioView,
} from '../shared/audio.js';
import { JsonFileWriter, loadJsonFile } from './store.js';

export type AudioResult = { readonly ok: true } | { readonly ok: false; readonly status: number; readonly error: string };
export type UploadResult = { readonly ok: true; readonly file: AudioFileView } | { readonly ok: false; readonly status: number; readonly error: string };

interface AudioServiceOptions {
  readonly dir: string;
  readonly configPath: string;
  readonly onError?: (error: unknown) => void;
}

type Listener = (view: AudioView) => void;

/** Quản lý file âm thanh người dùng upload + cấu hình nhạc/hiệu ứng. Đổi gì cũng áp dụng ngay. */
export class AudioService {
  private readonly listeners = new Set<Listener>();
  private readonly writer: JsonFileWriter;

  private constructor(
    private readonly options: AudioServiceOptions,
    private config: AudioConfig,
    private files: AudioFileView[],
  ) {
    this.writer = new JsonFileWriter(options.configPath, options.onError);
  }

  static async load(options: AudioServiceOptions): Promise<AudioService> {
    await mkdir(options.dir, { recursive: true });
    const names = (await readdir(options.dir)).filter((n) => ASSET_ID.test(n)).sort();
    const files = await Promise.all(names.map(async (id) => ({ id, name: displayName(id), size: (await stat(join(options.dir, id))).size })));

    const loaded = await loadJsonFile(options.configPath, parseAudioConfig);
    const config = loaded.kind === 'ok' ? loaded.value : DEFAULT_AUDIO_CONFIG;
    const service = new AudioService(options, config, files);
    service.config = service.withoutMissingFiles(config);
    return service;
  }

  view(): AudioView {
    return { config: this.config, files: this.files };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Đường dẫn file trên đĩa; null nếu id không hợp lệ hoặc không tồn tại. */
  filePath(id: string): string | null {
    if (!ASSET_ID.test(id) || !this.files.some((f) => f.id === id)) return null;
    return join(this.options.dir, id);
  }

  async upload(originalName: string, data: Buffer): Promise<UploadResult> {
    const type = detectAudioType(data);
    if (!type) return { ok: false, status: 415, error: 'Chỉ nhận file mp3, ogg hoặc wav' };

    const id = makeAssetId(originalName, type, randomBytes(3).toString('hex'));
    await writeFile(join(this.options.dir, id), data);
    const file: AudioFileView = { id, name: displayName(id), size: data.length };
    this.files = [...this.files, file].sort((a, b) => a.id.localeCompare(b.id));
    this.emit();
    return { ok: true, file };
  }

  async remove(id: string): Promise<AudioResult> {
    const path = this.filePath(id);
    if (!path) return { ok: false, status: 404, error: 'Không có file này' };
    await rm(path, { force: true });
    this.files = this.files.filter((f) => f.id !== id);
    this.config = this.withoutMissingFiles(this.config);
    void this.writer.write(this.config);
    this.emit();
    return { ok: true };
  }

  async update(patch: unknown): Promise<AudioResult> {
    let next: AudioConfig;
    try {
      next = mergeAudioConfig(this.config, patch);
    } catch (error) {
      return { ok: false, status: 400, error: error instanceof Error ? error.message : String(error) };
    }
    const missing = referencedFiles(next).filter((id) => !this.files.some((f) => f.id === id));
    if (missing.length > 0) return { ok: false, status: 400, error: `File không tồn tại: ${missing.join(', ')}` };

    this.config = next;
    void this.writer.write(next);
    this.emit();
    return { ok: true };
  }

  flush(): Promise<void> {
    return this.writer.flush();
  }

  private withoutMissingFiles(config: AudioConfig): AudioConfig {
    const exists = (id: string) => this.files.some((f) => f.id === id);
    const sfx = Object.fromEntries(
      SFX_SLOTS.map((slot) => {
        const s = config.sfx[slot];
        return [slot, s.mode === 'custom' && (!s.file || !exists(s.file)) ? { mode: 'default', file: null } : s];
      }),
    );
    return parseAudioConfig({ ...config, music: { ...config.music, files: config.music.files.filter(exists) }, sfx });
  }

  private emit(): void {
    const view = this.view();
    for (const listener of this.listeners) {
      try {
        listener(view);
      } catch (error) {
        this.options.onError?.(error);
      }
    }
  }
}

function referencedFiles(config: AudioConfig): string[] {
  const sfx = SFX_SLOTS.map((s) => config.sfx[s]).flatMap((s) => (s.mode === 'custom' && s.file ? [s.file] : []));
  return [...new Set([...config.music.files, ...sfx])];
}

/** "nhac-chill-ab12cd.mp3" → "nhac chill.mp3" để hiển thị. */
function displayName(id: string): string {
  return id.replace(/-[0-9a-f]{6}(\.[a-z0-9]+)$/, '$1').replace(/-/g, ' ');
}
