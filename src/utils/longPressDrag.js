// 按住不動這麼久算長按；在這之前手指（滑鼠）移動超過這麼多就不算（那是點一下、捲動或移動地圖）。
const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP = 5;
const swallow = (event) => event.stopPropagation();
const stopSwallowing = () => window.removeEventListener('click', swallow, true);

/**
 * 長按後拖曳（手指和滑鼠同一套）：在 element 裡按住不動就抬起，之後跟著移動，放開就放下。
 * 不用 Leaflet 的標記拖曳：它只能從按下的那一刻開始，接不了已經按住的手指；從卡片拖到地圖上也不是標記。
 * pick(event)：按下去的是什麼；回 undefined 就不管這一次。
 * lift(picked, event)：長按成立，event 是按下的那一刻；回 false 就不抬起（只是長按）。
 * move(event)：抬起後的每一次移動。
 * drop(event)：放開。抬起後沒有移動過、或被系統打斷時沒有 event（等於沒拖）；真的拖過，放開後的那一次點擊不算點擊。
 * @returns {() => void} 拆掉監聽
 */
export default function longPressDrag(element, { pick, lift, move, drop }) {
  let from;
  let timer;
  let lifted = false;
  let moved = false;
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
    lifted = false;
    window.removeEventListener('pointermove', track);
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', release);
  };
  const track = (event) => {
    if (!event.isPrimary) return;
    if (lifted) {
      moved = true;
      move(event);
    } else if (Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) > LONG_PRESS_SLOP) stop();
  };
  const release = (event) => {
    if (!event.isPrimary) return;
    const wasLifted = lifted;
    stop();
    if (!wasLifted) return;
    const dragged = moved && event.type === 'pointerup';
    if (dragged) {
      // 瀏覽器在放開後補的那一次點擊；沒有補的話，下一次按下去之前拿掉。
      window.addEventListener('click', swallow, { capture: true, once: true });
      window.addEventListener('pointerdown', stopSwallowing, { capture: true, once: true });
    }
    drop(dragged ? event : undefined);
  };
  const press = (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    const picked = pick(event);
    if (picked === undefined) return;
    // 抬起來的還沒放下又按了一次：當成被打斷，放回去。
    if (lifted) drop();
    stop();
    from = event;
    moved = false;
    timer = setTimeout(() => {
      if (lift(picked, event) === false) stop();
      else lifted = true;
    }, LONG_PRESS_MS);
    window.addEventListener('pointermove', track);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
  };
  // 抬起後手指的移動不捲動畫面；按著的期間不跳出系統的長按選單，也不選取文字。
  const keepTouch = (event) => {
    if (lifted) event.preventDefault();
  };
  const keepPress = (event) => {
    if (timer) event.preventDefault();
  };
  element.addEventListener('pointerdown', press);
  element.addEventListener('touchmove', keepTouch, { passive: false });
  element.addEventListener('contextmenu', keepPress);
  element.addEventListener('selectstart', keepPress);
  return () => {
    // 抬起來的還沒放下就拆掉：當成被打斷，放回去。
    if (lifted) drop();
    stop();
    element.removeEventListener('pointerdown', press);
    element.removeEventListener('touchmove', keepTouch);
    element.removeEventListener('contextmenu', keepPress);
    element.removeEventListener('selectstart', keepPress);
  };
}
