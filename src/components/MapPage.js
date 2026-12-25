import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Box, CircularProgress, IconButton, Typography } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { keyframes } from '@mui/system';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import L from 'leaflet';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import usePlaceSearch from '@/api/usePlaceSearch';
import MapView from '@/components/MapView';
import { FailureRetry } from '@/components/deferredComponent';
import { emptyNoteSx } from '@/components/SettingsGroup';
import { DataSearch } from '@/components/biz/device/DataSearch';
import { usePageBack } from '@/hooks/usePageBack';
import { listSearchSx, openLinkInApp } from '@/services/appNavigation';
import { parseCoordinates } from '@/services/mapSearch';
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
export function longPressDrag(element, { pick, lift, move, drop }) {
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
  // 抬起後手指的移動不捲動畫面；按著的期間不跳出系統的長按選單。
  const keepTouch = (event) => {
    if (lifted) event.preventDefault();
  };
  const keepPress = (event) => {
    if (timer) event.preventDefault();
  };
  element.addEventListener('pointerdown', press);
  element.addEventListener('touchmove', keepTouch, { passive: false });
  element.addEventListener('contextmenu', keepPress);
  return () => {
    // 抬起來的還沒放下就拆掉：當成被打斷，放回去。
    if (lifted) drop();
    stop();
    element.removeEventListener('pointerdown', press);
    element.removeEventListener('touchmove', keepTouch);
    element.removeEventListener('contextmenu', keepPress);
  };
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
 * 地圖上開著哪一台的詳情面板：寫在網址上（deviceUUID，和裝置清單選中一台同一個參數，詳情面板從網址讀裝置）。
 * open(to)：不離開地圖，網址換成帶著這一台的 to，多一筆瀏覽紀錄，所以返回（面板的返回鍵、瀏覽器或系統的返回）是收回短卡片；
 *   從獨立路由的子頁返回，這一台仍然開著。
 * close.current()：收起面板。這一筆紀錄是在地圖上點卡片推進來的就退掉它；不是（貼上網址、書籤）就原地拿掉網址上的裝置，
 *   不會退到地圖以外的頁面。同一筆只收一次。
 */
export function useMapDetail() {
  const navigate = useNavigate();
  const back = usePageBack();
  const { key, state, pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const detailUUID = searchParams.get('deviceUUID');
  const closing = useRef(false);
  useEffect(() => {
    closing.current = false;
  }, [key]);
  const close = useRef();
  close.current = () => {
    if (!detailUUID || closing.current) return;
    closing.current = true;
    if (state?.openedOnMap) back();
    else navigate(pathname, { replace: true });
  };
  const open = (to) => navigate(to, { state: { openedOnMap: true } });
  return { detailUUID, open, close };
}

// 搜尋到的地點（座標或地址）的標記：紅點，和裝置的標記分得開。
const PLACE_PIN = 16;
const placeSx = {
  '& .map-place': {
    boxSizing: 'border-box',
    borderRadius: '50%',
    border: '2px solid',
    borderColor: 'common.white',
    boxShadow: 2,
    bgcolor: 'error.main',
  },
};
// 地址要問後端（Amazon Location Service，按次計費）：停止輸入這麼久才查，至少這麼多個字。
const ADDRESS_IDLE_MS = 600;
const ADDRESS_MIN_LENGTH = 2;
// Amazon Location Service 要求標示資料出處。
const ATTRIBUTION_URL = 'https://docs.aws.amazon.com/location/latest/developerguide/data-attribution.html';
const rawPoint = ({ latitude, longitude }) => [latitude, longitude];

/**
 * 整頁都是地圖的頁面共用的版面：第一行是搜尋框，沒有標題（和ビジョン頁同一個排法），下面是地圖。
 * 搜尋框打的是什麼由這裡決定：座標（緯度, 經度）就把地圖移過去；其餘交給頁面找裝置（onSearch）；
 * 頁面說沒有對到裝置（unmatched）就當成地址去查，地圖移到查到的地點，卡片寫出查到的是哪裡。
 * onSearch(text, toCoordinates)：頁面照這段文字找裝置。打的是座標時 text 是空字串（不篩選）、toCoordinates 是 true：
 *   地圖由這裡移到座標，頁面不要自己移動地圖。
 * searchDelay：找裝置要問後端時，停止輸入這麼多毫秒才呼叫 onSearch。
 * unmatched：這段文字沒有對到任何裝置。
 * toPoint({ latitude, longitude })：這個地點在這張地圖上的位置，預設就是原來的經緯度。
 * 其餘屬性交給 MapView。
 */
export default function MapPage({
  mapRef,
  onSearch,
  searchDelay = 0,
  placeholder,
  unmatched = false,
  toPoint = rawPoint,
  sx,
  children,
  ...view
}) {
  const { t } = useTranslation();
  // 地址只替登入的使用者查（後端按使用者限制次數，訪客一律拒絕）。
  const signedIn = !useContext(GlobalStateContext).gStripe.customerInfo.isAnonymous;
  const card = useRef(null);
  // 搜尋框裡的文字（去掉頭尾空白）、已經停止輸入夠久的文字、使用者關掉結果的那段文字。
  const [text, setText] = useState('');
  const [settled, setSettled] = useState('');
  const [dismissed, setDismissed] = useState(null);
  const coordinates = useMemo(() => parseCoordinates(text), [text]);

  const search = (value) => {
    const next = value.trim();
    const toCoordinates = Boolean(parseCoordinates(next));
    onSearch(toCoordinates ? '' : value, toCoordinates);
    setText(next);
    setDismissed(null);
  };
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), Math.max(0, ADDRESS_IDLE_MS - searchDelay));
    return () => clearTimeout(timer);
  }, [text, searchDelay]);

  const asked =
    signedIn && unmatched && !coordinates && settled === text && text.length >= ADDRESS_MIN_LENGTH && dismissed !== text
      ? text
      : null;
  const { place, failed, retry } = usePlaceSearch(asked);

  // 地圖移到座標或查到的地點，放一個標記；文字換了或結果關掉就拿掉。
  const target = coordinates ?? place;
  useEffect(() => {
    if (!target) return;
    const map = mapRef.current;
    const at = toPoint(target);
    if (target.bounds) {
      // 這張地圖把地點放在哪一份世界，範圍就跟著移到那一份。
      const shift = at[1] - target.longitude;
      const corners = target.bounds.map(([latitude, longitude]) => [latitude, longitude + shift]);
      fitBesideCard(map, card.current, corners, { padding: [28, 28], maxZoom: 16, animate: false });
    } else {
      map.setView(at, 16, { animate: false });
      if (card.current) panBesideCard(map, card.current, at);
    }
    const marker = L.marker(at, {
      icon: L.divIcon({ className: 'map-place', iconSize: [PLACE_PIN, PLACE_PIN] }),
      interactive: false,
      keyboard: false,
      zIndexOffset: 1000,
    }).addTo(map);
    return () => marker.remove();
  }, [target]);

  // 和其他卡片一樣，點地圖就關掉。
  useEffect(() => {
    if (!asked) return;
    const map = mapRef.current;
    const close = () => setDismissed(asked);
    map.on('click', close);
    return () => map.off('click', close);
  }, [asked]);

  return (
    <>
      <Box sx={listSearchSx}>
        <DataSearch callSearch={search} delay={searchDelay} placeholder={placeholder} />
      </Box>
      <Box sx={{ p: '0 16px 16px' }}>
        <MapView
          mapRef={mapRef}
          zoomControl
          sx={{
            height: 'calc(var(--page-viewport-height) - 66px)',
            borderRadius: ios.cardRadius,
            overflow: 'hidden',
            // 手機寬度用手指縮放；「＋ / －」會和卡片疊在一起，不顯示。
            '& .leaflet-control-zoom': { display: { xs: 'none', sm: 'block' } },
            ...pulseSx,
            ...placeSx,
            ...sx,
          }}
          {...view}
        >
          {children}
          {asked && (
            <MapCard cardRef={card} onClose={() => setDismissed(asked)}>
              {failed ? (
                <FailureRetry error={failed} onRetry={retry} />
              ) : place === undefined ? (
                <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
                  <CircularProgress size={22} />
                </Box>
              ) : place === null ? (
                <Box sx={emptyNoteSx}>{t('bizui.map.notFound')}</Box>
              ) : (
                <Box sx={{ p: '0 6px 4px', userSelect: 'text' }}>
                  <Typography sx={{ fontSize: 17, fontWeight: 600, color: ios.label, overflowWrap: 'anywhere' }}>
                    {place.label}
                  </Typography>
                  <Box
                    component="a"
                    href={ATTRIBUTION_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(event) => openLinkInApp(event, ATTRIBUTION_URL)}
                    sx={{ display: 'inline-block', mt: '4px', fontSize: 13, color: ios.secondaryLabel }}
                  >
                    Amazon Location Service
                  </Box>
                </Box>
              )}
            </MapCard>
          )}
        </MapView>
      </Box>
    </>
  );
}
