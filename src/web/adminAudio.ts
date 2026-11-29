// Khung "Âm thanh" trong trang admin: âm lượng, nhạc nền, upload file, hiệu ứng.
import { SFX_LABELS, SFX_SLOTS, type AudioView, type SfxSlot } from '../shared/audio.js';
import { AudioEngine } from './audioEngine.js';
import { $, esc, type LiveConnection } from './live.js';

const VOLUME_KEYS = ['master', 'music', 'sfx', 'voice'] as const;

export function setupAudioPanel(live: LiveConnection): { onAudio(view: AudioView): void } {
  let view: AudioView | null = null;
  const preview = new AudioEngine({ muted: false, music: false });
  const listen = new Audio();
  let listening = '';
  let armedDelete = '';
  let volumeTimer: ReturnType<typeof setTimeout> | null = null;

  const msg = (text: string, ok: boolean) => {
    const el = $('audioMsg');
    el.textContent = text;
    el.className = `msg ${ok ? 'ok' : 'bad'}`;
  };
  const send = (patch: Record<string, unknown>) => live.send({ type: 'setAudio', patch });

  // ---------- âm lượng (gửi sau khi kéo xong 150ms) ----------
  const sendVolumes = () => {
    if (volumeTimer) clearTimeout(volumeTimer);
    volumeTimer = setTimeout(() => {
      const volume = Object.fromEntries(VOLUME_KEYS.map((k) => [k, Number(($(`vol-${k}`) as HTMLInputElement).value)]));
      send({ volume, duckMusicPercent: Number(($('vol-duck') as HTMLInputElement).value) });
    }, 150);
  };
  $('volumes').addEventListener('input', sendVolumes);

  // ---------- nhạc nền ----------
  $('musicSource').addEventListener('change', () => {
    const source = ($('musicSource') as HTMLSelectElement).value;
    if (source === 'youtube' && !view?.config.music.youtubeUrl) {
      msg('Dán link YouTube rồi bấm "Lưu link" trước', false);
      renderMusicSections(source);
      return;
    }
    send({ music: { source } });
  });
  $('musicShuffle').addEventListener('change', () => send({ music: { shuffle: ($('musicShuffle') as HTMLInputElement).checked } }));
  $('youtubeSave').addEventListener('click', () => {
    const youtubeUrl = ($('youtubeUrl') as HTMLInputElement).value.trim();
    send({ music: { source: 'youtube', youtubeUrl } });
    msg('✓ Đã gửi link YouTube', true);
  });
  $('playlist').addEventListener('change', (e) => {
    const box = e.target as HTMLInputElement;
    if (!view || box.dataset.track === undefined) return;
    const files = new Set(view.config.music.files);
    if (box.checked) files.add(box.dataset.track);
    else files.delete(box.dataset.track);
    send({ music: { files: view.files.map((f) => f.id).filter((id) => files.has(id)) } });
  });

  // ---------- upload / xoá / nghe thử file ----------
  $('audioUpload').addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const files = [...(input.files ?? [])];
    for (const file of files) {
      msg(`Đang upload ${file.name}…`, true);
      const res = await fetch(`/api/audio/files?name=${encodeURIComponent(file.name)}`, {
        method: 'POST',
        headers: { 'X-Admin': '1', 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        msg(`⚠ ${file.name}: ${body.error ?? `lỗi ${res.status}`}`, false);
        input.value = '';
        return;
      }
    }
    if (files.length > 0) msg(`✓ Đã upload ${files.length} file`, true);
    input.value = '';
  });

  $('audioFiles').addEventListener('click', async (e) => {
    const button = (e.target as HTMLElement).closest('button');
    if (!button) return;
    const id = button.dataset.id!;
    if (button.dataset.action === 'listen') {
      if (listening === id) {
        listen.pause();
        listening = '';
      } else {
        listen.src = `/media/${encodeURIComponent(id)}`;
        void listen.play();
        listening = id;
      }
      render();
    }
    if (button.dataset.action === 'delete') {
      if (armedDelete !== id) {
        armedDelete = id;
        render();
        setTimeout(() => {
          if (armedDelete === id) {
            armedDelete = '';
            render();
          }
        }, 3000);
        return;
      }
      armedDelete = '';
      const res = await fetch(`/api/audio/files/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'X-Admin': '1' } });
      msg(res.ok ? '✓ Đã xoá file' : `⚠ Không xoá được (${res.status})`, res.ok);
    }
  });
  listen.addEventListener('ended', () => {
    listening = '';
    render();
  });

  // ---------- hiệu ứng ----------
  $('sfxTable').addEventListener('change', (e) => {
    const select = e.target as HTMLSelectElement;
    const slot = select.dataset.slot as SfxSlot | undefined;
    if (!slot) return;
    const value = select.value;
    const sfx = value === 'default' || value === 'off' ? { mode: value, file: null } : { mode: 'custom', file: value };
    send({ sfx: { [slot]: sfx } });
  });
  $('sfxTable').addEventListener('click', (e) => {
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-preview]');
    if (button) preview.play(button.dataset.preview as SfxSlot);
  });

  // ---------- render ----------
  function renderMusicSections(source: string): void {
    $('musicFiles').hidden = source !== 'files';
    $('musicYoutube').hidden = source !== 'youtube';
  }

  function render(): void {
    if (!view) return;
    const { config, files } = view;
    for (const k of VOLUME_KEYS) {
      const input = $(`vol-${k}`) as HTMLInputElement;
      if (document.activeElement !== input) input.value = String(config.volume[k]);
    }
    const duck = $('vol-duck') as HTMLInputElement;
    if (document.activeElement !== duck) duck.value = String(config.duckMusicPercent);

    ($('musicSource') as HTMLSelectElement).value = config.music.source;
    ($('musicShuffle') as HTMLInputElement).checked = config.music.shuffle;
    const yt = $('youtubeUrl') as HTMLInputElement;
    if (document.activeElement !== yt) yt.value = config.music.youtubeUrl;
    renderMusicSections(config.music.source);

    const inPlaylist = new Set(config.music.files);
    $('playlist').innerHTML =
      files.map((f) => `<tr><td><label><input type="checkbox" data-track="${esc(f.id)}"${inPlaylist.has(f.id) ? ' checked' : ''} style="width:auto"> ${esc(f.name)}</label></td></tr>`).join('') ||
      '<tr><td class="muted">Chưa có file — upload ở phần dưới</td></tr>';

    $('audioFiles').innerHTML =
      files
        .map(
          (f) => `<tr data-file="${esc(f.id)}"><td>${esc(f.name)}</td><td class="n">${Math.max(1, Math.round(f.size / 1024))} KB</td>
          <td class="n"><button data-action="listen" data-id="${esc(f.id)}">${listening === f.id ? '⏹' : '▶'}</button>
          <button data-action="delete" data-id="${esc(f.id)}">${armedDelete === f.id ? '⚠ Xoá?' : '🗑'}</button></td></tr>`,
        )
        .join('') || '<tr><td class="muted">Chưa có file nào</td></tr>';

    $('sfxTable').innerHTML = SFX_SLOTS.map((slot) => {
      const s = config.sfx[slot];
      const current = s.mode === 'custom' ? s.file : s.mode;
      const options = [['default', 'Mặc định (tạo sẵn)'], ['off', 'Tắt'], ...files.map((f) => [f.id, `File: ${f.name}`])]
        .map(([v, t]) => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(t)}</option>`)
        .join('');
      return `<tr><td>${esc(SFX_LABELS[slot])}</td>
        <td><select data-slot="${slot}" aria-label="${esc(SFX_LABELS[slot])}">${options}</select></td>
        <td class="n"><button data-preview="${slot}" title="Nghe thử">▶</button></td></tr>`;
    }).join('');
  }

  return {
    onAudio(next: AudioView): void {
      view = next;
      preview.apply(next);
      render();
    },
  };
}
