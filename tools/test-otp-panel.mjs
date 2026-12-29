import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createContext, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadAssistant } from './load-assistant.mjs';

// 一次性密碼清單（OtpPanel）：一個面板只有一筆常駐讀取。「加載更多」是用更大的 limit 重讀同一份，
// 所以雲端推來的每一個回包都是畫面上的整份清單：下面的舊號碼也會自己換狀態，清單不會縮回第一頁。
const translation = { t: (key) => key };
const el =
  (tag) =>
  ({ children, onClick, disabled, 'aria-label': label }) =>
    createElement(tag, { onClick, disabled, 'aria-label': label }, children);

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
  // reads：畫面發出的每一筆清單讀取 { obj, cb, released }
  const reads = [];
  const gManageAuthData = {
    getOtps: (obj, cb) => {
      const read = { obj, cb, released: 0 };
      reads.push(read);
      return () => read.released++;
    },
    issueOtp: () => assert.fail('清單不是空的，不該自動簽發'),
    renameOtp: () => {},
  };
  const GlobalStateContext = createContext({ gManageAuthData, setSnackbarValue: () => {} });
  const { default: OtpPanel } = loadAssistant('src/components/biz/device/OtpPanel.js', {
    '@/context/GlobalContextProvider': { GlobalStateContext },
    'react-i18next': { useTranslation: () => translation },
    '@mui/material': {
      Box: el('div'),
      ButtonBase: el('button'),
      IconButton: el('button'),
      Typography: el('p'),
      CircularProgress: () => null,
      Collapse: ({ in: open, children }) => (open ? children : null),
    },
    '@/theme/appHomeStyle': { hairline: '', ios: {} },
    '@/components/SettingsGroup': el('section'),
    '@/components/DisclosureChevron': () => null,
    '@/components/EditableText': ({ initialValue }) => initialValue,
    '@/components/LineIcon': () => null,
    '@/services/operationFailure': {
      failureMessage: () => '',
      failureReason: () => '',
      notifyOperationFailure: () => {},
      withFailureReason: (text) => text,
    },
    '@/services/peripheralSettings': { peripheralCapabilities: () => [] },
  });
  const show = (deviceUUID) => act(async () => root.render(createElement(OtpPanel, { deviceUUID })));
  const button = (text) => [...document.querySelectorAll('button')].find((node) => node.textContent.includes(text));
  const click = (text) =>
    act(async () => button(text).dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  // 雲端的回包：編號 from 往下 n 筆；used 裡的編號是已使用
  const reply = (read, from, n, { more = true, used = [], push = false } = {}) =>
    act(async () =>
      read.cb({
        code: 200,
        ...(push && { liveRequest: '{}' }),
        data: {
          items: Array.from({ length: n }, (_, i) => from - i).map((count) => ({
            count,
            passcode: String(count).padStart(12, '0'),
            label: '',
            status: used.includes(count) ? 'used' : 'unused',
          })),
          lastKey: more ? from - n + 1 : null,
        },
      })
    );
  const statuses = () => [...document.querySelectorAll('p')].filter((node) => node.textContent === 'otp.status.used');
  const codes = () =>
    [...document.querySelectorAll('p')].filter((node) => /^\d{4}-\d{4}-\d{4}$/.test(node.textContent));
  return { reads, show, button, click, reply, statuses, codes };
}

test('加載更多：用更大的 limit 重讀同一份常駐讀取，不帶 lastKey，原來那一筆放掉', async (t) => {
  const { reads, show, button, click, reply, codes } = setup(t);
  await show('D1');
  assert.deepEqual(
    reads.map(({ obj }) => obj),
    [{ deviceUUID: 'D1', limit: 50 }]
  );
  await reply(reads[0], 300, 50);
  await click('otp.past');
  assert.equal(codes().length, 50);
  await click('otp.loadMore');
  assert.deepEqual(
    reads.map(({ obj }) => obj),
    [
      { deviceUUID: 'D1', limit: 50 },
      { deviceUUID: 'D1', limit: 100 },
    ]
  );
  assert.deepEqual(
    reads.map(({ released }) => released),
    [1, 0]
  );
  // 新的還沒回來：原來的清單留在畫面上
  assert.equal(codes().length, 50);
  await reply(reads[1], 300, 100);
  assert.equal(codes().length, 100);
  assert.ok(button('otp.loadMore'));
});

test('雲端推送：整份清單換上，下面的舊號碼也換成已使用，清單不縮回第一頁', async (t) => {
  const { reads, show, click, reply, statuses, codes } = setup(t);
  await show('D1');
  await reply(reads[0], 300, 50);
  await click('otp.past');
  await click('otp.loadMore');
  await reply(reads[1], 300, 100);
  assert.equal(statuses().length, 0);
  // 第 205 號（第一頁之後的）被用掉
  await reply(reads[1], 300, 100, { used: [205], push: true });
  assert.equal(codes().length, 100);
  assert.equal(statuses().length, 1);
  assert.equal(reads.length, 2);
});

test('到頂：沒有更早的（lastKey 為 null），或雲端給的比要的少，就沒有「加載更多」', async (t) => {
  const { reads, show, button, click, reply } = setup(t);
  await show('D1');
  await reply(reads[0], 30, 30, { more: false });
  await click('otp.past');
  assert.equal(button('otp.loadMore'), undefined);
  await reply(reads[0], 300, 40, { push: true });
  assert.equal(button('otp.loadMore'), undefined);
});

test('換了裝置：放掉上一台的讀取，回到一頁的筆數；卸載時放掉', async (t) => {
  const { reads, show, click, reply } = setup(t);
  await show('D1');
  await reply(reads[0], 300, 50);
  await click('otp.past');
  await click('otp.loadMore');
  await show('D2');
  assert.deepEqual(reads.at(-1).obj, { deviceUUID: 'D2', limit: 50 });
  assert.deepEqual(
    reads.map(({ released }) => released),
    [1, 1, 0]
  );
  await show(null);
  assert.equal(reads.at(-1).released, 1);
});
