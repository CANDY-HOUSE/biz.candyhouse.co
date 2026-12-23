import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createContext, createElement, forwardRef } from 'react';
import { createRoot } from 'react-dom/client';
import { loadAssistant } from './load-assistant.mjs';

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

/* 观看端：AI 在自己的参与者属性里声明能力和当前由谁应答，切换走 RPC */
function setupViewer(t) {
  t.mock.method(console, 'info', () => {});
  globalThis.MediaStream = class {
    getTracks = () => [];
    getVideoTracks = () => [];
    getAudioTracks = () => [];
  };
  t.after(() => delete globalThis.MediaStream);
  const calls = [];
  let room;
  let reply = async () => JSON.stringify({ on: true });
  class RpcError extends Error {}
  class Room extends EventEmitter {
    constructor() {
      super();
      room = this;
      this.remoteParticipants = new Map();
      this.localParticipant = {
        performRpc: (request) => {
          calls.push(request);
          return reply(request);
        },
      };
    }
    registerTextStreamHandler() {}
    unregisterTextStreamHandler() {}
    connect = () => new Promise(() => {});
    disconnect = async () => {};
  }
  const { startFace3LiveKitViewer } = loadAssistant('@/components/vision/protocols/liveKitViewer', {
    'livekit-client': {
      Room,
      RpcError,
      RoomEvent: new Proxy({}, { get: (_, name) => name }),
      Track: { Kind: { Audio: 'audio', Video: 'video' }, Source: {} },
    },
  });
  const seen = [];
  const viewer = startFace3LiveKitViewer(
    { url: 'wss://example', token: 'token' },
    { onAiChat: (features) => seen.push(features) }
  );
  t.after(() => viewer.close());
  const publish = (attributes) => {
    const ai = room.remoteParticipants.get('ai') || { identity: 'ai:s1', attributes: {}, trackPublications: new Map() };
    ai.attributes = { ...ai.attributes, ...attributes };
    room.remoteParticipants.set('ai', ai);
    room.emit('ParticipantAttributesChanged', attributes, ai);
  };
  return { viewer, seen, calls, publish, RpcError, answer: (next) => (reply = next) };
}

test('当前由谁应答跟随 AI 的声明', async (t) => {
  const { viewer, seen, calls, publish, RpcError, answer } = setupViewer(t);
  await assert.rejects(viewer.aiTakeover(true), { reason: 'NOT_READY' });
  publish({ 'face3.features': 'say,transcript,reply', 'face3.takeover': 'off' });
  assert.equal(seen.at(-1).takeover, false);
  assert.equal(await viewer.aiTakeover(true), true);
  const { destinationIdentity, method, payload } = calls[0];
  assert.deepEqual([destinationIdentity, method, payload], ['ai:s1', 'face3.ai.takeover', '{"on":true}']);
  /* 别的手机切换时只有这一个属性变 */
  publish({ 'face3.takeover': 'on' });
  assert.deepEqual(seen.at(-1), { say: true, transcript: true, takeover: true });
  answer(async () => {
    throw new RpcError('NOT_READY');
  });
  await assert.rejects(viewer.aiTakeover(false), { reason: 'NOT_READY' });
});

/* 对话状态：viewer 是观看端，features 是房间里 AI 的声明 */
async function setupChat(t) {
  const root = testRoot(t);
  const { useFace3AiChat } = loadAssistant('@/components/vision/useFace3AiChat');
  const requests = [];
  const errors = [];
  let settle;
  const viewer = {
    current: {
      aiTakeover: (on) => {
        requests.push(on);
        return new Promise((resolve, reject) => {
          settle = { resolve, reject };
        });
      },
    },
  };
  const onError = (error) => errors.push(error);
  let chat;
  const Page = ({ started }) => {
    chat = useFace3AiChat(viewer, undefined, undefined, { started, onTakeoverError: onError });
    return null;
  };
  const render = (started) => act(async () => root.render(createElement(Page, { started })));
  await render(false);
  return {
    render,
    requests,
    errors,
    chat: () => chat,
    offer: (takeover) => act(async () => chat.setFeatures({ say: true, transcript: true, takeover })),
    settle: (key, value) => act(async () => settle[key](value)),
  };
}

test('打字开的 AI 本来就没接管，不用再切换', async (t) => {
  const { render, requests, offer } = await setupChat(t);
  await offer(false);
  await render(true);
  assert.deepEqual(requests, []);
});

test('AI 正在接待时点输入框：换成打字；之后由按钮决定，断线重连不再改', async (t) => {
  const { render, requests, chat, offer, settle } = await setupChat(t);
  await offer(true);
  assert.deepEqual(requests, []);
  await render(true);
  assert.deepEqual(requests, [false]);
  assert.equal(chat().takeoverPending, true);
  await settle('resolve', false);
  assert.deepEqual([chat().features.takeover, chat().takeoverPending], [false, false]);

  await act(async () => void chat().setTakeover(true));
  await settle('resolve', true);
  assert.equal(chat().features.takeover, true);
  await act(async () => chat().setFeatures(null));
  await offer(true);
  assert.deepEqual(requests, [false, true]);
});

test('切换失败：保持原来的状态并报告', async (t) => {
  const { render, errors, chat, offer, settle } = await setupChat(t);
  await offer(false);
  await render(true);
  await act(async () => void chat().setTakeover(true));
  await settle('reject', Object.assign(new Error('NOT_READY'), { reason: 'NOT_READY' }));
  assert.deepEqual([chat().features.takeover, chat().takeoverPending], [false, false]);
  assert.equal(errors[0].reason, 'NOT_READY');
});

async function setupInput(t, props) {
  const root = testRoot(t);
  const box = (tag) =>
    forwardRef(({ children, sx: _sx, component: _component, ...rest }, ref) =>
      createElement(tag, { ...rest, ref }, children)
    );
  const { default: Face3AiChat } = loadAssistant('@/components/vision/Face3AiChat', {
    '@mui/material': {
      Avatar: box('span'),
      Box: box('div'),
      Button: box('button'),
      ButtonBase: box('button'),
      CircularProgress: () => createElement('i', { role: 'progressbar' }),
      Skeleton: () => createElement('i', { className: 'skeleton' }),
      IconButton: box('button'),
      TextField: ({ value, onChange, placeholder, disabled, InputProps }) =>
        createElement(
          'div',
          null,
          createElement('input', { value, onInput: onChange, readOnly: true, placeholder, disabled }),
          InputProps.endAdornment
        ),
      Typography: box('p'),
    },
    '@mui/system': { keyframes: () => '' },
    '@mui/icons-material/ArrowUpwardRounded': () => null,
    '@mui/icons-material/ErrorOutlineRounded': () => null,
    '@mui/icons-material/PersonOutlineRounded': () => null,
    'react-i18next': { useTranslation: () => ({ t: (key) => key, i18n: { language: 'zh-CN' } }) },
    '@context/GlobalContextProvider': { GlobalStateContext: createContext({}) },
    '@/components/vision/Face3Toolbar': { AiBotLineIcon: () => null },
    '@/components/vision/face3Pro': { useFace3Settings: () => ({ pro: true, textChat: true }) },
    '@/theme/appHomeStyle': { ios: {} },
  });
  const clicked = [];
  const fixed = { status: 'ready', started: true, onEnd: () => {}, onTakeover: (on) => clicked.push(on) };
  const render = (next) => act(async () => root.render(createElement(Face3AiChat, { ...fixed, ...next })));
  await render(props);
  const find = (label) => document.querySelector(`[aria-label="${label}"]`);
  return {
    render,
    clicked,
    input: () => document.querySelector('input'),
    status: () => document.querySelector('[aria-hidden="false"] > [role="status"]')?.textContent,
    send: () => find('face3.aiChat.send'),
    takeover: () => find('face3.aiChat.takeover'),
    back: () => find('face3.aiChat.backToTyping'),
  };
}

const features = (takeover) => ({ say: true, transcript: true, takeover });

test('默认可以打字；AI 接管时还是同一个输入框、不能打字，换回打字后草稿还在', async (t) => {
  const { render, clicked, input, status, send, takeover, back } = await setupInput(t, { features: features(false) });
  assert.equal(input().disabled, false);
  assert.equal(status(), undefined);
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input(), '请稍等');
    input().dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  const [box, sendButton, switchButton] = [input(), send(), takeover()];
  await act(async () => takeover().click());
  await render({ features: features(true) });
  assert.equal(status(), 'face3.aiChat.takenOver');
  assert.equal(input().disabled, true);
  assert.equal(send().disabled, true);
  assert.ok(input() === box && send() === sendButton && back() === switchButton);
  await act(async () => back().click());
  assert.deepEqual(clicked, [true, false]);
  await render({ features: features(true), takeoverPending: true });
  assert.equal(back().disabled, true);
  await render({ features: features(false) });
  assert.equal(input().value, '请稍等');
});

test('还没开始打字、AI 还没就绪：不显示「AI 接管」', async (t) => {
  const { render, input, status, takeover } = await setupInput(t, { status: 'preparing' });
  assert.equal(takeover(), null);
  assert.equal(input().disabled, true);
  await render({ features: features(true), status: 'canStart', started: false, onStart: () => {} });
  assert.deepEqual([takeover(), status()], [null, undefined]);
  assert.equal(input().disabled, false);
});

test('聊天记录加载中直接是骨架屏，不转圈；读完才显示记录或空状态', async (t) => {
  const idle = { status: 'notLive', started: false };
  const { render } = await setupInput(t, idle);
  const count = (selector) => document.querySelectorAll(`[role="log"] ${selector}`).length;
  const text = () => document.querySelector('[role="log"]').textContent;
  const loading = () => [count('.skeleton') > 0, count('[role="progressbar"]'), text()];
  assert.deepEqual(loading(), [true, 0, '']);
  await render({ ...idle, history: { status: 'loading' } });
  assert.deepEqual(loading(), [true, 0, '']);
  await render({ ...idle, history: { status: 'ready' } });
  assert.deepEqual(loading(), [false, 0, 'face3.aiChat.emptySay']);
  const messages = [{ id: 'visitor:1', role: 'visitor', text: '您好', final: true }];
  await render({ ...idle, messages, history: { status: 'ready', next: 'n' } });
  assert.equal(text(), 'face3.aiChat.loadEarlier您好');
  await render({ ...idle, messages, history: { status: 'ready', next: 'n', loadingEarlier: true } });
  assert.deepEqual(loading(), [true, 0, '您好']);
});
