import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createContext, createElement, forwardRef, useContext } from 'react';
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

async function setup(t) {
  const root = testRoot(t);
  const customerInfo = { companyID: 'A', subUUID: 'Alice' };
  const page = { key: 'one', pathname: '/settings', search: '?deviceUUID=D1' };
  const assistantControl = { current: null };
  const mocks = {
    '@/context/GlobalContextProvider': {
      GlobalStateContext: createContext({ gStripe: { customerInfo }, gAuth: { loginState: 'ok' }, assistantControl }),
    },
    'react-router-dom': { useLocation: () => page },
    '@/components/settingsSubPage': { useSettingsLocationState: () => page.state || {} },
  };
  const { default: useSliderWrite } = loadAssistant('@/hooks/useSliderWrite', mocks);
  const { default: useAssistantControl } = loadAssistant('@/hooks/useAssistantControl', mocks);
  const writes = [];
  const errors = [];
  const write = (value) => new Promise((resolve, reject) => writes.push({ value, resolve, reject }));
  let slider;
  function Screen({ id = 'D1', online = true }) {
    slider = useSliderWrite(id, 4, online, write, (error) => errors.push(error.message));
    useAssistantControl('hubLed', id, slider.value, slider.save, slider.editing);
    return null;
  }
  const render = (props) => act(async () => root.render(props === null ? null : createElement(Screen, props)));
  await render();
  const drag = (value) => act(async () => slider.commit(value));
  return { page, assistantControl, customerInfo, render, writes, errors, drag, current: () => slider };
}

test('連續放開滑桿只送首尾兩筆，前一筆失敗也會送出最後值並顯示錯誤', async (t) => {
  const { current, writes, errors, drag } = await setup(t);
  await drag(8);
  await drag(12);
  await drag(15);
  assert.equal(current().save, null);
  assert.equal(current().value, 15);
  assert.deepEqual(
    writes.map((w) => w.value),
    [8]
  );
  await act(async () => writes[0].reject(new Error('timeout')));
  assert.deepEqual(errors, ['timeout']);
  assert.deepEqual(
    writes.map((w) => w.value),
    [8, 15]
  );
  await act(async () => writes[1].resolve());
  assert.equal(current().value, 15);
  assert.equal(typeof current().save, 'function');
});

test('助理寫入時仍可手動拖曳，最後一次失敗還原到成功值', async (t) => {
  const { current, writes, errors, drag } = await setup(t);
  let saved;
  await act(async () => {
    saved = current().save(8);
  });
  await drag(15);
  await act(async () => writes[0].resolve());
  await saved;
  assert.equal(current().value, 15);
  await act(async () => writes[1].reject(new Error('offline')));
  assert.deepEqual(errors, ['offline']);
  assert.equal(current().value, 8);
});

test('同頁重新導覽不會中斷手動連拖，也不會讓舊指令搶先寫入', async (t) => {
  const { page, assistantControl, render, writes, drag, current } = await setup(t);
  const previous = current().save;
  await drag(12);
  await drag(15);
  page.key = 'two';
  page.search = '?appHome=1&deviceUUID=D1&deviceModel=hub_3';
  page.state = { focusSetting: 'hubLed', assistantRequest: 'old' };
  let ready = false;
  assistantControl.current = { target: 'hubLed', deviceUUID: 'D1', request: 'old', ready: () => (ready = true) };
  await render();
  assert.equal(current().value, 15);
  assert.equal(current().save, null);
  assert.equal(assistantControl.current, null);
  assert.equal(ready, true);
  await assert.rejects(previous(8), /DEVICE_BUSY/);
  assert.equal(writes.length, 1);
  await act(async () => writes[0].resolve());
  assert.equal(current().save, null);
  assert.deepEqual(
    writes.map((w) => w.value),
    [12, 15]
  );
  await act(async () => writes[1].resolve());
  assert.equal(current().value, 15);
  assert.equal(assistantControl.current, null);
});

for (const change of ['換帳號', '換公司', '換設備', '換頁', '離頁', '斷線']) {
  test(change + '後不補送等待中的手動操作', async (t) => {
    const { customerInfo, page, render, writes, drag, errors } = await setup(t);
    await drag(8);
    await drag(15);
    if (change === '換帳號') customerInfo.subUUID = 'Bob';
    if (change === '換公司') customerInfo.companyID = 'B';
    if (change === '換頁') page.pathname = '/other';
    await render(change === '離頁' ? null : { id: change === '換設備' ? 'D2' : 'D1', online: change !== '斷線' });
    await act(async () => writes[0].resolve());
    assert.deepEqual(errors, ['SLIDER_WRITE_CANCELLED']);
    assert.equal(writes.length, 1);
  });
}

test('斷線後重新連上，先等原寫入完成，再送出重新選擇的值', async (t) => {
  const { render, writes, drag, errors, current } = await setup(t);
  await drag(8);
  await drag(12);
  await render({ online: false });
  await render({ online: true });
  await drag(15);
  assert.deepEqual(errors, ['SLIDER_WRITE_CANCELLED']);
  assert.equal(writes.length, 1);
  await act(async () => writes[0].resolve());
  assert.deepEqual(
    writes.map((w) => w.value),
    [8, 15]
  );
  await act(async () => writes[1].resolve());
  assert.equal(current().value, 15);
});

// 渲染真正的設定頁、控制項掛接與封包轉換；只替換傳輸、外觀元件與無關的子頁。
async function screen(t, deviceModel, target, { radar = 44, online = true } = {}) {
  const root = testRoot(t);
  const page = {
    key: 'entry',
    pathname: '/settings',
    search: '?deviceUUID=D1',
    state: { focusSetting: target, assistantRequest: 'open' },
  };
  const native = {
    bleConnected: true,
    settings: { bleTxPower: 4 },
    peripheral: { radar, triggerDelay: 0, setup: true, bound: ['D2'] },
  };
  const snapshot = deviceModel === 'hub_3' ? {} : { D1: native };
  const assistantControl = { current: { request: 'open', deviceUUID: 'D1', target } };
  const device = {
    deviceUUID: 'D1',
    deviceName: 'D',
    deviceModel,
    keyLevel: 0,
    secretKey: 'example',
    stateInfo: { wm2State: online },
  };
  const writes = [];
  const failures = [];
  const sliders = {};
  const bindings = {};
  function send(command) {
    const { resolve, reject, promise } = Promise.withResolvers();
    writes.push({ command, resolve, reject });
    return promise;
  }
  const context = {
    assistantControl,
    gStripe: { customerInfo: { companyID: 'A', subUUID: 'U' } },
    gAuth: { loginState: 'ok' },
    gManageDevice: {
      companyDevices: [device, { ...device, deviceUUID: 'D3', deviceModel: 'sesame_5' }],
      getDeviceStatus: () => {},
    },
    gIot: {
      sendCommandToHub3WithConnectionId: (command) => (command.iotPayload.op === 2 ? Promise.resolve() : send(command)),
    },
  };
  const ignore = () => null;
  const container = ({ children }) => children;
  const mocks = {
    '@/context/GlobalContextProvider': { GlobalStateContext: createContext(context) },
    '@/services/deviceService': {
      isAppHome: true,
      deviceService: { getSnapshot: () => snapshot, subscribe: () => () => {} },
    },
    '@/services/appBridge': {
      isAppShell: true,
      notifyNative: ignore,
      requestNative: (method, command) =>
        command.operation === 'watch' ? Promise.resolve() : send({ method, ...command }),
    },
    '@/hooks/useFailureToast': { useOperationFailed: () => (where, error) => failures.push(error.message) },
    '@/hooks/usePageBack': { usePageBack: ignore },
    '@/hooks/useOpenCredential': { useOpenCredential: ignore },
    '@/hooks/useBleSnapshot': { useAppOnlyNotice: ignore, useBleSnapshot: ignore },
    '@/hooks/useIotCallbackRegistry': { registerIotCallback: () => {} },
    '@/components/settingsSubPage': { useSettingsLocationState: () => page.state, useSettingsNavigate: ignore },
    '@/components/SliderSetting': (props) => {
      sliders[props.label] = props;
      return null;
    },
    '@/components/SettingsGroup': { __esModule: true, default: container, SettingsRow: ignore },
    '@/components/AppHubWifi': { __esModule: true, default: ignore, useSetupWifi: () => [false, ignore] },
    '@/components/Hub3ProNetworkSwitch': { resolveNetSwitchInfo: ignore },
    '@/components/Sheet': { Sheet: ignore, SheetText: ignore },
    '@/components/biz/CheckTable': { CheckRow: ignore },
    '@/assets/svg/svgLock': {},
    '@mui/material': {
      Box: container,
      List: container,
      Divider: ignore,
      ListItem: forwardRef(({ children, onClick, ...props }, _ref) => {
        if (onClick && Object.hasOwn(props, 'aria-busy')) bindings.add = onClick;
        return children;
      }),
      Drawer: container,
      Typography: ignore,
      CircularProgress: ignore,
      IconButton: (props) => {
        if (props['aria-label'] === 'peripheral.removeBinding') bindings.remove = props.onClick;
        return null;
      },
      ListItemIcon: ignore,
      ListItemText: ignore,
      SvgIcon: ignore,
      Switch: ignore,
    },
    '@mui/icons-material': { Error: ignore, Close: ignore, DeleteOutline: ignore, QrCode: ignore },
    '@mui/icons-material/ClearOutlined': ignore,
    'react-router-dom': { useLocation: () => page, useSearchParams: () => [new URLSearchParams(page.search)] },
    'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
  };
  for (const name of [
    'PageHeader',
    'WifiNetworkStatus',
    'BleStatusBar',
    'MobileDeviceSetting',
    'Hub3Connected',
    'MobileQRCodeDialog',
    'biz/device/UpgradeFirmware',
    'MobileRemoveDevice',
    'biz/device/BatteryPercent',
    'MobileBindDevice',
    'LockSettingsExtras',
    'LockSettingWheel',
    'AppVoiceShortcut',
    'vision/Face3DeviceSettings',
    'vision/Face3UnlockClipSetting',
    'vision/Face3AiPromptSetting',
    'vision/Face3VoiceSetting',
  ])
    mocks['@/components/' + name] = ignore;
  const { default: Screen } = loadAssistant(
    deviceModel === 'hub_3' ? '@/components/MobileWifiModule' : '@/components/PeripheralDeviceSetting',
    mocks
  );
  const render = () => act(async () => root.render(createElement(Screen)));
  await render();
  const drag = (name, value) => act(async () => sliders[name].onChangeCommitted(null, value));
  return { control: assistantControl, sliders, native, writes, failures, drag, render, bindings };
}

test('Hub LED 手動設定不依賴雲端的在線旗標，保留 MQTT 錯誤與原值', async (t) => {
  const { sliders, writes, failures, drag, control } = await screen(t, 'hub_3', 'hubLed', { online: false });
  const led = 'pages.sesameAccessControlDevice.index.LED';
  assert.equal(control.current.save, undefined);
  assert.ok(!sliders[led].disabled);
  const before = sliders[led].value;
  await drag(led, 50);
  assert.deepEqual(writes[0].command.iotPayload, { op: 1, duty: 128 });
  await act(async () => writes[0].reject(new Error('MQTT_OFFLINE')));
  assert.deepEqual(failures, ['MQTT_OFFLINE']);
  assert.equal(sliders[led].value, before);
});

test('助理進入藍牙設定也會修正舊雷達值，手動連拖只寫首尾功率', async (t) => {
  const { control, writes, drag } = await screen(t, 'sesame_face', 'bluetoothPower', { radar: 1 });
  assert.equal(writes[0].command.operation, 'radar');
  assert.equal(writes[0].command.value, 23);
  assert.equal(control.current.save, undefined);
  await act(async () => writes[0].resolve());
  const name = 'lockExtras.txPower';
  await drag(name, 8);
  await drag(name, 12);
  await drag(name, 15);
  assert.equal(writes.length, 2);
  await act(async () => writes[1].resolve());
  assert.deepEqual(
    writes.slice(1).map((w) => [w.command.operation, w.command.value]),
    [
      ['txPower', 8],
      ['txPower', 15],
    ]
  );
  await act(async () => writes[2].resolve());
});

test('雷達修正完成並收到裝置更新後，助理才可寫入真正的雷達指令', async (t) => {
  const { control, native, writes, render } = await screen(t, 'sesame_face_2', 'radarDistance', { radar: 1 });
  assert.equal(writes[0].command.value, 30);
  assert.equal(control.current.save, undefined);
  native.peripheral.radar = 30;
  await render();
  assert.equal(control.current.save, undefined);
  await act(async () => writes[0].resolve());
  assert.equal(control.current.value, 100);
  await act(async () => {
    const result = control.current.save(60);
    assert.equal(writes[1].command.command, 0x53);
    assert.equal(writes[1].command.value, 50);
    writes[1].resolve();
    await result;
  });
  assert.equal(writes.length, 2);
});

for (const [model, target, value] of [
  ['remote_nano', 'triggerDelay', 3],
  ['hub_3', 'hubLed', 50],
  ['sesame_face', 'bluetoothPower', 8],
]) {
  test(target + ' 從頁面實際掛接的儲存動作送出正確的裝置值', async (t) => {
    const { control, writes } = await screen(t, model, target);
    await act(async () => {
      const result = control.current.save(value);
      const { command, resolve } = writes[0];
      if (target === 'hubLed') assert.deepEqual(command.iotPayload, { op: 1, duty: 128 });
      else {
        assert.equal(command.method, 'peripheralSettings');
        assert.equal(command.operation, target === 'triggerDelay' ? 'triggerDelay' : 'txPower');
        assert.equal(command.value, target === 'triggerDelay' ? 10 : 8);
      }
      resolve();
      await result;
    });
  });
}

test('桌面重選相同裝置時保留子頁，只有新的助理導覽會回到設定頁', async (t) => {
  const root = testRoot(t);
  const { PATHS } = loadAssistant('@/routes/manifest');
  const page = { key: 'one' };
  const SettingsSubPageContext = createContext(null);
  let stack;
  const Probe = () => {
    stack = useContext(SettingsSubPageContext);
    return null;
  };
  const mocks = {
    'react-router-dom': { useLocation: () => page },
    '@mui/material': { Box: ({ children }) => children },
    '@/components/deferredComponent': () => Probe,
    '@/components/settingsSubPage': { SettingsSubPageContext },
    '@/components/SettingsGroup': { surfaceSx: () => ({}) },
    '@/theme/appHomeStyle': { ios: {} },
    '@/pages/biz/devices/factory-info': Probe,
  };
  for (const name of [
    'biz/device/UpgradeSSMFirmware',
    'DeviceUserList',
    'MobileBatteryChart',
    'MobileDeviceModifyName',
    'MobileDeviceShareQRCode',
    'AppLockAngle',
    'AppBotScript',
    'AppCredentials',
  ])
    mocks['@/components/' + name] = Probe;
  for (const name of ['ir-type-list', 'learn', 'remote-air', 'remote-list', 'remote-match', 'remote-non-air'])
    mocks['@/pages/personal/devices/wifi-module/ir/' + name] = Probe;
  const { default: Host } = loadAssistant('@/components/SettingsSubPageHost', mocks);
  const render = () => act(async () => root.render(createElement(Host, null, createElement(Probe))));
  await render();
  await act(async () => stack.open(PATHS.deviceSetting.angle, 'deviceUUID=D1'));
  page.key = 'two';
  await render();
  assert.equal(stack.page.pathname, PATHS.deviceSetting.angle);
  page.state = { assistantRequest: 'new' };
  await render();
  assert.equal(stack.page, undefined);
  await act(async () => stack.open(PATHS.deviceSetting.angle, 'deviceUUID=D1'));
  page.state = undefined;
  await render();
  assert.equal(stack.page.pathname, PATHS.deviceSetting.angle);
});

test('校正進行中仍可連拖雷達，綁定和解綁均回報忙碌，最後一次手動值優先', async (t) => {
  const { control, sliders, writes, bindings, failures, drag } = await screen(t, 'sesame_face_2', 'radarDistance', {
    radar: 1,
  });
  const name = 'accessCtl.auth.radarDetectionDistance';
  assert.equal(sliders[name].disabled, false);
  await act(async () => bindings.add());
  await act(async () => bindings.remove());
  assert.deepEqual(failures, ['DEVICE_BUSY', 'DEVICE_BUSY']);
  await drag(name, 40);
  await drag(name, 60);
  assert.equal(writes.length, 1);
  await act(async () => writes[0].resolve());
  assert.deepEqual(
    writes.map((w) => w.command.value),
    [30, 50]
  );
  assert.equal(control.current, null);
  await act(async () => writes[1].resolve());
  assert.equal(sliders[name].value, 60);
});

test('共用改名欄位在 AI 儲存時禁止重入，手動編輯或儲存期間不接受待寫指令', async (t) => {
  const root = testRoot(t);
  const target = 'deviceRename';
  const deviceUUID = 'D1';
  const control = (request) => ({ target, deviceUUID, request });
  const assistantControl = { current: control('first') };
  const page = { key: 'one', state: { focusSetting: target, assistantRequest: 'first' } };
  const writes = [];
  let sheet;
  const { default: EditableText } = loadAssistant('@/components/EditableText', {
    '@/context/GlobalContextProvider': { GlobalStateContext: createContext({ assistantControl }) },
    'react-router-dom': { useLocation: () => page },
    '@/components/settingsSubPage': { useSettingsLocationState: () => page.state },
    'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
    '@mui/material': {
      Box: ({ children }) => children,
      ButtonBase: forwardRef(({ disabled, onClick, children }, _ref) =>
        createElement('button', { disabled, onClick }, children)
      ),
    },
    '@/components/EditMark': () => null,
    '@/components/Sheet': {
      NameSheet: (props) => {
        sheet = props;
        return null;
      },
    },
  });
  const render = () =>
    act(async () =>
      root.render(
        createElement(EditableText, {
          initialValue: '舊名',
          assistantTarget: target,
          deviceUUID,
          onSave: (name, reply) => writes.push({ name, reply }),
        })
      )
    );
  await render();
  const button = document.querySelector('button');
  let saving;
  await act(async () => {
    const { save } = assistantControl.current;
    assistantControl.current = null;
    saving = save('助理改名');
  });
  await act(async () => button.click());
  assert.equal(sheet.open, false);
  await act(async () => {
    writes[0].reply(true);
    await saving;
  });
  await act(async () => button.click());
  assert.equal(sheet.value, '助理改名');
  await act(async () => sheet.onChange('手動改名'));
  for (const request of ['編輯中', '儲存中']) {
    if (request === '儲存中') await act(sheet.onConfirm);
    page.state.assistantRequest = request;
    assistantControl.current = control(request);
    await render();
    assert.equal(assistantControl.current, null, request);
  }
  await act(async () => writes[1].reply(true));
  assert.equal(button.textContent, '手動改名');
  assert.equal(assistantControl.current, null);
  assert.deepEqual(
    writes.map((write) => write.name),
    ['助理改名', '手動改名']
  );
});

async function promptEditor(t) {
  const root = testRoot(t);
  const requests = [];
  const notices = [];
  const view = {};
  let receive;
  let cloudChanged;
  const { default: useFace3 } = loadAssistant('@/api/useFace3', {
    '@hooks/useWebSocket.ts': {
      sendMessage: (message) => requests.push(message),
      useWebSocket: (_, listener) => (receive = listener),
    },
  });
  const GlobalStateContext = createContext(null);
  const children = (props) => props.children;
  const capture = (key) => (props) => {
    view[key] = props;
    return props.children ?? null;
  };
  const translate = (key) => key;
  const mocks = {
    '@/context/GlobalContextProvider': { GlobalStateContext },
    'react-i18next': { useTranslation: () => ({ t: translate }) },
    '@mui/material': { Box: children },
    '@/components/SettingsGroup': { SettingsRow: capture('row') },
    '@/api/useCloudChanges': { useCloudChange: (kind, id, reload) => (cloudChanged = { kind, id, reload }) },
    '@/components/Sheet': {
      Sheet: capture('sheet'),
      SheetAction: (props) => capture(props.children)(props),
      SheetLabel: children,
      SheetNote: children,
      SheetField: (props) => capture(props.label === 'face3.aiPrompt.greeting' ? 'greeting' : 'field')(props),
    },
  };
  const { failureMessage } = loadAssistant('@/services/operationFailure');
  const failed = (_, cause, text) => notices.push({ msg: failureMessage(translate, cause, text) });
  let operationFailed = failed;
  mocks['@/hooks/useFailureToast'] = { useOperationFailed: () => operationFailed };
  const { default: Editor } = loadAssistant('@/components/vision/Face3AiPromptSetting', mocks);
  const setSnackbarValue = (notice) => notices.push(notice);
  function Screen() {
    const value = { gFace3: useFace3(), setSnackbarValue };
    return createElement(GlobalStateContext.Provider, { value }, createElement(Editor, { deviceUUID: 'd1' }));
  }
  const render = () => act(async () => root.render(createElement(Screen)));
  await render();
  const reply = (request, data) =>
    act(async () => receive({ ...request, success: true, data: { canEdit: true, instructions: '原文', ...data } }));
  const open = () => act(async () => view.row.onClick());
  return {
    requests,
    view,
    open,
    notices,
    reply,
    cloudChanged: () => act(async () => cloudChanged.reload()),
    cloudChange: () => cloudChanged,
    refresh: () => {
      operationFailed = (...args) => failed(...args);
      return render();
    },
    fail: (request, message) => act(async () => receive({ ...request, success: false, message })),
  };
}

test('接待設定讀取失敗或缺少版本時不得以空白內容覆蓋舊記憶', async (t) => {
  const { requests, view, open, notices, reply, fail } = await promptEditor(t);
  await open();
  assert.equal(view.sheet.canConfirm, false);
  assert.equal(view.field.disabled, true);
  await fail(requests.at(-1), 'offline');
  assert.match(notices.at(-1).msg, /offline/);
  assert.equal(view.sheet.canConfirm, false);
  await act(async () => view.sheet.onClose());
  await open();
  await reply(requests.at(-1), {});
  assert.equal(view.field.disabled, true);
  assert.equal(view.sheet.canConfirm, false);
  assert.ok(requests.every(({ op }) => op === 'aiPromptGet'));
});

test('雲端通知接待設定變了就重讀，重讀失敗保留已讀到的內容且不提示', async (t) => {
  const { requests, view, reply, fail, notices, cloudChanged, cloudChange } = await promptEditor(t);
  await reply(requests[0], { editVersion: 'one' });
  assert.deepEqual([cloudChange().kind, cloudChange().id], ['face3AiPrompt', 'd1']);
  await cloudChanged();
  assert.equal(requests.length, 2);
  await fail(requests[1], 'offline');
  assert.equal(view.row.value, 'face3.aiPrompt.custom');
  assert.deepEqual(notices, []);
  await cloudChanged();
  await reply(requests[2], { editVersion: 'two', instructions: '' });
  assert.equal(view.row.value, 'face3.aiPrompt.empty');
});

test('接待設定的唯讀回覆沒有編輯版本，仍可正常顯示狀態', async (t) => {
  const { requests, view, reply, notices } = await promptEditor(t);
  await reply(requests[0], { canEdit: false });
  assert.equal(view.row.value, 'face3.aiPrompt.custom');
  assert.equal(view.row.onClick, undefined);
  assert.deepEqual(notices, []);
});

test('接待設定預設留空，即使舊服務回傳內建規則也不預覽或填入', async (t) => {
  const { requests, view, open, reply } = await promptEditor(t);
  await open();
  await reply(requests.at(-1), {
    editVersion: 'one',
    instructions: '',
    defaults: { instructions: 'System rules', greeting: 'Hello' },
  });
  assert.equal(view.field.value, '');
  assert.equal(view.field.placeholder, undefined);
  assert.equal(view.greeting, undefined);
  assert.equal(view['face3.aiPrompt.fillDefaults'], undefined);
  assert.equal(view['face3.aiPrompt.clear'].disabled, true);
  assert.equal(view.sheet.canConfirm, false);
  assert.ok(requests.every(({ op }) => op === 'aiPromptGet'));
});

test('接待設定原樣保留舊開場白與規則順序，合併計算上限，偏好可單獨修改', async (t) => {
  const { requests, view, open, reply } = await promptEditor(t);
  const instructions = 'Opening line: Hello\n\nMemo:\n- 主人验证方式: 人脸\n\n\n宅配: 今天請放門口。';
  const greeting = '歡迎！';
  const maxBytes = Buffer.byteLength(JSON.stringify({ instructions, greeting }));
  await open();
  await reply(requests.at(-1), { editVersion: 'one', instructions, greeting, maxBytes });
  assert.equal(view.field.value, instructions);
  assert.equal(view.greeting.value, greeting);
  assert.equal(view.sheet.canConfirm, false);
  await act(async () => view.greeting.onChange(greeting + 'A'));
  assert.equal(view.sheet.canConfirm, false);
  await act(async () => view.greeting.onChange(greeting));
  const edited = instructions.replace('人脸', '指纹');
  await act(async () => view.field.onChange(edited));
  assert.equal(view.sheet.canConfirm, true);
  let saving;
  await act(async () => {
    saving = view.sheet.onConfirm();
  });
  const request = requests.at(-1);
  assert.equal(request.instructions, edited);
  assert.equal(request.greeting, greeting);
  assert.equal(request.editVersion, 'one');
  await reply(request, { editVersion: 'two', instructions: edited, greeting });
  await saving;
});

test('清空接待草稿一併清空舊開場白，確認儲存時才送出', async (t) => {
  const { requests, view, open, reply } = await promptEditor(t);
  await open();
  await reply(requests.at(-1), { editVersion: 'one', instructions: '來客請按鈴。', greeting: '你好' });
  await act(async () => view['face3.aiPrompt.clear'].onClick());
  assert.equal(view.field.value, '');
  assert.equal(view.greeting.value, '');
  assert.equal(view.sheet.canConfirm, true);
  assert.ok(requests.every(({ op }) => op === 'aiPromptGet'));
  let saving;
  await act(async () => {
    saving = view.sheet.onConfirm();
  });
  const request = requests.at(-1);
  assert.equal(request.instructions, '');
  assert.equal(request.greeting, '');
  await reply(request, { editVersion: 'two', instructions: '', greeting: '' });
  await saving;
  assert.equal(view.row.value, 'face3.aiPrompt.empty');
});

test('接待草稿沿用開始編輯時的版本，收到衝突保留草稿，關閉再開取得新記憶', async (t) => {
  const { requests, view, open, notices, reply, fail, refresh } = await promptEditor(t);
  await open();
  await reply(requests.at(-1), { editVersion: 'one' });
  await act(async () => view.field.onChange('我的草稿'));
  await refresh();
  await reply(requests.at(-1), { editVersion: 'two', instructions: '新記憶' });
  assert.equal(view.field.value, '我的草稿');
  let saving;
  await act(async () => {
    saving = view.sheet.onConfirm();
  });
  const request = requests.at(-1);
  assert.equal(request.op, 'aiPromptSet');
  assert.equal(request.deviceId, 'D1');
  assert.equal(request.instructions, '我的草稿');
  assert.equal(request.editVersion, 'one');
  await fail(request, 'memo_conflict');
  await saving;
  assert.equal(view.sheet.open, true);
  assert.equal(view.field.value, '我的草稿');
  assert.match(notices.at(-1).msg, /memo_conflict/);
  await act(async () => view.sheet.onClose());
  await open();
  assert.equal(requests.at(-1).op, 'aiPromptGet');
  await reply(requests.at(-1), { editVersion: 'two', instructions: '新記憶' });
  assert.equal(view.field.value, '新記憶');
  await act(async () => view.field.onChange('保留新記憶'));
  await act(async () => {
    saving = view.sheet.onConfirm();
  });
  assert.equal(requests.at(-1).editVersion, 'two');
  await reply(requests.at(-1), { editVersion: 'three', instructions: '保留新記憶' });
  await saving;
  assert.equal(view.sheet.open, false);
});
