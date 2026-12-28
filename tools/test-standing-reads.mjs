import assert from 'node:assert/strict';
import test from 'node:test';
import { createStandingReads } from '../src/services/replySettle.js';
import { unwrapLive } from '../src/websocket/liveEnvelope.js';
import { createEventRecordingRequests } from '../src/utils/eventRecordingRequests.js';

const read = (cid) => ({ action: 'zzFixture', cid, op: 'getGroups' });
const pushed = (request, reply) =>
  unwrapLive(new Map(), { action: 'biz3Live', request: JSON.stringify(request), run: 1, reply });
const reply = (fields) => ({ action: 'zzFixture', op: 'getGroups', ...fields });

test('推送的回包交給最後送出的那一筆的 callback', () => {
  const reads = createStandingReads();
  const callback = () => {};
  reads.sent(read('c1'), callback);
  const push = pushed(read('c1'), reply({ data: [1] }));
  assert.equal(reads.stale(push), false);
  assert.equal(reads.callback(push), callback);
});

test('同樣內容再送一次（第一頁又讀一次）：之後的推送交給後送的那個 callback；別的 op 的請求不影響', () => {
  const reads = createStandingReads();
  const first = () => {};
  const again = () => {};
  reads.sent(read('c1'), first);
  reads.sent(read('c1'), again);
  reads.sent({ action: 'zzFixture', op: 'getRoles' }, () => {});
  assert.equal(reads.callback(pushed(read('c1'), reply({ data: [1] }))), again);
});

test('同一個 action + op 換了內容：先前那一筆的推送不收', () => {
  const reads = createStandingReads();
  reads.sent(read('c1'), () => {});
  reads.sent(read('c2'), () => {});
  const push = pushed(read('c1'), reply({ data: [1] }));
  assert.equal(reads.stale(push), true);
  assert.equal(reads.callback(push), undefined);
});

test('沒送過的讀取，推送不收', () => {
  const reads = createStandingReads();
  assert.equal(reads.stale(pushed(read('c1'), reply({ data: [1] }))), true);
});

test('推送的失敗回包不收', () => {
  const reads = createStandingReads();
  reads.sent(read('c1'), () => {});
  const push = pushed(read('c1'), reply({ success: false, code: 500 }));
  assert.equal(reads.stale(push), true);
  assert.equal(reads.callback(push), undefined);
});

test('不是推送的回包：不算該丟的，也不經這裡交給 callback', () => {
  const reads = createStandingReads();
  reads.sent(read('c1'), () => {});
  assert.equal(reads.stale(reply({ success: false })), false);
  assert.equal(reads.callback(reply({ data: [1] })), undefined);
});

test('分頁送的清單：每一頁用原請求的 op 問，callback 只給原請求自己的回包', () => {
  const reads = createStandingReads();
  reads.sent(read('c1'), () => {});
  const page = pushed(read('c1'), { action: 'zzFixture', op: 'pubGroups', data: { page: 1 } });
  assert.equal(reads.stale(page, 'getGroups'), false);
  assert.equal(reads.callback(page), undefined);
  assert.equal(reads.stale(pushed(read('c0'), page), 'getGroups'), true);
});

test('連線沒了：記下的讀取換了連線後各重送一次；還在排隊的、之後才送的不重送', () => {
  const reads = createStandingReads();
  const groups = read('c1');
  const roles = { action: 'zzFixture', op: 'getRoles' };
  const keys = { action: 'zzFixture', op: 'getKeys' };
  const callback = () => {};
  reads.sent(groups, callback);
  reads.sent(roles);
  reads.lost((message) => message === roles);
  reads.sent(keys);
  const resent = [];
  const send = (message, cb) => {
    resent.push([message, cb]);
    reads.sent(message, cb);
  };
  reads.resend(send);
  assert.deepEqual(resent, [[groups, callback]]);
  reads.resend(send);
  assert.equal(resent.length, 1);
  assert.equal(reads.callback(pushed(groups, reply({ data: [1] }))), callback);
});

test('登出：記下的讀取作廢，不重送，推送不收', () => {
  const reads = createStandingReads();
  reads.sent(read('c1'), () => {});
  reads.lost(() => false);
  reads.clear();
  reads.resend(() => assert.fail('resent'));
  assert.equal(reads.stale(pushed(read('c1'), reply({ data: [1] }))), true);
});

// utils/eventRecordingRequests 的 read：不帶編號、內容固定，回包與推送交給同一個 apply
const requests = () => {
  const sent = [];
  const api = createEventRecordingRequests(async (message) => sent.push(message), 'zzFixture', 1000);
  return { api, sent };
};
const turn = () => new Promise((resolve) => setImmediate(resolve));

test('read 送出的請求內容固定、不帶編號；request 帶編號', () => {
  const { api, sent } = requests();
  api.read('list', { limit: 20, cursor: undefined }, () => {});
  api.read('list', { limit: 20, cursor: undefined }, () => {});
  api.request('list', { cursor: 'c' });
  assert.equal(JSON.stringify(sent[0]), '{"action":"zzFixture","op":"list","limit":20}');
  assert.equal(JSON.stringify(sent[1]), JSON.stringify(sent[0]));
  assert.equal(typeof sent[2].requestId, 'number');
  api.dispose();
});

test('read 的回包與之後的推送都交給 apply；推送不結算等待中的請求', async () => {
  const { api, sent } = requests();
  const got = [];
  api.read('list', {}, (res) => got.push(res.data));
  api.handle(pushed(sent[0], { action: 'zzFixture', op: 'list', success: true, data: 'pushed early' }));
  api.handle({ action: 'zzFixture', op: 'list', success: true, data: 'own' });
  await turn();
  api.handle(pushed(sent[0], { action: 'zzFixture', op: 'list', success: true, data: 'pushed' }));
  api.handle(pushed(sent[0], { action: 'zzFixture', op: 'list', success: false }));
  api.handle(pushed({ ...sent[0], limit: 1 }, { action: 'zzFixture', op: 'list', success: true, data: 'stale' }));
  await turn();
  assert.deepEqual(got, ['pushed early', 'own', 'pushed']);
});

test('不帶編號的回包只對 read 的請求，先發的先對；帶編號的照編號', async () => {
  const { api, sent } = requests();
  const got = [];
  api.read('items', { ids: [1] }, (res) => got.push(['first', res.data]));
  api.read('items', { ids: [2] }, (res) => got.push(['second', res.data]));
  const numbered = api.request('items', { ids: [3] });
  api.handle({ action: 'zzFixture', op: 'items', success: true, data: 'a' });
  api.handle({ action: 'zzFixture', op: 'items', success: true, data: 'b' });
  api.handle({ action: 'zzFixture', op: 'items', success: true, data: 'c', requestId: sent[2].requestId });
  api.handle({ action: 'zzFixture', op: 'items', success: true, data: 'nobody waits' });
  assert.equal((await numbered).data, 'c');
  assert.deepEqual(got, [
    ['first', 'a'],
    ['second', 'b'],
  ]);
});

test('signal 中止後，回包與推送都不再交給 apply', async () => {
  const { api, sent } = requests();
  const controller = new AbortController();
  const got = [];
  api.read('list', {}, (res) => got.push(res), controller.signal);
  controller.abort();
  api.handle(pushed(sent[0], { action: 'zzFixture', op: 'list', success: true, data: 1 }));
  await turn();
  assert.deepEqual(got, []);
});

test('apply 拋出的例外不往外丟', async () => {
  const { api, sent } = requests();
  const error = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);
  try {
    api.read('list', {}, () => {
      throw new Error('apply failed');
    });
    api.handle(pushed(sent[0], { action: 'zzFixture', op: 'list', success: true }));
    api.dispose();
    await turn();
  } finally {
    console.error = error;
  }
  assert.deepEqual(
    logged.map(([logError]) => logError.message),
    ['apply failed', 'apply failed']
  );
});
