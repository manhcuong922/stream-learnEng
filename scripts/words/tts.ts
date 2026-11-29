// Sinh sẵn file đọc đáp án: web/audio/words/<từ>.mp3 (giọng Microsoft Edge TTS).
// Dùng: npm run words:tts            (chỉ sinh file còn thiếu)
//       npm run words:tts -- --force (sinh lại tất cả)
// Đổi giọng: TTS_VOICE=en-GB-RyanNeural npm run words:tts -- --force
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const OUT_DIR = join('web', 'audio', 'words');
const VOICE = process.env.TTS_VOICE ?? 'en-US-AriaNeural';
const WORKERS = 4;
const RETRIES = 2;
const MIN_BYTES = 1000;
const force = process.argv.includes('--force');

const { words } = JSON.parse(readFileSync('src/data/words.json', 'utf8')) as { words: { en: string }[] };
mkdirSync(OUT_DIR, { recursive: true });

const fileFor = (en: string) => join(OUT_DIR, `${en}.mp3`);
const todo = words.map((w) => w.en).filter((en) => force || !existsSync(fileFor(en)) || statSync(fileFor(en)).size < MIN_BYTES);
console.log(`🔊 Giọng ${VOICE}: ${todo.length}/${words.length} từ cần sinh`);

async function synthesize(tts: MsEdgeTTS, text: string): Promise<Buffer> {
  const { audioStream } = tts.toStream(text);
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    audioStream.on('data', (c: Buffer) => chunks.push(c));
    audioStream.on('error', reject);
    audioStream.on('close', () => resolve(Buffer.concat(chunks)));
  });
}

let done = 0;
const failed: string[] = [];

async function worker(queue: string[]): Promise<void> {
  let tts: MsEdgeTTS | null = null;
  for (let en = queue.shift(); en !== undefined; en = queue.shift()) {
    let ok = false;
    for (let attempt = 0; attempt <= RETRIES && !ok; attempt++) {
      try {
        if (!tts) {
          tts = new MsEdgeTTS();
          await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
        }
        const audio = await synthesize(tts, en);
        if (audio.length < MIN_BYTES) throw new Error(`audio quá ngắn (${audio.length} bytes)`);
        writeFileSync(fileFor(en), audio);
        ok = true;
      } catch (error) {
        tts?.close();
        tts = null;
        if (attempt === RETRIES) console.error(`  ❌ ${en}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (!ok) failed.push(en);
    done++;
    if (done % 50 === 0 || done === todo.length) console.log(`  ${done}/${todo.length}`);
  }
  tts?.close();
}

const queue = [...todo];
await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length) }, () => worker(queue)));

if (failed.length > 0) {
  console.error(`⚠️  ${failed.length} từ lỗi: ${failed.join(', ')} — chạy lại lệnh để thử tiếp`);
  process.exit(1);
}
console.log(`✅ Xong. File ở ${OUT_DIR}`);
