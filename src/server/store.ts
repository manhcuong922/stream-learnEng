import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
import type { GameSnapshot } from '../game/reducer.js';

const level = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);

export const SnapshotSchema = z.object({
  season: z.number().int().min(1),
  roundInSeason: z.number().int().min(0),
  roundNumber: z.number().int().min(0),
  leaderboard: z.array(
    z.object({ uniqueId: z.string(), nickname: z.string(), points: z.number(), lastScoredAt: z.number() }),
  ),
  giftQueue: z.array(z.object({ uniqueId: z.string(), nickname: z.string(), level, roundsLeft: z.number().int().min(1) })),
  recentWordIds: z.array(z.string()),
}) satisfies z.ZodType<GameSnapshot>;

export type LoadResult<T> =
  | { readonly kind: 'ok'; readonly value: T }
  | { readonly kind: 'missing' }
  | { readonly kind: 'invalid'; readonly error: string; readonly movedTo: string };

/**
 * Đọc JSON và parse bằng `parse`. File hỏng/không hợp lệ được đổi tên thành *.corrupt-<time>
 * để không mất dữ liệu nhưng app vẫn khởi động được.
 */
export async function loadJsonFile<T>(path: string, parse: (input: unknown) => T, now = Date.now()): Promise<LoadResult<T>> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'missing' };
    throw error;
  }
  try {
    return { kind: 'ok', value: parse(JSON.parse(text)) };
  } catch (error) {
    const movedTo = `${path}.corrupt-${now}`;
    await rename(path, movedTo);
    return { kind: 'invalid', error: error instanceof Error ? error.message : String(error), movedTo };
  }
}

/** Ghi JSON tuần tự + atomic (ghi file tạm rồi rename) để tắt app giữa chừng không làm hỏng file. */
export class JsonFileWriter {
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly path: string,
    private readonly onError: (error: unknown) => void = () => undefined,
  ) {}

  write(value: unknown): Promise<void> {
    this.chain = this.chain
      .then(async () => {
        const text = `${JSON.stringify(value, null, 2)}\n`;
        await mkdir(dirname(this.path), { recursive: true });
        const tmp = `${this.path}.tmp`;
        await writeFile(tmp, text, 'utf8');
        await rename(tmp, this.path);
      })
      .catch(this.onError);
    return this.chain;
  }

  /** Chờ mọi lần ghi đang xếp hàng xong (gọi trước khi thoát app). */
  flush(): Promise<void> {
    return this.chain;
  }
}
