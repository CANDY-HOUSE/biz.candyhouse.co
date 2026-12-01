import { useEffect } from 'react';
import { isAppShell } from '@/services/appBridge';
import { setPageColors, useAppearance } from '@/theme/appearance';

const opaqueHex = (color) => {
  const [r, g, b, alpha = 1] = color.match(/[\d.]+/g)?.map(Number) ?? [];
  if (b === undefined || alpha < 1) return null;
  return `#${[r, g, b].map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};

const backgroundOf = (element) => opaqueHex(getComputedStyle(element).backgroundColor);

// The page's own background at height y: the topmost opaque layer as wide as the page. Cards that scroll past are
// narrower, and outer layers covered by a full-size inner page are never seen.
const pageBackgroundAt = (content, y) => {
  const pageWidth = content.getBoundingClientRect().width - 1;
  const layer = document
    .elementsFromPoint(window.innerWidth / 2, y)
    .find((hit) => content.contains(hit) && hit.getBoundingClientRect().width >= pageWidth && backgroundOf(hit));
  return (layer && backgroundOf(layer)) ?? backgroundOf(document.body) ?? '#FFFFFF';
};

const topColor = (content) => {
  const header = document
    .elementsFromPoint(window.innerWidth / 2, 1)
    .map((hit) => hit.closest('header'))
    .find(Boolean);
  // A header turned translucent over scrolled content stands for the page behind it.
  return (header && backgroundOf(header)) ?? pageBackgroundAt(content, 1);
};

/** Keeps the APP's status bar and bottom area in the colors the page shows at its edges. */
export default function usePageColors(contentRef, path) {
  const appearance = useAppearance();
  useEffect(() => {
    const content = contentRef.current;
    if (!isAppShell || !content) return undefined;
    const app = content.parentElement;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Mid-fade colors are neither the old nor the new page color; transitionend measures again.
        if (
          app.getAnimations({ subtree: true }).some((animation) => animation.transitionProperty === 'background-color')
        ) {
          return;
        }
        setPageColors({ background: topColor(content), bottom: pageBackgroundAt(content, window.innerHeight - 1) });
      });
    };
    measure();
    app.addEventListener('transitionend', measure);
    app.addEventListener('transitioncancel', measure);
    const observer = new MutationObserver(measure);
    observer.observe(app, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => {
      cancelAnimationFrame(frame);
      app.removeEventListener('transitionend', measure);
      app.removeEventListener('transitioncancel', measure);
      observer.disconnect();
    };
  }, [contentRef, path, appearance]);
}
