import assert from 'node:assert/strict';
import test from 'node:test';
import { fromFirstPageSource, unwrapLive } from '../src/websocket/liveEnvelope.js';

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

test('同一次重跑的各個信封都套用；較新的重跑之後才到的舊信封丟掉', () => {
  const runs = new Map();
  assert.ok(unwrapLive(runs, envelope(3)));
  assert.ok(unwrapLive(runs, envelope(3)));
  assert.ok(unwrapLive(runs, envelope(4)));
  assert.equal(unwrapLive(runs, envelope(3)), null);
  assert.ok(unwrapLive(runs, envelope(4)));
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

test('分頁清單：後續頁只收送第 1 頁的那個來源的', () => {
  const firstPages = new Map();
  const applied = [];
  // 兩個來源交錯：自己請求的回包（''）與雲端推送（request）各送兩頁
  for (const [source, page] of [
    ['', 1],
    [request, 1],
    [request, 2],
    ['', 2],
  ]) {
    if (fromFirstPageSource(firstPages, 'cards dev1', page, source)) applied.push([source, page]);
  }
  assert.deepEqual(applied, [
    ['', 1],
    [request, 1],
    [request, 2],
  ]);
});

test('分頁清單：各份清單各記各的；同一來源重送第 1 頁後接著收', () => {
  const firstPages = new Map();
  assert.ok(fromFirstPageSource(firstPages, 'cards dev1', 1, ''));
  assert.ok(fromFirstPageSource(firstPages, 'cards dev2', 1, request));
  assert.ok(fromFirstPageSource(firstPages, 'cards dev1', 2, ''));
  assert.equal(fromFirstPageSource(firstPages, 'cards dev2', 2, ''), false);
  assert.ok(fromFirstPageSource(firstPages, 'cards dev2', 2, request));
  // 沒收過第 1 頁的清單，後續頁不收
  assert.equal(fromFirstPageSource(firstPages, 'cards dev3', 2, ''), false);
});
