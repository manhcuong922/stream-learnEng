// Phát nhạc nền (playlist file hoặc YouTube), hiệu ứng và giọng đọc đáp án — dùng chung cho overlay và admin.
import { DEFAULT_AUDIO_CONFIG, parseYouTube, type AudioConfig, type AudioView, type SfxSlot } from '../shared/audio.js';
import { playSynth } from './sfx.js';

export interface AudioEngineOptions {
  /** Tắt hẳn mọi âm thanh (bản xem trước trong admin). */
  readonly muted: boolean;
  /** Có phát nhạc nền không (admin chỉ cần nghe thử hiệu ứng). */
  readonly music: boolean;
  /** Ô chứa YouTube player (≥ 200x200 theo điều khoản YouTube). */
  readonly youtubeHost?: HTMLElement;
}

const DUCK_SAFETY_MS = 6000;

interface YTPlayer {
  setVolume(v: number): void;
  playVideo(): void;
  destroy(): void;
}
interface YTNamespace {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer;
}
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export class AudioEngine {
  private config: AudioConfig = DEFAULT_AUDIO_CONFIG;
  private ctx: AudioContext | null = null;
  private sfxGain: GainNode | null = null;
  private readonly music = new Audio();
  private playlist: readonly string[] = [];
  private playlistKey = '';
  private trackIndex = -1;
  private failures = 0;
  private youtube: YTPlayer | null = null;
  private youtubeUrl = '';
  private ducked = false;
  private duckTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly voice = new Audio();
  private sfxCount = 0;

  constructor(private readonly options: AudioEngineOptions) {
    this.music.addEventListener('ended', () => this.nextTrack());
    this.music.addEventListener('error', () => {
      if (this.playlist.length === 0) return;
      // File lỗi: thử bài khác, nhưng dừng nếu cả playlist đều lỗi để không lặp vô hạn.
      if (++this.failures < this.playlist.length) setTimeout(() => this.nextTrack(), 500);
    });
    this.music.addEventListener('playing', () => (this.failures = 0));
    this.voice.addEventListener('ended', () => this.unduck());
    this.voice.addEventListener('error', () => this.unduck());
    document.body.dataset.music = 'off';
  }

  apply(view: AudioView): void {
    this.config = view.config;
    if (this.options.muted || !this.options.music) {
      this.updateVolumes();
      return;
    }
    const { music } = view.config;
    document.body.dataset.music = music.source;

    // Playlist file
    const files = music.source === 'files' ? music.files : [];
    const key = `${files.join('|')}#${music.shuffle}`;
    if (key !== this.playlistKey) {
      this.playlistKey = key;
      this.playlist = files.map((id) => `/media/${encodeURIComponent(id)}`);
      this.trackIndex = -1;
      this.failures = 0;
      if (this.playlist.length > 0) this.nextTrack();
      else {
        this.music.pause();
        this.music.removeAttribute('src');
      }
    }

    // YouTube
    const ytUrl = music.source === 'youtube' ? music.youtubeUrl : '';
    if (ytUrl !== this.youtubeUrl) {
      this.youtubeUrl = ytUrl;
      this.setYouTube(ytUrl);
    }
    this.updateVolumes();
  }

  /** Phát hiệu ứng: file riêng nếu có, không thì âm mặc định; 'off' thì im lặng. */
  play(slot: SfxSlot): void {
    if (this.options.muted) return;
    const sfx = this.config.sfx[slot];
    if (sfx.mode === 'off') return;
    document.body.dataset.lastSfx = `${slot}#${++this.sfxCount}`;
    const volume = this.channel('sfx');
    if (sfx.mode === 'custom' && sfx.file) {
      const audio = new Audio(`/media/${encodeURIComponent(sfx.file)}`);
      audio.volume = volume;
      void audio.play().catch(() => undefined);
      return;
    }
    const ctx = this.audioContext();
    if (!ctx || !this.sfxGain) return;
    this.sfxGain.gain.value = volume;
    void ctx.resume().catch(() => undefined);
    playSynth(ctx, this.sfxGain, slot);
  }

  /** Đọc đáp án (file mp3 sinh sẵn), hạ nhạc nền trong lúc đọc. */
  speak(answer: string): void {
    if (this.options.muted) return;
    this.duck();
    const fallback = () => {
      this.unduck();
      if (!('speechSynthesis' in window)) return;
      const u = new SpeechSynthesisUtterance(answer);
      u.lang = 'en-US';
      u.rate = 0.9;
      u.volume = this.channel('voice');
      speechSynthesis.speak(u);
    };
    this.voice.onerror = fallback;
    this.voice.volume = this.channel('voice');
    this.voice.src = `/audio/words/${encodeURIComponent(answer)}.mp3`;
    this.voice.play().catch(fallback);
  }

  private channel(name: 'music' | 'sfx' | 'voice'): number {
    const v = this.config.volume;
    return Math.max(0, Math.min(1, (v.master / 100) * (v[name] / 100)));
  }

  private musicVolume(): number {
    return this.channel('music') * (this.ducked ? this.config.duckMusicPercent / 100 : 1);
  }

  private updateVolumes(): void {
    const v = this.musicVolume();
    this.music.volume = v;
    this.youtube?.setVolume(Math.round(v * 100));
    document.body.dataset.musicVolume = v.toFixed(2);
    document.body.dataset.ducked = this.ducked ? '1' : '0';
  }

  private duck(): void {
    this.ducked = true;
    this.updateVolumes();
    if (this.duckTimer) clearTimeout(this.duckTimer);
    this.duckTimer = setTimeout(() => this.unduck(), DUCK_SAFETY_MS);
  }

  private unduck(): void {
    if (this.duckTimer) clearTimeout(this.duckTimer);
    this.duckTimer = null;
    if (!this.ducked) return;
    this.ducked = false;
    this.updateVolumes();
  }

  private nextTrack(): void {
    const n = this.playlist.length;
    if (n === 0) return;
    if (this.config.music.shuffle && n > 1) {
      let next = this.trackIndex;
      while (next === this.trackIndex) next = Math.floor(Math.random() * n);
      this.trackIndex = next;
    } else {
      this.trackIndex = (this.trackIndex + 1) % n;
    }
    this.music.src = this.playlist[this.trackIndex]!;
    this.music.volume = this.musicVolume();
    void this.music.play().catch(() => undefined);
  }

  private audioContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (!('AudioContext' in window)) return null;
    this.ctx = new AudioContext();
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.connect(this.ctx.destination);
    return this.ctx;
  }

  private setYouTube(url: string): void {
    this.youtube?.destroy();
    this.youtube = null;
    const host = this.options.youtubeHost;
    if (!host) return;
    host.hidden = url === '';
    document.body.classList.toggle('yt', url !== '');
    const ids = url ? parseYouTube(url) : null;
    if (!ids) return;

    const create = () => {
      if (!window.YT || this.youtubeUrl !== url) return;
      const mount = document.createElement('div');
      host.replaceChildren(mount);
      const playerVars: Record<string, unknown> = { autoplay: 1, controls: 0, loop: 1, modestbranding: 1, rel: 0 };
      if (ids.listId) Object.assign(playerVars, { listType: 'playlist', list: ids.listId });
      else if (ids.videoId) playerVars.playlist = ids.videoId; // loop 1 video cần playlist = chính nó
      this.youtube = new window.YT.Player(mount, {
        width: 200,
        height: 200,
        ...(ids.videoId ? { videoId: ids.videoId } : {}),
        playerVars,
        events: {
          onReady: (e: { target: YTPlayer }) => {
            e.target.setVolume(Math.round(this.musicVolume() * 100));
            e.target.playVideo();
          },
        },
      });
    };

    if (window.YT) create();
    else {
      window.onYouTubeIframeAPIReady = create;
      if (!document.querySelector('script[data-yt-api]')) {
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.dataset.ytApi = '1';
        document.head.append(script);
      }
    }
  }
}
