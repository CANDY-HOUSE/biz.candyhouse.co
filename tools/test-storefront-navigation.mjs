import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { loadAssistant } from './load-assistant.mjs';
import { beforeEach, test } from 'node:test';

// 這裡的客人都沒有登入網站，沿用網站登入的情況見 test-storefront-transport.mjs。
const { post } = loadAssistant('@/services/identityApi');
const { default: storefront } = loadAssistant('@/services/storefrontTransport', {
  '@/services/identityApi': { post: async (path, body) => (body.storefront ? {} : post(path, body)) },
});
const origins = { jp: 'https://jp.candyhouse.co', global: 'https://candyhouse.co' };
const sessionId = 'same-tab-123';
const context = { contextTag: 'a'.repeat(64), expiresAt: Math.floor(Date.now() / 1000) + 600 };
const cursor = '1720000000000-00000000-0000-0000-0000-000000000001';
const messages = [
  { role: 'user', text: '搜尋 SESAME 5' },
  { role: 'assistant', text: '為您打開。' },
];

function storage() {
  const rows = new Map();
  return {
    getItem: (key) => rows.get(key) ?? null,
    setItem: (key, value) => rows.set(key, value),
    removeItem: (key) => rows.delete(key),
    body: () => JSON.stringify([...rows]),
  };
}

beforeEach((t) => {
  globalThis.window = Object.assign(new EventTarget(), {
    localStorage: storage(),
    parent: { postMessage: t.mock.fn() },
    location: { hash: '#pages=shopSearch,shopCart,shopOrders' },
  });
  window.localStorage.setItem('storefront.context', JSON.stringify(context));
  globalThis.document = new EventTarget();
  globalThis.sessionStorage = storage();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const request = JSON.parse(body);
    if (request.op === 'support') return Response.json({ messages: [], cursor: request.cursor });
    if (request.op === 'outcome') return Response.json({ text: '模型：' + request.outcome.code });
    if (request.resume)
      return Response.json({
        ...context,
        messages: [...messages, { role: 'tool', text: 'private' }],
        uiAction: { target: 'shopOrders' },
      });
    return Response.json({
      ...context,
      text: messages[1].text,
      uiAction: { target: 'shopSearch', itemName: 'SESAME 5', url: 'https://other.example/' },
      support: { cursor },
    });
  });
});

async function navigate(store = 'jp', id = sessionId) {
  const tab = storefront(store, origins[store]);
  await tab.connect();
  const { ui, apply } = tab.prepareUi();
  const stop = tab.subscribe(({ data }) => {
    tab.conversation.saveSupport(data.support.cursor);
    apply(data.uiAction);
  });
  try {
    tab.conversation.save(id);
    await tab.send({ requestId: 'request-123', sessionId: id, text: messages[0].text, ui });
  } finally {
    stop();
  }
}

for (const store of Object.keys(origins)) {
  for (const fromBiz of [false, true]) {
    test(store + (fromBiz ? ' 從 Biz3 交接' : ' 一般聊天') + ' 後手動連續換頁，逐頁唯讀恢復，沒有重播', async () => {
      const hash = window.location.hash;
      if (fromBiz) {
        window.location.hash += '&handoff=' + 'a'.repeat(64);
        fetch.mock.mockImplementationOnce(() => Response.json({ ...context, messages }));
      }
      const first = storefront(store, origins[store]);
      await first.connect();
      if (!fromBiz) {
        const stop = first.subscribe(({ data }) => first.conversation.saveSupport(data.support.cursor));
        try {
          first.conversation.save(sessionId);
          await first.send({ sessionId, requestId: 'test-request', text: messages[0].text });
        } finally {
          stop();
        }
      }
      window.location.hash = hash;
      for (let page = 1; page <= 2; page++) {
        const next = storefront(store, origins[store]);
        await Promise.all([next.connect(), next.connect()]);
        const id = first.conversation.load();
        assert.deepEqual(next.conversation.resume(id), { messages });
        assert.equal(fetch.mock.callCount(), page + 1);
        const sent = JSON.parse(fetch.mock.calls.at(-1).arguments[1].body);
        assert.deepEqual(sent, {
          op: 'open',
          resume: true,
          cursor: fromBiz ? '' : cursor,
          sessionId: id,
          requestId: sent.requestId,
          store,
          contextTag: context.contextTag,
        });
      }
      assert.doesNotMatch(sessionStorage.body(), /SESAME|為您打開/);
      assert.equal(window.parent.postMessage.mock.callCount(), 0);
    });
  }

  test(store + ' 只靠氣泡登入與分頁位置，導覽後接回對話和真人回覆', async () => {
    await navigate(store);
    window.location.hash = '#pages=shopCart';
    const next = storefront(store, origins[store]);
    await next.connect();
    assert.equal(next.conversation.load(), sessionId);
    assert.deepEqual(next.conversation.resume(sessionId), { messages });
    assert.deepEqual(JSON.parse(window.localStorage.body()), [['storefront.context', JSON.stringify(context)]]);
    const stop = next.subscribe(() => {});
    try {
      const after = next.conversation.loadSupport();
      assert.equal(after, cursor);
      const latest = cursor.replace(/1$/, '2');
      const reply = { messages: [{ id: latest, text: '客服回覆' }], cursor: latest };
      fetch.mock.mockImplementationOnce(() => Response.json(reply));
      assert.deepEqual(await next.support({ sessionId, requestId: 'poll-123', cursor: after }), reply);
      const request = JSON.parse(fetch.mock.calls.at(-1).arguments[1].body);
      assert.equal(request.sessionId, sessionId);
      assert.equal(request.op, 'support');
      assert.equal(request.cursor, cursor);
    } finally {
      stop();
    }
  });

  test(store + ' 同一氣泡登入的不同分頁各自延續對話及客服游標', async () => {
    const original = sessionStorage;
    await navigate(store);
    globalThis.sessionStorage = storage();
    const fresh = storefront(store, origins[store]);
    await fresh.connect();
    assert.equal(fresh.conversation.load(), null);
    assert.equal(fresh.conversation.loadSupport(context.contextTag), undefined);
    assert.equal(fetch.mock.callCount(), 1);
    await navigate(store, 'another-tab');
    const other = storefront(store, origins[store]);
    await other.connect();
    assert.deepEqual(other.conversation.resume('another-tab'), { messages });
    assert.equal(other.conversation.resume(sessionId), undefined);
    globalThis.sessionStorage = original;
    const first = storefront(store, origins[store]);
    await first.connect();
    assert.deepEqual(first.conversation.resume(sessionId), { messages });
    assert.equal(first.conversation.loadSupport(context.contextTag), cursor);
    assert.deepEqual(
      fetch.mock.calls.map(({ arguments: [, init] }) => JSON.parse(init.body).sessionId),
      [sessionId, 'another-tab', 'another-tab', sessionId]
    );
  });

  test(store + ' 只轉送本店商品代號與規格，換頁後只恢復同一帳號的對話', async () => {
    window.location.hash = '#pages=shopProduct';
    const variantId = store === 'jp' ? '9007199254740993' : '9007199254740995';
    const product = { target: 'shopProduct', handle: 'sesame5', variantId };
    fetch.mock.mockImplementationOnce(() =>
      Response.json({
        ...context,
        text: messages[1].text,
        uiAction: { ...product, url: 'https://other.example/', itemName: 'SESAME 6' },
        support: { cursor },
      })
    );
    await navigate(store);
    assert.deepEqual(window.parent.postMessage.mock.calls[0].arguments, [
      { type: 'biz-chat:navigate', ...product },
      origins[store],
    ]);
    assert.doesNotMatch(sessionStorage.body(), /sesame5|900719925/);
    const next = storefront(store, origins[store]);
    await next.connect();
    assert.deepEqual(next.conversation.resume(sessionId), { messages });
    const stop = next.subscribe(() => {});
    try {
      const handle = '電池_2個-1.5v';
      next.prepareUi().apply({ target: 'shopProduct', handle });
      assert.deepEqual(window.parent.postMessage.mock.calls[1].arguments, [
        { type: 'biz-chat:navigate', target: 'shopProduct', handle },
        origins[store],
      ]);
    } finally {
      stop();
    }
    window.localStorage.setItem('storefront.context', JSON.stringify({ ...context, contextTag: 'b'.repeat(64) }));
    const other = storefront(store, origins[store]);
    await other.connect();
    assert.equal(other.conversation.resume(sessionId), undefined);
    assert.equal(fetch.mock.callCount(), 2);
  });

  test(store + ' 非法商品或規格不換頁，也不留下恢復標記', async () => {
    window.location.hash = '#pages=shopProduct';
    const tab = storefront(store, origins[store]);
    await tab.connect();
    const stop = tab.subscribe(() => {});
    try {
      tab.conversation.save(sessionId);
      const { apply } = tab.prepareUi();
      for (const handle of [undefined, '', 5, '.', '..', '%2e%2e', '/cart', 'a\\b', 'a?b', 'a#b', 'a\nb', 'https:x']) {
        assert.throws(() => apply({ target: 'shopProduct', handle }), /INVALID_PAGE/);
      }
      for (const variantId of [null, 1, '', '0', '-1', '1.5', '5&x=1', '1'.repeat(21)]) {
        assert.throws(() => apply({ target: 'shopProduct', handle: 'sesame5', variantId }), /INVALID_PAGE/);
      }
      assert.equal(window.parent.postMessage.mock.callCount(), 0);
      assert.doesNotMatch(sessionStorage.body(), /\.resume/);
    } finally {
      stop();
    }
  });

  test(store + ' 只向本店傳送目標代號及關鍵字，導覽後每頁核對原身分並只讀一次', async () => {
    await navigate(store);
    assert.deepEqual(JSON.parse(fetch.mock.calls[0].arguments[1].body).ui, {
      pages: ['shopSearch', 'shopCart', 'shopOrders'],
    });
    assert.deepEqual(window.parent.postMessage.mock.calls[0].arguments, [
      { type: 'biz-chat:navigate', target: 'shopSearch', itemName: 'SESAME 5' },
      origins[store],
    ]);
    assert.doesNotMatch(sessionStorage.body() + window.localStorage.body(), /SESAME|為您打開/);
    const next = storefront(store, origins[store]);
    await Promise.all([next.connect(), next.connect()]);
    const body = JSON.parse(fetch.mock.calls[1].arguments[1].body);
    assert.deepEqual(body, {
      op: 'open',
      resume: true,
      cursor,
      requestId: body.requestId,
      sessionId,
      store,
      contextTag: context.contextTag,
    });
    assert.equal(next.conversation.resume('other-tab'), undefined);
    assert.deepEqual(next.conversation.resume(next.conversation.load()), { messages });
    const again = storefront(store, origins[store]);
    await again.connect();
    assert.deepEqual(again.conversation.resume(sessionId), { messages });
    assert.equal(fetch.mock.callCount(), 3);
    assert.equal(window.parent.postMessage.mock.callCount(), 1);
  });
}

test('沒有可用目標時不啟用，拒絕其他頁面與任意網址', async () => {
  assert.equal(storefront().prepareUi(), undefined);
  const tab = storefront('jp', origins.jp);
  for (const target of ['https://evil.example', '/cart/clear', '__proto__', 'shopCheckout', 'shopLogin']) {
    assert.throws(() => tab.prepareUi().apply({ target }), /INVALID_PAGE/);
  }
  assert.equal(window.parent.postMessage.mock.callCount(), 0);
});

for (const [reason, change] of [
  ['氣泡登出', () => window.localStorage.removeItem('storefront.context')],
  [
    '氣泡換人',
    () => window.localStorage.setItem('storefront.context', JSON.stringify({ ...context, contextTag: 'b'.repeat(64) })),
  ],
  ['分頁換對話', () => storefront('jp', origins.jp).conversation.save('different-session')],
  ['換店', () => {}],
  ['登入過期', () => window.localStorage.setItem('storefront.context', JSON.stringify({ ...context, expiresAt: 1 }))],
]) {
  test(reason + ' 不讀取舊對話', async () => {
    await navigate();
    change();
    const store = reason === '換店' ? 'global' : 'jp';
    const next = storefront(store, origins[store]);
    await next.connect();
    assert.equal(next.conversation.resume(sessionId), undefined);
    assert.equal(fetch.mock.callCount(), 1);
  });
}

test('伺服器拒絕舊 cookie 時清除這個分頁的對話，不重送正文或操作', async () => {
  await navigate();
  fetch.mock.mockImplementation(() => Response.json({ code: 'CHAT_SESSION_CHANGED' }, { status: 409 }));
  const next = storefront('jp', origins.jp);
  await next.connect();
  assert.equal(next.conversation.load(), null);
  assert.equal(next.conversation.resume(sessionId), undefined);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(window.parent.postMessage.mock.callCount(), 1);
});

test('讀取中切換登入，不顯示剛抵達的歷史', async () => {
  await navigate();
  fetch.mock.mockImplementation(() => {
    window.localStorage.removeItem('storefront.context');
    return Response.json({ ...context, messages });
  });
  const next = storefront('jp', origins.jp);
  await next.connect();
  assert.equal(next.conversation.resume(sessionId), undefined);
});

test('空白、工具草稿及無效回覆不展開空面板', async () => {
  await navigate();
  fetch.mock.mockImplementation(() =>
    Response.json({ ...context, messages: [null, { role: 'assistant', text: ' ' }, { role: 'tool', text: 'hidden' }] })
  );
  const next = storefront('jp', origins.jp);
  await next.connect();
  assert.equal(next.conversation.resume(sessionId), undefined);
});

test('從託管的帳號頁返回時，僅原店同一登入可恢復對話及客服游標', async () => {
  window.location.hash = '#pages=shopOrders';
  const shop = storefront('global', origins.global);
  await shop.connect();
  const stop = shop.subscribe(() => {});
  try {
    shop.conversation.save(sessionId);
    await shop.send({ sessionId, requestId: 'orders-request', text: '帶我看訂單' });
    shop.conversation.saveSupport(cursor);
    shop.prepareUi().apply({ target: 'shopOrders', url: 'https://other.example/' });
    assert.deepEqual(window.parent.postMessage.mock.calls[0].arguments, [
      { type: 'biz-chat:navigate', target: 'shopOrders' },
      origins.global,
    ]);
  } finally {
    stop();
  }
  const same = storefront('global', origins.global);
  await same.connect();
  assert.deepEqual(same.conversation.resume(sessionId), { messages });
  assert.equal(JSON.parse(fetch.mock.calls[1].arguments[1].body).cursor, cursor);
  const refresh = storefront('global', origins.global);
  await refresh.connect();
  assert.deepEqual(refresh.conversation.resume(sessionId), { messages });
  assert.equal(refresh.conversation.loadSupport(context.contextTag), cursor);
  assert.equal(fetch.mock.callCount(), 3);
});

async function mountAssistant(t, store) {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<div id="root"></div>', {
    url: 'https://biz.candyhouse.co/' + window.location.hash,
    pretendToBeVisual: true,
  });
  const require = createRequire(import.meta.url);
  const React = require('react');
  navigator.userAgent = dom.window.navigator.userAgent;
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    DocumentFragment: dom.window.DocumentFragment,
    HTMLElement: dom.window.HTMLElement,
    requestAnimationFrame: dom.window.requestAnimationFrame,
    cancelAnimationFrame: dom.window.cancelAnimationFrame,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  window.localStorage.setItem('storefront.context', JSON.stringify(context));
  const root = require('react-dom/client').createRoot(document.getElementById('root'));
  t.after(async () => {
    await React.act(async () => root.unmount());
    dom.window.close();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  const { default: AiAssistant } = loadAssistant('@/components/ai-assistant/AiAssistant', {
    '@mui/material': require('@mui/material'),
  });
  const transport = storefront(store, origins[store]);
  await transport.connect();
  const report = t.mock.fn();
  await React.act(async () => {
    const labels = { title: 'AI', send: '傳送', open: '開啟', close: '關閉', newChat: '新對話', thinking: '讀取中' };
    const chat = React.createElement(AiAssistant, { transport, labels, onFabLayout: report });
    root.render(React.createElement(React.StrictMode, null, chat));
  });
  const click = (label) => React.act(async () => document.querySelector(`button[aria-label="${label}"]`).click());
  return { report, click, act: React.act, transport };
}

test('導覽後直接展開真實氣泡，恢復文字並向主題解除裁切', async (t) => {
  await navigate();
  const { report } = await mountAssistant(t, 'jp');
  assert.ok(document.querySelector('textarea'));
  for (const { text } of messages) assert.ok(document.body.textContent.includes(text));
  assert.deepEqual(report.mock.calls.at(-1).arguments, [null]);
});

for (const store of Object.keys(origins)) {
  for (const change of ['接續', '新對話', '切換登入', '伺服器拒絕']) {
    test(store + ' 手動收起後換頁不查詢，再打開才讀原對話，測試' + change, async (t) => {
      const before = storefront(store, origins[store]);
      const stop = before.subscribe(() => {});
      try {
        before.conversation.save(sessionId);
        const sending = before.send({ sessionId, requestId: 'test-request', text: messages[0].text });
        before.conversation.setOpen(false);
        await sending;
      } finally {
        stop();
      }
      const { click, act, transport } = await mountAssistant(t, store);
      assert.equal(document.querySelector('textarea'), null);
      assert.equal(fetch.mock.callCount(), 1);
      let resolve;
      fetch.mock.mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolve = done;
          })
      );
      await click('開啟');
      assert.equal(fetch.mock.callCount(), 2);
      const req = JSON.parse(fetch.mock.calls[1].arguments[1].body);
      assert.equal(req.op, 'open');
      assert.equal(req.resume, true);
      assert.equal(req.contextTag, context.contextTag);
      if (change === '新對話') await click('新對話');
      if (change === '切換登入') {
        window.localStorage.setItem('storefront.context', JSON.stringify({ ...context, contextTag: 'b'.repeat(64) }));
        await act(async () => {
          window.dispatchEvent(new window.Event('storage'));
        });
      }
      await act(async () =>
        resolve(
          change === '伺服器拒絕'
            ? Response.json({ code: 'CHAT_SESSION_CHANGED' }, { status: 409 })
            : Response.json({ ...context, messages })
        )
      );
      for (const { text } of messages) assert.equal(document.body.textContent.includes(text), change === '接續');
      if (change === '伺服器拒絕') assert.notEqual(transport.conversation.load(), sessionId);
      await click('關閉');
      const next = storefront(store, origins[store]);
      await next.connect();
      assert.equal(fetch.mock.callCount(), 2);
    });
  }
}

test('App 和瀏覽器共用交接入口，重載後只取一次，舊連結不能覆蓋新連結', () => {
  const { receiveAssistantLink, pendingAssistantLink, takeAssistantLink } =
    loadAssistant('@/services/assistantHandoff');
  const first = 'a'.repeat(64);
  const last = 'b'.repeat(64);
  for (const path of ['/assistant#' + first + '?target=unlock', '/assistant/other#' + first, '/assistant#1234'])
    assert.equal(receiveAssistantLink(path), false);
  assert.equal(receiveAssistantLink('/assistant#' + first), true);
  assert.equal(pendingAssistantLink(), first);
  assert.equal(receiveAssistantLink('/assistant#' + last), true);
  assert.equal(takeAssistantLink(first), false);
  const reloaded = loadAssistant('@/services/assistantHandoff');
  assert.equal(reloaded.pendingAssistantLink(), last);
  assert.equal(reloaded.takeAssistantLink(last), true);
  assert.equal(reloaded.takeAssistantLink(last), false);
  assert.equal(loadAssistant('@/services/assistantHandoff').pendingAssistantLink(), null);
});

for (const store of Object.keys(origins)) {
  test(store + ' 從 Biz 直達商品規格，氣泡延續並可返回 Biz，只有點連結才會跨站', async () => {
    const { shopLink } = loadAssistant('@/services/assistantHandoff');
    const handoff = 'd'.repeat(64);
    const action = { store, target: 'shopProduct', handle: 'sesame5', variantId: '9007199254740993', handoff };
    const url = new URL(shopLink(action));
    assert.equal(url.origin, origins[store]);
    assert.equal(url.pathname, '/products/sesame5');
    assert.equal(url.searchParams.get('variant'), action.variantId);
    assert.equal(url.searchParams.has('no_rule'), store === 'global');
    assert.equal(url.hash, '#assistant=' + handoff);
    for (const change of [
      { handle: '..' },
      { variantId: '1#x' },
      { target: 'lock' },
      { store: 'other' },
      { handoff: '?' },
    ])
      assert.throws(() => shopLink({ ...action, ...change }));
    window.location.hash += '&handoff=' + handoff;
    const remote = { pages: ['autoLock'], settings: ['autoLock'] };
    const transport = storefront(store, origins[store], remote);
    fetch.mock.mockImplementationOnce(() => Response.json({ ...context, messages }));
    await Promise.all([transport.connect(), transport.connect()]);
    const sessionId = transport.conversation.load();
    assert.equal(fetch.mock.callCount(), 1);
    assert.deepEqual(transport.conversation.resume(sessionId), { messages });
    const body = JSON.parse(fetch.mock.calls[0].arguments[1].body);
    assert.equal(body.sessionId, sessionId);
    assert.equal(body.handoff, handoff);
    assert.equal(body.store, store);
    assert.equal(sessionStorage.body().includes(handoff), false);
    const { apply, ui } = transport.prepareUi();
    assert.deepEqual(ui.remote, remote);
    assert.deepEqual(apply({ target: 'biz', handoff, url: 'https://example.com' }), {
      href: 'https://biz.candyhouse.co/assistant#' + handoff,
    });
    assert.equal(window.parent.postMessage.mock.callCount(), 0);
    assert.throws(() => apply({ target: 'biz', handoff: handoff + '/invalid' }));
  });

  test(store + ' 在 App 內由商店主頁送回交接碼，不接受外部網址', async () => {
    window.location.hash += '&sesameApp=1&handoff=' + 'd'.repeat(64);
    const transport = storefront(store, origins[store], { pages: ['autoLock'] });
    fetch.mock.mockImplementationOnce(() => Response.json({ ...context, messages }));
    await transport.connect();
    const { apply, ui } = transport.prepareUi();
    assert.equal(ui.sesameApp, true);
    const handoff = 'a'.repeat(64);
    assert.throws(() => apply({ target: 'biz', handoff: handoff + '/invalid' }));
    assert.equal(apply({ target: 'biz', handoff, url: 'https://example.com' }), undefined);
    assert.deepEqual(
      window.parent.postMessage.mock.calls.map((c) => c.arguments),
      [[{ type: 'biz-chat:navigate', target: 'biz', handoff }, origins[store]]]
    );
  });
}

for (const store of Object.keys(origins)) {
  test(store + ' 訪客接收導覽時只傳交接碼與新對話資訊', async () => {
    window.localStorage.removeItem('storefront.context');
    const handoff = 'c'.repeat(64);
    window.location.hash += '&handoff=' + handoff;
    const guide = [{ role: 'assistant', text: '為您打開商品頁。' }];
    fetch.mock.mockImplementationOnce(() => Response.json({ ...context, messages: guide }));
    const tab = storefront(store, origins[store]);
    await tab.connect();
    const id = tab.conversation.load();
    const request = JSON.parse(fetch.mock.calls[0].arguments[1].body);
    assert.ok(id && request.requestId);
    assert.deepEqual(request, { op: 'open', sessionId: id, requestId: request.requestId, store, handoff });
    assert.deepEqual(tab.conversation.resume(id), { messages: guide });
  });

  test(store + ' 交接期間氣泡換人時不接收舊回覆，也不改寫新登入', async () => {
    window.location.hash += '&handoff=' + 'c'.repeat(64);
    const next = JSON.stringify({ ...context, contextTag: 'd'.repeat(64) });
    fetch.mock.mockImplementationOnce(() => {
      window.localStorage.setItem('storefront.context', next);
      return Response.json({ ...context, messages });
    });
    const tab = storefront(store, origins[store]);
    await tab.connect();
    assert.equal(tab.conversation.load(), null);
    assert.equal(tab.conversation.resume(null).messages[0].code, 'CHAT_SESSION_CHANGED');
    assert.equal(window.localStorage.getItem('storefront.context'), next);
    assert.equal(fetch.mock.callCount(), 1);
  });
}

for (const store of Object.keys(origins)) {
  for (const [status, code, detail] of [
    [503, 'CHAT_UNAVAILABLE', 'HTTP 503'],
    [429, 'CHAT_BUSY', 'HTTP 429'],
    [0, 'NETWORK_ERROR', 'TypeError: offline'],
    [409, 'HANDOFF_INVALID', 'HTTP 409'],
    [502, 'UPSTREAM_ERROR', 'upstream unavailable'],
  ]) {
    test(store + ' 交接失敗保留 ' + code + ' 與原分頁收件位置，主動發言才另開對話', async (t) => {
      await navigate(store);
      const original = window.location.hash;
      window.location.hash += '&handoff=' + 'c'.repeat(64);
      fetch.mock.mockImplementationOnce(() => {
        if (!status) throw new TypeError('offline');
        return Response.json({ code, ...(status === 502 && { detail }) }, { status });
      });
      const failed = storefront(store, origins[store]);
      await failed.connect();
      const draft = failed.conversation.load();
      assert.ok(
        draft && draft !== sessionId && draft !== JSON.parse(fetch.mock.calls.at(-1).arguments[1].body).sessionId
      );
      // 連結失效的說明由模型撰寫，原始錯誤碼照樣保留。其他失敗不詢問模型。
      const worded = code === 'HANDOFF_INVALID';
      const posts = fetch.mock.calls.map(({ arguments: [, request] }) => JSON.parse(request.body));
      assert.deepEqual(
        posts.filter((post) => post.op === 'outcome'),
        worded
          ? [
              {
                op: 'outcome',
                sessionId: posts.at(-2).sessionId,
                requestId: posts.at(-1).requestId,
                store,
                outcome: { code: 'expired' },
                contextTag: context.contextTag,
              },
            ]
          : []
      );
      assert.deepEqual(failed.conversation.resume(draft), {
        messages: [{ role: 'error', code, detail, text: worded ? '模型：expired' : '' }],
      });
      failed.conversation.save(draft);
      t.after(failed.subscribe(() => {}));
      assert.equal(failed.conversation.loadSupport(), undefined);
      window.location.hash = original;
      const previous = storefront(store, origins[store]);
      await previous.connect();
      assert.equal(previous.conversation.load(), sessionId);
      assert.equal(previous.conversation.loadSupport(context.contextTag), cursor);
      assert.equal(previous.conversation.resume(sessionId), undefined);
      assert.equal(fetch.mock.callCount(), worded ? 3 : 2);
      await failed.send({ sessionId: draft, requestId: 'fresh-request', text: '新問題' });
      assert.equal(JSON.parse(fetch.mock.calls.at(-1).arguments[1].body).sessionId, draft);
      assert.equal(previous.conversation.load(), draft);
      assert.equal(failed.conversation.loadSupport(), undefined);
    });
  }

  test(store + ' 交接時伺服器拒絕舊登入，清除舊對話與游標並保留原始原因', async () => {
    await navigate(store);
    window.location.hash += '&handoff=' + 'a'.repeat(64);
    const code = 'CHAT_SESSION_CHANGED';
    fetch.mock.mockImplementationOnce(() => Response.json({ code }, { status: 409 }));
    const next = storefront(store, origins[store]);
    await next.connect();
    assert.equal(next.conversation.load(), null);
    assert.equal(next.conversation.loadSupport(context.contextTag), undefined);
    assert.deepEqual(next.conversation.resume(null), {
      messages: [{ role: 'error', text: '', code, detail: 'HTTP 409' }],
    });
  });

  test(store + ' 第二次交接失敗後，第一次的遲到回覆不能接管原對話', async () => {
    await navigate(store);
    const hash = window.location.hash;
    let resolve;
    fetch.mock.mockImplementationOnce(() => new Promise((done) => (resolve = done)));
    window.location.hash = hash + '&handoff=' + 'a'.repeat(64);
    const waiting = storefront(store, origins[store]).connect();
    const original = storefront(store, origins[store]);
    assert.equal(original.conversation.load(), sessionId);
    assert.equal(original.conversation.loadSupport(context.contextTag), cursor);
    fetch.mock.mockImplementationOnce(() => Response.json({ code: 'CHAT_BUSY' }, { status: 429 }));
    window.location.hash = hash + '&handoff=' + 'b'.repeat(64);
    await storefront(store, origins[store]).connect();
    resolve(Response.json({ ...context, messages }));
    await waiting;
    assert.equal(original.conversation.load(), sessionId);
    assert.equal(original.conversation.loadSupport(context.contextTag), cursor);
  });

  for (const success of [true, false]) {
    test(store + ' 交接遲到且' + (success ? '成功' : '失敗') + '時保留新對話與客服游標', async () => {
      const hash = window.location.hash;
      window.location.hash += '&handoff=' + 'c'.repeat(64);
      let resolve;
      fetch.mock.mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolve = done;
          })
      );
      const previous = storefront(store, origins[store]);
      const waiting = previous.connect();
      window.location.hash = hash;
      await navigate(store, 'new-conversation');
      resolve(
        success ? Response.json({ ...context, messages }) : Response.json({ code: 'HANDOFF_INVALID' }, { status: 409 })
      );
      await waiting;
      previous.conversation.save(previous.conversation.load());
      const next = storefront(store, origins[store]);
      await next.connect();
      assert.equal(next.conversation.load(), 'new-conversation');
      assert.equal(next.conversation.loadSupport(context.contextTag), cursor);
      assert.deepEqual(next.conversation.resume('new-conversation'), { messages });
    });
  }

  test(store + ' 唯讀恢復遇到 503，重整只補讀對話，不重送提問或導覽', async () => {
    await navigate(store);
    fetch.mock.mockImplementationOnce(() => Response.json({}, { status: 503 }));
    const failed = storefront(store, origins[store]);
    await failed.connect();
    assert.deepEqual(failed.conversation.resume(sessionId), {
      messages: [{ role: 'error', text: '', code: 'INTERNAL_ERROR', detail: 'HTTP 503' }],
    });
    const next = storefront(store, origins[store]);
    await next.connect();
    assert.deepEqual(next.conversation.resume(sessionId), { messages });
    assert.equal(next.conversation.loadSupport(context.contextTag), cursor);
    await storefront(store, origins[store]).connect();
    const sent = fetch.mock.calls.map(({ arguments: [, request] }) => JSON.parse(request.body));
    assert.equal(sent.length, 4);
    for (const retry of sent.slice(1)) {
      assert.equal(retry.op, 'open');
      assert.equal(retry.resume, true);
      assert.equal(retry.text, undefined);
      assert.equal(retry.cursor, cursor);
    }
    assert.equal(window.parent.postMessage.mock.callCount(), 1);
  });
}

test('未知代碼不套用衝突提示，未提供跨站標籤時仍可顯示連結', async () => {
  const { default: Bubble } = loadAssistant('@/components/ai-assistant/Bubble', {
    '@mui/icons-material/ImageRounded': {},
    '@mui/icons-material/PlayCircleFilledRounded': {},
    '@mui/icons-material/VideocamRounded': {},
    '@mui/material': { Typography: 'span', Box: 'div', Link: 'a' },
  });
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { default: content } = loadAssistant('@/hooks/useAiAssistantContent', {
    'react-i18next': { useTranslation: () => ({ t: (key) => key, i18n: { language: 'zh-TW' } }) },
    '@/constants/URLs': { URLs: {} },
  });
  const { errors, sendErrors } = content().labels;
  const labels = { errors, sendErrors };
  const render = (message) => renderToStaticMarkup(createElement(Bubble, { message, labels }));
  const error = render({ role: 'error', code: 'HANDOFF_INVALID', detail: 'HTTP 409' });
  assert.match(error, /HANDOFF_INVALID HTTP 409/);
  assert.doesNotMatch(error, /CHAT_CONFLICT|undefined/);
  for (const code of ['INTERNAL_ERROR', 'CHAT_UNAVAILABLE', 'TIMEOUT', 'CHAT_BUSY']) {
    assert.match(render({ role: 'error', code }), /aiAssistant.errors\./);
    for (const detail of ['saved', 'cancelled', 'support']) {
      const report = render({ role: 'error', code, detail, text: '' });
      assert.ok(report.includes(`${code} ${detail}`));
      assert.doesNotMatch(report, /aiAssistant.errors\./);
    }
  }
  assert.match(render({ role: 'error', code: 'NETWORK_ERROR', text: '' }), /appHome.networkError/);
  const link = render({ role: 'assistant', href: 'https://biz.candyhouse.co/assistant#token' });
  assert.match(link, />Biz3<\/a>/);
});

test('官網回報結果只送代碼與目的地，沿用登入標記，不更新登入狀態', async (t) => {
  const tab = storefront('global');
  const fact = { code: 'cancelled', target: 'shopCart' };
  const params = { sessionId: 'test-chat', requestId: 'outcome-1', lang: 'en', outcome: fact };
  const posts = [];
  const replies = [
    Response.json({ text: 'Nothing was opened.' }),
    Response.json({ code: 'CHAT_BUSY' }, { status: 429 }),
    Response.json({ text: '' }),
  ];
  fetch.mock.mockImplementation(async (_, { body }) => {
    posts.push(JSON.parse(body));
    return replies.shift();
  });
  await assert.rejects(tab.outcome(params), { code: 'SEND_FAILED' });
  assert.deepEqual(posts, []);
  t.after(tab.subscribe(() => {}));
  assert.equal(await tab.outcome(params), 'Nothing was opened.');
  assert.deepEqual(posts, [{ op: 'outcome', ...params, store: 'global', contextTag: context.contextTag }]);
  await assert.rejects(tab.outcome(params), { code: 'CHAT_BUSY', detail: 'HTTP 429' });
  assert.equal(await tab.outcome(params), '');
  assert.equal(window.localStorage.getItem('storefront.context'), JSON.stringify({ ...context }));
});

test('登出換成新對話時直接請店面登出，不把動作交給氣泡', async () => {
  window.location.hash = '#pages=shopHome,shopLogout';
  const shop = storefront('jp', origins.jp);
  await shop.connect();
  const replies = [];
  const stop = shop.subscribe(({ data }) => replies.push(data));
  fetch.mock.mockImplementation(async () =>
    Response.json({
      ...context,
      contextTag: 'b'.repeat(64),
      text: 'ログアウトしました。',
      reset: true,
      uiAction: { target: 'shopLogout' },
    })
  );
  try {
    shop.conversation.save(sessionId);
    const { ui } = shop.prepareUi();
    await shop.send({ sessionId, requestId: 'logout-request', text: 'ログアウト', ui });
  } finally {
    stop();
  }
  assert.deepEqual(replies, [{ text: 'ログアウトしました。', reset: true }]);
  assert.deepEqual(
    window.parent.postMessage.mock.calls.map((call) => call.arguments),
    [[{ type: 'biz-chat:navigate', target: 'shopLogout' }, origins.jp]]
  );
});

test('聊天登入後先用票據登入網站，再請店面重新整理並接回對話，失敗時只留聊天登入', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const ticket = 'c'.repeat(64);
  const signedIn = { ...context, contextTag: 'b'.repeat(64) };
  for (const [answer, done] of [
    [() => Response.json({ id: 'link1' }), true],
    [() => Response.json({}), false],
    [() => new Response(null, { status: 401 }), false],
  ]) {
    window.location.hash = '#pages=shopHome,shopLogin';
    window.localStorage.setItem('storefront.context', JSON.stringify(context));
    window.parent.postMessage.mock.resetCalls();
    const shop = storefront('jp', origins.jp);
    await shop.connect();
    const events = [];
    const stop = shop.subscribe(({ data }) => events.push(data));
    fetch.mock.mockImplementation(async (url, { body }) => {
      if (url !== '/storefront-chat') {
        events.push([url, JSON.parse(body), window.parent.postMessage.mock.callCount()]);
        return answer();
      }
      return Response.json({ ...signedIn, text: '已登入。', reset: true, uiAction: { target: 'shopLogin', ticket } });
    });
    try {
      shop.conversation.save(sessionId);
      const { ui } = shop.prepareUi();
      await shop.send({ sessionId, requestId: 'login-request', text: '7351', ui });
    } finally {
      stop();
    }
    assert.deepEqual(events, [
      { text: '已登入。', reset: true },
      ['https://auth.candyhouse.co/link', { chat: ticket }, 0],
    ]);
    assert.deepEqual(
      window.parent.postMessage.mock.calls.map((call) => call.arguments),
      done ? [[{ type: 'biz-chat:navigate', target: 'shopLogin' }, origins.jp]] : []
    );
    assert.ok(!(sessionStorage.body() + window.localStorage.body()).includes(ticket));
    fetch.mock.mockImplementation(async () => Response.json({ ...signedIn, messages }));
    const next = storefront('jp', origins.jp);
    await next.connect();
    assert.deepEqual(next.conversation.resume(sessionId), done ? { messages } : undefined);
    shop.conversation.save('another-tab-123');
  }
});
