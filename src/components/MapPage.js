import { Box, IconButton } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { keyframes } from '@mui/system';
import { useTranslation } from 'react-i18next';
import L from 'leaflet';
import MapView from '@/components/MapView';
import { DataSearch } from '@/components/biz/device/DataSearch';
import { listSearchSx } from '@/services/appNavigation';
import { ios } from '@/theme/appHomeStyle';

// 裝置動了（開鎖、上鎖）時擴散的一圈綠光：直徑和播放一次的時間。
const PULSE = 80;
const PULSE_MS = 2000;
const pulsate = keyframes({
  '0%': { transform: 'scale(0.1)', opacity: 0 },
  '50%': { opacity: 1 },
  '100%': { transform: 'scale(1.2)', opacity: 0 },
});
const pulseSx = {
  // 動畫在內層：外層的 transform 是 Leaflet 用來定位的。
  '& .map-pulse::after': {
    content: '""',
    position: 'absolute',
    inset: 0,
    boxSizing: 'border-box',
    borderRadius: '50%',
    // 固定色。
    border: '3px solid LawnGreen',
    boxShadow: '0 0 8px 2px LawnGreen',
    opacity: 0,
    animation: `${pulsate} ${PULSE_MS}ms ease-out`,
  },
  // 綠光播放時，那個點本身也是綠的（大小由 pulseAt 給）。
  '& .map-pulse::before': {
    content: '""',
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: 'var(--dot, 0)',
    height: 'var(--dot, 0)',
    transform: 'translate(-50%, -50%)',
    borderRadius: '50%',
    bgcolor: 'LawnGreen',
  },
};

/** 在座標上播一次綠光，播完自己移除。dot：那個點的直徑（px），有給就把點蓋成綠色。 */
export function pulseAt(view, at, dot) {
  const ring = L.marker(at, {
    icon: L.divIcon({ className: 'map-pulse', iconSize: [PULSE, PULSE] }),
    interactive: false,
    keyboard: false,
    zIndexOffset: 2000,
  }).addTo(view);
  if (dot) ring.getElement().style.setProperty('--dot', `${dot}px`);
  setTimeout(() => ring.remove(), PULSE_MS);
}

// 卡片以外最大的那一塊（地圖容器裡的範圍）：卡片右邊還有地方就是右邊，沒有（手機寬度）就是卡片下方。
function areaBesideCard(view, card) {
  const size = view.getSize();
  const right = card.offsetLeft + card.offsetWidth;
  const bottom = card.offsetTop + card.offsetHeight;
  return L.bounds(size.x - right > size.y - bottom ? [right, 0] : [0, bottom], size);
}

/** 把座標移到卡片以外最大那一塊的正中間（和 Apple Maps 點地點一樣），不改縮放。 */
export function panBesideCard(view, card, at) {
  view.panBy(view.latLngToContainerPoint(at).subtract(areaBesideCard(view, card).getCenter()));
}

/** 把這些座標全部放進卡片以外最大那一塊；options 是 fitBounds 的選項，padding 是那一塊四邊的留白。 */
export function fitBesideCard(view, card, points, options) {
  const { min } = areaBesideCard(view, card);
  view.fitBounds(points, { ...options, paddingTopLeft: min.add(options.padding) });
}

// 卡片和地圖邊緣的距離。
const CARD_GAP = 12;
// 詳情面板的寬度：和裝置清單那一欄（MasterDetail 的 listWidth）同寬，右邊留給地圖。
const DETAIL_WIDTH = 440;
const fadeIn = keyframes`from { opacity: 0; transform: translateY(-8px); }`;

/**
 * 浮在地圖左上角的卡片，任何寬度都是同一個排法，地圖比卡片窄時卡片跟著縮；內容太長在卡片內捲動。
 * 給了 detail，卡片就長到和地圖同高，內容換成 detail。
 */
export function MapCard({ cardRef, onClose, detail, children }) {
  const { t } = useTranslation();
  return (
    <Box
      ref={cardRef}
      sx={{
        position: 'absolute',
        zIndex: 1,
        top: CARD_GAP,
        left: CARD_GAP,
        width: 360,
        maxWidth: `calc(100% - ${2 * CARD_GAP}px)`,
        // 短卡片最多佔地圖六成高，留下看得到、點得到的地圖（點空白處才關得掉）。
        maxHeight: '60%',
        // 詳情面板和地圖同高；手機寬度時蓋滿整張地圖，不留邊，面板裡的內容才放得下。
        ...(detail && {
          inset: { xs: 0, sm: `${CARD_GAP}px auto ${CARD_GAP}px ${CARD_GAP}px` },
          width: { xs: 'auto', sm: DETAIL_WIDTH },
          maxWidth: { xs: 'none', sm: `calc(100% - ${2 * CARD_GAP}px)` },
          maxHeight: 'none',
        }),
        display: 'flex',
        flexDirection: 'column',
        bgcolor: ios.background,
        borderRadius: ios.cardRadius,
        boxShadow: 8,
        overflow: 'hidden',
        animation: `${fadeIn} 0.25s ease`,
      }}
    >
      {detail || (
        <>
          {/* 和 Apple Maps 的地點卡片一樣，右上角有關閉鈕。 */}
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', flexShrink: 0, p: '10px 10px 0' }}>
            <IconButton
              aria-label={t('bizui.common.close')}
              onClick={onClose}
              sx={{ width: 30, height: 30, p: 0, bgcolor: ios.fill, color: ios.secondaryLabel }}
            >
              <CloseRoundedIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </Box>
          <Box sx={{ minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', p: '8px 10px 10px' }}>
            {children}
          </Box>
        </>
      )}
    </Box>
  );
}

/**
 * 整頁都是地圖的頁面共用的版面：第一行是搜尋框，沒有標題（和ビジョン頁同一個排法），下面是地圖。
 * searchDelay：搜尋要問後端時，停止輸入這麼多毫秒才呼叫 onSearch。
 * 其餘屬性交給 MapView。
 */
export default function MapPage({ onSearch, searchDelay, placeholder, sx, ...view }) {
  return (
    <>
      <Box sx={listSearchSx}>
        <DataSearch callSearch={onSearch} delay={searchDelay} placeholder={placeholder} />
      </Box>
      <Box sx={{ p: '0 16px 16px' }}>
        <MapView
          zoomControl
          sx={{
            height: 'calc(var(--page-viewport-height) - 66px)',
            borderRadius: ios.cardRadius,
            overflow: 'hidden',
            // 手機寬度用手指縮放；「＋ / －」會和卡片疊在一起，不顯示。
            '& .leaflet-control-zoom': { display: { xs: 'none', sm: 'block' } },
            ...pulseSx,
            ...sx,
          }}
          {...view}
        />
      </Box>
    </>
  );
}
