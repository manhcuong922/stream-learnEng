import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { mapChat, mapGift } from './map.js';

const fixture = JSON.parse(readFileSync(new URL('../../../tests/fixtures/tiktok-events.json', import.meta.url), 'utf8')) as {
  chat: unknown[];
  gift: unknown[];
};

describe('mapChat', () => {
  test('maps a v3 chat message to ChatComment', () => {
    expect(mapChat(fixture.chat[0], 5000)).toEqual({
      msgId: '7400000000000000001',
      uniqueId: 'lan.nguyen',
      nickname: 'Lan 🌸',
      text: 'hot',
      receivedAt: 5000,
      createTime: 1764400000123,
    });
  });

  test('falls back to receivedAt when createTime is missing and to uniqueId when nickname is empty', () => {
    expect(mapChat(fixture.chat[2], 7000)).toMatchObject({ nickname: 'no_time', createTime: 7000 });
  });

  test('returns null when the message has no user', () => {
    expect(mapChat(fixture.chat[3], 1)).toBeNull();
  });

  test.each([null, undefined, 42, 'x', {}])('returns null for garbage input %j', (raw) => {
    expect(mapChat(raw, 1)).toBeNull();
  });
});

describe('mapGift', () => {
  test('skips a streakable gift while the streak is in progress (avoid counting twice)', () => {
    expect(mapGift(fixture.gift[0], 1)).toBeNull();
  });

  test('emits a streakable gift once at streak end with the final repeatCount', () => {
    expect(mapGift(fixture.gift[1], 9000)).toEqual({
      uniqueId: 'minh99',
      nickname: 'Minh',
      diamondCount: 1,
      repeatCount: 5,
      receivedAt: 9000,
    });
  });

  test('emits a non-streak gift immediately', () => {
    expect(mapGift(fixture.gift[2], 1)).toMatchObject({ uniqueId: 'lan.nguyen', diamondCount: 30, repeatCount: 1 });
  });

  test('supports the legacy giftDetails shape', () => {
    expect(mapGift(fixture.gift[3], 1)).toMatchObject({ uniqueId: 'old', diamondCount: 100 });
  });

  test.each([null, {}, { user: { uniqueId: 'a' } }])('returns null for incomplete input %j', (raw) => {
    expect(mapGift(raw, 1)).toBeNull();
  });
});
