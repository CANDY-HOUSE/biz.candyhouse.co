import assert from 'node:assert/strict';
import test from 'node:test';
import { createStandingReads } from '../src/services/replySettle.js';
import { unwrapLive } from '../src/websocket/liveEnvelope.js';
import { createEventRecordingRequests } from '../src/utils/eventRecordingRequests.js';
import { loadAssistant } from './load-assistant.mjs';

const read0 = { action: 'zzFixture', cid: 'c0', op: 'getGroups' };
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
  reads.lost((message) => message !== roles);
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

test('斷線期間同樣內容再送一次、本地失敗：仍記成要重送', () => {
  const reads = createStandingReads();
  const callback = () => {};
  reads.sent(read('c1'), callback);
  reads.lost(() => true);
  const again = read('c1');
  reads.sent(again, callback);
  const resent = [];
  reads.resend((message) => resent.push(message));
  assert.deepEqual(resent, []);
  reads.lost((message) => message === again);
  reads.resend((message) => resent.push(message));
  assert.deepEqual(resent, [again]);
});

test('本地失敗只記那一筆請求：別的讀取、同樣內容後送的那一筆不受影響', () => {
  const reads = createStandingReads();
  const failed = read('c1');
  const roles = { action: 'zzFixture', op: 'getRoles' };
  reads.sent(failed);
  reads.sent(roles);
  const later = read('c1');
  reads.sent(later);
  reads.lost((message) => message === failed);
  reads.resend(() => assert.fail('resent'));
});

// 真的 hook 接上假的 React（state、ref、effect 都留著，render 可以重跑）與假的連線
function mount(t, filename, mocks, call) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'warn', () => {});
  let slots = [];
  let index = 0;
  let effects = [];
  const slot = (make) => (slots[index] ??= make()) && slots[index++];
  const changed = (a, b) => !a || !b || a.length !== b.length || a.some((value, at) => !Object.is(value, b[at]));
  const react = {
    useState(initial) {
      const state = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }));
      return [state.value, (next) => (state.value = typeof next === 'function' ? next(state.value) : next)];
    },
    useRef: (current) => slot(() => ({ current })),
    useMemo(make, deps) {
      const memo = slot(() => ({}));
      if (changed(memo.deps, deps)) Object.assign(memo, { value: make(), deps });
      return memo.value;
    },
    useCallback: (run, deps) => react.useMemo(() => run, deps),
    useEffect(run, deps) {
      const effect = slot(() => ({}));
      if (changed(effect.deps, deps)) effects.push(() => Object.assign(effect, { deps, cleanup: run() }));
    },
  };
  const socket = { sent: [], lost: [], connected: [], online: true, receive: {} };
  const manager = {
    async sendMessage(message) {
      if (!socket.online) throw new Error('Connection unavailable');
      socket.sent.push(message);
    },
    deliverLocal: (reply) => socket.receive[reply.action]?.(reply),
    onSocketLost: (listener) => socket.lost.push(listener),
    onConnectionIdChange: (listener) => socket.connected.push(listener),
    isQueued: () => false,
    dropQueued() {},
  };
  const toasts = [];
  const failure = loadAssistant('src/services/operationFailure.js');
  failure.setFailureReporter((scope, error) => toasts.push([scope, error.code ?? error.message]));
  const module = loadAssistant(filename, {
    react,
    'src/services/operationFailure': failure,
    'src/websocket/WebSocketManager.ts': { __esModule: true, default: manager },
    'src/hooks/useWebSocket.ts': {
      useWebSocket: (action, handler) => (socket.receive[action] = handler),
      sendMessage: (message) => manager.sendMessage(message),
    },
    ...mocks,
  });
  const render = () => {
    index = 0;
    const result = call(module);
    effects.splice(0).forEach((run) => run());
    return result;
  };
  // 換一條連線：先通知連線沒了，再通知新的連線
  const reconnect = () => {
    socket.lost.forEach((listener) => listener(false));
    socket.connected.forEach((listener) => listener());
  };
  return { socket, toasts, render, reconnect, settled: () => t.mock.timers.runAll() };
}
const turn = () => new Promise((resolve) => setImmediate(resolve));
const live = (request, replyFields) => pushed(request, { action: request.action, op: request.op, ...replyFields });

test('useCallbacks 的 read：離線時送不出去的常駐讀取，連上後重送一次', async (t) => {
  const { socket, render, settled } = mount(t, 'src/hooks/useCallbacks.js', {}, (module) => module.useCallbacks());
  const { read, settleReply } = render();
  socket.receive.zzFixture = (reply) => settleReply(reply, 'fixture');
  const got = [];
  socket.online = false;
  read(read0, (res) => got.push(res.code ?? res.data));
  await turn();
  socket.online = true;
  socket.connected.forEach((listener) => listener());
  assert.deepEqual(socket.sent, [read0]);
  settleReply(reply({ success: true, data: 'list' }), 'fixture');
  assert.deepEqual(got, ['offline', 'list']);
  // 送達了：再換通知也不重送
  socket.connected.forEach((listener) => listener());
  assert.equal(socket.sent.length, 1);
  settled();
});

test('useCallbacks 的 read：斷線期間重送也失敗的，下一條連線再送', async (t) => {
  const { socket, render, reconnect, settled } = mount(t, 'src/hooks/useCallbacks.js', {}, (module) =>
    module.useCallbacks()
  );
  const { read, settleReply } = render();
  socket.receive.zzFixture = (reply) => settleReply(reply, 'fixture');
  read(read0, () => {});
  settleReply(reply({ success: true }), 'fixture');
  socket.online = false;
  reconnect();
  await turn();
  assert.equal(socket.sent.length, 1);
  socket.online = true;
  socket.connected.forEach((listener) => listener());
  assert.deepEqual(socket.sent, [read0, read0]);
  settled();
});

test('useCallbacks 的 read：30 秒沒有回包的常駐讀取，下一條連線重送', (t) => {
  const { socket, render, settled } = mount(t, 'src/hooks/useCallbacks.js', {}, (module) => module.useCallbacks());
  const { read } = render();
  read(read0, () => {});
  settled();
  socket.connected.forEach((listener) => listener());
  assert.deepEqual(socket.sent, [read0, read0]);
});

const callbacks = (t) => {
  const mounted = mount(t, 'src/hooks/useCallbacks.js', {}, (module) => module.useCallbacks());
  const api = mounted.render();
  mounted.socket.receive.zzFixture = (res) => api.settleReply(res, 'fixture');
  return { ...mounted, ...api, receive: (res) => mounted.socket.receive.zzFixture(res) };
};

test('已經讀到資料的常駐讀取，重送沒送達（又斷線、逾時）：callback 不收失敗、不提示，下一條連線再送', async (t) => {
  const { socket, toasts, read: send, receive, reconnect, settled } = callbacks(t);
  const got = [];
  send(read0, (res) => got.push(res.code ?? res.data));
  receive(reply({ success: true, data: 'list' }));
  socket.online = false;
  reconnect();
  await turn();
  socket.online = true;
  reconnect();
  settled();
  await turn();
  assert.deepEqual(got, ['list']);
  reconnect();
  receive(reply({ success: true, data: 'new' }));
  settled();
  await turn();
  assert.deepEqual(got, ['list', 'new']);
  assert.deepEqual(socket.sent, [read0, read0, read0]);
  assert.deepEqual(toasts, []);
});

test('雲端還沒答過的常駐讀取（第一次就送不出去）：重送又沒送達照樣交失敗（不再提示），之後重送成功的回包交給同一個 callback', async (t) => {
  const { socket, toasts, read: send, receive, reconnect, settled } = callbacks(t);
  const got = [];
  socket.online = false;
  send(read0, (res) => got.push(res.code ?? res.data));
  await turn();
  reconnect();
  await turn();
  assert.deepEqual(got, ['offline', 'offline']);
  socket.online = true;
  reconnect();
  receive(reply({ success: true, data: 'list' }));
  settled();
  await turn();
  assert.deepEqual(got, ['offline', 'offline', 'list']);
  assert.deepEqual(toasts, [['fixture', 'offline']]);
});

test('雲端還沒答過的常駐讀取（回包到之前連線沒了）：重送逾時要交失敗，不讓畫面一直等；下一條連線再送', async (t) => {
  const { socket, toasts, read: send, receive, reconnect, settled } = callbacks(t);
  const got = [];
  send(read0, (res) => got.push(res.code ?? res.data));
  socket.lost.forEach((listener) => listener(false));
  await turn();
  assert.deepEqual(got, ['offline']);
  socket.connected.forEach((listener) => listener());
  settled();
  await turn();
  assert.deepEqual(got, ['offline', 'timeout']);
  reconnect();
  receive(reply({ success: true, data: 'list' }));
  assert.deepEqual(got, ['offline', 'timeout', 'list']);
  assert.deepEqual(socket.sent, [read0, read0, read0]);
  settled();
  assert.deepEqual(toasts, [['fixture', 'offline']]);
});

test('被下一筆取代的常駐讀取：它的重送逾時不交給畫面；現在這一筆還沒答過，逾時只回報一次', async (t) => {
  const { socket, read: send, settleReply, reconnect, settled } = callbacks(t);
  const got = [];
  const done = (res) => got.push(res.code ?? res.data);
  socket.receive.zzFixture = (res) => settleReply(res, 'fixture');
  const first = read('c1');
  const second = read('c2');
  send(first, done);
  socket.receive.zzFixture(reply({ success: true, data: 'c1' }));
  reconnect();
  send(second, done);
  settled();
  await turn();
  assert.deepEqual(got, ['c1', 'timeout']);
});

test('沒帶 callback 的常駐讀取，雲端還沒答過：重送逾時的失敗交給該 action 的訊息處理；答過之後的重送逾時不交', async (t) => {
  const { socket, toasts, read: send, settleReply, reconnect, settled } = callbacks(t);
  const got = [];
  socket.receive.zzFixture = (res) => {
    settleReply(res, 'fixture');
    got.push(res.code ?? res.data);
  };
  send(read0);
  reconnect();
  await turn();
  assert.deepEqual(got, []);
  settled();
  await turn();
  assert.deepEqual(got, ['timeout']);
  reconnect();
  socket.receive.zzFixture(reply({ success: true, data: 'list' }));
  reconnect();
  settled();
  await turn();
  assert.deepEqual(got, ['timeout', 'list']);
  reconnect();
  assert.deepEqual(socket.sent, [read0, read0, read0, read0, read0]);
  assert.deepEqual(toasts, []);
  settled();
});

test('重送的請求雲端回了失敗：是回包，照常交給 callback；之後重送沒送達，畫面留著雲端給的失敗', async (t) => {
  const { socket, toasts, read: send, receive, reconnect, settled } = callbacks(t);
  const got = [];
  send(read0, (res) => got.push(res.code ?? res.data));
  receive(reply({ success: true, data: 'list' }));
  reconnect();
  receive(reply({ success: false, code: 403 }));
  assert.deepEqual(got, ['list', 403]);
  reconnect();
  settled();
  await turn();
  assert.deepEqual(got, ['list', 403]);
  reconnect();
  assert.equal(socket.sent.length, 4);
  assert.deepEqual(toasts, []);
  settled();
});

test('只有推送答過的常駐讀取也算答過；同一種讀取換了內容再讀，新的還沒答過，舊的畫面已經不看', () => {
  const reads = createStandingReads();
  const first = read('c1');
  reads.sent(first);
  reads.answer(reply({ success: true, requestId: 7 }));
  reads.answer(pushed(read('c0'), reply({ data: [1] })));
  reads.answer(pushed(first, reply({ success: false })));
  reads.answer({ ...reply({ success: false }), local: true, request: first });
  assert.equal(reads.answered(first), false);
  reads.answer(pushed(first, reply({ data: [1] })));
  assert.equal(reads.answered(first), true);
  reads.sent(first);
  assert.equal(reads.answered(first), true);
  const next = read('c1');
  reads.sent(next);
  assert.equal(reads.answered(next), false);
  assert.equal(reads.answered(first), true);
  assert.equal(reads.answered(read('c9')), false);
});

test('useCallbacks 的 read 回傳 release：之後的推送不收、換了連線不重送', (t) => {
  const { socket, read, stalePush, receive, reconnect, settled } = callbacks(t);
  const got = [];
  const release = read(read0, (res) => got.push(res.data));
  receive(reply({ success: true, data: 'list' }));
  receive(live(read0, { success: true, data: 'pushed' }));
  release();
  receive(live(read0, { success: true, data: 'after release' }));
  assert.equal(stalePush(live(read0, { success: true })), true);
  reconnect();
  assert.deepEqual(got, ['list', 'pushed']);
  assert.deepEqual(socket.sent, [read0]);
  settled();
});

test('release：同一個畫面重讀過（內容相同）一樣放掉；已經換成別的內容的那一筆不動', (t) => {
  const { read: send, receive, settled } = callbacks(t);
  const got = [];
  const release = send(read('c1'), () => got.push('first'));
  send(read('c1'), (res) => got.push(res.data));
  release();
  receive(live(read('c1'), { success: true, data: 'reread' }));
  const releaseOld = send(read('c1'), () => {});
  send(read('c2'), (res) => got.push(res.data));
  releaseOld();
  receive(live(read('c2'), { success: true, data: 'c2' }));
  assert.deepEqual(got, ['c2']);
  settled();
});

test('用 request 發的請求：回包標了 live 就成為常駐讀取，推送交給同一個 callback、換了連線重送；沒標的不收推送、不重送', (t) => {
  const { socket, request, receive, reconnect, settled } = callbacks(t);
  const got = [];
  const once = { action: 'zzFixture', op: 'getRoles' };
  request(read0, (res) => got.push(res.data));
  request(once, (res) => got.push(res.data));
  receive(reply({ success: true, live: true, data: 'list' }));
  receive({ action: 'zzFixture', op: 'getRoles', success: true, data: 'roles' });
  receive(live(read0, { success: true, data: 'pushed' }));
  receive(live(once, { success: true, data: 'not standing' }));
  reconnect();
  assert.deepEqual(got, ['list', 'roles', 'pushed']);
  assert.deepEqual(socket.sent, [read0, once, read0]);
  settled();
});

test('回包標了 live 的請求比現在這一筆早送出（回包晚到）：不取代現在這一筆', (t) => {
  const { request, read: send, receive, settled } = callbacks(t);
  const got = [];
  request({ ...read('c1'), requestId: 1 }, () => got.push('early'));
  send(read('c2'), (res) => got.push(res.data));
  receive(reply({ success: true, data: 'c2' }));
  receive(reply({ success: true, live: true, requestId: 1 }));
  receive(live(read('c2'), { success: true, data: 'c2 pushed' }));
  assert.deepEqual(got, ['c2', 'early', 'c2 pushed']);
  settled();
});

// utils/eventRecordingRequests 只有帶編號的 request；常駐讀取不在這一層
test('eventRecordingRequests 沒有 read；request 帶編號，回包照編號對，不帶編號的回包與推送不收', async () => {
  const sent = [];
  const api = createEventRecordingRequests(async (message) => sent.push(message), 'zzFixture', 1000);
  assert.equal(api.read, undefined);
  const numbered = api.request('items', { ids: [3] });
  assert.equal(typeof sent[0].requestId, 'number');
  api.handle({ action: 'zzFixture', op: 'items', success: true, data: 'nobody waits' });
  api.handle(pushed({ action: 'zzFixture', op: 'items' }, { action: 'zzFixture', op: 'items', data: 'pushed' }));
  api.handle({ action: 'zzFixture', op: 'items', success: true, data: 'c', requestId: sent[0].requestId });
  assert.equal((await numbered).data, 'c');
});

// 市集與紅外線作品的常駐讀取走 useCallbacks 的 read
const market = (t) => mount(t, 'src/api/useMarket.js', {}, (module) => module.default());
const PAYMENT = 'biz3ManagePayment';

test('useMarket 的常駐讀取：不帶編號，回包與推送都交給 apply；換了連線重送，推送繼續收', async (t) => {
  const { socket, render, reconnect, settled } = market(t);
  const got = [];
  render().listSales((res) => got.push(res.data));
  assert.equal(JSON.stringify(socket.sent[0]), `{"action":"${PAYMENT}","op":"marketSalesList"}`);
  const receive = socket.receive[PAYMENT];
  receive({ action: PAYMENT, op: 'marketSalesList', success: true, data: 'own' });
  receive(live(socket.sent[0], { success: true, data: 'pushed' }));
  receive(live(socket.sent[0], { success: false }));
  reconnect();
  assert.equal(socket.sent.length, 2);
  assert.equal(socket.sent[1], socket.sent[0]);
  receive({ action: PAYMENT, op: 'marketSalesList', success: true, data: 'again' });
  receive(live(socket.sent[0], { success: true, data: 'pushed after reconnect' }));
  await turn();
  assert.deepEqual(got, ['own', 'pushed', 'again', 'pushed after reconnect']);
  settled();
});

test('useMarket：signal 中止後回包與推送都不再交給 apply、換了連線不重送；帶編號的請求照編號對', async (t) => {
  const { socket, render, reconnect, settled } = market(t);
  const api = render();
  const controller = new AbortController();
  const got = [];
  api.listOrders((res) => got.push(res), controller.signal);
  const seller = api.getSeller();
  controller.abort();
  const receive = socket.receive[PAYMENT];
  receive({ action: PAYMENT, op: 'marketOrderList', success: true, data: 1 });
  receive(live(socket.sent[0], { success: true, data: 2 }));
  receive({
    action: PAYMENT,
    op: 'marketSellerStatus',
    success: true,
    data: 'seller',
    requestId: socket.sent[1].requestId,
  });
  assert.equal((await seller).data, 'seller');
  assert.deepEqual(got, []);
  // 中止的那一筆不再記：換了連線不重送
  const sentBefore = socket.sent.length;
  reconnect();
  assert.equal(socket.sent.length, sentBefore);
  settled();
});

test('useMarket：apply 拋出的例外（async 的也算）不往外丟，照樣回報', async (t) => {
  const { socket, toasts, render, settled } = market(t);
  t.mock.method(console, 'error', () => {});
  render().listOrders(async () => {
    throw new Error('apply failed');
  });
  socket.receive[PAYMENT]({ action: PAYMENT, op: 'marketOrderList', success: true });
  await turn();
  assert.deepEqual(toasts, [['api/useMarket.marketOrderList', 'apply failed']]);
  settled();
});

test('useIrWork 的常駐讀取：換了連線重送；同一個 op 帶編號的翻頁不受影響', async (t) => {
  const { socket, toasts, render, reconnect, settled } = mount(t, 'src/api/useIrWork.js', {}, (module) =>
    module.default()
  );
  const IR = 'biz3IRRemote';
  const api = render();
  const got = [];
  api.listIrShop(20, (res) => got.push(res.data));
  const more = api.listIrShopMore('c', 20);
  assert.equal(JSON.stringify(socket.sent[0]), `{"action":"${IR}","op":"irShop","limit":20}`);
  const receive = socket.receive[IR];
  receive({ action: IR, op: 'irShop', success: true, data: 'page 2', requestId: socket.sent[1].requestId });
  receive({ action: IR, op: 'irShop', success: true, data: 'page 1' });
  assert.equal((await more).data, 'page 2');
  reconnect();
  assert.equal(socket.sent[2], socket.sent[0]);
  receive(live(socket.sent[0], { success: true, data: 'pushed' }));
  // 別的 hook（遙控器）不帶編號的回包不是這裡的
  receive({ action: IR, op: 'getRemoteList', success: false, code: 500 });
  await turn();
  assert.deepEqual(got, ['page 1', 'pushed']);
  settled();
  assert.deepEqual(toasts, []);
});

// IC 卡／暗証番号的整份清單：useCallbacks 的 read；「讀過沒有」只看整份清單那一筆請求自己的回包
function authData(t) {
  const AUTH = 'biz3ManageAccessCtlAuthData';
  const world = {
    gManageDevice: { companyDevices: [], devicesLoaded: true, filteredAccessControlDevices: [] },
    gStripe: { customerInfo: { companyID: 'c1' } },
  };
  const readers = (...ids) =>
    (world.gManageDevice.filteredAccessControlDevices = ids.map((deviceUUID) => ({ deviceUUID })));
  const mounted = mount(
    t,
    'src/api/useManageAuthData.js',
    {
      'src/hooks/useOperateIoT': { __esModule: true, default: () => ({ sendCmd() {} }) },
      'src/hooks/useIotCallbackRegistry': { registerIotCallback() {} },
      'src/services/cloudCallback': {},
      'src/services/peripheralSettings': {},
      'src/constants/gConfig': { gConfig: { sesameTouchProAuthType: {}, cmdCode: {} } },
      'lodash/debounce': (run) => run,
    },
    (module) => module.useManageAuthData(world.gManageDevice, world.gStripe)
  );
  const receive = (fields) => mounted.socket.receive[AUTH]({ action: AUTH, success: true, ...fields });
  const whole = (op) => mounted.socket.sent.filter((message) => message.op === op && message.obj.devices.includes(','));
  return { ...mounted, world, readers, receive, whole };
}

test('單台重讀成功不算整份清單讀過：之後進卡片頁仍讀整份清單', (t) => {
  const { socket, render, readers, receive, whole, settled } = authData(t);
  readers('A', 'B');
  render().fetchNfcCards(['A']);
  assert.equal(socket.sent[0].obj.devices, 'A');
  receive({ op: 'getCards' });
  assert.equal(render().cardsRead, false);
  render().fetchNfcCards();
  assert.equal(whole('getCards').length, 1);
  assert.equal(whole('getCards')[0].obj.devices, 'A,B');
  // 發過了：兩個頁面同時掛上也只送一次
  render().fetchNfcCards();
  assert.equal(whole('getCards').length, 1);
  receive({ op: 'getCards' });
  assert.equal(render().cardsRead, true);
  assert.equal(render().passcodesRead, false);
  settled();
});

test('整份清單讀取失敗：不算讀過，下次進頁面再讀', (t) => {
  const { render, readers, receive, whole, settled } = authData(t);
  readers('A', 'B');
  render().fetchPasscodes();
  receive({ op: 'getPasscodes', success: false, code: 500 });
  assert.equal(render().passcodesRead, false);
  render().fetchPasscodes();
  assert.equal(whole('getPasscodes').length, 2);
  settled();
});

test('整份清單：換了連線由 useCallbacks 重送一次；認證機器數量變了照新的再讀，先前那一筆的推送不收', (t) => {
  const { socket, render, reconnect, readers, receive, whole, settled } = authData(t);
  readers('A', 'B');
  render().fetchNfcCards();
  receive({ op: 'getCards' });
  const first = whole('getCards')[0];
  reconnect();
  assert.deepEqual(whole('getCards'), [first, first]);
  receive({ op: 'getCards' });
  const page = (deviceUUID, cardID) => ({
    op: 'pubCardLinkedIDs',
    success: true,
    data: { deviceUUID, page: 1, list: [{ cardID }] },
  });
  socket.receive[first.action](live(first, page('A', 'pushed')));
  assert.deepEqual(
    render().nfcCards.map((card) => card.cardID),
    ['pushed']
  );
  readers('A', 'B', 'C');
  render();
  assert.equal(whole('getCards').at(-1).obj.devices, 'A,B,C');
  socket.receive[first.action](live(first, page('A', 'stale')));
  socket.receive[first.action](live(whole('getCards').at(-1), page('B', 'current')));
  assert.deepEqual(
    render().nfcCards.map((card) => card.cardID),
    ['pushed', 'current']
  );
  settled();
});
