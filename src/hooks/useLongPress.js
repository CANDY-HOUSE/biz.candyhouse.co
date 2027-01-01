import { useRef } from 'react';

/** Long press: a move or early release cancels it. Spread the result on the element. */
export function useLongPress(action, delay = 500) {
  const timer = useRef(null);
  const start = useRef(null);
  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    onPointerDown: (event) => {
      start.current = { x: event.clientX, y: event.clientY };
      cancel();
      timer.current = setTimeout(() => {
        timer.current = null;
        action();
      }, delay);
    },
    onPointerMove: (event) => {
      if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 10) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu: (event) => event.preventDefault(),
  };
}
