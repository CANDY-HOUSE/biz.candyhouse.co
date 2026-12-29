import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createContext, createElement, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { unwrapLive } from '../src/websocket/liveEnvelope.js';
import { loadAssistant } from './load-assistant.mjs';

const ACTION = 'biz3IRRemote';
const IR = 'src/pages/personal/devices/wifi-module/ir';
const keysRequest = (uuid) => ({ action: ACTION, op: 'getRemoteKeys', deviceId: 'HUB', uuid, companyID: 'C1' });
const key = (keyUUID, name, timestamp) => ({ uuid: 'R1', keyUUID, kind: 'learned', name, timestamp });
const preset = (keyUUID, presetId, timestamp) => ({ uuid: 'R1', keyUUID, kind: 'preset', presetId, timestamp });
const A = key('a', 'A', 1);
const B = key('b', 'B', 2);
const C = key('c', 'C', 3);

// 真的 React、真的 useRemoteCtrl / useCallbacks / useRemoteKeys / useKeyOrder，接上假的連線。畫面元件只留下收 props 的殼。
function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  ['log', 'info', 'warn', 'error'].forEach((level) => t.mock.method(console, level, () => {}));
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

  const socket = { sent: [], handlers: new Set(), lost: new Set(), connected: new Set() };
  const listen = (set) => (listener) => {
    set.add(listener);
    return () => set.delete(listener);
  };
  const manager = {
    sendMessage: async (message) => void socket.sent.push(message),
    deliverLocal: (reply) => socket.handlers.forEach((handler) => handler.current(reply)),
    onSocketLost: listen(socket.lost),
    onConnectionIdChange: listen(socket.connected),
    isQueued: () => false,
    dropQueued() {},
  };
  const toasts = [];
  const failure = loadAssistant('src/services/operationFailure.js');
  failure.setFailureReporter((scope, error) => toasts.push([scope, error.code ?? error.message]));
  const context = {
    gAuth: {},
    gStripe: { customerInfo: { companyID: 'C1' } },
    gManageDevice: { updateDeviceState() {} },
    setSnackbarValue: (value) => toasts.push(['snackbar', value.msg]),
  };
  const page = { params: new URLSearchParams(), grid: null, menu: null, learning: null, retry: null, loading: false };
  const shell = () => null;
  // 殼：把收到的 props（或 pick 出來的那一項）記在 page[name]，回傳 result
  const capture =
    (name, pick = (props) => props, result = null) =>
    (props) => {
      page[name] = pick(props);
      return result;
    };
  const wrap = ({ children }) => children ?? null;
  const mocks = {
    'src/services/operationFailure': failure,
    'src/websocket/WebSocketManager.ts': { __esModule: true, default: manager },
    'src/hooks/useWebSocket.ts': {
      // 每個實例一個 handler，雲端回包每個實例都收到；handler 每次 render 換成最新的
      useWebSocket: (action, handler) => {
        const ref = useRef({});
        ref.current.current = handler;
        useEffect(() => {
          socket.handlers.add(ref.current);
          return () => socket.handlers.delete(ref.current);
        }, []);
      },
    },
    'src/context/GlobalContextProvider': { GlobalStateContext: createContext(context) },
    'react-i18next': { useTranslation: () => ({ t: (text) => text }) },
    'src/services/appNavigation': { appEvent() {} },
    'src/services/deviceLocation': { reportCommandLocation() {} },
    'src/services/deviceDetail': { deviceDetailFor: () => ({}) },
    'src/utils/biz3utils': { biz3utils: { generateUUID: () => 'NEW' } },
    'src/components/SettingsGroup': { screenPageSx: {} },
    'src/components/PageHeader': { __esModule: true, default: shell, pageHeaderTitleStyle: {} },
    'src/components/EditableText': { __esModule: true, default: shell },
    'src/components/StatusBar': { __esModule: true, default: shell },
    'src/components/settingsSubPage': {
      useSettingsBack: () => () => {},
      useSettingsSearchParams: () => [page.params],
    },
    'src/hooks/useFailureToast': { useOperationFailed: () => (scope, error) => toasts.push([scope, error?.code]) },
    'src/theme/appHomeStyle': { illustrationSx: {} },
    'src/assets/svg/ir/png_ir_match.png': { __esModule: true, default: '' },
    '@mui/material': {
      Box: wrap,
      Typography: wrap,
      CircularProgress: capture('loading', () => true),
      IconButton: capture('retry', (props) => props.onClick),
    },
    '@mui/icons-material': { SignalWifiConnectedNoInternet4Rounded: shell },
    [`${IR}/components/SortableKeyGrid`]: { __esModule: true, default: capture('grid') },
    [`${IR}/components/KeyEditMenu`]: { useKeyEditMenu: capture('menu', undefined, { menuElement: null }) },
    [`${IR}/components/LearnKeyCell`]: { __esModule: true, default: shell },
    [`${IR}/components/KeyTile`]: { __esModule: true, default: shell },
    [`${IR}/components/RemoteHeaderActions`]: { __esModule: true, default: shell },
    [`${IR}/components/KeyHints`]: { __esModule: true, default: shell },
    [`${IR}/hooks/useRemotePageFrame`]: { remoteScrollSx: {} },
    [`${IR}/hooks/useIrLearning`]: {
      useIrLearning: capture('learning', undefined, { isLearnMode: false, isConnected: true }),
    },
  };
  const load = (filename) => loadAssistant(filename, mocks);
  const render = (element) =>
    act(async () => {
      page.grid = null;
      page.retry = null;
      page.loading = false;
      root.render(element);
    });
  const cloud = (reply) => act(async () => socket.handlers.forEach((handler) => handler.current(reply)));
  const runs = new Map();
  let run = 0;
  return {
    socket,
    toasts,
    page,
    load,
    render,
    // 自己這一次請求的回包
    reply: (request, fields) => cloud({ action: request.action, op: request.op, success: true, ...fields }),
    // 資料變了，雲端重跑 request 推來的回包
    push: (request, fields) =>
      cloud(
        unwrapLive(runs, {
          action: 'biz3Live',
          request: JSON.stringify(request),
          run: ++run,
          reply: { action: request.action, op: request.op, success: true, ...fields },
        })
      ),
    reconnect: () =>
      act(async () => {
        socket.lost.forEach((listener) => listener(false));
        socket.connected.forEach((listener) => listener());
      }),
    tick: (ms) => act(async () => t.mock.timers.tick(ms)),
    ops: () => socket.sent.map((message) => message.op),
    shown: () => page.grid?.items.map((item) => item.title),
  };
}

// 自學習頁：進入一台已儲存的遙控器 R1
async function learnPage(t, uuid = 'R1') {
  const kit = setup(t);
  const { default: RemoteLearn } = kit.load(`${IR}/learn/index.js`);
  const open = (remoteUuid) => {
    kit.page.params = new URLSearchParams({
      hub3DeviceId: 'HUB',
      remote: JSON.stringify({ uuid: remoteUuid, type: 0xfe00, alias: 'TV' }),
    });
    // 換一台遙控器是換一個畫面（key 不同）
    return kit.render(createElement(RemoteLearn, { key: remoteUuid }));
  };
  await open(uuid);
  return { ...kit, open };
}
// 雲端的回包：按鍵連同按鍵順序（keysStored 沒給就是已全量存儲）
const data = (keys, keyOrder = [], more = {}) => ({ data: { uuid: 'R1', keysStored: true, keys, keyOrder, ...more } });

async function shownLearnPage(t) {
  const kit = await learnPage(t);
  await kit.reply(keysRequest('R1'), data([A, B, C]));
  return kit;
}

test('自學習頁：按鍵連同順序只送一筆，請求的欄位不變；回包到了就照雲端的順序顯示', async (t) => {
  const { socket, page, reply, shown } = await learnPage(t);
  assert.deepEqual(socket.sent, [keysRequest('R1')]);
  assert.deepEqual(Object.keys(socket.sent[0]), ['action', 'op', 'deviceId', 'uuid', 'companyID']);
  assert.equal(page.loading, true);
  assert.equal(shown(), undefined);
  await reply(keysRequest('R1'), data([A, B, C], ['c', 'a', 'b']));
  assert.deepEqual(shown(), ['C', 'A', 'B']);
  assert.equal(socket.sent.length, 1);
});

test('自學習頁：沒有排過順序照錄入先後顯示', async (t) => {
  const { reply, shown, tick, toasts } = await learnPage(t);
  await reply(keysRequest('R1'), data([B, A]));
  assert.deepEqual(shown(), ['A', 'B']);
  await tick(1);
  assert.deepEqual(toasts, []);
});

test('自學習頁：讀不到顯示重試；重試重新送出', async (t) => {
  const { socket, page, reply, shown, ops } = await learnPage(t);
  await reply(keysRequest('R1'), { success: false, code: 500 });
  assert.equal(typeof page.retry, 'function');
  await act(async () => page.retry());
  assert.deepEqual(ops(), ['getRemoteKeys', 'getRemoteKeys']);
  await reply(keysRequest('R1'), data([A, B], ['b', 'a']));
  assert.deepEqual(shown(), ['B', 'A']);
  assert.equal(socket.sent.length, 2);
});

test('自學習頁：雲端推來按鍵就換按鍵、推來順序就換順序，什麼都不再送', async (t) => {
  const { socket, push, shown } = await shownLearnPage(t);
  await push(keysRequest('R1'), data([{ ...A, name: 'A2' }, C]));
  assert.deepEqual(shown(), ['A2', 'C']);
  await push(keysRequest('R1'), data([{ ...A, name: 'A2' }, C], ['c', 'a']));
  assert.deepEqual(shown(), ['C', 'A2']);
  await push(keysRequest('R1'), data([A, B, C], ['c', 'a']));
  assert.deepEqual(shown(), ['C', 'A', 'B']);
  assert.equal(socket.sent.length, 1);
});

test('自學習頁：別台遙控器的推送、推送的失敗回包不收', async (t) => {
  const { socket, push, shown, tick, toasts } = await shownLearnPage(t);
  await push(keysRequest('R2'), data([C], ['c', 'b', 'a'], { uuid: 'R2' }));
  await push(keysRequest('R1'), { success: false, code: 500 });
  await tick(1);
  assert.deepEqual(shown(), ['A', 'B', 'C']);
  assert.deepEqual(toasts, []);
  assert.equal(socket.sent.length, 1);
});

test('自學習頁：換了遙控器，前一台的推送與還沒回來的回包都不收', async (t) => {
  const { socket, open, reply, push, shown } = await learnPage(t);
  await open('R2');
  assert.deepEqual(socket.sent.slice(1), [keysRequest('R2')]);
  await push(keysRequest('R1'), data([A]));
  await reply(keysRequest('R2'), data([B, C], [], { uuid: 'R2' }));
  await push(keysRequest('R1'), data([A, B, C], ['c', 'b']));
  assert.deepEqual(shown(), ['B', 'C']);
  assert.equal(socket.sent.length, 2);
});

test('自學習頁：離開畫面後推送不收，換了連線也不重送', async (t) => {
  const { socket, page, render, push, reconnect, toasts } = await shownLearnPage(t);
  await render(null);
  assert.equal(page.grid, null);
  await push(keysRequest('R1'), data([A], ['a']));
  await reconnect();
  assert.equal(page.grid, null);
  assert.equal(socket.sent.length, 1);
  assert.deepEqual(toasts, []);
});

test('自學習頁：換了連線重送一次，重送的回包照樣顯示', async (t) => {
  const { socket, reply, reconnect, shown, tick, toasts } = await shownLearnPage(t);
  await reconnect();
  assert.deepEqual(socket.sent.slice(1), [keysRequest('R1')]);
  await reply(keysRequest('R1'), data([A, C], ['c', 'a']));
  await tick(1);
  assert.deepEqual(shown(), ['C', 'A']);
  assert.deepEqual(toasts, []);
});

test('自學習頁：拖完還沒寫到雲端的順序不被推送蓋掉；寫入只送一次，寫成功後的推送照常收', async (t) => {
  const { socket, page, reply, push, tick, shown, ops } = await shownLearnPage(t);
  const order = (keyOrder) => push(keysRequest('R1'), data([A, B, C], keyOrder));
  await act(async () => page.grid.onReorder(['b', 'a', 'c']));
  assert.deepEqual(shown(), ['B', 'A', 'C']);
  // 等著送（防抖中）：別處寫的順序推過來
  await order(['c', 'b', 'a']);
  assert.deepEqual(shown(), ['B', 'A', 'C']);
  await tick(600);
  const write = { action: ACTION, op: 'setRemoteKeyOrder', deviceId: 'HUB', uuid: 'R1', keyOrder: ['b', 'a', 'c'] };
  assert.deepEqual(socket.sent.slice(1), [{ ...write, companyID: 'C1' }]);
  // 送出去還沒回來：又拖了一次，前一次寫入的推送先到
  await act(async () => page.grid.onReorder(['a', 'c', 'b']));
  await order(['b', 'a', 'c']);
  assert.deepEqual(shown(), ['A', 'C', 'B']);
  await reply(write);
  await order(['b', 'a', 'c']);
  assert.deepEqual(shown(), ['A', 'C', 'B']);
  await tick(600);
  await reply(write);
  assert.deepEqual(ops().slice(1), ['setRemoteKeyOrder', 'setRemoteKeyOrder']);
  assert.deepEqual(socket.sent[2].keyOrder, ['a', 'c', 'b']);
  await order(['a', 'c', 'b']);
  assert.deepEqual(shown(), ['A', 'C', 'B']);
  // 沒有自己的寫入在等：別處改的順序照常換上
  await order(['c', 'b', 'a']);
  assert.deepEqual(shown(), ['C', 'B', 'A']);
  assert.equal(socket.sent.length, 3);
});

test('自學習頁：改名、刪除照自己寫入的回包顯示，寫入引起的推送先到後到結果都一樣', async (t) => {
  const { socket, page, reply, push, shown } = await shownLearnPage(t);
  const item = (id) => page.grid.items.find((entry) => entry.id === id);
  const renamed = { ...A, name: 'Power' };
  const done = [];
  await act(async () => page.menu.onRename(item('a'), 'Power', (success) => done.push(success)));
  const rename = { action: ACTION, op: 'renameRemoteKey', deviceId: 'HUB', uuid: 'R1', keyId: 'a', kind: 'learned' };
  assert.deepEqual(socket.sent[1], { ...rename, name: 'Power', companyID: 'C1' });
  // 推送比回包先到
  await push(keysRequest('R1'), data([renamed, B, C]));
  assert.deepEqual(shown(), ['Power', 'B', 'C']);
  await reply(rename, { data: { uuid: 'R1', key: renamed } });
  assert.deepEqual(done, [true]);
  assert.deepEqual(shown(), ['Power', 'B', 'C']);
  // 回包比推送先到
  await act(async () => page.menu.onDelete(item('b')));
  const remove = { action: ACTION, op: 'deleteRemoteKey', deviceId: 'HUB', uuid: 'R1', keyId: 'b', kind: 'learned' };
  assert.deepEqual(socket.sent[2], { ...remove, companyID: 'C1' });
  await reply(remove, { data: {} });
  assert.deepEqual(shown(), ['Power', 'C']);
  await push(keysRequest('R1'), data([renamed, C]));
  assert.deepEqual(shown(), ['Power', 'C']);
  assert.equal(socket.sent.length, 3);
});

test('自學習頁：學到的新按鍵接在最後，之後帶著它的推送不重複、不再送', async (t) => {
  const { socket, page, push, shown } = await shownLearnPage(t);
  const learned = key('d', 'D', 4);
  await act(async () => page.learning.onLearned(learned));
  assert.deepEqual(shown(), ['A', 'B', 'C', 'D']);
  await push(keysRequest('R1'), data([A, B, C, learned]));
  assert.deepEqual(shown(), ['A', 'B', 'C', 'D']);
  assert.equal(socket.sent.length, 1);
});

// 碼庫遙控器頁（非空調、空調）：和頁面一樣把 useRemoteKeys、mergeRemoteKeys、useKeyOrder 接起來。面板兩個按鍵，預設順序 power、mute。
// listOrder：遙控器清單裡帶的順序（回包到之前先用）
async function presetPage(t, listOrder) {
  const kit = setup(t);
  const { useRemoteCtrl } = kit.load('src/api/useRemoteCtrl.js');
  const { useRemoteKeys } = kit.load(`${IR}/hooks/useRemoteKeys.js`);
  const { useKeyOrder } = kit.load(`${IR}/hooks/useKeyOrder.js`);
  const { mergeRemoteKeys } = kit.load(`${IR}/utils/remoteKeys.js`);
  const state = { stored: [] };
  const panelItems = [{ id: 'power' }, { id: 'mute' }];
  const remote = { type: 0x2000, keyOrder: listOrder };
  function Screen({ uuid }) {
    const api = useRemoteCtrl({}, { customerInfo: { companyID: 'C1' } }, () => {});
    const keys = useRemoteKeys({
      remote,
      hub3DeviceId: 'HUB',
      savedUuid: uuid,
      panelItems,
      api,
      onStored: (stored) => state.stored.push(stored),
    });
    const items = mergeRemoteKeys(panelItems, keys.rows, keys.stored, 'key');
    const order = useKeyOrder({
      remote,
      savedUuid: uuid,
      items,
      keys,
      persist: (remoteUuid, keyOrder, cb) => api.setRemoteKeyOrder('HUB', remoteUuid, keyOrder, cb),
    });
    Object.assign(state, { keys, items, order: order.orderedIds, reorder: order.handleReorder });
    return null;
  }
  const open = (uuid) => kit.render(createElement(Screen, { uuid }));
  await open('R1');
  return { ...kit, open, state };
}
const POWER = preset('k1', 'power', 1);
const MUTE = preset('k2', 'mute', 2);
const STORE = { action: ACTION, op: 'storeRemoteKeys', deviceId: 'HUB', uuid: 'R1' };
const ID_MAP = { power: 'k1', mute: 'k2' };

test('碼庫遙控器頁：按鍵是常駐讀取，推送換掉整份；換了遙控器、離開畫面後不收', async (t) => {
  const { socket, state, open, render, reply, push } = await presetPage(t);
  assert.deepEqual(socket.sent, [keysRequest('R1')]);
  await reply(keysRequest('R1'), data([A], [], { keysStored: false }));
  assert.deepEqual(state.keys.rows, [A]);
  assert.equal(state.keys.loaded, true);
  await push(keysRequest('R1'), data([A, B]));
  assert.deepEqual(state.keys.rows, [A, B]);
  assert.equal(state.keys.stored, true);
  await open('R2');
  assert.deepEqual(socket.sent.slice(1), [keysRequest('R2')]);
  await push(keysRequest('R1'), data([C]));
  assert.deepEqual(state.keys.rows, [A, B]);
  await reply(keysRequest('R2'), data([C], [], { uuid: 'R2' }));
  assert.deepEqual(state.keys.rows, [C]);
  await render(null);
  await push(keysRequest('R2'), data([], [], { uuid: 'R2' }));
  assert.deepEqual(state.keys.rows, [C]);
  assert.equal(socket.sent.length, 2);
});

test('碼庫遙控器頁：按鍵順序跟著同一筆常駐讀取，雲端推來就換，什麼都不再送', async (t) => {
  const { socket, state, reply, push } = await presetPage(t, ['k2', 'k1']);
  await reply(keysRequest('R1'), data([POWER, MUTE, A], ['a', 'k1', 'k2']));
  assert.deepEqual(state.order, ['a', 'k1', 'k2']);
  await push(keysRequest('R1'), data([POWER, MUTE, A], ['k2', 'a', 'k1']));
  assert.deepEqual(state.order, ['k2', 'a', 'k1']);
  // 順序的記錄被刪了：回到預設順序
  await push(keysRequest('R1'), data([POWER, MUTE, A]));
  assert.deepEqual(state.order, ['k1', 'k2', 'a']);
  assert.equal(socket.sent.length, 1);
});

test('碼庫遙控器頁：別處做了全量寫入，按鍵 id 換成 keyUUID，自己排過的順序不掉', async (t) => {
  const { socket, state, reply, push } = await presetPage(t, ['mute', 'power']);
  assert.deepEqual(state.order, ['mute', 'power']);
  await reply(keysRequest('R1'), data([], ['mute', 'power'], { keysStored: false }));
  assert.deepEqual(state.order, ['mute', 'power']);
  // 寫到一半（預置行寫了、keysStored 還沒打上）：照樣是面板 id
  await push(keysRequest('R1'), data([POWER, MUTE], ['mute', 'power'], { keysStored: false }));
  assert.deepEqual(state.order, ['mute', 'power']);
  await push(keysRequest('R1'), data([POWER, MUTE], ['k2', 'k1']));
  assert.deepEqual(
    state.items.map((item) => item.id),
    ['k1', 'k2']
  );
  assert.deepEqual(state.order, ['k2', 'k1']);
  assert.equal(socket.sent.length, 1);
});

test('碼庫遙控器頁：自己的全量寫入還沒回來時推送照樣收，照到的先後、最後到的算數', async (t) => {
  const { socket, state, reply, push } = await presetPage(t);
  await reply(keysRequest('R1'), data([], ['mute', 'power'], { keysStored: false }));
  const done = [];
  await act(async () => state.keys.ensureStored((ok, stored) => done.push([ok, stored?.idMap])));
  assert.deepEqual(socket.sent[1], { ...STORE, keys: [{ presetId: 'power' }, { presetId: 'mute' }], companyID: 'C1' });
  // 別處這時學了一個按鍵
  await push(keysRequest('R1'), data([A], ['mute', 'power'], { keysStored: false }));
  assert.deepEqual(state.keys.rows, [A]);
  assert.deepEqual(state.order, ['mute', 'power', 'a']);
  // 自己的寫入引起的推送比回包先到：按鍵 id 與順序一起換
  await push(keysRequest('R1'), data([POWER, MUTE, A], ['k2', 'k1']));
  assert.equal(state.keys.stored, true);
  assert.deepEqual(state.keys.rows, [POWER, MUTE, A]);
  assert.deepEqual(state.order, ['k2', 'k1', 'a']);
  await reply(STORE, data([POWER, MUTE, A], ['k2', 'k1'], { stored: true, idMap: ID_MAP }));
  assert.deepEqual(done, [[true, ID_MAP]]);
  assert.equal(state.stored.length, 1);
  assert.deepEqual(state.order, ['k2', 'k1', 'a']);
  // 回包之後別處又改了：照樣換
  await push(keysRequest('R1'), data([POWER, MUTE], ['k1', 'k2']));
  assert.deepEqual(state.keys.rows, [POWER, MUTE]);
  assert.deepEqual(state.order, ['k1', 'k2']);
  assert.equal(socket.sent.length, 2);
});

test('碼庫遙控器頁：第一次拖引起全量寫入，拖完的順序在寫入途中的每一個推送之後都還在', async (t) => {
  const { socket, state, reply, push } = await presetPage(t);
  await reply(keysRequest('R1'), data([], [], { keysStored: false }));
  assert.deepEqual(state.order, ['power', 'mute']);
  await act(async () => state.reorder(['mute', 'power']));
  assert.deepEqual(socket.sent[1], {
    ...STORE,
    keys: [{ presetId: 'power' }, { presetId: 'mute' }],
    keyOrder: ['mute', 'power'],
    companyID: 'C1',
  });
  assert.deepEqual(state.order, ['mute', 'power']);
  // 預置行寫了，順序還沒寫
  await push(keysRequest('R1'), data([POWER, MUTE], [], { keysStored: false }));
  assert.deepEqual(state.order, ['mute', 'power']);
  // 全部寫完的推送比回包先到：按鍵 id 換了，拖完的順序對得上
  await push(keysRequest('R1'), data([POWER, MUTE], ['k2', 'k1']));
  assert.deepEqual(state.order, ['k2', 'k1']);
  await reply(STORE, data([POWER, MUTE], ['k2', 'k1'], { stored: true, idMap: ID_MAP }));
  assert.deepEqual(state.order, ['k2', 'k1']);
  // 寫完再按新的 id 寫一次順序
  const write = { action: ACTION, op: 'setRemoteKeyOrder', deviceId: 'HUB', uuid: 'R1', keyOrder: ['k2', 'k1'] };
  assert.deepEqual(socket.sent.slice(2), [{ ...write, companyID: 'C1' }]);
  await reply(write);
  // 沒有自己的寫入在等：別處改的順序照常換上
  await push(keysRequest('R1'), data([POWER, MUTE], ['k1', 'k2']));
  assert.deepEqual(state.order, ['k1', 'k2']);
  assert.equal(socket.sent.length, 3);
});

test('useRemoteCtrl 掛在兩個畫面上：回包只有發出請求的那一個結算，失敗只提示一次；推送只交給讀的那一個', async (t) => {
  const kit = setup(t);
  const { useRemoteCtrl } = kit.load('src/api/useRemoteCtrl.js');
  const hooks = {};
  function Screen({ name }) {
    hooks[name] = useRemoteCtrl({}, { customerInfo: { companyID: 'C1' } }, () => {});
    return null;
  }
  await kit.render([createElement(Screen, { key: 1, name: 'one' }), createElement(Screen, { key: 2, name: 'two' })]);
  const got = [];
  let release;
  await act(async () => {
    release = hooks.one.getRemoteKeys('HUB', 'R1', (response) => got.push(response.code ?? response.data));
  });
  await kit.reply(keysRequest('R1'), { data: 'first' });
  await kit.push(keysRequest('R1'), { data: 'pushed' });
  assert.deepEqual(got, ['first', 'pushed']);
  const write = { action: ACTION, op: 'setRemoteKeyOrder' };
  await act(async () => hooks.one.setRemoteKeyOrder('HUB', 'R1', ['a'], (response) => got.push(response.code)));
  await kit.reply(write, { success: false, code: 404 });
  await kit.tick(1);
  assert.deepEqual(got, ['first', 'pushed', 404]);
  assert.deepEqual(kit.toasts, [['api/useRemoteCtrl.setRemoteKeyOrder', 404]]);
  // 沒有人在等的回包：兩個畫面都不結算、不提示
  await kit.reply(write, { success: false, code: 404 });
  await kit.tick(1);
  assert.equal(kit.toasts.length, 1);
  // 放掉之後：推送不收；還沒回來的那一筆也不交
  await act(async () => release());
  await kit.push(keysRequest('R1'), { data: 'late push' });
  let unread;
  await act(async () => {
    unread = hooks.two.getRemoteKeys('HUB', 'R2', (response) => got.push(response.data));
  });
  await act(async () => unread());
  await kit.reply(keysRequest('R2'), { data: 'late reply' });
  assert.deepEqual(got, ['first', 'pushed', 404]);
  assert.equal(kit.socket.sent.length, 3);
});
