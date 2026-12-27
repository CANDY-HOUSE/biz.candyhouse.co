import assert from 'node:assert/strict';
import test from 'node:test';
import { settle } from '../src/services/replySettle.js';
import { unwrapLive } from '../src/websocket/liveEnvelope.js';

const message = { action: 'zzFixture', obj: { id: 'x1' }, op: 'get' };
const waiting = () => [{ message, callback() {} }];
const pushed = (reply) =>
  unwrapLive(new Map(), { action: 'biz3Live', request: JSON.stringify(message), run: 1, reply });

test('雲端回包對上等待中的請求並取走', () => {
  const pending = waiting();
  const { entry, failed } = settle(pending, { action: 'zzFixture', op: 'get', data: { n: 1 } });
  assert.equal(entry.message, message);
  assert.equal(failed, false);
  assert.equal(pending.length, 0);
});

test('雲端回的失敗要提示', () => {
  assert.equal(settle(waiting(), { action: 'zzFixture', op: 'get', success: false }).failed, true);
});

test('推送的回包不結算等待中的同一條請求', () => {
  const pending = waiting();
  const { entry } = settle(pending, pushed({ action: 'zzFixture', op: 'get', data: { n: 2 } }));
  assert.equal(entry, null);
  assert.equal(pending.length, 1);
});

test('推送的失敗回包不結算、也不提示失敗', () => {
  const pending = waiting();
  assert.deepEqual(settle(pending, pushed({ action: 'zzFixture', op: 'get', success: false })), {
    entry: null,
    failed: false,
  });
  assert.equal(pending.length, 1);
});
