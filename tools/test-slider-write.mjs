import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createContext, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadAssistant } from './load-assistant.mjs';

async function setup(t) {
  const dom = new JSDOM('<div id="root"></div>');
  globalThis.window = dom.window;
  globalThis.document = window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.getElementById('root'));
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
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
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
    const { customerInfo, page, render, writes, drag } = await setup(t);
    await drag(8);
    await drag(15);
    if (change === '換帳號') customerInfo.subUUID = 'Bob';
    if (change === '換公司') customerInfo.companyID = 'B';
    if (change === '換頁') page.pathname = '/other';
    await render(change === '離頁' ? null : { id: change === '換設備' ? 'D2' : 'D1', online: change !== '斷線' });
    await act(async () => writes[0].resolve());
    assert.equal(writes.length, 1);
  });
}
