const css = `
        .recharts-surface {
          user-select: none;
          outline: none;
        }
        .recharts-surface g[tabindex] {
          user-select: none;
          outline: none;
        }
        .recharts-cartesian-grid line {
          stroke: var(--ios-separator);
        }
        .recharts-cartesian-axis-tick-value {
          fill: var(--ios-secondaryLabel);
        }
        .recharts-layer.recharts-brush > rect:first-child {
          stroke: none;
          fill: var(--ios-fill);
          rx: 8px;
        }
        .recharts-layer.recharts-brush .recharts-brush-slide {
          fill: #28AEB1;
          fill-opacity: 0.18;
        }
        .recharts-layer.recharts-brush .recharts-brush-traveller rect {
          rx: 4px;
        }
        .recharts-layer.recharts-brush .recharts-brush-traveller {
          stroke-width: 1;
          user-select: none;
          outline: none;
          -webkit-tap-highlight-color: transparent;
        }
        .recharts-layer .recharts-brush-texts text {
          font-size: 10px;
          fill: var(--ios-secondaryLabel);
        }
        .recharts-layer .recharts-brush-texts text:first-child {
          transform: translate(55px, -24px);
        }
        .recharts-layer .recharts-brush-texts text:last-child {
          transform: translate(-55px, -24px);
        }
        .recharts-wrapper {
          user-select: none;
          -webkit-user-select: none;
          -moz-user-select: none;
          -ms-user-select: none;
          -webkit-touch-callout: none;
        }
        `;

// 圖表（recharts）共用的外觀：格線、座標軸文字、下方選範圍的 Brush。電池趨勢圖、履歷頁的每日操作次數圖都放這一個
export default function RechartsStyle() {
  return <style>{css}</style>;
}
