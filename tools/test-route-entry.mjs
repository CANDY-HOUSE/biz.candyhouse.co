import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { loadAssistant } from './load-assistant.mjs';

const require = createRequire(import.meta.url);

function reactPage(t) {
  const dom = new JSDOM('<main></main>', { pretendToBeVisual: true });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { act, createContext, createElement: h } = require('react');
  const root = require('react-dom/client').createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  return { act, createContext, h, root };
}

function settingPage(t, focusSetting) {
  const page = reactPage(t);
  const assistantControl = { current: null };
  const gStripe = { customerInfo: { companyID: 'A', subUUID: 'Alice' } };
  const gAuth = { loginState: 'ok' };
  const route = { focusSetting };
  function propose(request) {
    route.assistantRequest = request;
    assistantControl.current = {
      request,
      target: focusSetting,
      deviceUUID: focusSetting === 'bluetoothPower' ? 'D1' : undefined,
    };
  }
  propose('A');
  const mocks = {
    '@/context/GlobalContextProvider': { GlobalStateContext: page.createContext({ assistantControl, gStripe, gAuth }) },
    'react-router-dom': { useLocation: () => ({ key: 'settings' }) },
    '@/components/settingsSubPage': { useSettingsLocationState: () => route },
    'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
  };
  return { ...page, assistantControl, propose, mocks };
}

test('修改名稱後，遲到的確認不能覆蓋新值；重新提議才能再寫入', async (t) => {
  const { act, h, root, assistantControl, propose, mocks } = settingPage(t, 'companyName');
  const { default: EditableText } = loadAssistant('src/components/EditableText.js', {
    ...mocks,
    '@mui/material': { Box: 'span', ButtonBase: 'button' },
    '@/components/Sheet': { NameSheet: () => null },
    '@/components/EditMark': () => null,
  });
  const writes = [];
  const onSave = (name, done) => {
    writes.push(name);
    done(true);
  };
  const show = (initialValue) =>
    act(async () => root.render(h(EditableText, { initialValue, assistantTarget: 'companyName', onSave })));
  await show('原名');
  assert.equal(assistantControl.current.request, 'A');
  await show('已改名');
  assert.equal(document.querySelector('button').textContent, '已改名');
  await act(async () => assistantControl.current?.save('舊提議'));
  assert.deepEqual(writes, []);
  await act(async () => root.render(null));
  await show('原名');
  assert.equal(assistantControl.current, null);
  propose('B');
  await show('已改名');
  await act(async () => assistantControl.current.save('新提議'));
  assert.deepEqual(writes, ['新提議']);
});

test('設備延遲回報時，手動調整滑桿立即取消舊提議', async (t) => {
  const { act, h, root, assistantControl, propose, mocks } = settingPage(t, 'bluetoothPower');
  const writes = [];
  const snapshot = { D1: { bleConnected: true, settings: {} } };
  let slider;
  const { default: Power } = loadAssistant('src/components/BleTxPowerSetting.js', {
    ...mocks,
    '@/components/SettingsGroup': ({ children }) => children,
    '@/components/SliderSetting': (props) => {
      slider = props;
      return h('div', { ref: props.rowRef }, props.valueText);
    },
    '@/hooks/useBleSnapshot': { useAppOnlyNotice: () => {}, useBleSnapshot: () => {} },
    '@/hooks/useFailureToast': { useOperationFailed: () => {} },
    '@/components/lockSettingsInteraction': {},
    '@/services/appBridge': { notifyNative: () => {}, requestNative: async (_, args) => writes.push(args.value) },
    '@/services/deviceService': {
      isAppHome: true,
      deviceService: { getSnapshot: () => snapshot, subscribe: () => () => {} },
    },
  });
  const show = () => act(async () => root.render(h(Power, { deviceUUID: 'D1' })));
  await show();
  assert.equal(assistantControl.current?.save, undefined);
  snapshot.D1.settings.bleTxPower = 4;
  await show();
  assert.equal(assistantControl.current.request, 'A');
  await act(async () => slider.onChange(null, 8));
  assert.equal(slider.value, 8);
  assert.equal(assistantControl.current, null);
  await act(async () => slider.onChangeCommitted(null, 8));
  assert.equal(assistantControl.current, null);
  // 手動調整後離頁，無論設備是否已回報新值，返回同一個歷史位置也不能復活。
  for (const value of [4, 8]) {
    await act(async () => root.render(null));
    snapshot.D1.settings.bleTxPower = value;
    await show();
    assert.equal(assistantControl.current, null);
  }
  propose('B');
  await show();
  await act(async () => assistantControl.current.save(12));
  assert.deepEqual(writes, [8, 12]);
});

test('同頁換門組，名稱、設備、授權與儲存對象一起切換，遲到的回覆不影響新頁', async (t) => {
  const { act, createContext, h, root } = reactPage(t);
  const { MemoryRouter, useNavigate } = require('react-router-dom');
  const { PATHS, routeOf } = loadAssistant('src/routes/manifest.js');
  const { assistantPage } = loadAssistant('src/routes/assistant.js');
  const { default: RoutePage } = loadAssistant('src/routes/RoutePage.js');
  const queries = [];
  const writes = [];
  const groups = ['A', 'B'].map((gid) => ({ gid, name: '門組' + gid, uuids: ['門' + gid] }));
  const ctx = {
    gStripe: { customerInfo: { companyID: 'company' } },
    gManageDevice: { filteredSsmDevices: groups.map(({ uuids }) => ({ deviceUUID: uuids[0] })) },
    gManageEmployee: { employeeGroupsLoaded: true, employeeGroups: [] },
    gManageGroup: {
      deviceGroupsLoaded: true,
      deviceGroups: { Items: groups },
      getEmployeeGroup: (id, callback) => queries.push({ id, callback }),
      postDeviceGroupInfo: (body) => writes.push(body),
    },
  };
  const { default: Group } = loadAssistant('src/pages/biz/devices/group-item/DeviceGroupItem.js', {
    '@context/GlobalContextProvider': { GlobalStateContext: createContext(ctx) },
    '@mui/material': { Box: 'div', Card: 'div' },
    'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
    '@/hooks/usePageBack': { usePageBack: () => () => {} },
    '@/hooks/useFailureToast': { useOperationFailed: () => () => {} },
    '@/components/BackButton': () => null,
    '@/components/biz/CheckTable': () => null,
    '@/components/biz/device/DataTableColumns': {
      DataTableColumns: { ssmDevices: () => [], groupDeviceKey: () => [] },
    },
    '@/components/biz/device/DataTable': ({ data }) => JSON.stringify(data),
    '@/components/EditableText': ({ initialValue, onSave }) =>
      h('button', { onClick: () => onSave('新名稱', () => {}) }, initialValue),
  });
  const route = { ...routeOf(PATHS.doors.groupItem), component: Group };
  let navigate;
  function App() {
    navigate = useNavigate();
    return h(RoutePage, { route, account: ctx.gStripe.customerInfo });
  }
  const open = (itemName) => assistantPage({ target: 'doorGroupDetail', itemName }, ctx);
  await act(async () => root.render(h(MemoryRouter, { initialEntries: [open('門組A')] }, h(App))));
  await act(async () => navigate(open('門組B')));
  await act(async () => navigate('?gid=B&appHome=1', { state: { assistantRequest: 'another' } }));
  assert.deepEqual(
    queries.map(({ id }) => id),
    ['A', 'B']
  );
  for (const { id, callback } of queries.reverse())
    await act(async () => callback({ success: true, data: [{ mid: '授權' + id }] }));
  assert.match(document.body.textContent, /門組B.*門B.*授權B/);
  assert.doesNotMatch(document.body.textContent, /門組A|門A|授權A/);
  await act(async () => document.querySelector('button').click());
  assert.deepEqual(writes, [{ gid: 'B', name: '新名稱' }]);
});

test('同一個連線查詢單台與全部設備歷史時，使用發問當下的語言', async (t) => {
  const { act, h, root } = reactPage(t);
  const i18n = require('i18next').createInstance();
  await i18n.init({ lng: 'ja', resources: {} });
  const sent = [];
  const { default: useManageGroup } = loadAssistant('@/api/useManageGroup', {
    '@/utils/biz3utils': { biz3utils: { generateUUID: () => String(sent.length + 1) } },
    '@/i18n': i18n,
    '@/hooks/useCallbacks': { useCallbacks: () => ({ request: (message) => sent.push(message) }) },
    '@/hooks/useWebSocket.ts': { useWebSocket: () => {} },
  });
  let getHistory;
  function Page() {
    getHistory = useManageGroup({ customerInfo: { companyID: 'A' } }).getDeviceHistory;
    return null;
  }
  await act(async () => root.render(h(Page)));
  for (const lang of ['ja', 'zh-TW', 'zh-CN', 'en']) {
    await i18n.changeLanguage(lang);
    for (const list of [[{ deviceUUID: 'D1' }], [{ deviceId: 'D1' }, { deviceId: 'D2' }]]) {
      getHistory(list);
      assert.deepEqual(sent.at(-1), {
        action: 'biz3GetDeviceHistory',
        requestId: String(sent.length),
        op: 'getHistory',
        list,
        companyID: 'A',
        pageSize: null,
        lang,
      });
    }
  }
  assert.equal(sent.length, 8);
});

test('回前景時客服收件等待連線，取消、逾時或換帳號後不補送，聊天指令不排隊', async (t) => {
  const { act, h, root } = reactPage(t);
  const listeners = new Set();
  const sent = [];
  let transport, reply;
  let status = 'connecting';
  let current = true;
  const socket = {
    getStatus: () => status,
    onStatusChange(fn) {
      listeners.add(fn);
      fn(status);
      return () => listeners.delete(fn);
    },
    subscribe(action, fn) {
      reply = fn;
    },
    unsubscribe() {},
  };
  const connect = () => {
    status = 'open';
    listeners.forEach((fn) => fn(status));
  };
  const { default: useAssistant } = loadAssistant('@/hooks/useBizAiAssistant', {
    '@/websocket/WebSocketManager.ts': {
      __esModule: true,
      default: socket,
      WS_STATUS: { CONNECTED: 'open', CONNECTING: 'connecting' },
    },
    '@/hooks/useAccountScope': () => ({ current: () => current }),
    '@/hooks/useAssistantActions': () => null,
    '@/hooks/useAiAssistantContent': () => ({ labels: {} }),
    '@/hooks/useWebSocket.ts': {
      sendMessage(message, queue) {
        assert.equal(queue, false);
        sent.push(message.op);
        if (status !== 'open') throw new Error('offline');
        reply({ ...message, data: { cursor: 'position' } });
      },
    },
  });
  function Page() {
    transport = useAssistant('me').transport;
    return null;
  }
  await act(async () => root.render(h(Page)));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const read = (signal) => transport.support({ requestId: 'r', sessionId: 's', cursor: '' }, signal);
  const cancelled = new AbortController();
  const pending = read(cancelled.signal);
  await Promise.resolve();
  cancelled.abort();
  assert.equal(await pending, undefined);
  assert.deepEqual(sent, []);
  assert.equal(listeners.size, 0);
  const timedOut = read();
  t.mock.timers.tick(15000);
  await assert.rejects(timedOut, { code: 'TIMEOUT' });
  assert.equal(listeners.size, 0);
  const stale = read();
  current = false;
  connect();
  await assert.rejects(stale, { detail: 'UNAUTHORIZED' });
  assert.deepEqual(sent, []);
  current = true;
  status = 'connecting';
  await assert.rejects(transport.send({ op: 'chat' }), /offline/);
  const page = read();
  await Promise.resolve();
  assert.deepEqual(sent, ['chat']);
  connect();
  connect();
  assert.deepEqual(await page, { cursor: 'position' });
  assert.deepEqual(sent, ['chat', 'support']);
  assert.equal(listeners.size, 0);
});

test('背景收到導覽時保留交接，回前景的連線確認可用後只兌換一次', async (t) => {
  const { act, h, root } = reactPage(t);
  const links = loadAssistant('@/services/assistantHandoff');
  let code = 'a'.repeat(64);
  links.receiveAssistantLink('/assistant#' + code);
  const sent = [];
  let current = 'open';
  let listener, reply;
  const status = (next) => listener((current = next));
  const socket = {
    getStatus: () => current,
    onStatusChange(fn) {
      listener = fn;
      fn(current);
      return () => {};
    },
    subscribe(action, fn) {
      reply = fn;
    },
    unsubscribe() {},
  };
  const scope = { current: () => true };
  const devices = ['Sesame 6 Pro mini携帯', '玄關'];
  const applied = [];
  let target = 'lockAngle';
  let history = [
    { role: 'user', text: '角度' },
    { role: 'assistant', text: '請問要等幾秒？' },
  ];
  let result = { outcome: { code: 'choose', target, device: devices[0] } };
  let wording = (message) => ({ data: { text: '模型：' + message.outcome.code } });
  const prepare = () => ({
    ui: { devices },
    isCurrent: () => true,
    feedback: { navigation: { target, status: result.followUp ? 'requested' : 'failed' } },
    apply: async (action, active, ...rest) => {
      applied.push({ action, rest });
      return result;
    },
  });
  const { default: useBizAiAssistant } = loadAssistant('@/hooks/useBizAiAssistant', {
    '@/services/assistantHandoff': links,
    '@/websocket/WebSocketManager.ts': { __esModule: true, default: socket, WS_STATUS: { CONNECTED: 'open' } },
    '@/hooks/useAccountScope': () => scope,
    '@/hooks/useAssistantActions': () => prepare,
    '@/hooks/useAiAssistantContent': () => ({ labels: { errors: {} } }),
    '@/hooks/useWebSocket.ts': {
      sendMessage: (message) => {
        sent.push(message);
        // 畫面回報的結果由模型寫成一句，測試以代碼代替模型的句子。
        if (message.op === 'outcome') return reply({ ...message, ...wording(message) });
        reply({
          ...message,
          data: {
            messages: history,
            replyLanguage: 'zh-TW',
            uiAction: { target, deviceName: devices[0], apply: true, confirmed: true },
          },
        });
      },
    },
    '@/utils/biz3utils': { biz3utils: { generateUUID: () => crypto.randomUUID() } },
    '@/services/operationFailure': { reportFailure: assert.fail },
  });
  let conversation;
  function Page() {
    conversation = useBizAiAssistant('me', code).initialConversation;
    return null;
  }
  Object.defineProperty(document, 'hidden', { value: true, configurable: true });
  await act(async () => root.render(h(Page)));
  assert.equal(links.pendingAssistantLink(), code);
  assert.deepEqual(sent, []);
  // 回前景時連線還在探測：等探測有結果才兌換。
  await act(async () => status('connecting'));
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  await act(async () => document.dispatchEvent(new window.Event('visibilitychange')));
  assert.deepEqual(sent, []);
  await act(async () => status('open'));
  await act(async () => status('open'));
  assert.deepEqual(
    sent.filter((m) => m.op === 'handoff').map((m) => m.code),
    [code]
  );
  const { action, requestId, ...report } = sent[1];
  assert.ok(action && requestId);
  assert.deepEqual(report, {
    op: 'outcome',
    sessionId: sent[0].sessionId,
    lang: 'zh-TW',
    outcome: { code: 'choose', target: 'lockAngle', device: devices[0] },
  });
  assert.equal(links.pendingAssistantLink(), null);
  assert.deepEqual(sent[0].devices, devices);
  assert.deepEqual(applied, [
    {
      action: { target: 'lockAngle', deviceName: devices[0], itemName: undefined, value: undefined, handoff: true },
      rest: [],
    },
  ]);
  assert.deepEqual(
    conversation.messages.map((m) => m.text),
    ['角度', '模型：choose']
  );
  assert.equal(conversation.followUp.navigation.status, 'failed');

  target = 'autoLock';
  const confirm = { code: 'confirm', target, device: devices[1], value: '30' };
  for (const step of ['ask', 'confirm', 'unworded']) {
    result = { followUp: { target }, ...(step !== 'ask' && { outcome: confirm }) };
    wording = () =>
      step === 'unworded'
        ? { op: 'error', data: { code: 'INTERNAL_ERROR', detail: 'HTTP 503' } }
        : { data: { text: '模型：confirm' } };
    code = { ask: 'b', confirm: 'c', unworded: 'd' }[step].repeat(64);
    links.receiveAssistantLink('/assistant#' + code);
    await act(async () => root.render(h(Page)));
    assert.deepEqual(conversation.messages.slice(0, -1), [{ role: 'user', text: '角度' }]);
    assert.deepEqual(
      conversation.messages.at(-1),
      {
        ask: { role: 'assistant', text: '請問要等幾秒？' },
        confirm: { role: 'assistant', text: '模型：confirm' },
        // 模型寫不出句子時原樣顯示代碼與事實，不能成為可確認的提議。
        unworded: { role: 'error', text: '', code: 'INTERNAL_ERROR', detail: 'confirm autoLock 玄關 30 HTTP 503' },
      }[step]
    );
    assert.equal(conversation.followUp.target, step === 'unworded' ? undefined : target);
    assert.equal(conversation.followUp.navigation.status, 'requested');
  }
  // 舊訪客連結未帶值與對話時，不能在空白面板背後掛接一個等待輸入的控制項。
  history = [];
  result = { followUp: { target } };
  code = 'e'.repeat(64);
  links.receiveAssistantLink('/assistant#' + code);
  await act(async () => root.render(h(Page)));
  assert.equal(applied.at(-1).action.value, null);
  assert.deepEqual(conversation.messages, []);
  assert.equal(conversation.followUp.target, undefined);
  assert.equal(conversation.followUp.navigation.status, 'requested');

  // 連線一直是已連線、頁面在背景開啟：狀態不會再變，變成看得見的那一刻兌換。
  const handoffs = () => sent.filter((m) => m.op === 'handoff').map((m) => m.code);
  code = 'f'.repeat(64);
  links.receiveAssistantLink('/assistant#' + code);
  Object.defineProperty(document, 'hidden', { value: true, configurable: true });
  await act(async () => root.render(h(Page)));
  assert.equal(handoffs().at(-1), 'e'.repeat(64));
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  await act(async () => document.dispatchEvent(new window.Event('visibilitychange')));
  await act(async () => document.dispatchEvent(new window.Event('visibilitychange')));
  assert.deepEqual(handoffs().slice(-2), ['e'.repeat(64), code]);
});

// 真的 WebSocketManager 接真的 hook：狀態只由連線管理自己決定，測試只動時間、頁面看不看得見和雲端的回覆。
async function handoffPage(t) {
  const { act, h, root } = reactPage(t);
  let clock = 1_700_000_000_000;
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  t.mock.method(Date, 'now', () => clock);
  t.mock.method(console, 'log', () => {});
  const sockets = [];
  class Socket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 3;
    readyState = Socket.CONNECTING;
    sent = [];
    constructor() {
      sockets.push(this);
    }
    send(text) {
      this.sent.push(JSON.parse(text));
    }
    close() {
      this.readyState = Socket.CLOSED;
    }
    open() {
      this.readyState = Socket.OPEN;
      this.onopen();
      this.alive();
    }
    reply(message) {
      this.onmessage({ data: JSON.stringify(message) });
    }
    alive() {
      this.reply({ action: 'biz3KeepAlive', connectionId: String(sockets.indexOf(this)) });
    }
    ops() {
      return this.sent.map((message) => message.op ?? message.action);
    }
  }
  const globals = { WebSocket: Socket, navigator: { onLine: true } };
  const before = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => {
    for (const [name, descriptor] of before)
      descriptor ? Object.defineProperty(globalThis, name, descriptor) : delete globalThis[name];
  });
  const settle = () => new Promise(setImmediate);
  const links = loadAssistant('@/services/assistantHandoff');
  const connection = loadAssistant('@/websocket/WebSocketManager.ts', {
    '@/env_config': { envConfig: { getConfigAwsUrl: () => 'wss://cloud.invalid/' } },
    '@/i18n': { __esModule: true, default: { language: 'ja' } },
    '@/services/appBuildVersion': { appUpdateEnabled: false },
    '@/services/operationFailure': { reportFailure: assert.fail },
    '@/services/appSession': { tokenSubject: () => 'me' },
  });
  const { default: useBizAiAssistant } = loadAssistant('@/hooks/useBizAiAssistant', {
    '@/services/assistantHandoff': links,
    '@/websocket/WebSocketManager.ts': connection,
    '@/hooks/useAccountScope': () => scope,
    '@/hooks/useAssistantActions': () => prepare,
    '@/hooks/useAiAssistantContent': () => ({ labels: { errors: {} } }),
    '@/utils/biz3utils': { biz3utils: { generateUUID: () => crypto.randomUUID() } },
    '@/services/operationFailure': { reportFailure: assert.fail },
  });
  const scope = { current: () => true };
  const prepare = () => ({
    ui: { devices: [] },
    isCurrent: () => true,
    feedback: {},
    apply: async () => ({ followUp: { target: 'autoLock' } }),
  });
  const code = 'a'.repeat(64);
  const page = { sockets, code, status: () => connection.default.getStatus(), WS_STATUS: connection.WS_STATUS };
  function Page() {
    page.conversation = useBizAiAssistant('me', code).initialConversation;
    return null;
  }
  const see = (visible) =>
    act(async () => {
      Object.defineProperty(document, 'hidden', { value: !visible, configurable: true });
      Object.defineProperty(document, 'visibilityState', { value: visible ? 'visible' : 'hidden', configurable: true });
      document.dispatchEvent(new window.Event('visibilitychange'));
      // 同一個事件裡、還沒等任何東西之前送出的訊息
      page.atOnce = sockets.map((socket) => socket.ops());
      await settle();
    });
  page.act = (run) =>
    act(async () => {
      run();
      await settle();
    });
  // 計時器跟著停住的離開（App 在背景）：連線開著，沒有收發
  page.away = async (ms) => {
    await see(false);
    links.receiveAssistantLink('/assistant#' + code);
    await act(async () => root.render(h(Page)));
    clock += ms;
    await see(true);
  };
  page.answer = (socket) =>
    page.act(() => {
      const { requestId, sessionId } = socket.sent.find((message) => message.op === 'handoff');
      const messages = [{ role: 'assistant', text: '請問要等幾秒？' }];
      socket.reply({
        action: 'biz3AiChat',
        requestId,
        sessionId,
        data: { messages, uiAction: { target: 'autoLock' } },
      });
    });
  connection.default.setTokenProvider(async () => 'me.1');
  await page.act(() => connection.default.connect());
  sockets[0].open();
  assert.equal(page.status(), page.WS_STATUS.CONNECTED);
  return page;
}

test('交接碼：離開不到一分鐘就回來，回來的那一刻兌換，不探測', async (t) => {
  const page = await handoffPage(t);
  await page.away(30000);
  assert.deepEqual(page.atOnce, [['biz3KeepAlive', 'handoff']]);
  assert.deepEqual(page.sockets[0].ops(), ['biz3KeepAlive', 'handoff']);
  await page.answer(page.sockets[0]);
  assert.equal(page.conversation.messages.length, 1);
});

test('交接碼：離開兩分鐘才回來，探測有回覆之前不送；有回覆才在原連線兌換一次', async (t) => {
  const page = await handoffPage(t);
  await page.away(120000);
  assert.equal(page.status(), page.WS_STATUS.CONNECTING);
  assert.deepEqual(page.atOnce, [['biz3KeepAlive']]);
  assert.deepEqual(page.sockets[0].ops(), ['biz3KeepAlive', 'biz3KeepAlive']);
  await page.act(() => page.sockets[0].alive());
  assert.deepEqual(page.sockets[0].ops(), ['biz3KeepAlive', 'biz3KeepAlive', 'handoff']);
  await page.answer(page.sockets[0]);
  assert.equal(page.conversation.messages.length, 1);
  assert.equal(page.sockets.length, 1);
});

test('交接碼：離開兩分鐘才回來，探測三秒沒有回覆，只在換上的連線兌換', async (t) => {
  const page = await handoffPage(t);
  await page.away(120000);
  await page.act(() => t.mock.timers.tick(3000));
  assert.equal(page.sockets.length, 2);
  assert.deepEqual(page.sockets[0].ops(), ['biz3KeepAlive', 'biz3KeepAlive']);
  assert.deepEqual(page.sockets[1].ops(), []);
  await page.act(() => page.sockets[1].open());
  // 新連線一連上就是已確認的連線
  assert.deepEqual(page.sockets[1].ops(), ['handoff', 'biz3KeepAlive']);
  await page.answer(page.sockets[1]);
  assert.equal(page.conversation.messages.length, 1);
});

test('交接碼：離開八分鐘才回來，舊連線上不送，只在換上的連線兌換', async (t) => {
  const page = await handoffPage(t);
  await page.away(480000);
  assert.deepEqual(page.atOnce, [['biz3KeepAlive']]);
  assert.equal(page.sockets.length, 2);
  assert.equal(page.status(), page.WS_STATUS.CONNECTING);
  await page.act(() => page.sockets[1].open());
  assert.deepEqual(page.sockets[0].ops(), ['biz3KeepAlive']);
  // 新連線一連上就是已確認的連線
  assert.deepEqual(page.sockets[1].ops(), ['handoff', 'biz3KeepAlive']);
  await page.answer(page.sockets[1]);
  assert.equal(page.conversation.messages.length, 1);
});
