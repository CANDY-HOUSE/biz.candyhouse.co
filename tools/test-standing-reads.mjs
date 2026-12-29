import assert from 'node:assert/strict';
import test from 'node:test';
import { createListRefresh } from '../src/services/listRefresh.js';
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

test('雲端拆成幾份的讀取（parts）：推送帶的是那一份的原文，任何一份的都交給這一筆的 callback；不在裡面的不收', () => {
  const reads = createStandingReads();
  const callback = () => {};
  const whole = read('c1,c2');
  reads.sent(whole, callback, [read('c1'), read('c2')]);
  assert.equal(reads.callback(pushed(read('c1'), reply({ data: [1] }))), callback);
  assert.equal(reads.callback(pushed(read('c2'), reply({ data: [2] }))), callback);
  // 分頁送的那一份：每一頁用原請求的 op 問
  assert.equal(reads.stale(pushed(read('c2'), { action: 'zzFixture', op: 'pubGroups' }), 'getGroups'), false);
  // 整筆的原文雲端沒有訂閱（各份才有）；換了內容之後少掉的那一份也不收
  assert.equal(reads.stale(pushed(whole, reply({ data: [] }))), true);
  reads.sent(read('c2,c3'), callback, [read('c2'), read('c3')]);
  assert.equal(reads.stale(pushed(read('c1'), reply({ data: [1] }))), true);
  assert.equal(reads.callback(pushed(read('c2'), reply({ data: [2] }))), callback);
  // 連線沒了重送的是整筆，各份照樣交回去
  reads.lost(() => true);
  const resent = [];
  reads.resend((...args) => resent.push(args));
  assert.deepEqual(resent, [[read('c2,c3'), callback, [read('c2'), read('c3')]]]);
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
  let rerender = false;
  const slot = (make) => (slots[index] ??= make()) && slots[index++];
  const changed = (a, b) => !a || !b || a.length !== b.length || a.some((value, at) => !Object.is(value, b[at]));
  const react = {
    useState(initial) {
      const state = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }));
      return [
        state.value,
        (next) => {
          const value = typeof next === 'function' ? next(state.value) : next;
          if (!Object.is(value, state.value)) rerender = true;
          state.value = value;
        },
      ];
    },
    useRef: (current) => slot(() => ({ current })),
    useMemo(make, deps) {
      const memo = slot(() => ({}));
      if (changed(memo.deps, deps)) Object.assign(memo, { value: make(), deps });
      return memo.value;
    },
    useCallback: (run, deps) => react.useMemo(() => run, deps),
    useContext: (context) => context.value,
    useEffect(run, deps) {
      const effect = slot(() => ({}));
      if (changed(effect.deps, deps))
        effects.push(() => {
          effect.cleanup?.();
          Object.assign(effect, { deps, cleanup: run() });
        });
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
    onAccountChange: () => () => {},
    isQueued: () => false,
    dropQueued() {},
  };
  const toasts = [];
  const failure = loadAssistant('src/services/operationFailure.js');
  failure.setFailureReporter((scope, error) => toasts.push([scope, error.code ?? error.message]));
  // 同一個畫面用到的另一個 hook 檔：接同一份假的 React 與連線
  const loaded = new Map();
  const load = (name) =>
    loaded.get(name) ??
    loaded
      .set(
        name,
        loadAssistant(name, {
          react,
          'src/services/operationFailure': failure,
          'src/websocket/WebSocketManager.ts': { __esModule: true, default: manager },
          'src/hooks/useWebSocket.ts': {
            useWebSocket: (action, handler) => (socket.receive[action] = handler),
            sendMessage: (message) => manager.sendMessage(message),
          },
          ...mocks,
        })
      )
      .get(name);
  const module = load(filename);
  // effect 裡換了 state 就再畫一次（真的 React 也是），畫到沒有 state 再變為止
  const render = () => {
    let result;
    do {
      rerender = false;
      index = 0;
      result = call(module, load);
      effects.splice(0).forEach((run) => run());
    } while (rerender);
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

test('useCallbacks 的 read 給了 parts：只送整筆這一個請求；各份的推送都交給同一個 callback，換了連線重送整筆後照樣收', (t) => {
  const { socket, read: send, stalePush, receive, reconnect, settled } = callbacks(t);
  const got = [];
  const whole = read('c1,c2');
  const release = send(whole, (res) => got.push(res.data), [read('c1'), read('c2')]);
  assert.deepEqual(socket.sent, [whole]);
  receive(reply({ success: true, data: 'own' }));
  receive(live(read('c1'), { success: true, data: 'c1' }));
  receive(live(read('c2'), { success: true, data: 'c2' }));
  receive(live(read('c3'), { success: true, data: 'c3' }));
  reconnect();
  assert.deepEqual(socket.sent, [whole, whole]);
  receive(reply({ success: true, data: 'again' }));
  receive(live(read('c2'), { success: true, data: 'c2 again' }));
  assert.deepEqual(got, ['own', 'c1', 'c2', 'again', 'c2 again']);
  release();
  assert.equal(stalePush(live(read('c2'), { success: true })), true);
  settled();
});

test('用 request 發的請求不是常駐讀取：推送不收、換了連線不重送', (t) => {
  const { socket, request, receive, reconnect, settled } = callbacks(t);
  const got = [];
  request(read0, (res) => got.push(res.data));
  receive(reply({ success: true, data: 'list' }));
  receive(live(read0, { success: true, data: 'pushed' }));
  reconnect();
  assert.deepEqual(got, ['list']);
  assert.deepEqual(socket.sent, [read0]);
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
  // 雲端把好幾台的請求拆成每台一份（handleGetCredentials 交給 live 層 part 的那一行），推送帶的是那一份的原文
  const part = (sent, devices) => {
    const message = JSON.parse(JSON.stringify(sent));
    return JSON.stringify({ ...message, obj: { ...message.obj, devices } });
  };
  const push = (sent, devices, fields) =>
    mounted.socket.receive[AUTH](
      unwrapLive(new Map(), {
        action: 'biz3Live',
        request: part(sent, devices),
        run: 1,
        reply: { action: AUTH, success: true, ...fields },
      })
    );
  const page = (deviceUUID, cardID) => ({ op: 'pubCardLinkedIDs', data: { deviceUUID, page: 1, list: [{ cardID }] } });
  const cards = () => mounted.render().nfcCards.map((card) => card.cardID);
  return { ...mounted, world, readers, receive, whole, push, page, cards };
}

test('兩台認證機器的清單：只送一個請求；雲端每台一份的推送（原文是單台的）都收，哪一台變了換哪一台', (t) => {
  const { socket, render, readers, receive, push, page, cards, settled } = authData(t);
  readers('A', 'B');
  render().fetchNfcCards();
  assert.deepEqual(
    socket.sent.map((message) => JSON.stringify(message)),
    ['{"action":"biz3ManageAccessCtlAuthData","obj":{"devices":"A,B"},"op":"getCards"}']
  );
  const [first] = socket.sent;
  // 自己這一次請求的回包：各台的頁照原樣送來，最後是請求的回包
  receive(page('A', 'a1'));
  receive(page('B', 'b1'));
  receive({ op: 'getCards', reqContext: first.obj });
  assert.deepEqual([cards(), render().cardsRead], [['a1', 'b1'], true]);
  // 別處改了 B：雲端只重跑、只推 B 那一份（頁，再來是那一份的回包）
  push(first, 'B', page('B', 'b2'));
  push(first, 'B', { op: 'getCards', reqContext: { devices: 'B' } });
  assert.deepEqual(cards(), ['a1', 'b2']);
  push(first, 'A', page('A', 'a2'));
  assert.deepEqual(cards(), ['a2', 'b2']);
  // 那一份讀取失敗的推送不收；不是這一筆清單裡的認證機器的也不收
  push(first, 'A', { ...page('A', 'failed'), success: false });
  push(first, 'C', page('A', 'not mine'));
  assert.deepEqual(cards(), ['a2', 'b2']);
  assert.equal(socket.sent.length, 1);
  settled();
});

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

test('整份清單：換了連線由 useCallbacks 重送一次；認證機器數量變了照新的再讀，少掉的那一台的推送不收', (t) => {
  const { render, reconnect, readers, receive, whole, push, page, cards, settled } = authData(t);
  readers('A', 'B');
  render().fetchNfcCards();
  receive({ op: 'getCards' });
  const first = whole('getCards')[0];
  reconnect();
  assert.deepEqual(whole('getCards'), [first, first]);
  receive({ op: 'getCards' });
  push(first, 'A', page('A', 'pushed'));
  assert.deepEqual(cards(), ['pushed']);
  readers('B', 'C', 'D');
  render();
  assert.equal(whole('getCards').at(-1).obj.devices, 'B,C,D');
  push(first, 'A', page('A', 'stale'));
  push(first, 'B', page('B', 'b1'));
  push(first, 'C', page('C', 'c1'));
  assert.deepEqual(cards(), ['b1', 'c1']);
  settled();
});

// Hub3 Pro 診斷事件：真的 useManageGroup 接上真的 useHub3ProLog（pages/biz/devices/hub3-pro-log-common，裡面是 hooks/usePagedLog）
function diagLog(t) {
  const DIAG = 'biz3GetHub3ProDiag';
  const gStripe = { customerInfo: { companyID: 'c1' } };
  const toasts = [];
  let group;
  const query = (lastKey, cb) => group.getHub3ProDiag({ deviceUUID: 'D', limit: 2, lastKey }, cb);
  const mounted = mount(
    t,
    'src/api/useManageGroup.js',
    {
      'src/hooks/useFailureToast': { useOperationFailed: () => (scope, res) => toasts.push([scope, res.code]) },
      'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
    },
    (module, load) => {
      group = module.default(gStripe);
      return load('src/pages/biz/devices/hub3-pro-log-common.js').useHub3ProLog(query);
    }
  );
  const page = (items, lastKey) => ({ action: DIAG, op: 'get', success: true, data: { items, lastKey } });
  const receive = (res) => mounted.socket.receive[DIAG](res);
  const push = (items, lastKey) => receive(live(mounted.socket.sent[0], page(items, lastKey)));
  const seqs = () => mounted.render().items.map((item) => item.seq);
  return { ...mounted, toasts, page, receive, push, seqs };
}
const events = (...seqs) => seqs.map((seq) => ({ ts: 1000 + seq, seq, type: 'reset', data: {} }));

test('分頁清單：往下接了舊紀錄之後，雲端推來的新第一頁照樣收，放最上面，舊紀錄與往下接的位置留著', (t) => {
  const { socket, render, receive, page, push, seqs, reconnect, settled } = diagLog(t);
  render().load(null);
  assert.equal(
    JSON.stringify(socket.sent[0]),
    '{"action":"biz3GetHub3ProDiag","companyID":"c1","deviceUUID":"D","op":"get","limit":2}'
  );
  receive(page(events(5, 4), 'k4'));
  render().load('k4');
  assert.equal(socket.sent[1].lastKey, 'k4');
  receive(page(events(3, 2), 'k2'));
  assert.deepEqual(seqs(), [5, 4, 3, 2]);
  push(events(6, 5), 'k5');
  assert.deepEqual(seqs(), [6, 5, 4, 3, 2]);
  assert.equal(render().lastKey, 'k2');
  // 往下接的那一頁還沒回來時推來新的第一頁：仍在讀取中，回來的那一頁接在最後面
  render().load('k2');
  push(events(7, 6), 'k6');
  assert.equal(render().loading, true);
  receive(page(events(1), null));
  assert.deepEqual(seqs(), [7, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual([render().loading, render().lastKey], [false, null]);
  // 換了連線只重送第一頁；重讀回來的第一頁一樣接上
  reconnect();
  assert.deepEqual(socket.sent.slice(3), [socket.sent[0]]);
  receive(page(events(8, 7), 'k7'));
  assert.deepEqual(seqs(), [8, 7, 6, 5, 4, 3, 2, 1]);
  settled();
});

test('分頁清單：新的第一頁和畫面上的接不起來、或整份只有這一頁，只留新的第一頁；從頭重讀後先前那一筆的回包不收', (t) => {
  const { socket, toasts, render, receive, page, push, seqs, settled } = diagLog(t);
  render().load(null);
  receive(page(events(5, 4), 'k4'));
  render().load('k4');
  receive(page(events(3, 2), 'k2'));
  push(events(9, 8), 'k8');
  assert.deepEqual(seqs(), [9, 8]);
  assert.equal(render().lastKey, 'k8');
  render().load('k8');
  receive(page(events(7, 6), 'k6'));
  push(events(9), null);
  assert.deepEqual(seqs(), [9]);
  assert.equal(render().lastKey, null);
  // 從頭重讀（同樣內容）：先前那一筆 release，往下接的那一頁晚到的回包不收
  render().load('k6');
  render().load(null);
  assert.deepEqual(seqs(), []);
  receive(page(events(4, 3), 'k3'));
  assert.deepEqual(seqs(), []);
  assert.equal(render().loading, true);
  receive(page(events(10, 9), 'k9'));
  assert.deepEqual(seqs(), [10, 9]);
  push(events(11, 10), 'k10');
  assert.deepEqual(seqs(), [11, 10, 9]);
  assert.equal(render().lastKey, 'k9');
  assert.equal(socket.sent.filter((message) => !message.lastKey).length, 2);
  assert.deepEqual(toasts, []);
  settled();
});

test('分頁清單：推來的第一頁是空的，畫面上已經讀到的紀錄與往下接的位置留著', (t) => {
  const { render, receive, page, push, seqs, settled } = diagLog(t);
  render().load(null);
  receive(page(events(5, 4), 'k4'));
  render().load('k4');
  receive(page(events(3, 2), 'k2'));
  push([], null);
  assert.deepEqual(seqs(), [5, 4, 3, 2]);
  assert.equal(render().lastKey, 'k2');
  settled();
});

// 雲端（live 層）的首次回包寫明答的是哪個請求：request = 請求送出時的字串
const named = (request, fields) => reply({ ...fields, request: JSON.stringify(request) });
// 同一個畫面上的好幾個 useCallbacks（各有自己的 pending），共用同一條假的連線
const several = (t, count) => {
  const mounted = mount(t, 'src/hooks/useCallbacks.js', {}, (module) =>
    Array.from({ length: count }, () => module.useCallbacks())
  );
  const hooks = mounted.render();
  mounted.socket.receive.zzFixture = (res) => hooks.forEach((hook) => hook.settleReply(res, 'fixture'));
  return { ...mounted, hooks, receive: (res) => mounted.socket.receive.zzFixture(res) };
};

test('同一個 op 的兩筆請求，第一筆的回包丟了：第二筆的回包照原文對上第二筆，不會交給第一筆', async (t) => {
  const { request, receive, settled } = callbacks(t);
  const got = [];
  request(read('c1'), (res) => got.push(['c1', res.data ?? res.code]));
  request(read('c2'), (res) => got.push(['c2', res.data ?? res.code]));
  receive(named(read('c2'), { success: true, data: 'two' }));
  assert.deepEqual(got, [['c2', 'two']]);
  settled();
  await turn();
  assert.deepEqual(got, [
    ['c2', 'two'],
    ['c1', 'timeout'],
  ]);
});

test('同一個 op 的兩筆請求，回包先後反過來：各自對上自己那一筆；分頁送的那一頁（op 不同）不算答了', (t) => {
  const { request, receive, awaits, settled } = callbacks(t);
  const got = [];
  request(read('c1'), (res) => got.push(['c1', res.data]));
  request(read('c2'), (res) => got.push(['c2', res.data]));
  receive({ action: 'zzFixture', op: 'pubGroups', data: 'page', request: JSON.stringify(read('c2')) });
  assert.deepEqual(got, []);
  assert.equal(awaits(named(read('c3'), {})), false);
  receive(named(read('c2'), { success: true, data: 'two' }));
  receive(named(read('c1'), { success: true, data: 'one' }));
  assert.deepEqual(got, [
    ['c2', 'two'],
    ['c1', 'one'],
  ]);
  settled();
});

test('沒寫明答的是哪個請求的回包（不在 live 層上的函式）：同一個 op 的照送出的先後對', (t) => {
  const { request, receive, settled } = callbacks(t);
  const got = [];
  request(read('c1'), (res) => got.push(['c1', res.data]));
  request(read('c2'), (res) => got.push(['c2', res.data]));
  receive(reply({ success: true, data: 'first' }));
  receive(reply({ success: true, data: 'second' }));
  assert.deepEqual(got, [
    ['c1', 'first'],
    ['c2', 'second'],
  ]);
  settled();
});

test('換了連線重送常駐讀取，同時又發了同一個 op 的另一筆：兩個回包各自對上，重送的那一筆答的仍交給原來的 callback', (t) => {
  const { socket, read: send, request, receive, reconnect, settled } = callbacks(t);
  const got = [];
  send(read('c1'), (res) => got.push(['c1', res.data ?? res.code]));
  receive(named(read('c1'), { success: true, data: 'one' }));
  reconnect();
  request(read('c2'), (res) => got.push(['c2', res.data ?? res.code]));
  assert.deepEqual(socket.sent, [read('c1'), read('c1'), read('c2')]);
  // 後發的那一筆先答
  receive(named(read('c2'), { success: true, data: 'two' }));
  receive(named(read('c1'), { success: true, data: 'one again' }));
  assert.deepEqual(got, [
    ['c1', 'one'],
    ['c2', 'two'],
    ['c1', 'one again'],
  ]);
  settled();
  assert.equal(got.length, 3);
});

test('同樣的讀取每一次都送一筆：沒帶 callback、回包丟了之後再讀的；同樣的兩筆各由一個回包結算', (t) => {
  const { socket, read: send, receive, toasts, settled } = callbacks(t);
  send(read('c1'));
  send(read('c1'));
  assert.equal(socket.sent.length, 2);
  const got = [];
  send(read('c1'), (res) => got.push(['first', res.data ?? res.code]));
  send(read('c1'), (res) => got.push(['second', res.data ?? res.code]));
  assert.equal(socket.sent.length, 4);
  receive(named(read('c1'), { success: true, data: 1 }));
  assert.deepEqual(got, [['first', 1]]);
  receive(named(read('c1'), { success: true, data: 2 }));
  settled();
  assert.deepEqual(got, [
    ['first', 1],
    ['second', 2],
  ]);
  assert.deepEqual(toasts, []);
});

test('兩個元件讀同一份、都撤銷（cancel）之後再讀：照常各送一筆，各自收到回包', (t) => {
  const { socket, hooks, receive, settled } = several(t, 2);
  const got = [];
  const first = hooks.map(() => read('c1'));
  hooks.forEach((hook, at) => hook.read(first[at], () => got.push([at, 'cancelled'])));
  hooks.forEach((hook, at) => hook.cancel(first[at]));
  hooks.forEach((hook, at) => hook.read(read('c1'), (res) => got.push([at, res.data ?? res.code])));
  assert.equal(socket.sent.length, 4);
  receive(named(read('c1'), { success: true, data: 'list' }));
  settled();
  assert.deepEqual(got, [
    [0, 'list'],
    [1, 'list'],
  ]);
});

test('listRefresh 接在 read 上：16 秒沒有回包，在途期間又要的那一次照常送出', (t) => {
  const { socket, read: send } = callbacks(t);
  const refresh = createListRefresh(send, () => false);
  const list = { ...read0, companyID: 'c1' };
  refresh.request({ ...list });
  refresh.request({ ...list });
  assert.equal(socket.sent.length, 1);
  t.mock.timers.tick(16000);
  assert.deepEqual(socket.sent, [list, list]);
  assert.equal(refresh.pending(), true);
});

test('30 秒沒有回包的讀取交了逾時，再讀一次：照常送，回包交給後面這一次', async (t) => {
  const { socket, read: send, receive, settled } = callbacks(t);
  const got = [];
  send(read('c1'), (res) => got.push(['first', res.data ?? res.code]));
  settled();
  await turn();
  send(read('c1'), (res) => got.push(['retry', res.data ?? res.code]));
  assert.equal(socket.sent.length, 2);
  receive(named(read('c1'), { success: true, data: 'list' }));
  settled();
  await turn();
  assert.deepEqual(got, [
    ['first', 'timeout'],
    ['retry', 'list'],
  ]);
});

// 一台裝置的畫面：真的 useManageDevice、useManageAuthData 與 hooks/useBleSnapshot 接在同一條假的連線上
const DEVICE = '11111111-1111-4111-8111-00000000000A';
const OTHER = '11111111-1111-4111-8111-00000000000B';
function deviceScreen(t) {
  const MANAGE = 'biz3ManageDevice';
  const AUTH = 'biz3ManageAccessCtlAuthData';
  const GlobalStateContext = {};
  const gAuth = { loginState: 'signedIn' };
  const gStripe = { customerInfo: { companyID: 'c1', subUUID: 'u1' } };
  // 畫面上的元件：snapshots 是各個 useBleSnapshot 看的裝置，counts 是 useCredentialCounts 看的裝置
  const screen = { snapshots: [], counts: null };
  const mounted = mount(
    t,
    'src/hooks/useBleSnapshot.js',
    {
      'src/context/GlobalContextProvider': { GlobalStateContext },
      'src/hooks/useOperateIoT': { __esModule: true, default: () => ({ sendCmd() {} }) },
      'src/hooks/useIotCallbackRegistry': { registerIotCallback() {} },
      'src/services/cloudCallback': {},
      'src/services/deviceLocation': { setLocationDevices() {} },
      'src/api/useStripeInfo': {},
      'src/utils/gUtils': { gUtils: {} },
      'src/constants/gConfig': { gConfig: { loginState: {}, sesameTouchProAuthType: {}, cmdCode: {} } },
      'lodash/debounce': (run) => run,
    },
    (module, load) => {
      const gManageDevice = load('src/api/useManageDevice.js').useManageDevice(gAuth, gStripe, () => {});
      const gManageAuthData = load('src/api/useManageAuthData.js').useManageAuthData(
        { ...gManageDevice, filteredAccessControlDevices: [] },
        gStripe
      );
      GlobalStateContext.value = { gManageDevice, gManageAuthData, gStripe };
      return {
        snapshots: screen.snapshots.map((deviceUUID) => module.useBleSnapshot(deviceUUID)),
        counts: module.useCredentialCounts(screen.counts, 'sesame_face'),
        gManageAuthData,
      };
    }
  );
  const sent = (op) => mounted.socket.sent.filter((message) => message.op === op);
  // 雲端（live 層）的首次回包寫明答的是哪個請求；推送帶的是請求的原文
  const answer = (message, fields) =>
    mounted.socket.receive[message.action]({
      action: message.action,
      op: message.op,
      success: true,
      ...fields,
      request: JSON.stringify(message),
    });
  const push = (message, fields) =>
    mounted.socket.receive[message.action](
      pushed(message, { action: message.action, op: message.op, success: true, ...fields })
    );
  return { ...mounted, MANAGE, AUTH, screen, sent, answer, push };
}

test('藍牙設定快照：四個元件看同一台，讀取由 useManageDevice 一處發、只有一筆，回包四個都讀到；App 上傳了新的設定，推送四個都換', (t) => {
  const { MANAGE, screen, render, sent, answer, push, reconnect, settled, toasts } = deviceScreen(t);
  screen.snapshots = Array(4).fill(DEVICE.toLowerCase());
  assert.deepEqual(render().snapshots, Array(4).fill(null));
  const message = { action: MANAGE, op: 'getBleSnapshot', obj: { deviceUUID: DEVICE } };
  assert.deepEqual(sent('getBleSnapshot'), [message]);
  answer(message, { data: { deviceUUID: DEVICE, settings: { bleTxPower: 4 }, scripts: {} } });
  assert.deepEqual(
    render().snapshots.map((snapshot) => snapshot.settings.bleTxPower),
    [4, 4, 4, 4]
  );
  push(message, { data: { deviceUUID: DEVICE, settings: { bleTxPower: 8 }, scripts: {} } });
  assert.deepEqual(
    render().snapshots.map((snapshot) => snapshot.settings.bleTxPower),
    [8, 8, 8, 8]
  );
  // 元件卸載、同一台再打開：不另外送，先前讀到的直接顯示，推送照樣收
  screen.snapshots = [];
  render();
  screen.snapshots = [DEVICE];
  assert.equal(render().snapshots[0].settings.bleTxPower, 8);
  push(message, { data: { deviceUUID: DEVICE, settings: { bleTxPower: 2 }, scripts: {} } });
  assert.equal(render().snapshots[0].settings.bleTxPower, 2);
  assert.deepEqual(sent('getBleSnapshot'), [message]);
  // 換了連線：重送一筆
  reconnect();
  assert.equal(sent('getBleSnapshot').length, 2);
  settled();
  assert.deepEqual(toasts, []);
});

test('藍牙設定快照：看別台時另送一筆，還沒讀到是 null；先前那一台的推送不收，回去看時先顯示上次讀到的', (t) => {
  const { MANAGE, screen, render, sent, answer, push, settled } = deviceScreen(t);
  const of = (deviceUUID) => ({ action: MANAGE, op: 'getBleSnapshot', obj: { deviceUUID } });
  const data = (deviceUUID, bleTxPower) => ({ data: { deviceUUID, settings: { bleTxPower }, scripts: {} } });
  screen.snapshots = [DEVICE, DEVICE];
  render();
  answer(of(DEVICE), data(DEVICE, 4));
  screen.snapshots = [OTHER, OTHER];
  assert.deepEqual(render().snapshots, [null, null]);
  assert.deepEqual(sent('getBleSnapshot'), [of(DEVICE), of(OTHER)]);
  push(of(DEVICE), data(DEVICE, 8));
  answer(of(OTHER), data(OTHER, 0));
  screen.snapshots = [DEVICE];
  assert.equal(render().snapshots[0].settings.bleTxPower, 4);
  // 上一筆答過了：回去看時照常再讀一次
  assert.equal(sent('getBleSnapshot').length, 3);
  settled();
});

test('藍牙設定快照讀不到：不提示，畫面照舊是 null', async (t) => {
  const { MANAGE, screen, render, answer, settled, toasts } = deviceScreen(t);
  screen.snapshots = [DEVICE, DEVICE];
  render();
  answer(
    { action: MANAGE, op: 'getBleSnapshot', obj: { deviceUUID: DEVICE } },
    { success: false, code: 403, message: 'Permission denied' }
  );
  await turn();
  assert.deepEqual(render().snapshots, [null, null]);
  settled();
  assert.deepEqual(toasts, []);
});

test('藍牙設定快照第一次讀不到：同一台再看一次（設定畫面再打開）就重新讀一筆，讀到的顯示出來；讀到之後再看不另外送', async (t) => {
  const { MANAGE, screen, render, sent, answer, push, settled, toasts } = deviceScreen(t);
  const message = { action: MANAGE, op: 'getBleSnapshot', obj: { deviceUUID: DEVICE } };
  const data = (bleTxPower) => ({ data: { deviceUUID: DEVICE, settings: { bleTxPower }, scripts: {} } });
  screen.snapshots = [DEVICE];
  render();
  // 還在等回包：另一個元件也看這一台，不另外送
  screen.snapshots = [DEVICE, DEVICE];
  render();
  assert.deepEqual(sent('getBleSnapshot'), [message]);
  answer(message, { success: false, code: 403, message: 'Permission denied' });
  await turn();
  assert.deepEqual(render().snapshots, [null, null]);
  assert.deepEqual(sent('getBleSnapshot'), [message]);
  // 又一個元件看這一台：上一筆讀不到，重新讀
  screen.snapshots = [DEVICE, DEVICE, DEVICE];
  render();
  assert.deepEqual(sent('getBleSnapshot'), [message, message]);
  answer(message, data(4));
  assert.deepEqual(
    render().snapshots.map((snapshot) => snapshot.settings.bleTxPower),
    [4, 4, 4]
  );
  // 讀到了：再多一個元件看不另外送，推送照樣收
  screen.snapshots = Array(4).fill(DEVICE);
  render();
  assert.deepEqual(sent('getBleSnapshot'), [message, message]);
  push(message, data(8));
  assert.equal(render().snapshots[3].settings.bleTxPower, 8);
  settled();
  assert.deepEqual(toasts, []);
});

test('憑證數量：這個機種有的各種一筆 getCredentialCounts 問完；別處登記或刪除後推送換新的數量；換了裝置放掉', (t) => {
  const { AUTH, screen, render, sent, answer, push, reconnect, settled } = deviceScreen(t);
  const of = (deviceUUID) => ({
    action: AUTH,
    op: 'getCredentialCounts',
    obj: { deviceUUID, kinds: ['nfc_card', 'fingerprint', 'face', 'palm'] },
  });
  screen.counts = DEVICE.toLowerCase();
  assert.deepEqual(render().counts, {});
  assert.deepEqual(sent('getCredentialCounts'), [of(DEVICE)]);
  answer(of(DEVICE), { data: { counts: { nfc_card: 3, fingerprint: 2, face: 1, palm: 0 } } });
  assert.deepEqual(render().counts, { card: 3, fingerprint: 2, face: 1, palm: 0 });
  push(of(DEVICE), { data: { counts: { nfc_card: 3, fingerprint: 2, face: 2, palm: 0 } } });
  assert.deepEqual(render().counts, { card: 3, fingerprint: 2, face: 2, palm: 0 });
  screen.counts = OTHER;
  render();
  assert.deepEqual(render().counts, {});
  push(of(DEVICE), { data: { counts: { nfc_card: 9, fingerprint: 9, face: 9, palm: 9 } } });
  answer(of(OTHER), { success: false, code: 403, message: 'no permission' });
  // 讀不到：各種都是 null（畫面顯示「—」）
  assert.deepEqual(render().counts, { card: null, fingerprint: null, face: null, palm: null });
  // 不看了：換了連線不重送
  screen.counts = null;
  render();
  reconnect();
  assert.deepEqual(sent('getCredentialCounts'), [of(DEVICE), of(OTHER)]);
  settled();
});

test('憑證清單：getCredentials 是常駐讀取，請求不帶編號；換了種類、回包先後反過來，各自照原文對上；放掉的那一種推送不收', (t) => {
  const { AUTH, render, sent, answer, push, settled, toasts } = deviceScreen(t);
  const of = (kind) => ({ action: AUTH, op: 'getCredentials', obj: { deviceUUID: DEVICE, kind } });
  const { getCredentials } = render().gManageAuthData;
  const got = [];
  const release = getCredentials(DEVICE.toLowerCase(), 'card', (reply) =>
    got.push(['card', reply.data?.items ?? reply.code])
  );
  release();
  getCredentials(DEVICE, 'face', (reply) => got.push(['face', reply.data?.items ?? reply.code]));
  assert.deepEqual(sent('getCredentials'), [of('nfc_card'), of('face')]);
  answer(of('face'), { data: { items: ['f1'] } });
  answer(of('nfc_card'), { data: { items: ['c1'] } });
  push(of('nfc_card'), { data: { items: ['c1', 'c2'] } });
  push(of('face'), { data: { items: ['f1', 'f2'] } });
  assert.deepEqual(got, [
    ['face', ['f1']],
    ['card', ['c1']],
    ['face', ['f1', 'f2']],
  ]);
  settled();
  assert.deepEqual(toasts, []);
});
