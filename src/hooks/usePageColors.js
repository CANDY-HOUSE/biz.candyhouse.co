import { useEffect } from 'react';
import { isAppShell } from '@/services/appBridge';
import { setPageColors, useAppearance } from '@/theme/appearance';

const opaqueHex = (color) => {
  const [r, g, b, alpha = 1] = color.match(/[\d.]+/g)?.map(Number) ?? [];
  if (b === undefined || alpha < 1) return null;
  return `#${[r, g, b].map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};

const backgroundOf = (element) => opaqueHex(getComputedStyle(element).backgroundColor);

// The color shown at height y: the topmost opaque layer as wide as the page — the page itself, or a layer opened over
// it that reaches the edge (a full-page sheet, a bottom menu). Cards that scroll past are narrower, and a dimming
// backdrop is not opaque. With header: a <header> met first stands for its whole bar, unless it has turned
// translucent over scrolled content — then the layer behind it counts.
const edgeColorAt = (content, y, header) => {
  const pageWidth = content.getBoundingClientRect().width - 1;
  for (const hit of document.elementsFromPoint(window.innerWidth / 2, y)) {
    const bar = header && hit.closest('header');
    const color = bar ? backgroundOf(bar) : hit.getBoundingClientRect().width >= pageWidth && backgroundOf(hit);
    if (color) return color;
  }
  return '#FFFFFF';
};

/** Keeps the APP's status bar and bottom area in the colors the page shows at its edges. */
export default function usePageColors(contentRef, path) {
  const appearance = useAppearance();
  useEffect(() => {
    const content = contentRef.current;
    if (!isAppShell || !content) return undefined;
    // sheets and menus open outside the app's own tree, so the whole document is watched
    const root = document.body;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Mid-fade colors are neither the old nor the new page color; transitionend measures again.
        if (
          root.getAnimations({ subtree: true }).some((animation) => animation.transitionProperty === 'background-color')
        ) {
          return;
        }
        setPageColors({
          background: edgeColorAt(content, 1, true),
          bottom: edgeColorAt(content, window.innerHeight - 1),
        });
      });
    };
    measure();
    root.addEventListener('transitionend', measure);
    root.addEventListener('transitioncancel', measure);
    const observer = new MutationObserver(measure);
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener('transitionend', measure);
      root.removeEventListener('transitioncancel', measure);
      observer.disconnect();
    };
  }, [contentRef, path, appearance]);
}
