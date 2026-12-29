import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createContext, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadAssistant } from './load-assistant.mjs';

// 憑證頁（AppCredentials）在網頁上顯示雲端那份清單：一筆常駐讀取（gManageAuthData.getCredentials），
// 雲端推來的每一個回包都是整份新的清單，畫面跟著換；換了種類就放掉原來那一筆。
const translation = { t: (key) => key };
const el =
  (tag) =>
  ({ children, onClick }) =>
    createElement(tag, { onClick }, children);
const nothing = () => null;
const DEVICE = '11111111-1111-4111-8111-00000000000A';

function setup(t) {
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
  // reads：畫面發出的每一筆清單讀取 { deviceUUID, kind, cb, released }
  const reads = [];
  const page = { kind: 'fingerprint', failure: false };
  const gManageAuthData = {
    getCredentials: (deviceUUID, kind, cb) => {
      const read = { deviceUUID, kind, cb, released: 0 };
      reads.push(read);
      return () => read.released++;
    },
    enrollOf: () => false,
  };
  const GlobalStateContext = createContext({
    gManageAuthData,
    gManageDevice: { companyDevices: [{ deviceUUID: DEVICE, deviceModel: 'sesame_face_3', stateInfo: {} }] },
    gStripe: { customerInfo: { subUUID: 'u1' } },
    setSnackbarValue: () => {},
  });
  const image = (name) => [`src/assets/peripheral/${name}`, name];
  const { default: AppCredentials } = loadAssistant('src/components/AppCredentials.js', {
    '@/context/GlobalContextProvider': { GlobalStateContext },
    'react-i18next': { useTranslation: () => translation },
    '@mui/material': {
      Alert: el('div'),
      Box: el('div'),
      Button: el('button'),
      CircularProgress: () => createElement('progress'),
      Dialog: nothing,
      Divider: nothing,
      IconButton: el('button'),
      List: el('ul'),
      ListItem: el('li'),
      ListItemText: ({ primary }) => createElement('span', null, primary),
      Stack: el('div'),
      Typography: el('p'),
    },
    '@mui/icons-material': new Proxy({}, { get: () => nothing }),
    '@/services/appBridge': { notifyNative: () => {} },
    '@/services/credentialSync': { syncCredentials: async () => ({}) },
    '@/components/ActionMenu': { __esModule: true, default: nothing, ActionMenuItem: nothing },
    '@/components/PageHeader': ({ centerTitle }) => createElement('header', null, centerTitle),
    '@/components/Sheet': { NameSheet: nothing, Sheet: nothing, SheetField: nothing, sheetCardSx: {} },
    '@/components/settingsSubPage': {
      useSettingsBack: () => () => {},
      useSettingsSearchParams: () => [new URLSearchParams({ deviceUUID: DEVICE, kind: page.kind })],
    },
    '@/hooks/usePeripheralSettings': () => ({ native: null, request: async () => {}, ready: false, session: 1 }),
    '@/hooks/useBleSnapshot': { useAppOnlyNotice: () => () => {}, useCloudReadable: () => true },
    '@/hooks/useFailureToast': {
      useFailureToast: (error) => (page.failure = error),
      useOperationFailed: () => () => {},
    },
    '@/components/BleStatusBar': nothing,
    '@/components/AppPlusMenu': nothing,
    '@/components/DeviceLinkIcons': nothing,
    '@/components/EditMark': nothing,
    '@/components/SettingsGroup': {
      __esModule: true,
      default: el('section'),
      emptyNoteSx: {},
      groupedRowsSx: { '& .MuiDivider-root': {} },
      scrollPageSx: {},
    },
    '@/components/biz/device/OtpPanel': { __esModule: true, default: nothing, supportsOtp: () => false },
    '@/theme/appHomeStyle': { circleButtonSx: {}, ios: {}, illustrationSx: {} },
    ...Object.fromEntries(
      ['gif_finger.gif', 'face_tips.png', 'facepro_tips.png', 'palm_tips.png', 'palmpro_tips.png', 'nfc_card.png'].map(
        image
      )
    ),
  });
  const show = (kind = page.kind) => {
    page.kind = kind;
    return act(async () => root.render(createElement(AppCredentials)));
  };
  // 雲端的回包：整份清單
  const reply = (read, names, fields) =>
    act(async () =>
      read.cb({
        success: true,
        code: 200,
        data: { items: names.map((name, at) => ({ credentialId: `000${at + 1}`, name, type: 0 })) },
        ...fields,
      })
    );
  const rows = () => [...document.querySelectorAll('li')].map((node) => node.textContent);
  const title = () => document.querySelector('header').textContent;
  const button = (text) => [...document.querySelectorAll('button')].find((node) => node.textContent.includes(text));
  const click = (text) =>
    act(async () => button(text).dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  return { reads, page, show, reply, rows, title, button, click };
}

test('網頁的憑證頁：一筆 getCredentials 讀整份清單；雲端推來新的清單，畫面跟著換，不另外讀', async (t) => {
  const { reads, show, reply, rows, title } = setup(t);
  await show();
  assert.deepEqual(
    reads.map(({ deviceUUID, kind }) => [deviceUUID, kind]),
    [[DEVICE, 'fingerprint']]
  );
  assert.ok(document.querySelector('progress'));
  await reply(reads[0], ['thumb', 'index']);
  assert.deepEqual(rows(), ['thumb', 'index']);
  assert.match(title(), /^2\//);
  assert.equal(document.querySelector('progress'), null);
  // 別處登記了一枚、改了一個名字：雲端把整份新的推過來
  await reply(reads[0], ['thumb', 'renamed', 'ring'], { liveRequest: '{}' });
  assert.deepEqual(rows(), ['thumb', 'renamed', 'ring']);
  assert.match(title(), /^3\//);
  assert.equal(reads.length, 1);
  assert.equal(reads[0].released, 0);
});

test('換了種類：原來那一筆放掉、清單清空，另讀新的那一種；原來那一種晚到的回包不收', async (t) => {
  const { reads, show, reply, rows } = setup(t);
  await show();
  await reply(reads[0], ['thumb']);
  await show('face');
  assert.deepEqual(
    reads.map(({ kind, released }) => [kind, released]),
    [
      ['fingerprint', 1],
      ['face', 0],
    ]
  );
  assert.deepEqual(rows(), []);
  await reply(reads[0], ['thumb', 'late']);
  assert.deepEqual(rows(), []);
  await reply(reads[1], ['me']);
  assert.deepEqual(rows(), ['me']);
});

test('雲端那份讀不到：原因原樣交給失敗提示；按重試再讀一次', async (t) => {
  const { reads, page, show, reply, rows, click } = setup(t);
  await show();
  const denied = { success: false, code: 403, message: 'no permission' };
  await act(async () => reads[0].cb(denied));
  assert.equal(page.failure, denied);
  await click('bizui.common.retry');
  assert.equal(reads.length, 2);
  assert.equal(reads[0].released, 1);
  await reply(reads[1], ['thumb']);
  assert.deepEqual(rows(), ['thumb']);
  assert.equal(page.failure, false);
});
