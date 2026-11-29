// words.csv → words.json (kèm kiểm tra với dữ liệu CEFR gốc).
// Dùng: npm run words:build        (ghi words.json)
//       npm run words:check        (chỉ kiểm tra, lỗi thì exit 1)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { buildCefrIndex } from '../../src/shared/cefr.js';
import { parseCsv } from '../../src/shared/csv.js';
import { convertWordsCsv } from '../../src/shared/wordsCsv.js';

const CSV_PATH = 'src/data/words.csv';
const JSON_PATH = 'src/data/words.json';
const MIN_PER_LEVEL = 100;
const checkOnly = process.argv.includes('--check');

const sources = ['cefrj-vocabulary-profile-1.5.csv', 'octanove-vocabulary-profile-c1c2-1.0.csv']
  .flatMap((f) => parseCsv(readFileSync(`src/data/sources/${f}`, 'utf8')))
  .map((r) => ({ headword: r.headword ?? '', pos: r.pos ?? '', CEFR: r.CEFR ?? '' }));

const result = convertWordsCsv(parseCsv(readFileSync(CSV_PATH, 'utf8')), buildCefrIndex(sources), MIN_PER_LEVEL);
const summary = `B1=${result.counts[1]} B2=${result.counts[2]} C1=${result.counts[3]} C2=${result.counts[4]}`;

if (result.errors.length > 0) {
  console.error(`❌ ${CSV_PATH} có ${result.errors.length} lỗi:\n- ${result.errors.join('\n- ')}`);
  process.exit(1);
}

const json = `${JSON.stringify(result.file, null, 2)}\n`;
const missingAudio = result.file.words.filter((w) => !existsSync(`web/audio/words/${w.en}.mp3`)).map((w) => w.en);
if (missingAudio.length > 0) {
  const preview = missingAudio.slice(0, 10).join(', ') + (missingAudio.length > 10 ? '…' : '');
  console.warn(`⚠️  ${missingAudio.length} từ chưa có file đọc (${preview}) — chạy: npm run words:tts`);
}

if (checkOnly) {
  if (missingAudio.length > 0) process.exit(1);
  const current = readFileSync(JSON_PATH, 'utf8');
  if (JSON.stringify(JSON.parse(current)) !== JSON.stringify(result.file)) {
    console.error(`❌ ${JSON_PATH} chưa khớp ${CSV_PATH} — chạy: npm run words:build`);
    process.exit(1);
  }
  console.log(`✅ Bộ từ hợp lệ (${summary})`);
} else {
  writeFileSync(JSON_PATH, json);
  console.log(`✅ Đã ghi ${JSON_PATH}: ${result.file.words.length} từ (${summary})`);
}
