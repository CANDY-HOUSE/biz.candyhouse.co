import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import { act, createContext, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadAssistant } from './load-assistant.mjs';

// APP 啟動時登入還沒就緒（或手機離線）的本機裝置清單：AppBootstrap 把它畫在 GlobalContextProvider 外面，
// 清單裡用到的 hook 都讀不到全域狀態。這裡用真的 AppOfflineDevices、SesameDeviceList 與它們的 hook 畫出來。
const { window } = new JSDOM('<div id="root"></div>', { url: 'https://localhost/' });
const { document, localStorage, HTMLElement, HTMLInputElement } = window;
Object.assign(globalThis, { window, document, localStorage, HTMLElement, HTMLInputElement });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// jsdom 沒有版面，也沒有 ResizeObserver
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
// MUI 的樣式快取在載入當下就要有 HTMLElement，所以等上面的全域變數備好才載入
const material = createRequire(import.meta.url)('@mui/material');

const DEVICES = [
  'sesame_5',
  'sesame_2',
  'bike_2',
  'ssmbot_1',
  'bot_2',
  'bot_3',
  'hub_3',
  'wm_2',
  'open_sensor_1',
  'remote_nano',
].map((deviceModel, i) => ({
  deviceUUID: `11111111-1111-4111-8111-00000000000${i}`,
  deviceModel,
  deviceName: `name ${deviceModel}`,
}));
const scripts = Array.from({ length: 10 }, (_, id) => ({ id, name: `${id}` }));
const connected = Object.fromEntries(
  DEVICES.map(({ deviceUUID }) => [
    deviceUUID,
    { bleConnected: true, bleState: 'locked', scriptIndex: 0, scripts, settings: {} },
  ])
);
const translation = { t: (key) => key, i18n: { changeLanguage() {} } };

for (const [name, native] of [
  ['藍牙沒連上', {}],
  ['藍牙連著', connected],
])
  test(`登入就緒前的本機裝置清單，沒有全域狀態也畫得出每一種裝置：${name}`, async (t) => {
    const mocks = {
      '@/context/GlobalContextProvider': { GlobalStateContext: createContext({}) },
      '@/services/appBridge': {
        isAppShell: true,
        onNativeEvent: () => () => {},
        requestNative: async () => ({ data: { devices: DEVICES } }),
      },
      '@/services/deviceService': {
        isAppHome: true,
        deviceService: { subscribe: () => () => {}, getSnapshot: () => native },
      },
      '@/theme/appearance': { useAppearance: () => 'light' },
      // 本機清單沒有展開區，畫不到遙控器清單；真的模組載入時會建立 WebSocket 連線管理，測試結束不了
      '@/components/MobileHub3RemoteList': () => null,
      '@mui/material': material,
      'react-i18next': { useTranslation: () => translation },
    };
    const { default: AppOfflineDevices, AppOfflineStateContext } = loadAssistant(
      'src/components/AppOfflineDevices.js',
      {
        ...mocks,
        '@/hooks/useFailureToast': loadAssistant('src/hooks/useFailureToast.js', mocks),
      }
    );
    const root = createRoot(document.getElementById('root'));
    t.after(() => act(async () => root.unmount()));
    await act(async () =>
      root.render(
        createElement(
          AppOfflineStateContext.Provider,
          { value: { devices: DEVICES, setDevices() {} } },
          createElement(AppOfflineDevices, { retry: async () => {} })
        )
      )
    );
    const missing = DEVICES.filter(({ deviceName }) => !document.body.textContent.includes(deviceName));
    assert.deepEqual(missing, []);
  });
