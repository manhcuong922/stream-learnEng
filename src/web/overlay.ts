// Overlay 1080x1920 cho OBS / TikTok LIVE Studio. Chỉ hiển thị state server gửi — không tự chấm điểm.
import type { CorrectView, LiveEvent, OverlayState } from '../shared/protocol.js';
import { $, connectLive, esc, LEVEL_LABEL } from './live.js';
import { AudioEngine } from './audioEngine.js';
import { SCENES } from './scenes.js';

const W = 1080;
const H = 1920;
const MEDALS = ['🥇', '🥈', '🥉'];
const BOX_AREA = 798;
const BOX_GAP = 10;

const params = new URLSearchParams(location.search);
let state: OverlayState | null = null;
let serverNow = () => Date.now();
let shownWinners = new Set<string>();
let shownLetters: readonly (string | null)[] = [];
let lastRoundNo = -1;

// ---------- layout ----------
function fitStage(): void {
  const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
  $('stage').style.transform = Math.abs(scale - 1) < 0.001 ? '' : `scale(${scale})`;
}
window.addEventListener('resize', fitStage);
fitStage();
if (params.get('bg') === 'transparent') document.body.classList.add('transparent');
if (params.get('guides') === '1') $('guides').hidden = false;

// ---------- render ----------
function render(next: OverlayState): void {
  state = next;
  const r = next.round;
  document.body.dataset.phase = next.phase;
  if (next.phase !== lastPhase) {
    if (next.phase === 'seasonEnd' && lastPhase !== '') engine.play('seasonEnd');
    lastPhase = next.phase;
  }

  $('roundNo').textContent = r ? `Câu ${next.roundInSeason + (isFinished() ? 0 : 1)}/${next.roundsPerSeason}` : `Mùa ${next.season}`;
  $('seasonNo').textContent = r ? `Mùa ${next.season}` : '';

  const level = $('level');
  level.hidden = !r;
  if (r) {
    level.className = `level l${r.level}`;
    level.textContent = LEVEL_LABEL[r.level];
  }

  const nextGift = next.giftQueue[0];
  $('nextLine').textContent = nextGift
    ? `🎁 Tiếp theo: ${LEVEL_LABEL[nextGift.level]} × ${nextGift.roundsLeft} câu — quà của ${nextGift.nickname}`
    : '🎁 Tặng quà để chọn độ khó câu tiếp theo!';

  renderCard(next);
  renderWinners(next);
  renderBoard(next);
  renderSeason(next);
}

function isFinished(): boolean {
  return state?.phase === 'result' || state?.phase === 'intermission' || state?.phase === 'seasonEnd';
}

function renderCard(s: OverlayState): void {
  const r = s.round;
  const label = $('cardLabel');
  const prompt = $('prompt');
  prompt.classList.remove('big');
  $('giftBy').textContent = r?.giftBy ? `🎁 Đề bởi ${r.giftBy}` : '';

  if (s.phase === 'idle' || !r) {
    label.textContent = 'Tạm nghỉ';
    prompt.textContent = '⏸ Quay lại ngay!';
    renderBoxes([]);
    $('cta').textContent = '';
    return;
  }
  if (s.phase === 'countdown') {
    label.textContent = 'Câu tiếp theo';
    prompt.classList.add('big');
    renderBoxes([]);
    $('cta').textContent = '💬 Chuẩn bị comment đáp án!';
    return;
  }
  label.textContent = isFinished() ? 'Đáp án' : 'Nghĩa tiếng Việt';
  prompt.textContent = r.prompt ?? '';
  renderBoxes(r.letters);
  $('cta').textContent = isFinished()
    ? r.correctCount > 0
      ? `🎉 ${r.correctCount} người trả lời đúng!`
      : '😢 Chưa ai đoán đúng'
    : '💬 Comment đáp án tiếng Anh!';
}

function renderBoxes(letters: readonly (string | null)[]): void {
  const boxes = $('boxes');
  const roundNo = state?.round?.number ?? -1;
  const fresh = roundNo !== lastRoundNo;
  lastRoundNo = roundNo;
  const n = letters.length;
  const size = n === 0 ? 0 : Math.min(100, Math.floor((BOX_AREA - BOX_GAP * (n - 1)) / n));
  boxes.innerHTML = letters
    .map((ch, i) => {
      const flip = !fresh && ch !== null && shownLetters[i] == null ? ' flip' : '';
      return `<div class="box${ch ? ' on' : ''}${flip}" style="width:${size}px;height:${Math.round(size * 1.18)}px;font-size:${Math.round(size * 0.62)}px">${ch ? esc(ch) : ''}</div>`;
    })
    .join('');
  shownLetters = letters;
}

function winnerKey(w: CorrectView): string {
  return `${state?.round?.number}:${w.rank}`;
}

function renderWinners(s: OverlayState): void {
  const el = $('winners');
  const r = s.round;
  if (!r || s.phase === 'countdown' || s.phase === 'idle') {
    el.innerHTML = '';
    shownWinners = new Set();
    return;
  }
  const rows = r.winners.map((w) => {
    const key = winnerKey(w);
    const pop = shownWinners.has(key) ? '' : ' pop';
    return `<div class="winner r${w.rank}${pop}" data-rank="${w.rank}">
      <span class="medal">${MEDALS[w.rank - 1] ?? `#${w.rank}`}</span>
      <span class="name">${esc(w.nickname)}</span>
      <span class="time">${(w.elapsedMs / 1000).toFixed(1)}s</span>
      <span class="pts">+${w.points}</span></div>`;
  });
  shownWinners = new Set(r.winners.map(winnerKey));
  if (rows.length === 0 && !isFinished()) rows.push('<div class="empty">⚡ Ai sẽ là người nhanh nhất?</div>');
  const extra = r.correctCount - r.winners.length;
  if (extra > 0) rows.push(`<div class="more">+${extra} người khác cũng đúng</div>`);
  el.innerHTML = rows.join('');
}

function renderBoard(s: OverlayState): void {
  const top = s.leaderboard.slice(0, 3);
  $('board').innerHTML =
    `<h3>🏆 Bảng xếp hạng mùa ${s.season}</h3>` +
    (top.length === 0
      ? '<div class="row"><span></span><span class="name muted">Chưa có điểm — trả lời đúng để lên bảng!</span><span></span></div>'
      : top.map((e) => `<div class="row"><span>${MEDALS[e.rank - 1] ?? e.rank}</span><span class="name">${esc(e.nickname)}</span><span class="pts">${e.points}</span></div>`).join(''));
}

function renderSeason(s: OverlayState): void {
  const el = $('season');
  el.hidden = s.phase !== 'seasonEnd';
  if (el.hidden) return;
  const [p1, p2, p3] = s.leaderboard;
  const podium = (e: (typeof s.leaderboard)[number] | undefined, cls: string, medal: string) =>
    `<div class="p ${cls}"><span class="medal">${medal}</span><span class="name">${e ? esc(e.nickname) : '—'}</span><span class="pts">${e ? e.points : ''}</span></div>`;
  el.innerHTML = `<h2>🏆 Kết thúc mùa ${s.season}</h2>
    <div class="podium">${podium(p2, 'p2', '🥈')}${podium(p1, 'p1', '🥇')}${podium(p3, 'p3', '🥉')}</div>
    <div class="rest">${s.leaderboard
      .slice(3, 10)
      .map((e) => `<div class="row"><span>#${e.rank}</span><span class="name">${esc(e.nickname)}</span><span>${e.points}</span></div>`)
      .join('')}</div>`;
}

// ---------- âm thanh ----------
const engine = new AudioEngine({ muted: params.get('mute') === '1', music: !params.get('mock'), youtubeHost: $('yt') });
let lastCorrectSfx = 0;
let lastPhase = '';
let lastCountdownDigit = 0;

function onEvent(event: LiveEvent): void {
  if (event.kind === 'roundEnded') {
    engine.play('roundEnd');
    setTimeout(() => engine.speak(event.answer), 450);
  }
  if (event.kind === 'letter') engine.play('letterReveal');
  if (event.kind === 'correct' && performance.now() - lastCorrectSfx > 120) {
    lastCorrectSfx = performance.now();
    engine.play('correct');
  }
  if (event.kind === 'giftQueued') {
    engine.play('gift');
    toast(`🎁 ${event.nickname} chọn ${event.rounds} câu ${LEVEL_LABEL[event.level]}!`);
  }
}

function toast(text: string): void {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  $('toasts').append(el);
  setTimeout(() => el.remove(), 3300);
}

// ---------- timer ----------
function tick(): void {
  const s = state;
  if (s && s.phaseEndsAt !== null) {
    const left = Math.max(0, s.phaseEndsAt - serverNow());
    const seconds = $('seconds');
    if (s.phase === 'countdown') {
      const digit = Math.max(1, Math.ceil(left / 1000));
      if (digit !== lastCountdownDigit && left > 0) engine.play('countdown');
      lastCountdownDigit = digit;
      $('prompt').textContent = String(digit);
      seconds.textContent = '';
    } else {
      seconds.textContent = s.phase === 'revealing' ? String(Math.ceil(left / 1000)) : '';
    }
    const r = s.round;
    const total = s.phase === 'revealing' && r ? r.endsAt - r.shownAt : 0;
    $('bar').style.width = total > 0 ? `${(left / total) * 100}%` : '0%';
    document.body.classList.toggle('urgent', s.phase === 'revealing' && left <= 3000);
  } else {
    $('seconds').textContent = '';
    $('bar').style.width = '0%';
    document.body.classList.remove('urgent');
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// ---------- start ----------
const mock = params.get('mock');
if (mock) {
  const scene = SCENES[mock]?.(Date.now());
  if (!scene) {
    document.body.innerHTML = `<pre style="color:#fff;font-size:28px">Cảnh không tồn tại. Có: ${Object.keys(SCENES).join(', ')}</pre>`;
  } else {
    render(scene.state);
    $('conn').hidden = !scene.disconnected;
    if (scene.youtube) {
      $('yt').hidden = false;
      $('yt').innerHTML = '<div style="display:grid;place-items:center;height:100%;color:#fff;font-size:28px">▶ YouTube</div>';
      document.body.classList.add('yt');
    }
    for (const e of scene.events ?? []) onEvent(e);
    document.body.dataset.ready = '1';
  }
} else {
  const live = connectLive({
    onSnapshot: (s) => {
      render(s);
      document.body.dataset.ready = '1';
    },
    onEvent,
    onAudio: (audio) => engine.apply(audio),
    onConnection: (connected) => {
      $('conn').hidden = connected;
    },
  });
  serverNow = live.serverNow;
}
