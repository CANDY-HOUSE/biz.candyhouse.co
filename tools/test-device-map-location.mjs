import assert from 'node:assert/strict';
import test from 'node:test';
import { loadAssistant } from './load-assistant.mjs';

const load = (webOperation) =>
  loadAssistant('src/services/deviceLocation.js', {
    '@/services/appOperations': { webOperation },
    '@/services/appLockSettings': {},
    '@/services/botScripts': {},
    '@/services/peripheralSettings': {},
  });
const device = { deviceUUID: '11111111-2222-4333-8444-555555555555', deviceModel: 'sesame_5' };

test('裝置地圖上設的位置：來源是 deviceMap，經緯度是字串，機種是產品類型的編號，不帶半徑、通道、精度', async () => {
  const sent = [];
  const { setDeviceMapLocation } = load(async (...call) => sent.push(call));
  await setDeviceMapLocation(device, { latitude: 35.6812, longitude: 139.7671 });
  assert.deepEqual(sent, [
    [
      'deviceInfo',
      { deviceModel: '5', longitude: '139.7671', latitude: '35.6812', source: 'deviceMap' },
      device.deviceUUID,
    ],
  ]);
});

test('後端拒絕時原因原樣丟出來', async () => {
  const refused = Object.assign(new Error('App operation failed'), { code: 403 });
  const { setDeviceMapLocation } = load(async () => {
    throw refused;
  });
  await assert.rejects(setDeviceMapLocation(device, { latitude: 1.5, longitude: 2.5 }), refused);
});
