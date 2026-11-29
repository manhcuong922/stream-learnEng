// Liệt kê từ CEFR B1–C2 CHƯA có trong words.csv — để chọn thêm từ.
// Dùng: npm run words:candidates -- [level 1-4] > candidates.tsv
import { readFileSync } from 'node:fs';
import { buildCefrIndex } from '../../src/shared/cefr.js';
import { parseCsv } from '../../src/shared/csv.js';

const onlyLevel = Number(process.argv[2]) || 0;
const sources = ['cefrj-vocabulary-profile-1.5.csv', 'octanove-vocabulary-profile-c1c2-1.0.csv']
  .flatMap((f) => parseCsv(readFileSync(`src/data/sources/${f}`, 'utf8')))
  .map((r) => ({ headword: r.headword ?? '', pos: r.pos ?? '', CEFR: r.CEFR ?? '' }));
const used = new Set(parseCsv(readFileSync('src/data/words.csv', 'utf8')).map((r) => r.en?.toLowerCase()));

const rows = [...buildCefrIndex(sources)]
  .filter(([word, e]) => !used.has(word) && (!onlyLevel || e.level === onlyLevel))
  .sort(([a, x], [b, y]) => x.level - y.level || a.localeCompare(b));

console.log('en\tlevel\tpos');
for (const [word, e] of rows) console.log(`${word}\t${e.level}\t${e.pos.join('/')}`);
console.error(`${rows.length} từ chưa dùng`);
