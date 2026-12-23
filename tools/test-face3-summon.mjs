import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createElement, forwardRef } from 'react';
import { createRoot } from 'react-dom/client';
import { loadAssistant } from './load-assistant.mjs';

const ID = '57523233-3504-0000-45FF-FFFFFFFFFFFF';
const flush = () => act(async () => {});

function testRoot(t) {
  const dom = new JSDOM('<div id="root"></div>');
  globalThis.window = dom.window;
  globalThis.document = window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.getElementById('root'));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  return root;
}

const session = (fields) => ({ sessionId: 's1', state: 'PREPARING', reason: null, createdAt: Date.now(), ...fields });
const ok = (value) => ({ success: true, code: 200, data: { session: value } });

/* 召唤的开关：记下发出的每个请求，push 模拟云端推送 */
async function setupSummon(t, initial = null) {
  const root = testRoot(t);
  const { useFace3AiSession } = loadAssistant('@/components/vision/useFace3AiSession', {
    '@/websocket/WebSocketManager.ts': {
      __esModule: true,
      default: { onStatusChange: () => () => {}, onConnectionIdChange: () => () => {} },
      WS_STATUS: { CONNECTED: 'connected' },
    },
    '@/utils/biz3utils': { biz3utils: { generateUUID: () => 'request-1' } },
  });
  const sent = [];
  const errors = [];
  const replies = { status: ok(initial) };
  let listener;
  const props = {
    accountId: 'Alice',
    deviceIds: [ID],
    request: async (deviceId, operation, fields) => {
      sent.push([operation, fields]);
      return replies[operation];
    },
    wake: async () => {
      sent.push(['wake']);
      return { success: true };
    },
    onSessionState: (next) => {
      listener = next;
      return () => {};
    },
    onError: (failure) => errors.push(failure),
  };
  let api;
  const Page = () => {
    api = useFace3AiSession(props);
    return null;
  };
  await act(async () => root.render(createElement(Page)));
  await flush();
  sent.length = 0;
  return {
    sent,
    errors,
    replies,
    push: (value) => act(async () => listener({ deviceId: ID, session: value })),
    toggle: (prepare, options) => act(async () => api.toggle(ID, prepare, options)),
    current: () => api.sessions[ID],
  };
}

test('点召唤只发一个 start；AI 很快分到时不再补 wake', async (t) => {
  const summon = await setupSummon(t);
  const resumed = [];
  summon.replies.start = ok(session({ reason: 'queued' }));
  await summon.toggle(() => (awake) => resumed.push(awake));
  await summon.push(session());
  assert.deepEqual(summon.sent, [['start', { requestId: 'request-1' }]]);
  assert.deepEqual(resumed, [true]);
});

test('为打字请来的 AI：告诉云端先不接管', async (t) => {
  const summon = await setupSummon(t);
  summon.replies.start = ok(session());
  await summon.toggle(() => () => {}, { relay: true });
  assert.deepEqual(summon.sent, [['start', { requestId: 'request-1', relay: true }]]);
});

test('排队久了才分到 AI：补 wake 一次，门铃可能已经睡了', async (t) => {
  const createdAt = Date.now() - 60000;
  const summon = await setupSummon(t, session({ reason: 'queued', createdAt }));
  await summon.push(session({ createdAt }));
  assert.deepEqual(summon.sent, [['wake']]);
});

test('启动失败：提示原因，告诉画面门铃没有被叫醒', async (t) => {
  const summon = await setupSummon(t);
  const resumed = [];
  summon.replies.start = { success: false, code: 409, message: 'device_offline' };
  await summon.toggle(() => (awake) => resumed.push(awake));
  assert.deepEqual(resumed, [false]);
  assert.equal(summon.errors[0].message, 'device_offline');
});

test('别人已经开了 AI、这页还不知道：start 拿回那一场，不报错', async (t) => {
  const summon = await setupSummon(t);
  summon.replies.start = ok(session({ sessionId: 'other', state: 'LISTENING' }));
  await summon.toggle(() => () => {});
  assert.equal(summon.current().sessionId, 'other');
  assert.deepEqual(summon.errors, []);
});

test('关闭 AI 只发一个 stop，停的是页面上看到的那一场', async (t) => {
  const summon = await setupSummon(t, session({ state: 'LISTENING' }));
  summon.replies.stop = ok(session({ state: 'STOPPING' }));
  await summon.toggle(() => assert.fail('关闭时不该断开画面'));
  assert.deepEqual(summon.sent, [['stop', { sessionId: 's1' }]]);
  await summon.toggle(() => assert.fail('停止中不该再启动'));
  assert.equal(summon.sent.length, 1);
});

/* 实时画面：只看它发 wake 还是直接取凭证，界面部分全部换成空组件 */
async function setupLiveView(t, props) {
  const root = testRoot(t);
  const Empty = () => null;
  const Box = forwardRef(({ children }, ref) => createElement('div', { ref }, children));
  const ui = new Proxy({}, { get: (_, name) => (name === '__esModule' ? true : name === 'Box' ? Box : Empty) });
  const protocol = { mode: 'livekit', loadViewer: () => new Promise(() => {}), fallback: null };
  const { default: Face3LiveView } = loadAssistant('@/components/vision/Face3LiveView', {
    '@mui/material': ui,
    'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
    '@/components/vision/protocols': {
      getFace3ViewerEnvironmentError: () => null,
      kvsProtocol: protocol,
      protocolForMode: () => protocol,
    },
    '@/components/vision/face3Utils': { canRecord: () => false },
    '@/components/vision/Face3Toolbar': { ...ui, Face3FrameClose: Empty, Face3LiveTools: Empty, RecordingClock: Empty },
    '@/components/vision/Face3AiChat': { Face3AiChatPortal: Empty },
    '@/components/vision/face3Pro': { FRAME_ROW: 0 },
    '@/components/vision/useFace3AiChat': {
      useFace3AiChat: (() => {
        const chat = { setFeatures: () => {}, handlersFor: () => ({}) };
        return () => chat;
      })(),
    },
    '@/services/operationFailure': { failureReason: () => '', withFailureReason: (text) => text },
  });
  const sent = [];
  const fixed = {
    device: { deviceUUID: ID },
    protocol,
    wakeFace3Device: () => sent.push('wake'),
    viewFace3Device: () => sent.push('viewer'),
    setSnackbarValue: () => {},
  };
  const render = (next) => act(async () => root.render(createElement(Face3LiveView, { ...fixed, ...next })));
  await render(props);
  return { sent, render };
}

test('单独看实时画面照常先发 wake', async (t) => {
  const { sent } = await setupLiveView(t, { paused: false });
  assert.deepEqual(sent, ['wake']);
});

test('召唤成功后画面重连：门铃刚被叫醒，直接取凭证', async (t) => {
  const { sent, render } = await setupLiveView(t, { paused: true });
  assert.deepEqual(sent, []);
  await render({ paused: false, wokenAt: 1 });
  assert.deepEqual(sent, ['viewer']);
  await render({ paused: true, wokenAt: 1 });
  await render({ paused: false, wokenAt: 1 });
  assert.deepEqual(sent, ['viewer', 'wake'], '一次叫醒只用一次，之后重连照常先发 wake');
});

/* 一路画面会话：点聊天输入框时画面和召唤的先后 */
async function setupLiveSession(t, props) {
  const root = testRoot(t);
  const views = [];
  const summoned = [];
  const { default: Face3LiveSession } = loadAssistant('@/components/vision/Face3LiveSession', {
    'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
    '@/components/vision/Face3LiveView': {
      __esModule: true,
      default: ({ paused }) => {
        views.push(paused);
        return null;
      },
    },
    '@/components/vision/protocols': { liveKitProtocol: { mode: 'livekit' } },
    '@/components/vision/useFace3AiSession': {
      isFace3AiActive: (value) => Boolean(value && value.state !== 'ENDED'),
      isFace3AiReady: () => false,
    },
    '@/services/operationFailure': { notifyOperationFailure: () => {} },
  });
  const api = {
    report: () => {},
    registerPlayback: () => () => {},
    switchProtocol: () => {},
    clearIntent: () => {},
    toggleAiSession: () => {},
    toggleAi: (device, options) => summoned.push([device.deviceUUID, options]),
  };
  const fixed = {
    session: {
      id: 1,
      device: { deviceUUID: ID },
      protocol: {},
      pausedForAi: false,
      hostEl: document.createElement('div'),
    },
    aiPending: false,
    api,
  };
  const render = (next) =>
    act(async () =>
      root.render(
        createElement(Face3LiveSession, { ...fixed, ...next, session: { ...fixed.session, ...next.session } })
      )
    );
  await render(props);
  return { views, summoned, render };
}

test('点聊天输入框：先召唤，画面等召唤有结果再连', async (t) => {
  const intent = { device: { deviceUUID: ID }, at: Date.now() };
  const { views, summoned, render } = await setupLiveSession(t, { intent });
  assert.deepEqual(summoned, [[ID, { relay: true }]]);
  assert.ok(views.every((paused) => paused === true));
  await render({ intent, aiPending: true, session: { pausedForAi: true } });
  assert.equal(views.at(-1), true);
  await render({ intent, aiSession: { state: 'PREPARING' }, session: { pausedForAi: false } });
  assert.equal(views.at(-1), false);
});

test('召唤失败、放弃聊天后，画面照常连', async (t) => {
  const intent = { device: { deviceUUID: ID }, at: Date.now() };
  const { views, render } = await setupLiveSession(t, { intent });
  await render({ intent, aiPending: true, session: { pausedForAi: true } });
  await render({ session: { pausedForAi: false } });
  assert.equal(views.at(-1), false);
});

test('没点聊天输入框，画面打开就连', async (t) => {
  const { views, summoned } = await setupLiveSession(t, {});
  assert.deepEqual(summoned, []);
  assert.equal(views[0], false);
});
