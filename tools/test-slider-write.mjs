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
