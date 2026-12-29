import assert from 'node:assert/strict';
import test from 'node:test';
import { fromFirstPageSource, joinPieces, unwrapLive } from '../src/websocket/liveEnvelope.js';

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

// 與雲端（candyhouse-aws live layer 的 split）約定的同一種片：text 依序接起來逐字等於信封。
const pieceOf = (text, index, count, id = 'q.2.1') => ({ action: 'biz3LivePiece', id, index, count, text });
const cut = (text, sizes) => {
  const texts = [];
  let at = 0;
  for (const size of sizes) texts.push(text.slice(at, (at += size)));
  return [...texts, text.slice(at)];
};

test('片的寫法：雲端送來的字串', () => {
  const sent =
    '{"action":"biz3LivePiece","id":"q.2.1","index":0,"count":1,"text":"{\\"action\\":\\"biz3Live\\",\\"request\\":\\"r\\",\\"run\\":2,\\"reply\\":{\\"n\\":1}}"}';
  assert.deepEqual(joinPieces(new Map(), JSON.parse(sent)), {
    action: 'biz3Live',
    request: 'r',
    run: 2,
    reply: { n: 1 },
  });
});

test('各片依序收齊才回信封，拆出來和一則送來的相同', () => {
  const pieces = new Map();
  const texts = cut(FRAME, [40, 70]);
  assert.equal(joinPieces(pieces, pieceOf(texts[0], 0, 3)), null);
  assert.equal(joinPieces(pieces, pieceOf(texts[1], 1, 3)), null);
  const whole = joinPieces(pieces, pieceOf(texts[2], 2, 3));
  assert.deepEqual(whole, JSON.parse(FRAME));
  assert.deepEqual(unwrapLive(new Map(), whole), unwrapLive(new Map(), JSON.parse(FRAME)));
  assert.equal(pieces.size, 0);
});

test('切在一個字的中間（代理對）也接得回來', () => {
  const frame = JSON.stringify({ action: 'biz3Live', request, run: 2, reply: { name: '鑰匙😀' } });
  const at = frame.indexOf('😀') + 1;
  // 雲端用 JSON 送出，落單的那一半寫成跳脫字元；這裡照樣經過一次 JSON
  const viaJson = (piece) => JSON.parse(JSON.stringify(piece));
  const pieces = new Map();
  assert.equal(joinPieces(pieces, viaJson(pieceOf(frame.slice(0, at), 0, 2))), null);
  assert.deepEqual(joinPieces(pieces, viaJson(pieceOf(frame.slice(at), 1, 2))), JSON.parse(frame));
});

test('兩份的片交錯送來，各接各的', () => {
  const pieces = new Map();
  const other = JSON.stringify(envelope(5, '{"action":"zzFixture","obj":{"id":"x2"},"op":"get"}'));
  const [a1, a2] = cut(FRAME, [50]);
  const [b1, b2] = cut(other, [60]);
  assert.equal(joinPieces(pieces, pieceOf(a1, 0, 2, 'a')), null);
  assert.equal(joinPieces(pieces, pieceOf(b1, 0, 2, 'b')), null);
  assert.deepEqual(joinPieces(pieces, pieceOf(a2, 1, 2, 'a')), JSON.parse(FRAME));
  assert.deepEqual(joinPieces(pieces, pieceOf(b2, 1, 2, 'b')), JSON.parse(other));
});

test('接不上前一片的整份不要；同一份從頭再送就照常收', () => {
  const pieces = new Map();
  const texts = cut(FRAME, [40, 70]);
  // 沒有第 0 片
  assert.equal(joinPieces(pieces, pieceOf(texts[1], 1, 3)), null);
  // 少了第 1 片
  assert.equal(joinPieces(pieces, pieceOf(texts[0], 0, 3)), null);
  assert.equal(joinPieces(pieces, pieceOf(texts[2], 2, 3)), null);
  assert.equal(pieces.size, 0);
  // 收到一半又從頭送
  assert.equal(joinPieces(pieces, pieceOf(texts[0], 0, 3)), null);
  assert.equal(joinPieces(pieces, pieceOf(texts[0], 0, 3)), null);
  assert.equal(joinPieces(pieces, pieceOf(texts[1], 1, 3)), null);
  assert.deepEqual(joinPieces(pieces, pieceOf(texts[2], 2, 3)), JSON.parse(FRAME));
});

test('只有一片的也收', () => {
  assert.deepEqual(joinPieces(new Map(), pieceOf(FRAME, 0, 1)), JSON.parse(FRAME));
});
