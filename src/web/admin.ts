// Trang admin: điều khiển game, bot giả lập, giả lập comment/quà, sửa cấu hình.
import type { LiveEvent, OverlayState } from '../shared/protocol.js';
import { setupAudioPanel } from './adminAudio.js';
import { $, connectLive, esc, LEVEL_LABEL } from './live.js';

type FieldType = 'int' | 'float' | 'intList' | 'select' | 'tiers';
interface Field {
  readonly key: string;
  readonly label: string;
  readonly hint?: string;
  readonly type: FieldType;
  readonly options?: readonly [string, string][];
  readonly step?: number;
}

const FIELDS: readonly Field[] = [
  { key: 'roundSeconds', label: 'Thời gian 1 câu', hint: 'giây', type: 'int' },
  { key: 'countdownSeconds', label: 'Đếm ngược trước câu', hint: 'giây', type: 'int' },
  { key: 'resultSeconds', label: 'Hiện đáp án', hint: 'giây', type: 'int' },
  { key: 'intermissionSeconds', label: 'Nghỉ giữa câu', hint: 'giây', type: 'int' },
  { key: 'pointsByRank', label: 'Điểm theo hạng', hint: 'vd 3,2,1 — số phần tử = số người được điểm', type: 'intList' },
  { key: 'roundsPerSeason', label: 'Số câu mỗi mùa', hint: 'hết mùa thì reset BXH', type: 'int' },
  { key: 'seasonEndSeconds', label: 'Hiện BXH chung cuộc', hint: 'giây', type: 'int' },
  { key: 'minHiddenLetters', label: 'Luôn giấu ít nhất', hint: 'số chữ', type: 'int' },
  { key: 'maxRevealRatio', label: 'Lộ tối đa', hint: 'tỉ lệ 0–1 (0.6 = 60% số chữ)', type: 'float', step: 0.05 },
  { key: 'answerMatch', label: 'Cách khớp đáp án', type: 'select', options: [['token', '1 từ trong comment'], ['exact', 'cả comment']] },
  { key: 'answerMaxTokens', label: 'Comment tối đa', hint: 'số từ — dài hơn bị bỏ (chống spam)', type: 'int' },
  { key: 'giftTiers', label: 'Kim cương → độ khó', hint: 'vd 1:1, 5:2, 30:3, 100:4 (level 1=B1 … 4=C2)', type: 'tiers' },
  { key: 'giftRoundsPerGift', label: 'Mỗi quà áp dụng', hint: 'số câu', type: 'int' },
  { key: 'giftValueMode', label: 'Tính kim cương', type: 'select', options: [['combo', 'cả combo'], ['single', '1 quà lẻ']] },
  { key: 'giftQueueMax', label: 'Hàng đợi quà tối đa', type: 'int' },
  { key: 'randomLevelWeights', label: 'Trọng số random B1,B2,C1,C2', hint: 'khi không có quà, vd 4,3,2,1', type: 'intList' },
  { key: 'noRepeatWindow', label: 'Không lặp từ trong', hint: 'số câu gần nhất', type: 'int' },
  { key: 'leaderboardSize', label: 'Số dòng BXH', type: 'int' },
];

let botFormDirty = false;
/** Lỗi server gửi về đi tới handler trên cùng (form config khi đang lưu), mặc định hiện ở khung điều khiển. */
const errorHandlers: ((message: string) => void)[] = [];

const live = connectLive({
  onSnapshot: render,
  onEvent: logEvent,
  onAudio: (view) => audioPanel.onAudio(view),
  onError: (message) => (errorHandlers.at(-1) ?? ((m: string) => showMsg('ctrlMsg', `⚠ ${m}`, false)))(message),
  onConnection: (connected) => {
    $('conn').textContent = connected ? 'đã kết nối' : 'mất kết nối — đang thử lại…';
    $('conn').className = `pill ${connected ? 'ok' : 'bad'}`;
  },
});

const audioPanel = setupAudioPanel(live);

// ---------- preview ----------
const preview = $('preview');
const iframe = preview.querySelector('iframe')!;
new ResizeObserver(() => {
  iframe.style.transform = `scale(${preview.clientWidth / 1080})`;
}).observe(preview);

// ---------- render ----------
const PHASES: Record<OverlayState['phase'], string> = {
  idle: '⏸ Tạm dừng', countdown: '⏳ Chuẩn bị', revealing: '❓ Đang hỏi', result: '✅ Đáp án', intermission: '☕ Nghỉ', seasonEnd: '🏆 Hết mùa',
};

function render(s: OverlayState): void {
  $('phase').textContent = PHASES[s.phase] + (s.paused && s.phase !== 'idle' ? ' (sẽ dừng)' : '');
  $('season').textContent = `Mùa ${s.season} · ${s.roundInSeason}/${s.roundsPerSeason} câu`;
  const src = s.source;
  const srcText = { none: 'chỉ giả lập', connecting: 'đang kết nối TikTok…', connected: 'TikTok ✓', offline: 'TikTok offline', stopped: 'đã dừng' }[src.kind];
  $('src').textContent = `nguồn: ${srcText}`;
  $('src').className = `pill ${src.kind === 'connected' ? 'ok' : src.kind === 'offline' || src.kind === 'connecting' ? 'warn' : ''}`;
  $('src').title = src.kind === 'offline' ? src.reason : '';

  const r = s.round;
  $('current').innerHTML = r
    ? `Câu #${r.number} · <b>${LEVEL_LABEL[r.level]}</b>${r.giftBy ? ` · đề bởi ${esc(r.giftBy)}` : ''}<br>
       ${r.prompt ? `“${esc(r.prompt)}”` : '<span class="muted">(chưa hiện đề)</span>'}
       ${r.answer ? ` → <b>${esc(r.answer)}</b>` : ''}<br>
       <span class="muted">${r.correctCount} người đúng</span>`
    : '<span class="muted">Không có câu nào</span>';

  $('board').innerHTML =
    s.leaderboard.map((e) => `<tr><td>${e.rank}</td><td>${esc(e.nickname)}</td><td class="n">${e.points}</td></tr>`).join('') ||
    '<tr><td class="muted">chưa có điểm</td></tr>';
  $('gifts').innerHTML =
    s.giftQueue.map((g) => `<tr><td>${esc(g.nickname)}</td><td>${LEVEL_LABEL[g.level]}</td><td class="n">${g.roundsLeft} câu</td></tr>`).join('') ||
    '<tr><td class="muted">trống → random độ khó</td></tr>';

  if (!botFormDirty) {
    ($('botEnabled') as HTMLInputElement).checked = s.bot.enabled;
    ($('botCps') as HTMLInputElement).value = String(s.bot.commentsPerSecond || 3);
    ($('botRatio') as HTMLInputElement).value = String(s.bot.enabled ? s.bot.correctRatio : 0.2);
    ($('botGpm') as HTMLInputElement).value = String(s.bot.enabled ? s.bot.giftsPerMinute : 2);
  }
}

function logEvent(e: LiveEvent, at: number): void {
  const lag = Math.max(0, live.serverNow() - at);
  const text: Record<LiveEvent['kind'], () => string> = {
    correct: () => (e.kind === 'correct' ? `✅ #${e.rank} ${e.nickname} đúng sau ${(e.elapsedMs / 1000).toFixed(1)}s (+${e.points})` : ''),
    letter: () => (e.kind === 'letter' ? `🔤 lộ "${e.char}" ở ô ${e.index + 1}` : ''),
    giftQueued: () => (e.kind === 'giftQueued' ? `🎁 ${e.nickname} → ${e.rounds} câu ${LEVEL_LABEL[e.level]}` : ''),
    giftRejected: () => (e.kind === 'giftRejected' ? `🚫 quà của ${e.nickname} bị bỏ (${e.reason === 'queueFull' ? 'hàng đợi đầy' : 'dưới mức tối thiểu'})` : ''),
    roundEnded: () => (e.kind === 'roundEnded' ? `🏁 đáp án "${e.answer}" — thắng: ${e.winners.map((w) => w.nickname).join(', ') || 'không ai'}` : ''),
    seasonReset: () => (e.kind === 'seasonReset' ? `♻ mùa ${e.season} bắt đầu, reset BXH` : ''),
  };
  const line = document.createElement('div');
  line.textContent = `${new Date().toLocaleTimeString('vi-VN', { hour12: false })}  ${text[e.kind]()}  (${lag}ms)`;
  const log = $('log');
  log.prepend(line);
  while (log.childElementCount > 300) log.lastElementChild?.remove();
}

function showMsg(id: string, text: string, ok: boolean): void {
  const el = $(id);
  el.textContent = text;
  el.className = `msg ${ok ? 'ok' : 'bad'}`;
}

// ---------- controls ----------
let resetArmed = false;
document.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach((button) => {
  button.addEventListener('click', () => {
    const command = button.dataset.cmd as 'start' | 'pause' | 'skipRound' | 'resetLeaderboard';
    if (command === 'resetLeaderboard' && !resetArmed) {
      resetArmed = true;
      button.textContent = '⚠ Bấm lần nữa để reset';
      setTimeout(() => {
        resetArmed = false;
        button.textContent = '♻ Reset BXH';
      }, 3000);
      return;
    }
    resetArmed = false;
    $('resetBtn').textContent = '♻ Reset BXH';
    live.send({ type: 'command', command });
  });
});

$('botForm').addEventListener('input', () => (botFormDirty = true));
$('botApply').addEventListener('click', () => {
  botFormDirty = false;
  live.send({
    type: 'bot',
    settings: {
      enabled: ($('botEnabled') as HTMLInputElement).checked,
      commentsPerSecond: Number(($('botCps') as HTMLInputElement).value),
      correctRatio: Number(($('botRatio') as HTMLInputElement).value),
      giftsPerMinute: Number(($('botGpm') as HTMLInputElement).value),
    },
  });
  showMsg('ctrlMsg', '✓ Đã gửi cấu hình bot', true);
});

$('simComment').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.currentTarget as HTMLFormElement;
  const data = new FormData(form);
  live.send({ type: 'simulate', event: { kind: 'comment', nickname: String(data.get('nickname')), text: String(data.get('text')) } });
  (form.elements.namedItem('text') as HTMLInputElement).value = '';
});

$('simGift').addEventListener('submit', (e) => {
  e.preventDefault();
  const data = new FormData(e.currentTarget as HTMLFormElement);
  live.send({
    type: 'simulate',
    event: { kind: 'gift', nickname: String(data.get('nickname')), diamondCount: Number(data.get('diamondCount')), repeatCount: Number(data.get('repeatCount')) },
  });
});

// ---------- config ----------
function renderConfigForm(config: Record<string, unknown>): void {
  $('configForm').innerHTML = FIELDS.map((f) => {
    const value = config[f.key];
    const id = `cfg-${f.key}`;
    const label = `<label for="${id}">${esc(f.label)}${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</label>`;
    if (f.type === 'select') {
      return `${label}<select id="${id}" name="${f.key}">${f.options!.map(([v, t]) => `<option value="${v}"${v === value ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    }
    let text = String(value);
    if (f.type === 'intList') text = (value as number[]).join(', ');
    if (f.type === 'tiers') text = (value as { minDiamonds: number; level: number }[]).map((t) => `${t.minDiamonds}:${t.level}`).join(', ');
    const inputType = f.type === 'int' || f.type === 'float' ? 'number' : 'text';
    const step = f.type === 'float' ? ` step="${f.step ?? 0.1}"` : '';
    return `${label}<input id="${id}" name="${f.key}" type="${inputType}"${step} value="${esc(text)}">`;
  }).join('');
}

function readConfigForm(): Record<string, unknown> {
  const form = $('configForm') as HTMLFormElement;
  const patch: Record<string, unknown> = {};
  for (const f of FIELDS) {
    const raw = (form.elements.namedItem(f.key) as HTMLInputElement | HTMLSelectElement).value.trim();
    const list = () => raw.split(/[,\s]+/).filter(Boolean).map(Number);
    switch (f.type) {
      case 'int':
      case 'float':
        patch[f.key] = Number(raw);
        break;
      case 'intList':
        patch[f.key] = list();
        break;
      case 'select':
        patch[f.key] = raw;
        break;
      case 'tiers':
        patch[f.key] = raw
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p) => {
            const [d, l] = p.split(':').map((x) => Number(x.trim()));
            return { minDiamonds: d, level: l };
          });
        break;
    }
  }
  return patch;
}

async function loadConfig(): Promise<void> {
  const res = await fetch('/api/config');
  renderConfigForm((await res.json()) as Record<string, unknown>);
}

$('reloadConfig').addEventListener('click', () => void loadConfig());
$('configForm').addEventListener('submit', (e) => e.preventDefault());
$('saveConfig').addEventListener('click', () => {
  const pending = readConfigForm();
  let failed = false;
  const onConfigError = (message: string) => {
    failed = true;
    showMsg('configMsg', `⚠ Không lưu được: ${message}`, false);
  };
  errorHandlers.push(onConfigError);
  live.send({ type: 'setConfig', patch: pending });
  setTimeout(() => {
    errorHandlers.splice(errorHandlers.indexOf(onConfigError), 1);
    if (!failed) {
      showMsg('configMsg', '✓ Đã lưu — áp dụng từ câu sau', true);
      void loadConfig();
    }
  }, 400);
});

void loadConfig();
