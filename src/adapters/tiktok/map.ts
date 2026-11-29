import { z } from 'zod';
import type { ChatComment, GiftReceived } from '../../game/types.js';

// Dịch event của tiktok-live-connector (kiểu tiktok-live-proto/v3) sang kiểu nội bộ ngay tại biên.
// Validate lỏng bằng zod: dữ liệu từ TikTok không đáng tin, thiếu trường thì bỏ event thay vì crash.

const userSchema = z.object({
  uniqueId: z.string().min(1),
  nickname: z.string().optional(),
});

const commonSchema = z
  .object({
    msgId: z.union([z.string(), z.number()]).optional(),
    createTime: z.union([z.string(), z.number()]).optional(),
  })
  .optional();

const chatSchema = z.object({
  common: commonSchema,
  user: userSchema,
  content: z.string().optional(),
  comment: z.string().optional(),
});

const giftSchema = z.object({
  common: commonSchema,
  user: userSchema,
  repeatCount: z.number().optional(),
  repeatEnd: z.union([z.number(), z.boolean()]).optional(),
  gift: z.object({ diamondCount: z.number(), type: z.number().optional() }).optional(),
  giftDetails: z.object({ diamondCount: z.number(), giftType: z.number().optional() }).optional(),
});

export function mapChat(raw: unknown, receivedAt: number): ChatComment | null {
  const parsed = chatSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { common, user, content, comment } = parsed.data;
  const createTime = Number(common?.createTime);

  return {
    msgId: String(common?.msgId ?? `${receivedAt}-${user.uniqueId}`),
    uniqueId: user.uniqueId,
    nickname: user.nickname || user.uniqueId,
    text: content ?? comment ?? '',
    receivedAt,
    createTime: Number.isFinite(createTime) && createTime > 0 ? createTime : receivedAt,
  };
}

/** Trả null khi quà streak (type 1) còn đang chạy — chỉ tính 1 lần lúc repeatEnd. */
export function mapGift(raw: unknown, receivedAt: number): GiftReceived | null {
  const parsed = giftSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { user, repeatCount, repeatEnd, gift, giftDetails } = parsed.data;

  const diamondCount = gift?.diamondCount ?? giftDetails?.diamondCount;
  if (diamondCount === undefined) return null;

  const giftType = gift?.type ?? giftDetails?.giftType;
  if (giftType === 1 && !repeatEnd) return null;

  return {
    uniqueId: user.uniqueId,
    nickname: user.nickname || user.uniqueId,
    diamondCount,
    repeatCount: Math.max(1, repeatCount ?? 1),
    receivedAt,
  };
}
