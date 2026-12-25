import { useEffect, useRef } from 'react';
import { Box } from '@mui/material';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { mapTiles } from '@/constants/mapTiles';
import { openLinkInApp } from '@/services/appNavigation';

// 深色地圖：同一套圖磚在瀏覽器裡反相、轉回色相、降低彩度。只套在圖磚那一層，標記、控制項和卡片不變色。
const darkSx = {
  '& .leaflet-tile-pane': { filter: 'invert(1) hue-rotate(180deg) saturate(0.4) brightness(0.9) contrast(0.85)' },
  // 圖磚還沒到的地方和深色圖磚同色（固定色）。
  '& .leaflet-container': { bgcolor: '#1f1f1f' },
};

// 還沒有任何座標時顯示的範圍；主要市場是日本。
const DEFAULT_VIEW = [[36.2, 138.25], 5];

/**
 * 全站唯一的地圖：圖磚、出處標示（連結在 APP 內開啟，瀏覽器開新分頁）、隨容器大小重算、離開時移除。
 * 標記、點擊等由使用它的頁面透過 mapRef 取得 Leaflet 地圖後自行加上；頁面的 effect 執行時地圖已經建立。
 * 圖磚的顏色不跟外觀設定走：深色外觀下，沒有給 dark 的地圖仍是淺色。
 * @param {{ current: L.Map | null }} mapRef 地圖建立後放在這裡，移除後清回 null
 * @param {boolean} [dark] 深色地圖
 * @param {boolean} [zoomControl] 在右上角顯示「＋ / －」（給滑鼠用）；左上角留給頁面浮在地圖上的內容
 * @param {React.ReactNode} [children] 浮在地圖上的控制項
 */
export default function MapView({ mapRef, dark = false, zoomControl = false, sx, children }) {
  const container = useRef();
  useEffect(() => {
    const element = container.current;
    const view = L.map(element, { zoomControl: false, attributionControl: false });
    if (zoomControl) L.control.zoom({ position: 'topright' }).addTo(view);
    L.control.attribution({ prefix: false }).addTo(view);
    L.tileLayer(mapTiles.url, mapTiles).addTo(view);
    view.setView(...DEFAULT_VIEW);
    const observer = new ResizeObserver(() => view.invalidateSize());
    observer.observe(element);
    const openAttribution = (event) => {
      const link = event.target.closest?.('.leaflet-control-attribution a');
      if (!link) return;
      openLinkInApp(event, link.href);
    };
    element.addEventListener('click', openAttribution, true);
    mapRef.current = view;
    return () => {
      observer.disconnect();
      element.removeEventListener('click', openAttribution, true);
      view.remove();
      mapRef.current = null;
    };
  }, [mapRef, zoomControl]);

  return (
    <Box
      sx={{
        position: 'relative',
        // 出處標示不要白底，字往左讓開地圖的圓角。
        '& .leaflet-container .leaflet-control-attribution': { whiteSpace: 'nowrap', background: 'none', pr: 1.75 },
        '& .leaflet-control-attribution a': { display: 'inline' },
        ...(dark && darkSx),
        ...sx,
      }}
    >
      <Box ref={container} sx={{ position: 'absolute', inset: 0, zIndex: 0 }} />
      {children}
    </Box>
  );
}
