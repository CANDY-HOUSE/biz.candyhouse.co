import { useEffect } from 'react';
import { isAppShell } from '@/services/appBridge';
import { setPageColors, useAppearance } from '@/theme/appearance';

// 元素自己的底色；整個元素淡出到看不見（opacity 0）時，底色也就看不見
const colorOf = (element) => {
  const style = getComputedStyle(element);
  const [r, g, b, alpha = 1] = (style.backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
  return b === undefined ? null : { rgb: [r, g, b], alpha: alpha * style.opacity };
};

const hex = (rgb) => `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

// 高度 y 處畫面上看到的顏色：最上面那一層與頁面同寬、不透明的東西（頁面本身，或蓋在它上面、貼到邊緣的一層，
// 如整頁面板、底部面板），再疊上它上面那些半透明的層（彈窗、選單後面的暗色遮罩）。捲過去的卡片比頁面窄，不算。
// header 為 true 時：先碰到 <header> 就以整條標題列的顏色為準；標題列在內容捲到下面時變成半透明，就改看它後面那一層。
const edgeColorAt = (content, y, header) => {
  const pageWidth = content.getBoundingClientRect().width - 1;
  const veils = [];
  const seenThrough = (rgb) =>
    hex(veils.reduceRight((under, veil) => under.map((v, i) => v + (veil.rgb[i] - v) * veil.alpha), rgb));
  for (const hit of document.elementsFromPoint(window.innerWidth / 2, y)) {
    const bar = header && hit.closest('header');
    const color = (bar || hit.getBoundingClientRect().width >= pageWidth) && colorOf(bar || hit);
    if (color?.alpha === 1) return seenThrough(color.rgb);
    if (color?.alpha && !bar) veils.push(color);
  }
  return seenThrough([255, 255, 255]);
};

const settlingProperties = new Set(['background-color', 'opacity', 'transform']);
const settling = (animation) => settlingProperties.has(animation.transitionProperty);

/** 讓 APP 的狀態列和底部區域，跟著頁面上下邊緣實際顯示的顏色。 */
export default function usePageColors(contentRef, path) {
  const appearance = useAppearance();
  useEffect(() => {
    const content = contentRef.current;
    if (!isAppShell || !content) return undefined;
    // 彈窗和選單開在 APP 自己的節點樹之外，所以監看整份文件
    const root = document.body;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // 只量靜止的畫面：漸變途中（換色、淡入淡出、面板滑入滑出）的顏色既不是前一個畫面的、也不是下一個畫面的；
        // 等 transitionend 再量一次。
        if (root.getAnimations({ subtree: true }).some(settling)) return;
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
