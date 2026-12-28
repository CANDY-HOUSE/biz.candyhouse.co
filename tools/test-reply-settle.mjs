import assert from 'node:assert/strict';
import test from 'node:test';
import { loadAssistant } from './load-assistant.mjs';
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

test('兩筆雲端開關鎖指令的回包先後顛倒，各自對上自己那一筆', () => {
  const first = { action: 'biz3TriggerLocker', requestId: 'a', device_id: 'x1' };
  const second = { action: 'biz3TriggerLocker', requestId: 'b', device_id: 'x2' };
  const pending = [{ message: first }, { message: second }];
  const late = settle(pending, { action: 'biz3TriggerLocker', requestId: 'b', success: false, reason: 'NO_GATEWAY' });
  assert.equal(late.entry.message, second);
  assert.equal(late.failed, true);
  assert.equal(settle(pending, { action: 'biz3TriggerLocker', requestId: 'a', success: true }).entry.message, first);
  // 沒帶編號的回包對不上帶編號的請求
  assert.equal(settle([{ message: first }], { action: 'biz3TriggerLocker', success: true }).entry, null);
});

// 真的 operationFailure 接上畫面的提示（和 GlobalContextProvider 一樣），共用的回覆處理用真的 hook
function shared(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'warn', () => {});
  const failure = loadAssistant('src/services/operationFailure.js');
  const toasts = [];
  const notify = failure.createSnackbarNotifier((value) => toasts.push(value.msg));
  failure.setFailureReporter((scope, error, msg) =>
    failure.notifyOperationFailure(
      notify,
      scope,
      failure.failureMessage((key) => key, error, msg)
    )
  );
  const react = {
    useCallback: (run) => run,
    useRef: (current) => ({ current }),
    useState: (initial) => [initial()],
    useEffect() {},
  };
  const mocks = { react, 'src/services/operationFailure': failure };
  return { toasts, notify, mocks, settled: () => t.mock.timers.runAll() };
}
const refusal = (requestId, code, reason, text) => ({
  action: 'biz3TriggerLocker',
  requestId,
  code,
  reason,
  message: text,
  success: false,
});

test('兩筆失敗回覆接連到達、頁面都沒有提示：兩筆各自按標準格式提示', (t) => {
  const { toasts, mocks, settled } = shared(t);
  const { request, settleReply } = loadAssistant('src/hooks/useCallbacks.js', {
    ...mocks,
    'src/websocket/WebSocketManager.ts': {
      __esModule: true,
      default: { sendMessage: async () => {}, onSocketLost() {}, onConnectionIdChange() {} },
    },
  }).useCallbacks();
  request({ action: 'biz3TriggerLocker', requestId: 'a' }, () => {});
  request({ action: 'biz3TriggerLocker', requestId: 'b' }, () => {});
  settleReply(refusal('a', 404, 'NO_GATEWAY', 'No gateway is linked to this device'), 'fixture');
  settleReply(refusal('b', 502, 'PUBLISH_FAILED', 'InternalFailureException: boom'), 'fixture');
  settled();
  assert.deepEqual(toasts, [
    'lockSettings.noGateway (404 NO_GATEWAY No gateway is linked to this device)',
    'lockSettings.failed (502 PUBLISH_FAILED InternalFailureException: boom)',
  ]);
});

test('頁面的 callback 自己提示了的那一筆不再補標準提示', async (t) => {
  const { toasts, notify, mocks, settled } = shared(t);
  const { request, settleReply } = loadAssistant('src/hooks/useCallbacks.js', {
    ...mocks,
    'src/websocket/WebSocketManager.ts': {
      __esModule: true,
      default: { sendMessage: async () => {}, onSocketLost() {}, onConnectionIdChange() {} },
    },
  }).useCallbacks();
  // 包成 Promise 的頁面：catch 在微任務裡才提示
  new Promise((resolve, reject) => request({ action: 'biz3TriggerLocker', requestId: 'a' }, reject)).catch(() =>
    notify({ open: true, severity: 'error', msg: 'the page said so' })
  );
  settleReply(refusal('a', 404, 'NO_GATEWAY', 'No gateway is linked to this device'), 'fixture');
  await new Promise(setImmediate);
  settled();
  assert.deepEqual(toasts, ['the page said so']);
});

test('雲端拒絕轉發的兩筆設備指令接連到達：兩筆各自按標準格式提示', (t) => {
  const { toasts, mocks, settled } = shared(t);
  let receive;
  loadAssistant('src/hooks/useOperateIoT.js', {
    ...mocks,
    'src/hooks/useWebSocket.ts': { useWebSocket: (action, handler) => (receive = handler) },
    'src/websocket/WebSocketManager.ts': { __esModule: true, default: {} },
    '@constants/messageConstants.js': { ACTION_TYPES: { BIZ3_OPERATE_IOT: 'biz3OperateIoT' } },
    '@/services/deviceLocation': {},
  }).default();
  const refused = (op, code, reason, text) => ({
    action: 'biz3OperateIoT',
    op,
    code,
    reason,
    message: text,
    success: false,
  });
  receive(refused('fixtureA', 403, 'FORBIDDEN', 'no permission'));
  receive(refused('fixtureB', 502, 'PUBLISH_FAILED', 'InternalFailureException: boom'));
  settled();
  assert.deepEqual(toasts, [
    'lockSettings.failed (403 FORBIDDEN no permission)',
    'lockSettings.failed (502 PUBLISH_FAILED InternalFailureException: boom)',
  ]);
});
