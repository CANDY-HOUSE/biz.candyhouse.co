import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';

async function loadModule(file) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8').replace(
    "from 'react'",
    `from '${import.meta.resolve('react')}'`
  );
  return (await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)).default;
}
const transport = await loadModule('../src/services/storefrontTransport.js');

const a = 'a'.repeat(64);
const b = 'b'.repeat(64);
const expiresAt = Math.floor(Date.now() / 1000) + 600;
const answer = (contextTag, reset = false, text = 'ok') => Response.json({ text, contextTag, expiresAt, reset });
const message = { sessionId: 'test-chat', requestId: 'test-request', text: 'hello' };
const storage = () => {
  const items = new Map();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: (key) => items.delete(key),
  };
};

beforeEach(() => {
  globalThis.window = Object.assign(new EventTarget(), { localStorage: storage() });
  globalThis.document = new EventTarget();
  globalThis.sessionStorage = storage();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
});

function deferredReply() {
  let resolve;
  const promise = new Promise((done) => (resolve = done));
  return { promise, resolve };
}

async function send(sessionId) {
  const tab = transport();
  const responses = [];
  const unsubscribe = tab.subscribe((response) => responses.push(response));
  await tab.send({ sessionId, requestId: 'req-' + sessionId, text: 'hello' });
  unsubscribe();
  assert.equal(responses.length, 1);
  assert.equal(responses[0].sessionId, sessionId);
  assert.equal(responses[0].requestId, 'req-' + sessionId);
  return responses[0];
}

function trackLocks() {
  const held = new Set();
  const locks = {
    async request(name, options, run) {
      assert.equal(options.ifAvailable, true);
      if (held.has(name)) return run(null);
      held.add(name);
      try {
        return await run({ name });
      } finally {
        held.delete(name);
      }
    },
  };
  navigator.locks = locks;
  return held;
}

test('标签页之间不排队，第一轮结束后不补发第二轮', async (t) => {
  const held = trackLocks();
  const pending = deferredReply();
  const post = t.mock.method(globalThis, 'fetch', () => pending.promise);
  const first = send('tab-one');
  const second = await send('tab-two');
  assert.equal(second.op, 'error');
  assert.equal(second.data.code, 'CHAT_BUSY');
  pending.resolve(answer(a));
  assert.deepEqual((await first).data, { text: 'ok' });
  assert.equal(post.mock.callCount(), 1);
  assert.equal(held.size, 0);
});

for (const withLocks of [false, true]) {
  test(`${withLocks ? '有' : '没有'} Web Locks 时，切到新对话也要等旧请求结束，忙时不补发`, async (t) => {
    if (withLocks) trackLocks();
    const tab = transport();
    const replies = [];
    t.after(tab.subscribe((response) => replies.push(response)));
    const pending = deferredReply();
    const answers = [answer(a), pending.promise, answer(a)];
    const post = t.mock.method(globalThis, 'fetch', () => answers.shift());
    await tab.send(message);
    const old = tab.send({ ...message, requestId: 'old-request' });
    const next = { ...message, sessionId: 'new-chat', requestId: 'new-request' };
    const busy = tab.send(next);
    pending.resolve(answer(a));
    await Promise.all([old, busy]);
    assert.deepEqual(replies[1], {
      sessionId: next.sessionId,
      requestId: next.requestId,
      op: 'error',
      data: { code: 'CHAT_BUSY' },
    });
    assert.equal(replies[2].requestId, 'old-request');
    assert.equal(post.mock.callCount(), 2);
    await tab.send({ ...next, requestId: 'manual-request' });
    assert.equal(replies[3].requestId, 'manual-request');
    assert.deepEqual(replies[3].data, { text: 'ok' });
    assert.equal(post.mock.callCount(), 3);
  });
}

test('挂起的网络请求有截止时间，超时释放跨页锁但不自动重发', async (t) => {
  const held = trackLocks();
  let expire;
  const timer = t.mock.method(globalThis, 'setTimeout', (fn, ms) => {
    assert.ok(ms > 60000 && ms <= 120000);
    expire = fn;
  });
  const post = t.mock.method(
    globalThis,
    'fetch',
    (_, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  );
  const pending = send('stalled-tab');
  assert.equal(held.size, 1);
  assert.equal((await send('waiting-tab')).data.code, 'CHAT_BUSY');
  expire();
  const { data } = await pending;
  assert.match(data.detail, /^AbortError: /);
  assert.deepEqual({ ...data, detail: '' }, { code: 'NETWORK_ERROR', detail: '', reset: true });
  assert.equal(held.size, 0);
  assert.equal(post.mock.callCount(), 1);
  timer.mock.restore();
  post.mock.mockImplementation(() => answer(a));
  assert.deepEqual((await send('waiting-tab')).data, { text: 'ok' });
});

test('没有 Web Locks 时只发送一次，409 提示先核实结果', async (t) => {
  const post = t.mock.method(globalThis, 'fetch', () =>
    Response.json({ code: 'REQUEST_IN_PROGRESS' }, { status: 409 })
  );
  const result = await send('other-tab');
  assert.equal(result.op, 'error');
  assert.deepEqual(result.data, { code: 'REQUEST_IN_PROGRESS', detail: 'HTTP 409' });
  assert.equal(post.mock.callCount(), 1);
});

test('登录成功只回传确认文字与重置标记，换页沿用对话和服务端标记，登出再清一次', async (t) => {
  const posts = [];
  const replies = [answer(a), answer(b, true), answer(b), answer(a, true)];
  t.mock.method(globalThis, 'fetch', (_, { body }) => {
    posts.push(JSON.parse(body));
    return replies.shift();
  });
  transport().conversation.save(message.sessionId);
  assert.deepEqual((await send(message.sessionId)).data, { text: 'ok' });
  assert.deepEqual((await send(message.sessionId)).data, { text: 'ok', reset: true });
  assert.deepEqual(JSON.parse(window.localStorage.getItem('storefront.context')), { contextTag: b, expiresAt });
  assert.deepEqual((await send(transport().conversation.load())).data, { text: 'ok' });
  assert.deepEqual((await send(message.sessionId)).data, { text: 'ok', reset: true });
  assert.deepEqual(
    posts.map((p) => p.contextTag),
    [undefined, a, b, b]
  );
  assert.ok(posts.every((p) => p.sessionId === message.sessionId));
});

test('新对话写入失败时不在下页恢复旧编号', () => {
  const { conversation } = transport();
  conversation.save('previous-chat');
  sessionStorage.setItem = () => {
    throw new Error('quota');
  };
  conversation.save('current-chat');
  assert.equal(conversation.load(), null);
});

test('切到新对话后，迟到的回复不能覆盖已保存的对话或标记', async (t) => {
  const tab = transport();
  t.after(tab.subscribe(() => {}));
  tab.conversation.save(message.sessionId);
  const pending = deferredReply();
  t.mock.method(globalThis, 'fetch', () => pending.promise);
  const late = tab.send(message);
  tab.conversation.save('new-session');
  pending.resolve(answer(a));
  await late;
  assert.equal(sessionStorage.getItem('storefront.conversationId'), 'new-session');
});

async function mountChat(t, tab) {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://store.invalid/', pretendToBeVisual: true });
  globalThis.window = dom.window;
  globalThis.document = window.document;
  navigator.userAgent = window.navigator.userAgent;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { act, createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const useChat = await loadModule('../src/components/ai-assistant/useAiAssistant.js');
  const root = createRoot(document.getElementById('root'));
  const ui = {};
  function Chat({ active }) {
    Object.assign(ui, useChat({ transport: tab, active }));
    return null;
  }
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  const show = (active) => act(async () => root.render(createElement(Chat, { active })));
  await show(true);
  return { ui, show, act, tick: (ms = 0) => act(async () => t.mock.timers.tick(ms)) };
}

// 保留旧页面的 React 状态，模拟同一标签页访问商品详情，再从浏览器前进后退缓存返回。
for (const step of ['登录', '新对话', '只浏览商品', '同一对话翻页', '其他标签页换账号']) {
  test(`${step}后返回旧页面，继续标签页当前的对话`, async (t) => {
    const tab = transport();
    const { ui, act } = await mountChat(t, tab);
    const posts = [];
    const nextTag = step === '登录' || step === '其他标签页换账号' ? b : a;
    const unchanged = step === '只浏览商品';
    const replies = [answer(a, false, 'JP#11'), answer(nextTag, nextTag !== a, 'JP#6'), answer(nextTag)];
    t.mock.method(globalThis, 'fetch', (_, { body }) => {
      posts.push(JSON.parse(body));
      return replies.shift();
    });
    await act(async () => {
      ui.send('show orders');
    });
    assert.equal(ui.messages.at(-1).text, 'JP#11');
    await act(async () => ui.setInput('draft'));
    window.dispatchEvent(new window.PageTransitionEvent('pagehide', { persisted: true }));
    const otherPage = transport();
    const current = step === '新对话' ? 'new-session' : otherPage.conversation.load();
    otherPage.conversation.save(current);
    if (step === '其他标签页换账号') {
      await send('other-tab');
      await act(async () => {
        window.dispatchEvent(new window.Event('storage'));
      });
    } else if (!unchanged) {
      assert.equal((await send(current)).data.text, 'JP#6');
    }
    await act(async () => {
      window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: true }));
    });
    assert.equal(tab.conversation.load(), current);
    assert.equal(ui.input, unchanged ? 'draft' : '');
    assert.equal(ui.messages.length, unchanged ? 2 : 0);
    await act(async () => {
      ui.send('second one');
    });
    assert.equal(posts.length, unchanged ? 2 : 3);
    assert.equal(posts.at(-1).contextTag, nextTag);
    assert.equal(posts.at(-1).sessionId, current);
    assert.equal(sessionStorage.getItem('storefront.conversationId'), `${current}.${posts.at(-1).requestId}`);
    await act(async () => ui.reset());
    assert.notEqual(tab.conversation.load(), current);
  });
}

test('其他标签页切换登录或从页面缓存恢复时清理，旧请求不能恢复之前的账号', async (t) => {
  const first = transport();
  const clear = t.mock.fn();
  const receive = t.mock.fn();
  const stop = first.subscribe(receive, clear);
  t.after(stop);
  const pending = deferredReply();
  const replies = [answer(a), pending.promise, answer(b, true), answer(a, true)];
  t.mock.method(globalThis, 'fetch', () => replies.shift());
  await first.send(message);
  const late = first.send({ ...message, requestId: 'old-request' });
  await send('other-tab');
  window.dispatchEvent(new Event('storage'));
  assert.equal(clear.mock.callCount(), 1);
  pending.resolve(answer(a));
  await late;
  assert.equal(receive.mock.callCount(), 1);
  assert.equal(JSON.parse(window.localStorage.getItem('storefront.context')).contextTag, b);
  await send('other-tab');
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  assert.equal(clear.mock.callCount(), 2);
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(clear.mock.callCount(), 2);
});

// 让两个 transport 使用真正的 BroadcastChannel，等接收端处理完消息再断言，不靠计时猜测。
function watchBroadcasts() {
  const channels = [];
  window.BroadcastChannel = class extends BroadcastChannel {
    constructor(name) {
      super(name);
      channels.push(this);
    }
  };
  return () => once(channels[0], 'message', { signal: AbortSignal.timeout(2000) });
}

for (const mode of ['正常', '禁用', '写入超限', '写入和删除均失败']) {
  test(`网页存储${mode}，其他标签页切换账号后立即清理，迟到的订单不能恢复`, async (t) => {
    const broadcast = watchBroadcasts();
    if (mode === '禁用') window.localStorage = undefined;
    const first = transport();
    const clear = t.mock.fn();
    const receive = t.mock.fn();
    t.after(first.subscribe(receive, clear));
    const pending = deferredReply();
    const replies = [answer(a), pending.promise, answer(b, true), answer(b), answer(b)];
    const tags = [];
    t.mock.method(globalThis, 'fetch', (_, { body }) => {
      tags.push(JSON.parse(body).contextTag);
      return replies.shift();
    });
    await first.send(message);
    if (mode === '写入超限' || mode === '写入和删除均失败') {
      window.localStorage.setItem = () => {
        throw new Error('quota');
      };
      if (mode === '写入和删除均失败') window.localStorage.removeItem = window.localStorage.setItem;
    }
    const late = first.send({ ...message, requestId: 'old-order' });
    const changed = broadcast();
    await send('other-tab');
    const [event] = await changed;
    assert.deepEqual(event.data, { synced: mode === '正常' || mode === '写入超限', contextTag: b });
    assert.equal(clear.mock.callCount(), 1);
    window.dispatchEvent(new Event('storage'));
    pending.resolve(answer(a));
    await late;
    assert.equal(receive.mock.callCount(), 1);
    await first.send({ ...message, requestId: 'new-order' });
    document.dispatchEvent(new Event('visibilitychange'));
    await first.send({ ...message, requestId: 'follow-up' });
    assert.equal(clear.mock.callCount(), 1);
    assert.equal(receive.mock.callCount(), 3);
    assert.deepEqual(tags, [undefined, a, mode === '禁用' ? undefined : a, mode === '正常' ? b : undefined, b]);
  });
}

test('写入超限时删除旧标记，缓存页即使漏掉跨页通知也会清空', async (t) => {
  const first = transport();
  const clear = t.mock.fn();
  t.after(first.subscribe(() => {}, clear));
  const replies = [answer(a), answer(b, true)];
  t.mock.method(globalThis, 'fetch', () => replies.shift());
  await first.send(message);
  window.localStorage.setItem = () => {
    throw new Error('quota');
  };
  await send('other-tab');
  assert.equal(window.localStorage.getItem('storefront.context'), null);
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  assert.equal(clear.mock.callCount(), 1);
});

for (const method of ['getItem', 'setItem']) {
  test(`网页存储 ${method} 失败且首轮还没有标记时，其他标签页登出也能阻止旧回复`, async (t) => {
    const broadcast = watchBroadcasts();
    window.localStorage[method] = () => {
      throw new Error('denied');
    };
    const first = transport();
    const receive = t.mock.fn();
    const clear = t.mock.fn();
    t.after(first.subscribe(receive, clear));
    const pending = deferredReply();
    const replies = [pending.promise, answer(b, true)];
    t.mock.method(globalThis, 'fetch', () => replies.shift());
    const late = first.send(message);
    const changed = broadcast();
    await send('other-tab');
    await changed;
    pending.resolve(answer(a));
    await late;
    assert.equal(clear.mock.callCount(), 1);
    assert.equal(receive.mock.callCount(), 0);
  });
}

test('页面在后台过期，即使计时器暂停也会在恢复时清空', async (t) => {
  const tab = transport();
  const clear = t.mock.fn();
  t.after(tab.subscribe(() => {}, clear));
  t.mock.method(globalThis, 'fetch', () => answer(a));
  await tab.send(message);
  t.mock.method(Date, 'now', () => expiresAt * 1000);
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(clear.mock.callCount(), 1);
});

test('禁用网页存储时只在当前页续聊，恢复缓存页面时不复用旧账号', async (t) => {
  Object.defineProperty(window, 'localStorage', {
    get() {
      throw new Error('denied');
    },
  });
  const tab = transport();
  const clear = t.mock.fn();
  t.after(tab.subscribe(() => {}, clear));
  const tags = [];
  t.mock.method(globalThis, 'fetch', (_, { body }) => {
    tags.push(JSON.parse(body).contextTag);
    return answer(a);
  });
  await tab.send(message);
  await tab.send({ ...message, requestId: 'second-request' });
  assert.deepEqual(tags, [undefined, a]);
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  assert.equal(clear.mock.callCount(), 1);
  await tab.send(message);
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(clear.mock.callCount(), 1);
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(clear.mock.callCount(), 2);
});

test('服务端拒绝旧标记或无法确认结果时清除旧会话，不重发，不把回包丢失当成未送出', async (t) => {
  const replies = [
    Response.json({ code: 'CHAT_SESSION_CHANGED' }, { status: 409 }),
    Response.json({ code: 'CHAT_UNAVAILABLE' }, { status: 503 }),
    new Response('', { status: 502 }),
    new Error('response lost'),
  ];
  const post = t.mock.method(globalThis, 'fetch', () => {
    const item = replies.shift();
    if (item instanceof Error) throw item;
    return item;
  });
  for (const [code, detail] of [
    ['CHAT_SESSION_CHANGED', 'HTTP 409'],
    ['CHAT_UNAVAILABLE', 'HTTP 503'],
    ['INTERNAL_ERROR', 'HTTP 502'],
    ['NETWORK_ERROR', 'Error: response lost'],
  ]) {
    window.localStorage.setItem('storefront.context', JSON.stringify({ contextTag: a, expiresAt }));
    assert.deepEqual((await send('stale-tab')).data, { code, detail, reset: true });
    assert.equal(window.localStorage.getItem('storefront.context'), null);
  }
  assert.equal(post.mock.callCount(), 4);
});

test('日本站和 Global 共用登入，對話分開，送出店別、語言和當地時區', async () => {
  const jp = transport('jp');
  const global = transport('global');
  jp.conversation.save('shop-japan');
  global.conversation.save('shop-global');
  assert.equal(transport('jp').conversation.load(), 'shop-japan');
  assert.equal(transport('global').conversation.load(), 'shop-global');
  window.localStorage.setItem('storefront.context', JSON.stringify({ contextTag: a, expiresAt }));
  const stop = global.subscribe(() => {});
  let posted;
  globalThis.fetch = async (_, { body }) => {
    posted = JSON.parse(body);
    return answer(a);
  };
  try {
    const turn = { ...message, sessionId: 'shop-global', lang: 'en', timezone: 'America/Los_Angeles' };
    await global.send(turn);
    assert.deepEqual(posted, { ...turn, store: 'global', contextTag: a });
    assert.equal(transport('jp').conversation.load(), 'shop-japan');
  } finally {
    stop();
  }
});

function supportReply({ cursor = 'c1', text = '', contextTag = a, reset = false } = {}) {
  return Response.json({ text, contextTag, expiresAt, reset, support: { cursor, paused: !text } });
}

for (const store of ['jp', 'global']) {
  test(`${store} 真人接手不顯示空白泡泡，重疊訊息只出現一次，交還 AI 不會跳過未讀訊息`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const tab = transport(store);
    const { ui, act, tick, show } = await mountChat(t, tab);
    const staff = { id: 'm1', text: '我先查一下' };
    const replies = [
      supportReply(),
      Response.json({ messages: [staff], cursor: 'c2', paused: true }),
      supportReply({ cursor: 'c3', text: 'AI 已回覆' }),
      Response.json({ messages: [staff, { id: 'm2', text: '已確認' }], cursor: 'c4', paused: false }),
      Response.json({ closed: true }),
    ];
    const posts = [];
    t.mock.method(globalThis, 'fetch', (_, { body }) => {
      posts.push(JSON.parse(body));
      return replies.shift();
    });
    await act(async () => ui.send('hello'));
    assert.equal(ui.pending, false);
    assert.deepEqual(
      ui.messages.map((m) => m.text),
      ['hello']
    );
    await tick();
    assert.equal(ui.messages.at(-1).text, staff.text);
    const { requestId, ...read } = posts[1];
    assert.ok(requestId && requestId !== posts[0].requestId);
    assert.deepEqual(read, { op: 'support', store, sessionId: posts[0].sessionId, cursor: 'c1', contextTag: a });
    await show(false);
    await tick(30000);
    assert.equal(posts.length, 2);
    await show(true);
    await act(async () => ui.send('follow up'));
    await tick();
    assert.equal(posts[3].cursor, 'c2');
    assert.deepEqual(
      ui.messages.map((m) => m.text),
      ['hello', staff.text, 'follow up', 'AI 已回覆', '已確認']
    );
    await tick(3000);
    await tick(30000);
    assert.equal(posts.length, 5);
    assert.equal(tab.conversation.loadSupport(), undefined);
  });
}

for (const step of ['新對話', '登入', '其他分頁切換帳號']) {
  test(`${step}時不顯示遲到的真人回覆`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const tab = transport();
    const { ui, act, tick } = await mountChat(t, tab);
    const pending = deferredReply();
    const replies = [
      supportReply(),
      pending.promise,
      supportReply({ contextTag: b, cursor: 'new', text: '登入成功', reset: true }),
    ];
    const posts = [];
    t.mock.method(globalThis, 'fetch', (_, { body }) => {
      posts.push(JSON.parse(body));
      return replies.shift();
    });
    await act(async () => ui.send('hello'));
    await tick();
    await tick(3000);
    assert.equal(posts.length, 2);
    if (step === '新對話') await act(async () => ui.reset());
    else if (step === '登入') await act(async () => ui.send('login'));
    else {
      window.localStorage.setItem('storefront.context', JSON.stringify({ contextTag: b, expiresAt }));
      await act(async () => window.dispatchEvent(new window.Event('storage')));
    }
    await act(async () => pending.resolve(Response.json({ messages: [{ id: 'm1', text: '舊帳戶' }], cursor: 'c2' })));
    assert.deepEqual(
      ui.messages.map((m) => m.text),
      step === '登入' ? ['登入成功'] : []
    );
    assert.equal(tab.conversation.loadSupport(), step === '登入' ? 'new' : undefined);
  });
}

test('換商品沿用同一頁籤的客服已讀位置，背景暫停，回前景補讀', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const tab = transport();
  const { ui, act, tick } = await mountChat(t, tab);
  const replies = [
    supportReply(),
    Response.json({ messages: [{ id: 'm1', text: '收到' }], cursor: 'c2', paused: true }),
  ];
  const post = t.mock.method(globalThis, 'fetch', () => replies.shift());
  Object.defineProperty(document, 'hidden', { writable: true, value: true });
  await act(async () => ui.send('hello'));
  await tick(30000);
  assert.equal(post.mock.callCount(), 1);
  document.hidden = false;
  document.dispatchEvent(new window.Event('visibilitychange'));
  await tick();
  assert.equal(ui.messages.at(-1).text, '收到');
  const next = transport();
  t.after(next.subscribe(() => {}));
  assert.equal(next.conversation.loadSupport(), 'c2');
  const global = transport('global');
  t.after(global.subscribe(() => {}));
  assert.equal(global.conversation.loadSupport(), undefined);
});
