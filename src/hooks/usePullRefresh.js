import { useEffect, useRef, useState } from 'react';

export const pullRefreshThreshold = 70;

/** Pull down at the top of `root` to refresh. Returns the distance for AppRefreshIndicator. */
export function usePullRefresh(enabled, onRefresh, root = document) {
  const [distance, setDistance] = useState(0);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;
  useEffect(() => {
    if (!enabled || !root) return;
    let start = null;
    let pull = 0;
    let frame = null;
    const showDistance = (value) => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        setDistance(value);
      });
    };
    const reset = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      start = null;
      pull = 0;
      setDistance(0);
    };
    const begin = (event) => {
      reset();
      if (event.touches.length !== 1) return;
      const blocked = event.target.closest(
        'input, textarea, .MuiModal-root, [role="dialog"], [role="slider"], [data-refresh-disabled="true"]'
      );
      if (blocked && root.contains(blocked)) return;
      for (let node = event.target; node instanceof Element && root.contains(node); node = node.parentElement) {
        if (node.scrollTop > 0) return;
      }
      start = { x: event.touches[0].clientX, y: event.touches[0].clientY };
    };
    const move = (event) => {
      if (event.touches.length !== 1 || event.defaultPrevented) {
        reset();
        return;
      }
      if (!start) return;
      const dy = event.touches[0].clientY - start.y;
      const dx = Math.abs(event.touches[0].clientX - start.x);
      if (dy < 0 || dx > Math.max(12, dy)) {
        reset();
        return;
      }
      pull = Math.min(dy, pullRefreshThreshold + 30);
      if (pull > 12) {
        if (event.cancelable) event.preventDefault();
        showDistance(pull);
      } else {
        showDistance(0);
      }
    };
    const end = () => {
      const pulled = pull >= pullRefreshThreshold;
      reset();
      if (pulled) refresh.current();
    };
    root.addEventListener('touchstart', begin, { passive: true });
    root.addEventListener('touchmove', move, { passive: false });
    root.addEventListener('touchend', end);
    root.addEventListener('touchcancel', reset);
    return () => {
      reset();
      root.removeEventListener('touchstart', begin);
      root.removeEventListener('touchmove', move);
      root.removeEventListener('touchend', end);
      root.removeEventListener('touchcancel', reset);
    };
  }, [enabled, root]);
  return distance;
}
