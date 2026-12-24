import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { loadAssistant } from './load-assistant.mjs';
import { once } from 'node:events';

// 網站沒登入時，登入服務回空物件。
let siteLink;
const { default: transport } = loadAssistant('@/services/storefrontTransport', {
  '@/services/identityApi': { post: (path, body) => siteLink(path, body) },
});

const a = 'a'.repeat(64);
const b = 'b'.repeat(64);
const expiresAt = Math.floor(Date.now() / 1000) + 600;
const open = (contextTag = a) => Response.json({ contextTag, expiresAt });
const knownVisitor = () =>
  window.localStorage.setItem('storefront.context', JSON.stringify({ contextTag: a, expiresAt }));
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
  siteLink = async () => ({});
  globalThis.window = Object.assign(new EventTarget(), { localStorage: storage() });
  knownVisitor();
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
    if (ms > 120000) return;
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
  assert.deepEqual({ ...data, detail: '' }, { code: 'NETWORK_ERROR', detail: '', uncertain: true });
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
  window.localStorage.removeItem('storefront.context');
  const posts = [];
  const replies = [open(), answer(a), answer(b, true), answer(b), answer(a, true)];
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
    [undefined, a, a, b, b]
  );
  assert.ok(posts.every((p) => p.sessionId === message.sessionId));
});

test('网站已登录时，发消息前先沿用同一个登录，之后不再查询，消息不带票据', async (t) => {
  const ticket = 't'.repeat(43);
  for (const visited of [false, true]) {
    window.localStorage.removeItem('storefront.context');
    if (visited) knownVisitor();
    const links = [];
    siteLink = async (...request) => {
      links.push(request);
      return { ticket };
    };
    const posts = [];
    t.mock.method(globalThis, 'fetch', (_, { body }) => {
      const request = JSON.parse(body);
      posts.push(request);
      return Response.json({ contextTag: b, expiresAt, signedIn: true, ...(request.op !== 'open' && { text: 'ok' }) });
    });
    assert.deepEqual((await send(message.sessionId)).data, { text: 'ok' });
    assert.deepEqual((await send(message.sessionId)).data, { text: 'ok' });
    assert.deepEqual(links, [['/link', { storefront: true }]]);
    assert.deepEqual(
      posts.map((p) => [p.op, p.login, p.contextTag, p.text]),
      [
        ['open', ticket, undefined, undefined],
        [undefined, undefined, b, 'hello'],
        [undefined, undefined, b, 'hello'],
      ]
    );
    const saved = window.localStorage.getItem('storefront.context');
    assert.deepEqual(JSON.parse(saved), { contextTag: b, expiresAt, signedIn: true });
  }
});

test('查不到网站登录时照常以访客身份发送，访客每次发消息都重新查询', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  let asked = 0;
  siteLink = async () => {
    if (++asked === 1) throw new Error('HTTP 503');
    return {};
  };
  const post = t.mock.method(globalThis, 'fetch', () => answer(a));
  assert.deepEqual((await send(message.sessionId)).data, { text: 'ok' });
  assert.deepEqual((await send(message.sessionId)).data, { text: 'ok' });
  assert.equal(asked, 2);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(post.mock.callCount(), 2);
});

test('查询网站登录期间登录已变更，消息不发出', async (t) => {
  const pending = deferredReply();
  siteLink = () => pending.promise;
  const post = t.mock.method(globalThis, 'fetch', () => answer(b));
  const tab = transport();
  const synced = t.mock.fn();
  t.after(tab.subscribe(() => {}, synced));
  const sending = tab.send(message);
  window.localStorage.setItem('storefront.context', JSON.stringify({ contextTag: b, expiresAt }));
  pending.resolve({ ticket: 't'.repeat(43) });
  await sending;
  assert.equal(post.mock.callCount(), 0);
  assert.equal(synced.mock.callCount(), 1);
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

async function mountChat(t, tab, { fresh = false, onReply } = {}) {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://store.invalid/', pretendToBeVisual: true });
  globalThis.window = dom.window;
  if (!fresh) knownVisitor();
  globalThis.document = window.document;
  navigator.userAgent = window.navigator.userAgent;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { act, createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { default: useChat } = loadAssistant('@/components/ai-assistant/useAiAssistant');
  const root = createRoot(document.getElementById('root'));
  const ui = {};
  function Chat({ active }) {
    Object.assign(ui, useChat({ transport: tab, active, onReply }));
    return null;
  }
  const unmount = () => act(async () => root.unmount());
  t.after(async () => {
    await unmount();
    dom.window.close();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  const show = (active) => act(async () => root.render(createElement(Chat, { active })));
  await show(true);
  return { ui, show, act, unmount, tick: (ms = 0) => act(async () => t.mock.timers.tick(ms)) };
}

// 共用氣泡的介面操作只屬於發問的這一輪，客服信箱游標會隨正常回覆一起送達。
async function mountBiz(t, apply, { feedback, onReply, support } = {}) {
  let receive, request, input;
  // 畫面回報的結果由模型寫成一句，測試以代碼代替模型的句子。
  const outcome = t.mock.fn(async (params) => '模型：' + params.outcome.code);
  const host = {
    outcome,
    support,
    subscribe: (handler) => {
      receive = handler;
      return () => {
        receive = null;
      };
    },
    prepareUi: (followUp, requestId, text) => {
      input = text;
      return { ui: { pages: ['autoLock'], offer: followUp }, apply, feedback };
    },
    send: (req) => {
      assert.equal(input, req.text);
      request = req;
    },
  };
  const chat = await mountChat(t, host, { onReply });
  const reply = (data, sent = request) => receive({ ...sent, op: data.code ? 'error' : 'reply', data });
  return { ...chat, reply, outcome, request: () => request };
}

test('Biz3 操作等待裝置回條，重複訊息只處理一次，保留排程通知', async (t) => {
  let complete;
  const action = { target: 'autoLock', value: '30', apply: true };
  const apply = t.mock.fn(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      })
  );
  const { ui, act, request, reply, outcome } = await mountBiz(t, apply);
  await act(async () => {
    ui.send('幫我設定 30 秒後自動上鎖');
  });
  assert.deepEqual(request().ui.pages, ['autoLock']);
  const data = { text: '交給 App 設定。\n\n排程通知', uiAction: action, support: { cursor: '', paused: false } };
  await act(async () => {
    void reply(data);
    await reply(data);
  });
  assert.equal(ui.pending, true);
  assert.equal(ui.messages.at(-1).text, data.text);
  const saved = { code: 'saved', target: 'autoLock', device: '玄關', value: '30' };
  const wording = deferredReply();
  outcome.mock.mockImplementationOnce(() => wording.promise);
  await act(async () => complete({ outcome: saved }));
  // 句子寫好之前維持等待，客人不能搶在結果之前發問。
  assert.equal(ui.pending, true);
  assert.equal(ui.send('再問一句'), false);
  const { requestId, ...sent } = outcome.mock.calls[0].arguments[0];
  assert.ok(requestId && requestId !== request().requestId);
  assert.deepEqual(sent, { sessionId: request().sessionId, lang: undefined, outcome: saved });
  await act(async () => wording.resolve('裝置已確認'));
  await act(async () => reply(data));
  assert.equal(ui.pending, false);
  assert.deepEqual(ui.messages.at(-1), { id: 3, role: 'assistant', text: '裝置已確認' });
  assert.equal(outcome.mock.callCount(), 1);
  assert.deepEqual(
    apply.mock.calls.map((c) => c.arguments[0]),
    [action]
  );
});

test('宿主拒絕時不顯示開頁提示、不縮小面板，通知與實際結果各保留一次', async (t) => {
  const feedback = {};
  const onReply = t.mock.fn();
  const apply = t.mock.fn(({ target }, active) => {
    assert.equal(active(), true);
    feedback.navigation = { target, status: 'failed' };
    return { outcome: { code: 'choose', target } };
  });
  const { ui, act, request, reply, outcome } = await mountBiz(t, apply, { feedback, onReply });
  await act(async () => ui.send('帶我去'));
  const data = {
    text: '正在開啟頁面。\n\n排程通知',
    notices: '排程通知',
    replyLanguage: 'zh-TW',
    uiAction: { target: 'autoLock' },
  };
  await act(async () => reply(data));
  assert.deepEqual(
    ui.messages.map((message) => message.text),
    ['帶我去', '排程通知', '模型：choose']
  );
  // 句子沿用本輪回覆的語言。
  assert.equal(outcome.mock.calls[0].arguments[0].lang, 'zh-TW');
  assert.equal(apply.mock.calls[0].arguments.length, 2);
  assert.equal(onReply.mock.callCount(), 0);
  await act(async () => ui.send('你沒開啊'));
  assert.deepEqual(request().ui.offer.navigation, { target: 'autoLock', status: 'failed' });
  await act(async () => reply({ text: '收到' }));
  await act(async () => ui.send('再試一次'));
  assert.equal(request().ui.offer, undefined);
  const pending = deferredReply();
  apply.mock.mockImplementation(() => pending.promise);
  await act(async () => {
    void reply(data);
  });
  assert.equal(ui.messages.at(-1).text, '再試一次');
  assert.equal(onReply.mock.callCount(), 1);
  feedback.navigation.status = 'opened';
  await act(async () => pending.resolve());
  assert.equal(ui.messages.at(-1).text, data.text);
  assert.equal(onReply.mock.callCount(), 2);
});

test('缺值只顯示模型追問，供下一輪接續。有值改用畫面核對的確認，保留排程通知', async (t) => {
  const target = 'autoLock';
  const { ui, act, request, reply } = await mountBiz(t, ({ value }) => ({
    followUp: { target, hasValue: !!value },
    ...(value && { outcome: { code: 'confirm', target, device: '玄關', value } }),
  }));
  await act(async () => ui.send('自動上鎖在哪？'));
  await act(async () => reply({ text: '解鎖後要等幾秒？', uiAction: { target } }));
  await act(async () => ui.send('30 秒呢？'));
  assert.deepEqual(request().ui.offer, { target, hasValue: false });
  await act(async () =>
    reply({ text: '前往設定。\n\n排程通知', notices: '排程通知', uiAction: { target, value: '30' } })
  );
  assert.deepEqual(
    ui.messages.map((m) => m.text),
    ['自動上鎖在哪？', '解鎖後要等幾秒？', '30 秒呢？', '排程通知', '模型：confirm']
  );
  await act(async () => ui.send('好'));
  assert.deepEqual(request().ui.offer, { target, hasValue: true });
});

test('導覽後的代設提問只承接緊接的回覆，離開面板或新對話即失效', async (t) => {
  const followUp = { target: 'autoLock', hasValue: true };
  const { ui, act, show, request, reply } = await mountBiz(t, () => ({
    outcome: { code: 'confirm', target: 'autoLock', value: '30' },
    followUp,
  }));
  for (const step of ['accept', 'closed', 'new', 'another']) {
    await act(async () => ui.send('30 秒自動上鎖在哪設定？'));
    assert.equal(request().ui.offer, undefined);
    await act(async () => reply({ text: '正在開啟頁面。', uiAction: { target: 'autoLock', value: '30' } }));
    assert.equal(ui.messages.at(-1).text, '模型：confirm');
    if (step === 'closed') {
      await show(false);
      await show(true);
    }
    if (step === 'new') await act(async () => ui.reset());
    if (step === 'another') {
      await act(async () => ui.send('電量多少？'));
      await act(async () => reply({ text: '90%' }));
    }
    await act(async () => ui.send('好'));
    assert.deepEqual(request().ui.offer, step === 'accept' ? followUp : undefined, step);
    await act(async () => reply({ text: '收到' }));
  }
});

test('模型寫不出句子時原樣顯示代碼與事實，不能成為可確認的提議', async (t) => {
  const target = 'autoLock';
  const fact = { code: 'confirm', target, device: '玄關', value: '30' };
  const feedback = { navigation: { target, status: 'requested' } };
  const apply = t.mock.fn(() => ({ outcome: fact, followUp: { target, hasValue: true } }));
  const { ui, act, request, reply, outcome } = await mountBiz(t, apply, { feedback });
  const data = { text: '前往設定。', uiAction: { target, value: '30' } };
  for (const [failure, row] of [
    [Object.assign(new Error('TIMEOUT'), { code: 'TIMEOUT' }), { code: 'TIMEOUT', detail: 'confirm autoLock 玄關 30' }],
    [
      Object.assign(new Error('CHAT_BUSY'), { code: 'CHAT_BUSY', detail: 'HTTP 429' }),
      { code: 'CHAT_BUSY', detail: 'confirm autoLock 玄關 30 HTTP 429' },
    ],
    [new TypeError('offline'), { code: 'INTERNAL_ERROR', detail: 'confirm autoLock 玄關 30 offline' }],
    ['  ', { code: 'INTERNAL_ERROR', detail: 'confirm autoLock 玄關 30' }],
  ]) {
    outcome.mock.mockImplementationOnce(async () => {
      if (typeof failure !== 'string') throw failure;
      return failure;
    });
    await act(async () => ui.send('30 秒自動上鎖'));
    await act(async () => reply(data));
    const { id, ...shown } = ui.messages.at(-1);
    assert.ok(id);
    assert.deepEqual(shown, { role: 'error', text: '', ...row });
    assert.equal(ui.pending, false);
    await act(async () => ui.send('好'));
    assert.deepEqual(request().ui.offer, feedback);
    await act(async () => reply({ text: '收到' }));
  }
});

test('操作未執行或執行時拋錯，句子由模型撰寫，畫面的錯誤碼與原因照樣附上', async (t) => {
  const target = 'autoLock';
  const apply = t.mock.fn(() => {
    throw Object.assign(new Error('native bridge closed'), { code: 'E_BRIDGE' });
  });
  const { ui, act, show, reply, outcome } = await mountBiz(t, apply, { feedback: {} });
  const data = { text: '正在設定。', replyLanguage: 'en', uiAction: { target, value: '30', apply: true } };
  await act(async () => ui.send('30 秒自動上鎖'));
  await act(async () => reply(data));
  const { id, ...failed } = ui.messages.at(-1);
  assert.ok(id);
  assert.deepEqual(failed, {
    role: 'error',
    text: '模型：unconfirmed',
    code: 'UI_UNKNOWN',
    detail: 'E_BRIDGE native bridge closed',
  });
  assert.deepEqual(outcome.mock.calls[0].arguments[0].outcome, { code: 'unconfirmed', target });
  assert.equal(outcome.mock.calls[0].arguments[0].lang, 'en');

  await act(async () => ui.send('再一次'));
  await show(false);
  await act(async () => reply(data));
  assert.equal(apply.mock.callCount(), 1);
  assert.deepEqual(outcome.mock.calls[1].arguments[0].outcome, { code: 'cancelled', target });
  assert.deepEqual((({ role, text, code, detail }) => ({ role, text, code, detail }))(ui.messages.at(-1)), {
    role: 'error',
    text: '模型：cancelled',
    code: 'UI_CANCELLED',
    detail: undefined,
  });
  assert.equal(ui.pending, false);

  // 模型無法回應時，未執行的原因仍以代碼顯示。
  outcome.mock.mockImplementationOnce(async () => {
    throw Object.assign(new Error('SEND_FAILED'), { code: 'SEND_FAILED' });
  });
  await show(true);
  await act(async () => ui.send('第三次'));
  await show(false);
  await act(async () => reply(data));
  assert.deepEqual((({ role, text, code, detail }) => ({ role, text, code, detail }))(ui.messages.at(-1)), {
    role: 'error',
    text: '',
    code: 'SEND_FAILED',
    detail: 'UI_CANCELLED cancelled autoLock',
  });
});

test('舊回合的回覆只補在原來的逾時位置，新一輪提議仍可確認', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const proposal = { target: 'deviceName', hasValue: true };
  const apply = t.mock.fn(() => ({ outcome: { code: 'confirm', target: proposal.target }, followUp: proposal }));
  const { ui, act, request, reply, tick, outcome } = await mountBiz(t, apply);
  await act(async () => ui.send('買鎖'));
  const first = request();
  await tick(60001);
  await act(async () => ui.send('第二題'));
  const second = request();
  await tick(60001);
  await act(async () => ui.send('改名'));
  await act(async () => reply({ text: '提議', uiAction: { target: proposal.target } }));
  const delayed = { text: '導覽與通知', notices: '排程通知', uiAction: { target: 'shopProduct' } };
  await act(async () => reply(delayed, first));
  await act(async () => reply(delayed, first));
  await act(async () => reply({ text: '第二題答案' }, second));
  assert.deepEqual(
    ui.messages.map((m) => m.text ?? m.code),
    ['買鎖', 'TIMEOUT', '排程通知', '第二題', 'TIMEOUT', '第二題答案', '改名', '模型：confirm']
  );
  assert.equal(ui.messages[1].detail, 'UI_CANCELLED shopProduct');
  assert.equal(apply.mock.callCount(), 1);
  assert.equal(outcome.mock.callCount(), 1);
  await act(async () => ui.send('好'));
  assert.deepEqual(request().ui.offer, proposal);
});

for (const step of ['收起', '客服插話', '客服接手']) {
  test(step + '發生在等待模型寫出確認問題期間，提議不復活', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const staff = step === '客服插話' ? [{ id: 'm1', text: '真人回覆' }] : [];
    const support = async () => ({ messages: staff, paused: step === '客服接手', cursor: 'c1' });
    const target = 'autoLock';
    const apply = () => ({ outcome: { code: 'confirm', target }, followUp: { target, hasValue: true } });
    const { ui, act, request, reply, tick, outcome, show } = await mountBiz(t, apply, { support });
    const pending = deferredReply();
    outcome.mock.mockImplementationOnce(() => pending.promise);
    await act(async () => ui.send('自動上鎖'));
    await act(async () => {
      void reply({ text: '設定提議', support: { cursor: '' }, uiAction: { target } });
    });
    assert.equal(outcome.mock.callCount(), 1);
    if (step === '收起') {
      await show(false);
      await show(true);
    } else await tick();
    await act(async () => pending.resolve('過期提議'));
    assert.equal(ui.pending, false);
    assert.deepEqual(
      ui.messages.map((m) => m.text),
      ['自動上鎖', ...(step === '收起' ? ['模型：cancelled'] : staff.map((m) => m.text))]
    );
    await act(async () => ui.send('好'));
    assert.equal(request().ui.offer, undefined);
  });
}

for (const stage of ['apply', 'outcome']) {
  test(stage + ' 等不到回執時釋放輸入，保留已知結果，晚到的回執不覆寫下一輪', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const target = 'autoLock';
    const result = { outcome: { code: 'saved', target, value: '30' } };
    const pending = deferredReply();
    const apply = t.mock.fn(() => (stage === 'apply' ? pending.promise : result));
    const { ui, act, request, reply, tick, outcome } = await mountBiz(t, apply);
    if (stage === 'outcome') outcome.mock.mockImplementationOnce(() => pending.promise);
    await act(async () => ui.send('設定'));
    await act(async () => {
      void reply({ text: '進度與通知', notices: '通知', uiAction: { target, value: '30', apply: true } });
    });
    assert.equal(ui.pending, true);
    await tick(60001);
    assert.equal(ui.pending, false);
    assert.equal(ui.messages.at(-1).code, 'TIMEOUT');
    assert.equal(ui.messages.at(-1).detail, stage === 'apply' ? 'unconfirmed autoLock' : 'saved autoLock 30');
    await act(async () => ui.send('下一題'));
    assert.equal(request().ui.offer, undefined);
    await act(async () => pending.resolve(stage === 'apply' ? result : '遲到的句子'));
    assert.equal(ui.pending, true);
    assert.equal(ui.messages.at(-1).text, '下一題');
    assert.equal(apply.mock.callCount(), 1);
    assert.equal(apply.mock.calls[0].arguments[1](), false);
  });
}

for (const store of ['jp', 'global', 'biz']) {
  test(store + ' 模型失敗仍接收真人訊息，模型錯誤只顯示一次', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const error = { code: 'INTERNAL_ERROR', detail: 'HTTP 503', uncertain: true, support: { cursor: 'c1' } };
    const support = async ({ cursor }) => {
      assert.equal(cursor, 'c1');
      return { messages: [{ id: 'm1', text: '已收到' }], cursor: 'c2' };
    };
    t.mock.method(globalThis, 'fetch', async (_, { body }) => {
      const req = JSON.parse(body);
      return Response.json(
        req.op === 'support' ? await support(req) : { text: '', contextTag: a, expiresAt, ...error }
      );
    });
    const { ui, act, tick, reply } =
      store === 'biz' ? await mountBiz(t, assert.fail, { support }) : await mountChat(t, transport(store));
    await act(async () => ui.send('進度'));
    if (reply) await act(async () => reply(error));
    assert.equal(ui.pending, false);
    await tick();
    assert.deepEqual(
      ui.messages.map((m) => m.text ?? m.code),
      ['進度', error.code, '已收到']
    );
    assert.equal(ui.messages[1].detail, error.detail);
  });
}

for (const store of ['jp', 'global']) {
  test(store + ' 導覽被取消或失敗時保留排程通知，句子沿用客人本輪使用的語言', async (t) => {
    window.location = { hash: '#pages=shopCart' };
    const tab = transport(store, 'https://store.invalid');
    const { ui, act } = await mountChat(t, tab);
    const outcomes = [];
    t.mock.method(globalThis, 'fetch', async (_, { body }) => {
      const req = JSON.parse(body);
      if (req.op === 'outcome') {
        outcomes.push([req.lang, req.outcome.code]);
        return Response.json({ text: '模型：' + req.outcome.code });
      }
      return Response.json({
        contextTag: a,
        expiresAt,
        text: '導覽\n\n08:00 failed',
        notices: '08:00 failed',
        replyLanguage: 'en',
        uiAction: { target: 'shopProduct' },
      });
    });
    Object.defineProperty(document, 'hidden', { writable: true, value: true });
    await act(async () => ui.send('buy'));
    document.hidden = false;
    await act(async () => ui.send('retry'));
    assert.deepEqual(
      ui.messages.map((m) => m.text),
      ['buy', '08:00 failed', '模型：cancelled', 'retry', '08:00 failed', '模型：unconfirmed']
    );
    assert.deepEqual(outcomes, [
      ['en', 'cancelled'],
      ['en', 'unconfirmed'],
    ]);
    assert.equal(ui.messages.at(-1).detail, 'INVALID_PAGE');
  });
}

test('客服收件中斷只顯示一筆真實原因，讀取恢復後清除並從原游標收件', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const tab = transport();
  const { ui, act, tick } = await mountChat(t, tab);
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const req = JSON.parse(body);
    if (req.op !== 'support') return supportReply();
    assert.equal(req.cursor, 'c1');
    if (++attempts < 3) return Response.json({ code: 'UPSTREAM_UNAVAILABLE' }, { status: 503 });
    return Response.json({ messages: [{ id: 'm1', text: '已收到' }], cursor: 'c2', paused: true });
  });
  await act(async () => ui.send('進度'));
  await tick();
  await tick(15000);
  assert.equal(ui.messages.length, 2);
  assert.equal(ui.messages.at(-1).code, 'UPSTREAM_UNAVAILABLE');
  assert.equal(ui.messages.at(-1).detail, 'support HTTP 503');
  await tick(15000);
  assert.deepEqual(
    ui.messages.map((m) => m.text),
    ['進度', '已收到']
  );
  assert.equal(tab.conversation.loadSupport(), 'c2');
});

test('氣泡已收起、客服接手、逾時或重設後回覆不得改設定', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const apply = t.mock.fn();
  const { ui, act, show, tick, reply } = await mountBiz(t, apply);
  for (const step of ['closed', 'paused', 'timeout', 'reset', 'uncertain', 'new']) {
    await show(true);
    await act(async () => {
      assert.equal(ui.send('設定自動上鎖'), true);
    });
    if (step === 'closed') await show(false);
    if (step === 'timeout') await tick(60001);
    if (step === 'new') await act(async () => ui.reset());
    const data = {
      text: '正在確認',
      uiAction: { target: 'autoLock', value: '30', apply: true },
      support: { cursor: '', paused: step === 'paused' },
      reset: step === 'reset',
      uncertain: step === 'uncertain',
    };
    await act(async () => reply(data));
    assert.equal(apply.mock.calls.length, 0, step);
  }
});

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
  return async () => {
    const signal = AbortSignal.timeout(2000);
    while (true) {
      const [event] = await once(channels[0], 'message', { signal });
      if (event.data.contextTag === b) return event;
    }
  };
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
    let current = a;
    const tags = [];
    t.mock.method(globalThis, 'fetch', (_, { body }) => {
      const request = JSON.parse(body);
      if (request.op === 'open') return open(current);
      tags.push(request.contextTag);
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
    const event = await changed;
    current = b;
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
    assert.deepEqual(tags, [a, a, a, b, b]);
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
    window.localStorage.removeItem('storefront.context');
    window.localStorage[method] = () => {
      throw new Error('denied');
    };
    const first = transport();
    const receive = t.mock.fn();
    const clear = t.mock.fn();
    t.after(first.subscribe(receive, clear));
    const pending = deferredReply();
    const replies = [pending.promise, open(b), answer(b, true)];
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
  assert.deepEqual(tags, [undefined, a, a]);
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

test('伺服器拒絕舊身分時清除舊會話，不重發', async (t) => {
  const post = t.mock.method(globalThis, 'fetch', () =>
    Response.json({ code: 'CHAT_SESSION_CHANGED' }, { status: 409 })
  );
  assert.deepEqual((await send('stale-tab')).data, { code: 'CHAT_SESSION_CHANGED', detail: 'HTTP 409', reset: true });
  assert.equal(window.localStorage.getItem('storefront.context'), null);
  assert.equal(post.mock.callCount(), 1);
});

for (const [stage, lost, code] of [
  ['匿名首輪', new Error('response lost'), 'NETWORK_ERROR'],
  ['新對話', Response.json({ code: 'CHAT_UNAVAILABLE' }, { status: 503 }), 'CHAT_UNAVAILABLE'],
  ['續聊', new Response(''), 'INTERNAL_ERROR'],
]) {
  test(`${stage}回包不明時繼續收件，保留對話且不重送`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const tab = transport('global');
    const { ui, act, tick } = await mountChat(t, tab, { fresh: stage === '匿名首輪' });
    const sessionId = tab.conversation.load();
    const posts = [];
    t.mock.method(globalThis, 'fetch', (_, { body }) => {
      const req = JSON.parse(body);
      posts.push(req);
      if (req.op === 'open') return open();
      if (req.op === 'support') return Response.json({ messages: [{ id: 'm1', text: '客服收到' }], cursor: 'c2' });
      if (req.text === 'hello') return supportReply({ text: 'hi' });
      if (lost instanceof Error) throw lost;
      return lost;
    });
    if (stage === '續聊') await act(async () => ui.send('hello'));
    await act(async () => ui.send('我的訂單'));
    assert.equal(ui.messages.at(-1).code, code);
    await tick(3000);
    const [chat, poll] = posts.slice(-2);
    if (stage === '匿名首輪')
      assert.deepEqual(posts[0], { op: 'open', sessionId, requestId: `open-${chat.requestId}`, store: 'global' });
    assert.equal(posts.filter((p) => p.text === '我的訂單').length, 1);
    assert.equal(chat.contextTag, a);
    assert.equal(poll.op, 'support');
    assert.equal(poll.sessionId, sessionId);
    assert.equal(poll.cursor, stage === '續聊' ? 'c1' : '');
    assert.equal(ui.messages.at(-1).text, '客服收到');
    assert.equal(tab.conversation.loadSupport(), 'c2');
  });
}

test('匿名首輪未取得訪客標記或已換對話，正文都不能送出', async (t) => {
  const tab = transport();
  const { ui, act } = await mountChat(t, tab, { fresh: true });
  const pending = deferredReply();
  const replies = [new Response('', { status: 502 }), pending.promise];
  const post = t.mock.method(globalThis, 'fetch', () => replies.shift());
  await act(async () => ui.send('hello'));
  assert.equal(ui.messages.at(-1).detail, 'HTTP 502');
  await act(async () => ui.send('hello'));
  await act(async () => ui.reset());
  await act(async () => pending.resolve(open()));
  assert.deepEqual(
    post.mock.calls.map((c) => JSON.parse(c.arguments[1].body).op),
    ['open', 'open']
  );
  assert.deepEqual(ui.messages, []);
});

test('日本站和 Global 共用登入，對話分開，送出店別、語言和當地時區', async () => {
  const jp = transport('jp');
  const global = transport('global');
  jp.conversation.save('shop-japan');
  global.conversation.save('shop-global');
  assert.equal(transport('jp').conversation.load(), 'shop-japan');
  assert.equal(transport('global').conversation.load(), 'shop-global');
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

test('同一頁首輪尚未回覆時就能收到客服訊息，聊天回包不覆寫已讀位置', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const tab = transport('global');
  const { ui, act, tick } = await mountChat(t, tab);
  const chat = deferredReply();
  const calls = [];
  t.mock.method(globalThis, 'fetch', (_, { body }) => {
    const { op, cursor } = JSON.parse(body);
    calls.push(op === 'support' ? cursor : 'chat');
    if (op !== 'support') return chat.promise;
    // Biz3 的第一筆查詢可能比聊天的收件地址更早到達。
    if (calls.length === 2) return Response.json({ closed: true });
    const messages = cursor ? [] : [{ id: 'm1', text: '客服已接手' }];
    return Response.json({ messages, cursor: 'c1', paused: true });
  });
  await act(async () => ui.send('幫我查單'));
  await tick(3000);
  assert.equal(ui.messages.length, 1);
  await tick(3000);
  assert.equal(ui.pending, true);
  assert.equal(ui.messages.at(-1).text, '客服已接手');
  await act(async () => chat.resolve(supportReply({ cursor: '' })));
  await tick();
  assert.equal(ui.pending, false);
  assert.equal(tab.conversation.loadSupport(), 'c1');
  assert.deepEqual(calls, ['chat', '', '', 'c1']);
  assert.equal(ui.messages.length, 2);
});

test('首輪未獲受理不持續空查，也不自動重送', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const tab = transport();
  const { ui, act, tick } = await mountChat(t, tab);
  const post = t.mock.method(globalThis, 'fetch', () => Response.json({ code: 'CHAT_BUSY' }, { status: 429 }));
  await act(async () => ui.send('幫我查單'));
  await tick(30000);
  assert.equal(ui.messages.at(-1).code, 'CHAT_BUSY');
  assert.equal(post.mock.callCount(), 1);
  assert.equal(tab.conversation.loadSupport(), undefined);
});

test('已登入後首次送出即換商品，尚未收到回包也能補讀，單純開頁不查詢', async (t) => {
  const first = transport('global');
  const { ui, act, unmount } = await mountChat(t, first);
  assert.equal(first.conversation.loadSupport(), undefined);
  const pending = deferredReply();
  t.mock.method(globalThis, 'fetch', () => pending.promise);
  await act(async () => ui.send('請幫忙'));
  await unmount();
  pending.resolve(supportReply());
  const next = transport('global');
  t.after(next.subscribe(() => {}));
  assert.equal(next.conversation.loadSupport(), '');
  next.conversation.save('new-session');
  assert.equal(next.conversation.loadSupport(), undefined);
});

test('日本店登出後在寫入標記前關頁，Global 只清本頁，下一次送出先取得新身分', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const tab = transport('global');
  const { ui, act, tick } = await mountChat(t, tab);
  const invalid = Response.json({ code: 'CHAT_SESSION_CHANGED' }, { status: 409 });
  const replies = [supportReply({ text: '訂單' }), invalid, open(b), supportReply({ contextTag: b, text: '收到' })];
  const post = t.mock.method(globalThis, 'fetch', () => replies.shift());
  await act(async () => ui.send('我的訂單'));
  await act(async () => ui.setInput('草稿'));
  await tick();
  assert.deepEqual(ui.messages, []);
  assert.equal(ui.input, '');
  assert.equal(tab.conversation.loadSupport(), undefined);
  assert.equal(JSON.parse(window.localStorage.getItem('storefront.context')).contextTag, a);
  await tick(30000);
  assert.equal(post.mock.callCount(), 2);
  await act(async () => ui.send('新問題'));
  const [opened, sent] = post.mock.calls.slice(2).map((call) => JSON.parse(call.arguments[1].body));
  assert.equal(opened.op, 'open');
  assert.equal(sent.contextTag, b);
  assert.deepEqual(
    ui.messages.map((m) => m.text),
    ['新問題', '收到']
  );
});

test('登入回包前收到原帳號的收件失效通知，仍能收到登入結果', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const tab = transport();
  const { ui, act, tick } = await mountChat(t, tab);
  const login = deferredReply();
  const previous = deferredReply();
  const replies = [supportReply(), previous.promise, login.promise];
  t.mock.method(globalThis, 'fetch', () => replies.shift());
  await act(async () => ui.send('登入'));
  await tick();
  await act(async () => ui.send('驗證'));
  await act(async () => previous.resolve(Response.json({ code: 'CHAT_SESSION_CHANGED' }, { status: 409 })));
  assert.equal(ui.pending, true);
  await act(async () => login.resolve(supportReply({ contextTag: b, reset: true, cursor: '', text: '登入成功' })));
  assert.deepEqual(
    ui.messages.map((m) => m.text),
    ['登入成功']
  );
  assert.equal(tab.conversation.loadSupport(), '');
  assert.equal(JSON.parse(window.localStorage.getItem('storefront.context')).contextTag, b);
});

test('新一輪已接手，仍在途的舊查詢不能讓客服停止收件', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const tab = transport();
  const old = deferredReply();
  const cursors = [];
  tab.support = async ({ cursor }) => {
    cursors.push(cursor);
    if (cursors.length === 1) return old.promise;
    return { messages: [{ id: 'reply', text: '客服已回覆' }], cursor: 'c3', paused: true };
  };
  const { ui, act, tick } = await mountChat(t, tab);
  const turns = [supportReply(), supportReply({ cursor: 'c2' })];
  t.mock.method(globalThis, 'fetch', () => turns.shift());
  await act(async () => ui.send('第一題'));
  await tick();
  await act(async () => ui.send('第二題'));
  await act(async () => old.resolve({ closed: true }));
  await tick();
  assert.deepEqual(cursors, ['c1', 'c1']);
  assert.equal(ui.messages.at(-1).text, '客服已回覆');
  assert.equal(tab.conversation.loadSupport(), 'c3');
});

test('暫停收件會取消掛起的唯讀查詢，回到聊天立即從原游標接收', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const tab = transport();
  const { ui, act, tick, show } = await mountChat(t, tab);
  const polls = [];
  const post = t.mock.method(globalThis, 'fetch', (_, { signal, body }) => {
    const request = JSON.parse(body);
    if (request.op !== 'support') return supportReply();
    polls.push({ signal, cursor: request.cursor });
    if (polls.length === 2) {
      return Response.json({ messages: [{ id: 'reply', text: '收到' }], cursor: 'c2', paused: true });
    }
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  });
  await act(async () => ui.send('請幫忙看看'));
  await tick();
  await show(false);
  assert.equal(polls[0].signal.aborted, true);
  await show(true);
  await tick();
  assert.equal(ui.messages.at(-1).text, '收到');
  await tick(3000);
  await act(async () => ui.reset());
  assert.equal(polls[2].signal.aborted, true);
  await tick(30000);
  assert.deepEqual(
    polls.map((p) => p.cursor),
    ['c1', 'c1', 'c2']
  );
  assert.equal(post.mock.callCount(), 4);
});

test('積壓回覆分頁連續補讀，游標不再前進時恢復正常查詢間隔', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const tab = transport();
  const { ui, act, tick } = await mountChat(t, tab);
  const replies = [
    supportReply(),
    Response.json({ messages: [{ id: 'm1', text: '第一頁' }], cursor: 'c2', hasMore: true }),
    Response.json({ messages: [{ id: 'm2', text: '第二頁' }], cursor: 'c3', hasMore: true }),
    Response.json({ messages: [], cursor: 'c3', hasMore: true }),
    Response.json({ closed: true }),
  ];
  const post = t.mock.method(globalThis, 'fetch', () => replies.shift());
  await act(async () => ui.send('請問進度'));
  // 第三頁的游標沒有前進，第四次排程應等待三秒。
  for (let i = 0; i < 4; i++) await tick();
  assert.equal(post.mock.callCount(), 4);
  assert.deepEqual(
    ui.messages.map((m) => m.text),
    ['請問進度', '第一頁', '第二頁']
  );
  assert.equal(tab.conversation.loadSupport(), 'c3');
  await tick(3000);
  assert.equal(post.mock.callCount(), 5);
});
