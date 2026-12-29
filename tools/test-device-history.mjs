import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { StrictMode, act, createContext, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { scrollTopAfter } from '../src/utils/historyScroll.js';
import { unwrapLive } from '../src/websocket/liveEnvelope.js';
import { loadAssistant } from './load-assistant.mjs';

const ACTION = 'biz3GetDeviceHistory';
const row = (device, timestamp) => ({ device_id: device, timestamp, record_id: timestamp, type: 2 });
const door = (...timestamps) => timestamps.map((timestamp) => row('door', timestamp));

test('捲動：上面接了舊紀錄留在原位；下面多了新紀錄，在最下面的跟著、往上捲著看的不動', () => {
  const rowHeight = 72;
  // 上面接了 5 列舊紀錄（最新一筆沒變）：原本在最上面，往下移 5 列、露出半列
  const atTop = { height: 900, top: 0, client: 600, newest: 'door:5' };
  assert.equal(scrollTopAfter(atTop, { height: 1260, newest: 'door:5' }, rowHeight), 360 - 36);
  // 下面多了一筆新紀錄：原本在最下面（900 - 300 - 600 = 0）就跟到最下面
  const atBottom = { height: 900, top: 300, client: 600, newest: 'door:5' };
  assert.equal(scrollTopAfter(atBottom, { height: 972, newest: 'door:6' }, rowHeight), 972);
  // 往上捲著看舊紀錄：不動（新紀錄加在下面，上面的內容位置不變）
  const reading = { height: 900, top: 100, client: 600, newest: 'door:5' };
  assert.equal(scrollTopAfter(reading, { height: 972, newest: 'door:6' }, rowHeight), null);
  // 內容沒變、一筆被隱藏（變矮）
  assert.equal(scrollTopAfter(reading, { height: 900, newest: 'door:5' }, rowHeight), null);
  assert.equal(scrollTopAfter(reading, { height: 828, newest: 'door:5' }, rowHeight), null);
});

// 真的 React + 真的 useManageGroup、useCallbacks、useDeviceHistory，接上假的連線。
// named：雲端寫明回包答的是哪個請求（reply.request）；strict：StrictMode（開發版 effect 會跑兩次）
async function setup(t, targets, { named = false, strict = false } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'log', () => {});
  const dom = new JSDOM('<div id="root"></div>');
  globalThis.window = dom.window;
  globalThis.document = window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.getElementById('root'));
  const socket = { sent: [], lost: [], connected: [], receive: {} };
  const listen = (listeners) => (listener) => {
    listeners.push(listener);
    return () => listeners.splice(listeners.indexOf(listener), 1);
  };
  const manager = {
    sendMessage: async (message) => socket.sent.push(message),
    deliverLocal: (reply) => socket.receive[reply.action]?.(reply),
    onSocketLost: listen(socket.lost),
    onConnectionIdChange: listen(socket.connected),
    isQueued: () => false,
    dropQueued() {},
  };
  let uuid = 0;
  const { default: useManageGroup } = loadAssistant('src/api/useManageGroup.js', {
    'src/services/operationFailure': loadAssistant('src/services/operationFailure.js'),
    'src/websocket/WebSocketManager.ts': { __esModule: true, default: manager },
    'src/hooks/useWebSocket.ts': { useWebSocket: (action, handler) => (socket.receive[action] = handler) },
    'src/utils/biz3utils': { biz3utils: { generateUUID: () => `uuid-${++uuid}` } },
    'src/i18n': { __esModule: true, default: { language: 'ja' } },
  });
  const GlobalStateContext = createContext({});
  const { useDeviceHistory } = loadAssistant('src/hooks/useDeviceHistory.js', {
    'src/context/GlobalContextProvider': { GlobalStateContext },
  });
  const gStripe = { customerInfo: { companyID: 'c1' } };
  let history;
  // 兩個畫面的上層都用要看的裝置當 key：換了裝置就是新的一份清單
  function Screen({ targets }) {
    history = useDeviceHistory(targets);
    return null;
  }
  function App({ targets }) {
    const gManageGroup = useManageGroup(gStripe);
    return createElement(
      GlobalStateContext.Provider,
      { value: { gManageGroup } },
      targets && createElement(Screen, { targets, key: JSON.stringify(targets) })
    );
  }
  const render = (targets) =>
    act(async () => root.render(createElement(strict ? StrictMode : 'div', null, createElement(App, { targets }))));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  await render(targets);
  const reply = (request, data, fields) =>
    act(async () =>
      socket.receive[ACTION]({
        action: ACTION,
        op: 'getHistory',
        ...(request.requestId && { requestId: request.requestId }),
        code: 200,
        data,
        message: '',
        success: true,
        ...(named && { request: JSON.stringify(request) }),
        ...fields,
      })
    );
  // 雲端重跑原請求推來的信封，照連線層的拆法交給同一個訊息處理
  const runs = new Map();
  let run = 0;
  const push = (request, data) =>
    act(async () =>
      socket.receive[ACTION](
        unwrapLive(runs, {
          action: 'biz3Live',
          request: JSON.stringify(request),
          run: ++run,
          reply: { action: ACTION, op: 'getHistory', code: 200, data, message: '', success: true },
        })
      )
    );
  const reconnect = () =>
    act(async () => {
      [...socket.lost].forEach((listener) => listener(false));
      [...socket.connected].forEach((listener) => listener());
    });
  const loadMore = async () => {
    const done = [];
    await act(async () => history.loadMore((failed) => done.push(failed)));
    return done;
  };
  return { socket, render, reply, push, reconnect, loadMore, current: () => history };
}

const ONE = [{ deviceUUID: 'door' }];
const first = { action: ACTION, companyID: 'c1', list: ONE, lang: 'ja', op: 'getHistory' };

test('單台履歷：第一頁送一筆，請求不帶 requestId', async (t) => {
  const { socket, reply, current } = await setup(t, ONE);
  assert.deepEqual(socket.sent, [first]);
  assert.deepEqual([current().loaded, current().hasMore], [false, false]);
  await reply(first, door(5, 4, 3));
  assert.deepEqual(current().items, door(5, 4, 3));
  assert.deepEqual([current().loaded, current().hasMore], [true, true]);
});

test('StrictMode（開發版 effect 跑兩次）：第一頁送兩筆，兩個回包到了只顯示一份', async (t) => {
  const { socket, reply, current } = await setup(t, ONE, { named: true, strict: true });
  assert.deepEqual(socket.sent, [first, first]);
  await reply(first, door(5, 4, 3));
  await reply(first, door(5, 4, 3));
  assert.deepEqual(current().items, door(5, 4, 3));
  assert.deepEqual([current().loaded, current().hasMore], [true, true]);
});

test('單台履歷：別處開關鎖，雲端推來新的第一頁：新紀錄出現，往下接過的舊紀錄留著、不重複', async (t) => {
  const { socket, reply, push, loadMore, current } = await setup(t, ONE);
  await reply(first, door(5, 4, 3));
  const done = await loadMore();
  const more = socket.sent[1];
  assert.deepEqual(more, {
    action: ACTION,
    companyID: 'c1',
    list: [{ deviceUUID: 'door', lastKey: 3 }],
    pageSize: null,
    requestId: 'uuid-1',
    lang: 'ja',
    op: 'getHistory',
  });
  assert.deepEqual(done, []);
  await reply(more, door(2, 1));
  assert.deepEqual(done, [false]);
  assert.deepEqual(current().items, door(5, 4, 3, 2, 1));
  await push(first, door(6, 5, 4));
  assert.deepEqual(current().items, door(6, 5, 4, 3, 2, 1));
  // 接下來往下接的位置不變；沒有更舊的了就不再往下接
  await loadMore();
  assert.deepEqual(socket.sent[2].list, [{ deviceUUID: 'door', lastKey: 1 }]);
  await reply(socket.sent[2], []);
  assert.equal(current().hasMore, false);
  // 中間隔了沒讀過的紀錄（一次多了超過一頁）：只留新的第一頁，從它往下接
  await push(first, door(12, 11, 10));
  assert.deepEqual(current().items, door(12, 11, 10));
  assert.equal(current().hasMore, true);
  await loadMore();
  assert.deepEqual(socket.sent[3].list, [{ deviceUUID: 'door', lastKey: 10 }]);
});

test('第一頁裡一筆被隱藏：從畫面拿掉；雲端推來的第一頁遞補進一筆舊的，清單照樣接著，往下接從遞補的那一筆開始', async (t) => {
  const { socket, reply, push, loadMore, current } = await setup(t, ONE);
  await reply(first, door(5, 4, 3));
  await act(async () => current().hide(row('door', 4)));
  assert.deepEqual(current().items, door(5, 3));
  // 畫面上沒有比新第一頁最後一筆更舊的紀錄：沒有洞，整份就是新的第一頁
  await push(first, door(5, 3, 2));
  assert.deepEqual(current().items, door(5, 3, 2));
  await loadMore();
  assert.deepEqual(socket.sent[1].list, [{ deviceUUID: 'door', lastKey: 2 }]);
  await reply(socket.sent[1], door(1));
  // 往下接過之後隱藏第一頁裡的一筆：推來的第一頁最後一筆在畫面上，舊紀錄留著
  await act(async () => current().hide(row('door', 5)));
  await push(first, door(3, 2, 1));
  assert.deepEqual(current().items, door(3, 2, 1));
  // 隱藏的是往下接來的舊紀錄：第一頁沒變，雲端不推，畫面上那一筆已經拿掉
  await act(async () => current().hide(row('door', 1)));
  assert.deepEqual(current().items, door(3, 2));
  // 最後一筆也隱藏了：推來空的第一頁，畫面照自己拿掉之後的樣子
  await act(async () => current().hide(row('door', 3)));
  await act(async () => current().hide(row('door', 2)));
  await push(first, []);
  assert.deepEqual(current().items, []);
});

test('往下接的那一頁在路上時清單換成只有新的第一頁：晚到的那一頁不收；往下接失敗照實回報', async (t) => {
  const { socket, reply, push, loadMore, current } = await setup(t, ONE);
  await reply(first, door(5, 4, 3));
  const done = await loadMore();
  await push(first, door(12, 11, 10));
  await reply(socket.sent[1], door(2, 1));
  assert.deepEqual(current().items, door(12, 11, 10));
  const failed = await loadMore();
  await reply(socket.sent[2], [], { success: false, code: 500 });
  assert.deepEqual([done, failed], [[false], [true]]);
  assert.deepEqual(current().items, door(12, 11, 10));
  assert.equal(current().hasMore, true);
});

test('雲端寫明回包答的是哪個請求：往下接的回包比第一頁先到、第一頁重送的回包晚到，各自對上自己的請求', async (t) => {
  const { socket, reply, reconnect, loadMore, current } = await setup(t, ONE, { named: true });
  await reply(first, door(5, 4, 3));
  const done = await loadMore();
  // 換了連線：第一頁重送，往下接的那一筆照本地失敗回報（那條連線上不會再有回包）
  await reconnect();
  assert.deepEqual(socket.sent.slice(2), [first]);
  assert.deepEqual(done, [true]);
  const again = await loadMore();
  // 往下接的回包先到：不會被當成重送的第一頁
  await reply(socket.sent[3], door(2, 1));
  assert.deepEqual(again, [false]);
  assert.deepEqual(current().items, door(5, 4, 3, 2, 1));
  await reply(first, door(6, 5, 4));
  assert.deepEqual(current().items, door(6, 5, 4, 3, 2, 1));
});

test('離開畫面：放掉這一筆讀取，之後的推送不收、換了連線不重送；還在畫面上時換了連線會重送', async (t) => {
  const { socket, render, reply, push, reconnect, current } = await setup(t, ONE);
  await reply(first, door(5, 4, 3));
  await reconnect();
  assert.deepEqual(socket.sent, [first, first]);
  await reply(first, door(6, 5, 4));
  assert.deepEqual(current().items, door(6, 5, 4, 3));
  const before = current();
  await render(null);
  await push(first, door(7, 6, 5));
  await reconnect();
  assert.equal(socket.sent.length, 2);
  assert.equal(current(), before);
});

test('新頁面 + 舊雲端（不推送）：第一頁與往下接照常，接到底就不再往下接', async (t) => {
  const { socket, reply, loadMore, current } = await setup(t, ONE);
  await reply(first, door(5, 4, 3));
  await loadMore();
  await reply(socket.sent[1], door(2, 1));
  assert.deepEqual(current().items, door(5, 4, 3, 2, 1));
  const done = await loadMore();
  await reply(socket.sent[2], []);
  assert.deepEqual([done, current().hasMore], [[false], false]);
});

test('沒有履歷的裝置：第一頁是空的，答過了、不往下接', async (t) => {
  const { reply, current } = await setup(t, ONE);
  await reply(first, []);
  assert.deepEqual([current().items, current().loaded, current().hasMore], [[], true, false]);
});

test('全部裝置的履歷：第一頁常駐、往下接的位置照雲端給的；任何一台多了紀錄，推來的第一頁併進清單', async (t) => {
  const targets = [{ deviceId: 'door' }, { deviceId: 'gate' }, { deviceId: 'shed' }];
  const request = { ...first, list: targets };
  const { socket, reply, push, loadMore, current } = await setup(t, targets);
  assert.deepEqual(socket.sent, [request]);
  const page = [row('door', 9), row('gate', 8), row('door', 7)];
  await reply(request, { items: page, deviceLastKeys: { door: 7, gate: 8, shed: null }, hasMore: true });
  assert.deepEqual(current().items, page);
  const done = await loadMore();
  assert.deepEqual(socket.sent[1].list, [
    { deviceId: 'door', lastKey: 7 },
    { deviceId: 'gate', lastKey: 8 },
    { deviceId: 'shed', lastKey: null },
  ]);
  const older = [row('shed', 6), row('gate', 5)];
  await reply(socket.sent[1], { items: older, deviceLastKeys: { door: 7, gate: 5, shed: 6 }, hasMore: false });
  assert.deepEqual([done, current().hasMore], [[false], false]);
  const newer = [row('gate', 10), row('door', 9), row('gate', 8)];
  await push(request, { items: newer, deviceLastKeys: { door: 9, gate: 8, shed: null }, hasMore: true });
  assert.deepEqual(current().items, [...newer, row('door', 7), ...older]);
  // 已經接到底：推來新的第一頁之後仍然是到底
  assert.equal(current().hasMore, false);
});

test('換了要看的裝置：上一份清單不留，放掉上一筆讀取、讀新的', async (t) => {
  const { socket, render, reply, push, current } = await setup(t, ONE);
  await reply(first, door(5, 4, 3));
  const gate = [{ deviceUUID: 'gate' }];
  await render(gate);
  assert.deepEqual([current().items, current().loaded], [[], false]);
  assert.deepEqual(socket.sent.at(-1), { ...first, list: gate });
  await push(first, door(6, 5, 4));
  assert.deepEqual(current().items, []);
  await reply(socket.sent.at(-1), [row('gate', 2)]);
  assert.deepEqual(current().items, [row('gate', 2)]);
});

test('全部裝置的第一頁還在路上就改看一台，兩個回包先後反過來：雲端寫明答的是哪個請求，畫面是那一台的清單', async (t) => {
  const targets = [{ deviceId: 'door' }, { deviceId: 'gate' }];
  const all = { ...first, list: targets };
  const { socket, render, reply, current } = await setup(t, targets, { named: true });
  await render(ONE);
  assert.deepEqual(socket.sent, [all, first]);
  // 後發的那一台先答
  await reply(first, door(5, 4, 3));
  assert.deepEqual(current().items, door(5, 4, 3));
  await reply(all, { items: [row('gate', 9), row('door', 5)], deviceLastKeys: { door: 5, gate: 9 }, hasMore: true });
  assert.deepEqual(current().items, door(5, 4, 3));
  assert.deepEqual([current().loaded, current().hasMore], [true, true]);
});
