import assert from 'node:assert/strict';
import test from 'node:test';
import { unwrapLive } from '../src/websocket/liveEnvelope.js';

// 與雲端（candyhouse-aws live layer）約定的同一個推送訊框。
const FRAME =
  '{"action":"biz3Live","request":"{\\"action\\":\\"zzFixture\\",\\"obj\\":{\\"id\\":\\"x1\\"},\\"op\\":\\"get\\"}","run":2,"reply":{"action":"zzFixture","op":"get","data":{"n":1}}}';
const request = JSON.stringify({ action: 'zzFixture', obj: { id: 'x1' }, op: 'get' });
const envelope = (run, req = request) => ({ ...JSON.parse(FRAME), request: req, run });

test('拆出來的就是原請求的回包，附上原請求字串', () => {
  assert.deepEqual(unwrapLive(new Map(), JSON.parse(FRAME)), {
    action: 'zzFixture',
    op: 'get',
    data: { n: 1 },
    liveRequest: request,
  });
});

test('同一請求的重跑依序套用', () => {
  const runs = new Map();
  assert.ok(unwrapLive(runs, envelope(2)));
  assert.ok(unwrapLive(runs, envelope(3)));
});

test('比已套用的舊或相同的重跑丟掉', () => {
  const runs = new Map();
  assert.ok(unwrapLive(runs, envelope(3)));
  assert.equal(unwrapLive(runs, envelope(2)), null);
  assert.equal(unwrapLive(runs, envelope(3)), null);
});

test('不同請求各算各的編號', () => {
  const runs = new Map();
  assert.ok(unwrapLive(runs, envelope(2)));
  assert.ok(unwrapLive(runs, envelope(2, '{"action":"zzFixture","obj":{"id":"x2"},"op":"get"}')));
});

test('新連線從頭算，第 1 次也收', () => {
  const runs = new Map();
  assert.ok(unwrapLive(runs, envelope(3)));
  assert.ok(unwrapLive(new Map(), envelope(1)));
});

test('沒有編號的信封不套用', () => {
  assert.equal(unwrapLive(new Map(), { ...JSON.parse(FRAME), run: undefined }), null);
});
