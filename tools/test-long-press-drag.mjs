import assert from 'node:assert/strict';
import test from 'node:test';
import longPressDrag from '../src/utils/longPressDrag.js';

// Node 的 EventTarget 不認 removeEventListener 第三個參數寫成布林值的 capture（瀏覽器認）：這裡補成瀏覽器的行為。
class Target extends EventTarget {
  removeEventListener(type, listener, options) {
    super.removeEventListener(type, listener, typeof options === 'boolean' ? { capture: options } : options);
  }
}

// 每個測試一個新的 window 和 element；計時器是假的，時間由測試推進。
function setup(t, handlers = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.window = new Target();
  const element = new Target();
  const calls = [];
  const teardown = longPressDrag(element, {
    pick: (event) => event.picked,
    lift: (picked, event) => void calls.push(['lift', picked, event]),
    move: (event) => calls.push(['move', event]),
    drop: (event) => calls.push(['drop', event]),
    ...handlers,
  });
  const fire = (target, type, properties) => {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      isPrimary: true,
      button: 0,
      clientX: 0,
      clientY: 0,
      ...properties,
    });
    target.dispatchEvent(event);
    return event;
  };
  return {
    calls,
    teardown,
    names: () => calls.map(([name]) => name),
    press: (properties) => fire(element, 'pointerdown', { picked: 'pin', ...properties }),
    onElement: (type) => fire(element, type),
    onWindow: (type, properties) => fire(window, type, properties),
    wait: (ms) => t.mock.timers.tick(ms),
  };
}

test('按住不到 500 ms 不抬起；滿了才抬起，拿到按下的是什麼和按下的那一刻', (t) => {
  const { calls, press, wait } = setup(t);
  const down = press();
  wait(499);
  assert.deepEqual(calls, []);
  wait(1);
  assert.deepEqual(calls, [['lift', 'pin', down]]);
});

test('抬起、移動、放開：依序 lift、move、drop，drop 拿到放開的那一刻', (t) => {
  const { calls, names, press, onWindow, wait } = setup(t);
  press();
  wait(500);
  const moved = onWindow('pointermove', { clientX: 30 });
  const up = onWindow('pointerup', { clientX: 30 });
  assert.deepEqual(names(), ['lift', 'move', 'drop']);
  assert.equal(calls[1][1], moved);
  assert.equal(calls[2][1], up);
  // 放下後就結束了：之後的移動和放開不再處理。
  onWindow('pointermove');
  onWindow('pointerup');
  assert.equal(calls.length, 3);
});

test('500 ms 內移動超過 5 px 就不算長按；5 px 以內還算', (t) => {
  const { names, press, onWindow, wait } = setup(t);
  press();
  onWindow('pointermove', { clientX: 6 });
  wait(500);
  assert.deepEqual(names(), []);
  press();
  onWindow('pointermove', { clientX: 3, clientY: 4 });
  wait(500);
  assert.deepEqual(names(), ['lift']);
});

test('500 ms 內放開就是點一下：不抬起', (t) => {
  const { names, press, onWindow, wait } = setup(t);
  press();
  onWindow('pointerup');
  wait(500);
  assert.deepEqual(names(), []);
});

test('抬起後被系統打斷（pointercancel）：drop 沒有 event', (t) => {
  const { calls, press, onWindow, wait } = setup(t);
  press();
  wait(500);
  onWindow('pointermove', { clientX: 30 });
  onWindow('pointercancel');
  assert.deepEqual(calls.at(-1), ['drop', undefined]);
});

test('抬起後沒有移動就放開：drop 沒有 event，之後的點擊照常', (t) => {
  const { calls, press, onWindow, wait } = setup(t);
  press();
  wait(500);
  onWindow('pointerup');
  assert.deepEqual(calls.at(-1), ['drop', undefined]);
  let stopped = 0;
  window.dispatchEvent(Object.assign(new Event('click'), { stopPropagation: () => stopped++ }));
  assert.equal(stopped, 0);
});

test('不是主要指標（第二根手指）、不是左鍵、pick 回 undefined：都不管', (t) => {
  const { names, press, onWindow, wait } = setup(t);
  press({ isPrimary: false });
  press({ button: 2 });
  press({ picked: undefined });
  wait(500);
  assert.deepEqual(names(), []);
  // 抬起後第二根手指的移動和放開也不算。
  press();
  wait(500);
  onWindow('pointermove', { isPrimary: false });
  onWindow('pointerup', { isPrimary: false });
  assert.deepEqual(names(), ['lift']);
});

test('抬起來還沒放下就拆掉：只 drop 一次，沒有 event，之後什麼都不再處理', (t) => {
  const { calls, names, teardown, press, onWindow, wait } = setup(t);
  press();
  wait(500);
  teardown();
  assert.deepEqual(names(), ['lift', 'drop']);
  assert.equal(calls[1][1], undefined);
  onWindow('pointermove');
  onWindow('pointerup');
  press();
  wait(500);
  assert.equal(calls.length, 2);
});

test('還沒抬起就拆掉：不抬起也不 drop', (t) => {
  const { names, teardown, press, wait } = setup(t);
  press();
  teardown();
  wait(500);
  assert.deepEqual(names(), []);
});

test('lift 回 false：只是長按，沒有 move 和 drop', (t) => {
  const lifts = [];
  const { names, press, onWindow, wait } = setup(t, { lift: (picked) => lifts.push(picked) && false });
  press();
  wait(500);
  onWindow('pointermove', { clientX: 30 });
  onWindow('pointerup', { clientX: 30 });
  assert.deepEqual(lifts, ['pin']);
  assert.deepEqual(names(), []);
});

test('系統的長按選單和文字選取：只有按著或抬起的期間擋掉', (t) => {
  const { press, onElement, onWindow, wait } = setup(t);
  const prevented = () => ['contextmenu', 'selectstart'].map((type) => onElement(type).defaultPrevented);
  assert.deepEqual(prevented(), [false, false]);
  press({ picked: undefined });
  assert.deepEqual(prevented(), [false, false]);
  press();
  assert.deepEqual(prevented(), [true, true]);
  wait(500);
  assert.deepEqual(prevented(), [true, true]);
  onWindow('pointerup');
  assert.deepEqual(prevented(), [false, false]);
  // 移動太多、不算長按之後也不擋。
  press();
  onWindow('pointermove', { clientX: 6 });
  assert.deepEqual(prevented(), [false, false]);
});

test('手指移動時的捲動：只有抬起的期間擋掉', (t) => {
  const { press, onElement, onWindow, wait } = setup(t);
  const prevented = () => onElement('touchmove').defaultPrevented;
  assert.equal(prevented(), false);
  press();
  assert.equal(prevented(), false);
  wait(500);
  assert.equal(prevented(), true);
  onWindow('pointerup');
  assert.equal(prevented(), false);
});

test('真的拖過，放開後的那一次點擊不算點擊，只吃掉一次', (t) => {
  const { press, onWindow, wait } = setup(t);
  let stopped = 0;
  const click = () => window.dispatchEvent(Object.assign(new Event('click'), { stopPropagation: () => stopped++ }));
  press();
  wait(500);
  onWindow('pointermove', { clientX: 30 });
  onWindow('pointerup', { clientX: 30 });
  click();
  assert.equal(stopped, 1);
  click();
  assert.equal(stopped, 1);
});

test('真的拖過但瀏覽器沒有補點擊：下一次按下去之後的點擊照常', (t) => {
  const { press, onWindow, wait } = setup(t);
  let stopped = 0;
  press();
  wait(500);
  onWindow('pointermove', { clientX: 30 });
  onWindow('pointerup', { clientX: 30 });
  onWindow('pointerdown');
  window.dispatchEvent(Object.assign(new Event('click'), { stopPropagation: () => stopped++ }));
  assert.equal(stopped, 0);
});
