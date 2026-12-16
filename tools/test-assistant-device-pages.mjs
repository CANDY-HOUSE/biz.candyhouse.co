import assert from 'node:assert/strict';
import test from 'node:test';
import { loadAssistant } from './load-assistant.mjs';

const { PATHS: P, routeOf, pageNames } = loadAssistant('src/routes/manifest.js');
const filename = 'src/services/assistantDevicePages.js';
const web = loadAssistant(filename);
const app = (capabilities) =>
  loadAssistant(filename, {
    '@/services/deviceService': { isAppHome: true },
    '@/services/appBridge': { isAppShell: true },
    '@/services/appSession': { appHostSupports: (key) => capabilities.includes(key) },
  });
const native = app(['widget', 'nfc', 'voiceShortcut']);
const lock = { deviceUUID: 'abc', deviceModel: 'sesame_5', deviceName: '客廳 & ? # 🗝', keyLevel: 0 };
const context = {
  gStripe: { customerInfo: { access: [pageNames.devices] } },
  gManageDevice: { filteredSsmDevices: [lock] },
  location: { search: '?deviceUUID=wrong&setup=1' },
};
const page = (target, model, host = web) => host.resolveDevicePage(target, { ...lock, deviceModel: model }, context);

test('兩店提供的 Biz3 目的地不重複，包含所有設備頁和可提議設定，且符合共用工具的數量限制', () => {
  const { assistantDestinations } = loadAssistant('src/routes/assistantCatalog.js');
  const { assistantSettings } = loadAssistant('src/services/assistantSettings.js');
  const targets = new Set(assistantDestinations);
  assert.equal(targets.size, assistantDestinations.length);
  assert.ok(targets.size <= 96);
  for (const key of [...Object.keys(web.devicePages), ...assistantSettings]) assert.ok(targets.has(key), key);
});

test('所有裝置入口都只使用已註冊路由，且保留原本的必要操作步驟', () => {
  const models = Object.values(loadAssistant('src/constants/sesameDeviceModel.js').sesameDeviceModel);
  const supported = new Set();
  for (const host of [web, native])
    for (const target of Object.keys(host.devicePages)) {
      assert.ok(routeOf(host.devicePages[target]), target);
      for (const model of models) {
        const result = page(target, model, host);
        assert.equal(host.supportsDevicePage(target, { ...lock, deviceModel: model }, context), !!result);
        if (!result) continue;
        supported.add(target);
        assert.ok(routeOf(result.pathname), target);
        assert.ok(
          ![P.deviceSetting.share, P.deviceSetting.autoUnlock, P.deviceSetting.botScript, P.hub.ssmUpgrade].includes(
            result.pathname
          ),
          target
        );
        const params = new URLSearchParams(result.search);
        assert.equal(params.has('setup'), false);
        assert.equal(
          params.get('deviceUUID') || params.get('dids') || params.get('hub3DeviceId') || result.state?.uuid,
          lock.deviceUUID,
          target
        );
        if (params.has('deviceName')) assert.equal(params.get('deviceName'), lock.deviceName);
      }
    }
  assert.deepEqual(supported, new Set(Object.keys(web.devicePages)));
});

test('拒絕無權或無法辨識的裝置與非清單中的要求', () => {
  for (const keyLevel of [2, '2', '', null, undefined]) {
    for (const target of Object.keys(native.devicePages)) {
      assert.equal(native.resolveDevicePage(target, { ...lock, keyLevel }, context), null, target);
    }
  }
  const other = { ...context, gStripe: { customerInfo: { access: [pageNames.historys] } } };
  assert.equal(web.resolveDevicePage('doorShare', lock, other), null);
  assert.equal(web.resolveDevicePage('deviceDetail', lock, other), null);
  assert.equal(web.resolveDevicePage('doorShare', { ...lock, deviceUUID: 'other' }, context), null);
  assert.equal(web.resolveDevicePage('constructor', lock, context), null);
  assert.equal(web.resolveDevicePage(P.deviceSetting.share, lock, context), null);
  assert.equal(page('deviceSetting', 'future-unknown'), null);
  assert.equal(page('deviceNotifications', lock.deviceModel), null);
  assert.equal(page('deviceNotifications', lock.deviceModel, native).pathname, P.deviceNotify);
});

test('依機型與 App 能力導覽到設定，分享和定位保留手動確認', () => {
  for (const target of ['autoLock', 'sensorLock', 'sensorInterval', 'lockAngle']) {
    assert.equal(page(target, 'bot_3'), null);
    assert.equal(page(target, 'bike_3'), null);
  }
  assert.equal(page('sensorLock', 'sesame_4'), null);
  assert.equal(page('sensorInterval', 'sesame_5').pathname, P.deviceSetting.angle);
  assert.equal(page('autoUnlock', 'sesame_5', native).pathname, P.deviceSetting.index);
  assert.equal(page('deviceShare', 'sesame_5').pathname, P.deviceSetting.index);
  assert.equal(page('doorShare', 'sesame_5').search, 'dids=abc');
  assert.equal(page('deviceDetail', 'open_sensor_2').pathname, P.accessControl.region);
  assert.equal(page('deviceDetail', 'sesame_5').pathname, P.doors.item);
  assert.equal(page('triggerDelay', 'open_sensor_2'), null);
  assert.equal(page('triggerDelay', 'remote_nano').pathname, P.deviceSetting.index);
  assert.equal(page('radarDistance', 'ssm_touch'), null);
  assert.equal(page('radarDistance', 'sesame_face_3').pathname, P.deviceSetting.index);
  assert.equal(new URLSearchParams(page('batteryTrend', 'sesame_5').search).get('setting'), 'true');
  for (const target of ['nfc', 'widget', 'voiceShortcut']) {
    assert.equal(page(target, 'sesame_5'), null);
    assert.equal(page(target, 'sesame_5', app([])), null);
    assert.equal(page(target, 'sesame_5', native).pathname, P.deviceSetting.index);
  }
});

test('Hub 分頁與紅外線入口只帶目前 Hub 資訊', () => {
  for (const target of ['deviceSetting', 'wifi', 'hubLed', 'deviceShare']) {
    assert.equal(page(target, 'hub_3').state.deviceTab, 'settings');
  }
  for (const target of ['irRemotes', 'hubBind', 'hubUpgrade']) {
    assert.equal(page(target, 'hub_3_pro').state.deviceTab, 'connected');
  }
  assert.equal(page('hubMatter', 'hub_3_pro'), null);
  assert.equal(page('hubMaintenance', 'hub_3'), null);
  assert.equal(page('hubNetwork', 'hub_3_pro').pathname, P.deviceSetting.hub3ProOps);
  assert.equal(page('hubDiagnostics', 'hub_3_pro').pathname, P.deviceSetting.hub3ProDiag);
  const ir = page('irAdd', 'hub_3');
  assert.equal(ir.pathname, P.ir.type);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(ir.search)), {
    hub3DeviceId: lock.deviceUUID,
    deviceName: lock.deviceName,
    deviceModel: 'hub_3',
  });
});

test('卡片及密碼沿用網頁版與 App 既有的裝置參數', () => {
  const card = page('deviceCards', 'ssm_touch');
  assert.equal(card.pathname, P.accessControl.cards);
  assert.deepEqual(card.state, { title: lock.deviceName, uuid: lock.deviceUUID });
  assert.equal(page('devicePasswords', 'ssm_touch'), null);
  assert.equal(page('devicePasswords', 'ssm_touch_pro').pathname, P.accessControl.passwords);
  for (const [target, kind] of Object.entries({
    deviceCards: 'card',
    devicePasswords: 'passcode',
    deviceFingerprints: 'fingerprint',
    deviceFaces: 'face',
    devicePalms: 'palm',
  })) {
    const result = page(target, 'ssm_face_2_pro', native);
    assert.equal(result.pathname, P.deviceSetting.credentials);
    assert.equal(new URLSearchParams(result.search).get('kind'), kind);
  }
});

test('鎖設定共用頁面操作，手動沿用原生回覆，助理核對連線與回執後才更新快照', async (t) => {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<main></main>');
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { act, createContext, createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  let snapshot = { ABC: { bleConnected: true } };
  const deviceService = { getSnapshot: () => snapshot, subscribe: () => () => {} };
  const calls = [];
  let reply = {};
  const requestNative = async (method, params) => {
    calls.push([method, params]);
    if (reply instanceof Error) throw reply;
    return { data: reply };
  };
  let page;
  const saved = [];
  const { useAppLockSettings } = loadAssistant('src/hooks/useAppLockSettings.js', {
    '@/services/deviceService': { isAppHome: true, deviceService },
    '@/services/appBridge': { requestNative },
    '@/services/bleSnapshot': { rememberBleSnapshot: (...args) => saved.push(args) },
    '@/hooks/useBleSnapshot': { useBleSnapshot: () => null, useAppOnlyNotice: () => {} },
    '@/hooks/useFailureToast': { useFailureToast: () => {} },
    '@/context/GlobalContextProvider': { GlobalStateContext: createContext({}) },
    '@/services/operationFailure': { failureReason: (error) => error.message },
  });
  const { deviceUUID } = lock;
  function Page() {
    page = useAppLockSettings(deviceUUID);
    return null;
  }
  await act(async () => root.render(createElement(Page)));
  assert.deepEqual(calls, [['lockSettings', { deviceUUID, operation: 'read' }]]);
  const ai = { throwOnError: true };
  const expectReply = (...args) => act(async () => assert.equal(await page.command(...args), reply));
  const expectError = (operation, value, expected) =>
    act(async () => assert.rejects(page.command(operation, value, ai), expected));
  for (const [operation, field, value, error] of [
    ['autoLock', 'autoLockSeconds', 60, 'AUTO_LOCK_NOT_CONFIRMED'],
    ['sensorLock', 'sensorLockSeconds', 65535, 'SENSOR_LOCK_NOT_CONFIRMED'],
    ['sensorInterval', 'sensorInterval', 300, 'SENSOR_INTERVAL_NOT_CONFIRMED'],
  ]) {
    reply = { [field]: 0 };
    await expectReply(operation, value);
    assert.deepEqual(saved.at(-1), [deviceUUID, 'settings', reply]);
    const previous = saved.length;
    for (const invalid of [undefined, {}, { [field]: value + 2 }]) {
      reply = invalid;
      await expectError(operation, value, { message: error });
      assert.equal(saved.length, previous);
      assert.equal(page.settings[field], 0);
    }
    reply = { [field]: value };
    await expectReply(operation, value, ai);
    assert.deepEqual(calls.at(-1), ['lockSettings', { deviceUUID, operation, value }]);
    assert.equal(saved.length, previous + 1);
    assert.equal(page.settings[field], value);
  }
  const count = saved.length;
  reply = Object.assign(new Error('native failure'), { code: 'BLE_TIMEOUT' });
  await expectError('autoLock', 30, (error) => error === reply);
  await act(async () => assert.equal(await page.command('autoLock', 30), null));
  reply = undefined;
  await act(async () => {
    const first = page.command('toggle');
    const second = page.command('autoLock', 30);
    await assert.rejects(page.command('autoLock', 30, ai), /DEVICE_BUSY/);
    assert.equal(await second, null);
    assert.deepEqual(await first, {});
  });
  assert.deepEqual(calls.at(-1), ['command', { deviceUUID, operation: 'toggle', value: undefined }]);
  assert.equal(saved.length, count);
  const sent = calls.length;
  snapshot = { ABC: { bleConnected: false } };
  await assert.rejects(page.command('autoLock', 30, ai), /BLE_DISCONNECTED/);
  assert.equal(calls.length, sent);
});
