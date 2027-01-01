import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createSearchParams } from 'react-router-dom';
import { Box, CircularProgress, IconButton, Typography } from '@mui/material';
import BarChartRoundedIcon from '@mui/icons-material/BarChartRounded';
import FullscreenExitRoundedIcon from '@mui/icons-material/FullscreenExitRounded';
import FullscreenRoundedIcon from '@mui/icons-material/FullscreenRounded';
import { useTranslation } from 'react-i18next';
import L from 'leaflet';
import useWorldMap, { DEVICE_LIMIT, useDeviceOperated, useWorldMapDevices, useWorldMapStats } from '@/api/useWorldMap';
import { FailureRetry, PageLoading } from '@/components/deferredComponent';
import { ViewedDevice } from '@/hooks/useDevice';
import { useFailureToast, useOperationFailed } from '@/hooks/useFailureToast';
import DeviceDetailPanel from '@/components/DeviceDetailPanel';
import DotsLayer from '@/components/DotsLayer';
import MapPage, { MapCard, fitBesideCard, panBesideCard, pulseAt, useMapDetail } from '@/components/MapPage';
import { PcPage } from '@/components/PcGrouped';
import { SesameDeviceCards } from '@/components/personal/SesameDeviceList';
import WorldMapStats from '@/components/WorldMapStats';
import { emptyNoteSx, groupLabelSx } from '@/components/SettingsGroup';
import { PATHS } from '@/routes/manifest';
import { ios } from '@/theme/appHomeStyle';
import WebSocketManager from '@/websocket/WebSocketManager.ts';

// 兩代裝置（SESAME OS1、SESAME OS2 / OS3）的點的顏色（固定色：和原本的 worldmap 同一組）。
const OS1 = { color: '#28aeb1' };
const OS2 = { color: '#cc4a44' };
// 找裝置至少要這麼多個字。
const KEYWORD_MIN_LENGTH = 3;

// 一打開看到的範圍：北海道到沖繩（與那國島到宗谷岬、納沙布岬）。
const OPENING_BOUNDS = [
  [24, 122.9],
  [45.6, 145.9],
];
// 世界左右重複，同一個地點每隔 360 度就有一份：取離這個經度最近的那一份。
const copyNear = ([latitude, longitude], center) => [
  latitude,
  longitude + 360 * Math.round((center - longitude) / 360),
];
// 以日本為中心的世界：美洲在日本右邊，歐洲在左邊，接縫在大西洋（西經 30 度）。
const pointOf = ({ latitude, longitude }) => copyNear([latitude, longitude], 150);

const Dot = ({ color }) => <Box sx={{ flexShrink: 0, width: 10, height: 10, borderRadius: '50%', bgcolor: color }} />;

// 地圖左下角的使用者數，和原本的 worldmap 同一組數字；點得到底下的地圖。
// 右下角是助理按鈕（寬 56）和圖磚出處：右邊留給它們，手機寬度放不下一行就換行。
function Counters({ os1, os2 }) {
  const { t, i18n } = useTranslation();
  const format = (count) => count.toLocaleString(i18n.language);
  const rows = [
    { color: OS1.color, text: t('cs.worldMap.activeUsers', { name: 'SESAMEOS1', value: format(os1) }) },
    { color: OS2.color, text: t('cs.worldMap.activeUsers', { name: 'SESAMEOS2', value: format(os2) }) },
    { color: 'transparent', text: t('cs.worldMap.totalUsers', { value: format(os1 + os2) }) },
  ];
  return (
    <Box
      sx={{
        position: 'absolute',
        left: 12,
        bottom: 12,
        maxWidth: 'calc(100% - 80px)',
        justifyItems: 'start',
        display: 'grid',
        gap: '8px',
        pointerEvents: 'none',
        color: ios.label,
        opacity: 0.85,
        fontSize: 13,
        fontWeight: 500,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {rows.map(({ color, text }) => (
        <Box
          key={text}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            p: '6px 12px',
            borderRadius: '8px',
            bgcolor: ios.card,
          }}
        >
          <Dot color={color} />
          {text}
        </Box>
      ))}
    </Box>
  );
}

function WorldMapContent({ os2, os1, userCounts }) {
  const { t } = useTranslation();
  const map = useRef(null);
  const card = useRef(null);
  const dotsLayer = useRef(null);
  // 卡片現在顯示的查詢：點了一個點（at 是那個點在地圖上的位置、total 是那裡有幾台）或搜尋；null 就是沒有卡片。
  const [selection, setSelection] = useState(null);
  const { devices, truncated, failed, retry } = useWorldMapDevices(selection?.query ?? null);
  // 點裝置卡片：不離開地圖，網址只帶上是哪一台，卡片換成詳情面板（和裝置地圖同一套）。
  // 面板顯示的名稱、型號是卡片查到的這一筆（ViewOnly 交給面板）；客服沒有鑰匙，所以沒有鑰匙等級。
  const { detailUUID, open, close: closeDetail } = useMapDetail();
  const detail = detailUUID && devices?.find((device) => device.deviceUUID.toUpperCase() === detailUUID.toUpperCase());
  // 網址帶著裝置進來時（重新整理、瀏覽器的下一頁），卡片上沒有這一台就查這一台。
  useEffect(() => {
    if (detailUUID && !detail) setSelection({ query: { deviceIDs: [detailUUID] } });
  }, [detailUUID]);
  // 「分析」開著沒有：卡片沒有在顯示裝置時顯示分析（WorldMapStats）。在分析裡點了一個人或一台裝置，卡片換成那些裝置，關掉再回到分析。
  // 分析的數和看的是哪一種記在這裡：卡片換成裝置再換回來，不重問、不跳回第一種。
  const [stats, setStats] = useState(false);
  const statsAnswer = useWorldMapStats(stats);
  const [statsView, setStatsView] = useState('users');
  // 關掉裝置的卡片，詳情面板開著就一起收掉。
  const close = () => {
    closeDetail.current();
    setSelection(null);
  };
  // 搜尋框裡要找裝置的文字。沒有對到裝置（太短不查，或查了一台都沒有）時，MapPage 把它當成地址去查，結果的卡片也由 MapPage 畫。
  const [keyword, setKeyword] = useState('');
  const unmatched = selection
    ? selection.query.keyword === keyword && devices?.length === 0
    : keyword.length > 0 && keyword.length < KEYWORD_MIN_LENGTH;
  // 文件在不在全畫面：地圖的版面跟著它走，按 Esc 離開也一樣。
  const [full, setFull] = useState(false);
  useEffect(() => {
    const onChange = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  useEffect(() => {
    map.current.fitBounds(OPENING_BOUNDS, { animate: false });
  }, []);

  useEffect(() => {
    const view = map.current;
    const dots = new DotsLayer([
      { color: OS1.color, points: os1 },
      { color: OS2.color, points: os2 },
    ]).addTo(view);
    dotsLayer.current = dots;
    // 點到裝置就出現卡片（座標完全相同的每一台），點空白處關閉。
    const select = ({ latlng }) => {
      closeDetail.current();
      const device = dots.nearest(latlng);
      if (!device) return setSelection(null);
      const here = ([latitude, longitude]) => latitude === device[0] && longitude === device[1];
      const ids = [...os2, ...os1].filter(here).map(([, , deviceID]) => deviceID);
      setSelection({
        query: { deviceIDs: ids.slice(0, DEVICE_LIMIT) },
        at: copyNear(device, latlng.lng),
        total: ids.length,
      });
    };
    const hover = ({ latlng }) => {
      view.getContainer().style.cursor = dots.nearest(latlng) ? 'pointer' : '';
    };
    view.on('click', select);
    view.on('mousemove', hover);
    return () => {
      view.off('click', select);
      view.off('mousemove', hover);
      dots.remove();
    };
  }, [os2, os1]);

  // 卡片上的裝置在地圖上的位置：點了一個點就是那個點，搜尋就是找到的每一台。
  const points = useMemo(() => {
    if (!selection) return [];
    if (selection.at) return [selection.at];
    return (devices ?? [])
      .filter(({ latitude, longitude }) => latitude !== undefined && longitude !== undefined)
      .map(pointOf);
  }, [selection, devices]);
  // 這些裝置在地圖上各多一圈；搜尋：地圖移到找到的裝置。
  useEffect(() => {
    if (points.length === 0) return;
    const view = map.current;
    if (!selection.at) {
      if (points.length === 1) view.setView(points[0], 16, { animate: false });
      else fitBesideCard(view, card.current, points, { padding: [28, 28], maxZoom: 16, animate: false });
    }
    const rings = L.layerGroup(
      points.map((at) => L.circleMarker(at, { radius: 10, color: 'white', weight: 2, fill: false, interactive: false }))
    ).addTo(view);
    return () => rings.remove();
  }, [points]);
  // 只有一個位置時把它移到卡片以外的地方；卡片換成詳情面板（或換回來）大小不同，再移一次。
  useEffect(() => {
    if (points.length === 1) panBesideCard(map.current, card.current, points[0]);
  }, [points, Boolean(detail)]);

  const located = useMemo(() => new Map(os2.map((device) => [device[2], device])), [os2]);
  useDeviceOperated(
    useCallback(
      (deviceID) => {
        const device = located.get(deviceID);
        if (device) pulseAt(map.current, copyNear(device, map.current.getCenter().lng), dotsLayer.current.dotSize());
      },
      [located]
    )
  );

  // 搜尋要問後端：停止輸入一會兒才查，至少三個字（和ユーザー検索相同）。
  const search = (next) => {
    closeDetail.current();
    setKeyword(next);
    setSelection(next.length >= KEYWORD_MIN_LENGTH ? { query: { keyword: next } } : null);
  };

  return (
    <MapPage
      mapRef={map}
      dark
      onSearch={search}
      searchDelay={600}
      unmatched={unmatched}
      toPoint={pointOf}
      placeholder={t('cs.worldMap.search')}
      sx={full && fullSx}
    >
      <Counters {...userCounts} />
      <FullscreenButton full={full} />
      <IconButton
        aria-label={t('cs.worldMap.stats.open')}
        aria-pressed={stats}
        onClick={() => setStats(!stats)}
        sx={{ ...mapButtonSx, top: 124, ...(stats && { color: ios.tint }) }}
      >
        <BarChartRoundedIcon />
      </IconButton>
      {stats && !(selection && !unmatched) && (
        <MapCard cardRef={card} onClose={() => setStats(false)}>
          <WorldMapStats
            {...statsAnswer}
            view={statsView}
            onView={setStatsView}
            onPick={(query) => setSelection({ query })}
          />
        </MapCard>
      )}
      {selection && !unmatched && (
        <MapCard
          cardRef={card}
          onClose={close}
          detail={
            detail && (
              <ViewOnly key={detail.deviceUUID} device={detail}>
                <DeviceDetailPanel onBack={() => closeDetail.current()} />
              </ViewOnly>
            )
          }
        >
          {failed ? (
            <FailureRetry error={failed} onRetry={retry} />
          ) : !devices ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
              <CircularProgress size={22} />
            </Box>
          ) : devices.length === 0 ? (
            <Box sx={emptyNoteSx}>{t('cs.userSearch.noResults')}</Box>
          ) : (
            <>
              {/* 和裝置清單、裝置地圖同一張裝置卡片。客服沒有這些裝置的鑰匙：開關只顯示狀態（localOnly）。 */}
              <SesameDeviceCards
                devices={devices}
                localOnly
                callRowClick={({ deviceUUID }) =>
                  open({ pathname: PATHS.worldMap, search: createSearchParams({ deviceUUID }).toString() })
                }
                sx={{ p: 0, '& > :last-child': { mb: 0 } }}
              />
              {(truncated || selection.total > DEVICE_LIMIT) && (
                <Typography sx={{ ...groupLabelSx, pt: '12px' }}>
                  {t('cs.worldMap.firstShown', { count: DEVICE_LIMIT })}
                </Typography>
              )}
            </>
          )}
        </MapCard>
      )}
    </MapPage>
  );
}

// 全畫面時地圖（卡片和人數一起）蓋滿整個視窗：在側欄和助理按鈕上面，失敗提示（z-index 9999）下面。
const fullSx = { position: 'fixed', inset: 0, zIndex: 'modal', height: 'auto', borderRadius: 0 };

// 地圖右上角「＋ / －」下面的按鈕（全畫面、分析）：和「＋ / －」同一個外觀，top 由各個按鈕給。
const mapButtonSx = {
  position: 'absolute',
  right: 10,
  width: 34,
  height: 34,
  p: 0,
  borderRadius: '4px',
  border: '2px solid rgba(0,0,0,0.2)',
  bgcolor: 'common.white',
  color: '#333', // 和 Leaflet 的「＋ / －」同一組固定色
  '&:hover': { bgcolor: '#f4f4f4' },
};

// 全畫面按鈕：在「＋ / －」下面，同一個外觀。進全畫面的是整份文件，失敗提示照樣看得到；再按一次或按 Esc 回來。
function FullscreenButton({ full }) {
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();
  // 瀏覽器拒絕時把原因提示出來。
  const toggle = () =>
    (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch((error) =>
      operationFailed('pages/biz/world-map', error)
    );
  // 瀏覽器不能進全畫面（例如 iPhone）時不顯示。
  if (!document.fullscreenEnabled) return null;
  return (
    <IconButton
      aria-label={t(full ? 'face3.exitFullscreen' : 'face3.fullscreen')}
      onClick={toggle}
      sx={{ ...mapButtonSx, top: 82, display: { xs: 'none', sm: 'inline-flex' } }}
    >
      {full ? <FullscreenExitRoundedIcon /> : <FullscreenRoundedIcon />}
    </IconButton>
  );
}

// 這一頁的詳情面板只能看：面板開著的期間，關於這台裝置的請求只送得出讀取，裝置指令一律不送（WebSocketManager）。
// 先擋好才畫面板。
// 這台裝置不在客服自己的清單上：面板的每個元件用 useDevice 找到的，就是這裡交出去的那一筆
// （getWorldMapDevices 回的，名稱、型號、狀態都在裡面，和裝置清單的一筆同形）。
function ViewOnly({ device, children }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    WebSocketManager.setViewOnlyDevice(device.deviceUUID);
    setOn(true);
    return () => WebSocketManager.setViewOnlyDevice();
  }, [device.deviceUUID]);
  return on && <ViewedDevice.Provider value={device}>{children}</ViewedDevice.Provider>;
}

// 客服的世界地圖：全部 SESAME 裝置的位置，只能看。點到的裝置用裝置地圖的同一張卡片和同一個詳情面板顯示，
// 分頁和請求都和自己的裝置相同（後端讓客服讀沒有鑰匙的裝置）；客服沒有這些裝置的鑰匙，操作和變更送不出去。
export default function WorldMap() {
  const { loaded, failed, retry, ...data } = useWorldMap();
  // 已經有地圖時（每小時重讀）失敗只提示，地圖留著。
  useFailureToast(loaded && failed, 'pages/biz/world-map');
  if (loaded) return <WorldMapContent {...data} />;
  return <PcPage>{failed ? <FailureRetry error={failed} onRetry={retry} /> : <PageLoading />}</PcPage>;
}
