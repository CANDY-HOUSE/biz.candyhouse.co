import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, CircularProgress, IconButton, List, Typography } from '@mui/material';
import FullscreenExitRoundedIcon from '@mui/icons-material/FullscreenExitRounded';
import FullscreenRoundedIcon from '@mui/icons-material/FullscreenRounded';
import { useTranslation } from 'react-i18next';
import L from 'leaflet';
import useWorldMap, { DEVICE_LIMIT, useDeviceOperated, useWorldMapDevices } from '@/api/useWorldMap';
import { FailureRetry, PageLoading } from '@/components/deferredComponent';
import { useFailureToast, useOperationFailed } from '@/hooks/useFailureToast';
import { BatteryBadge } from '@/components/biz/device/BatteryLevel';
import VIotSwitch from '@/components/biz/device/VIotSwitch';
import DeviceLinkIcons from '@/components/DeviceLinkIcons';
import DotsLayer from '@/components/DotsLayer';
import MapPage, { MapCard, fitBesideCard, panBesideCard, pulseAt } from '@/components/MapPage';
import { ContactRow } from '@/components/MobileContactList';
import { PcPage } from '@/components/PcGrouped';
import { DeviceCardNote, DeviceCardRow, DeviceCardSwitch, deviceCardSx } from '@/components/personal/DeviceCard';
import { cardSwitchRow } from '@/components/personal/deviceCardLayout';
import { getDeviceLockState } from '@/components/personal/SesameDeviceList';
import { emptyNoteSx, groupLabelSx } from '@/components/SettingsGroup';
import { deviceModelDisplayName, modelNameByProductType } from '@/constants/sesameDeviceModel';
import { ios } from '@/theme/appHomeStyle';
import { gUtils } from '@/utils/gUtils';

// 兩代裝置的名稱和點的顏色（固定色：和原本的 worldmap 同一組）。
const OS1 = { name: 'SESAME OS1', color: '#28aeb1' };
const OS2 = { name: 'SESAME OS2 / OS3', color: '#cc4a44' };
// 鑰匙等級的名稱（i18n deviceMember.role.*）；其餘的等級照原樣顯示數字。
const ROLES = ['owner', 'manager', 'guest'];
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

// 和裝置清單同一張卡片（DeviceCardRow）：狀態列是連線、電量（和裝置清單同一組圖示）和機型，右欄是鎖的狀態。
// 客服沒有這些裝置的鑰匙，所以右欄的圓鈕只顯示狀態、不能操作，狀態和電量由後端讀（stateInfo）；
// SESAME OS1 和沒有人持有的裝置讀不到，就不顯示。名稱下面是使用者：和連絡先同一列（ContactRow），行尾是鑰匙等級。
function DeviceCard({ device }) {
  const { t } = useTranslation();
  const { deviceID, deviceName, deviceModel, stateInfo, users, userCount } = device;
  const switchRow = cardSwitchRow();
  const generation = device.sesameOS === '1' ? OS1 : OS2;
  const model =
    deviceModelDisplayName(deviceModel) ||
    deviceModelDisplayName(modelNameByProductType[device.productType]) ||
    generation.name;
  return (
    <Box sx={{ ...deviceCardSx, userSelect: 'text' }}>
      <DeviceCardRow
        status={
          <>
            {stateInfo && <DeviceLinkIcons device={device} />}
            {stateInfo && <BatteryBadge level={stateInfo.batteryPercentage} />}
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                minWidth: 0,
                fontSize: 13,
                color: ios.secondaryLabel,
              }}
            >
              <Dot color={generation.color} />
              <Box sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{model}</Box>
            </Box>
          </>
        }
        name={deviceName || deviceID}
        notes={
          deviceName && (
            <DeviceCardNote sx={{ color: ios.secondaryLabel, overflowWrap: 'anywhere' }}>{deviceID}</DeviceCardNote>
          )
        }
        trailing={
          // Hub 3 Pro 的繼電器和門鎖有好幾路，各有各的設定，這裡不顯示。
          stateInfo &&
          !gUtils.isHub3Pro(deviceModel) && (
            <DeviceCardSwitch endInset={switchRow.endInset}>
              <VIotSwitch
                disabled
                model={deviceModel}
                deviceUUID={deviceID}
                defaultState={getDeviceLockState(device)}
                size={switchRow.size}
                pad={switchRow.pad}
              />
            </DeviceCardSwitch>
          )
        }
        hasFooter={users.length > 0}
      />
      {users.length > 0 && (
        <List disablePadding sx={{ mt: '10px' }}>
          {users.map(({ subUUID, name, email, keyLevel }, index) => (
            <ContactRow
              key={subUUID ?? index}
              user={{ employeeName: name }}
              // 沒登入的訪客沒有姓名和 e-mail，只有 subUUID。
              detail={email || subUUID}
              trailing={
                <Typography sx={{ flexShrink: 0, ml: 1, fontSize: 15, color: ios.secondaryLabel }}>
                  {ROLES[keyLevel] ? t(`deviceMember.role.${ROLES[keyLevel]}`) : keyLevel}
                </Typography>
              }
            />
          ))}
        </List>
      )}
      {/* 後端每台最多回 10 位使用者；userCount 是實際人數。 */}
      {userCount > users.length && (
        <DeviceCardNote sx={{ p: '8px 20px 12px', color: ios.secondaryLabel }}>
          {t('cs.worldMap.usersShown', { shown: users.length, total: userCount })}
        </DeviceCardNote>
      )}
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

  // 卡片上的裝置在地圖上各多一圈。點了一個點：把那個點移到卡片以外的地方；搜尋：地圖移到找到的裝置。
  useEffect(() => {
    if (!selection) return;
    const view = map.current;
    const found = (devices ?? []).filter(
      ({ latitude, longitude }) => latitude !== undefined && longitude !== undefined
    );
    const points = selection.at ? [selection.at] : found.map(pointOf);
    if (points.length === 0) return;
    if (!selection.at) {
      if (points.length === 1) view.setView(points[0], 16, { animate: false });
      else fitBesideCard(view, card.current, points, { padding: [28, 28], maxZoom: 16, animate: false });
    }
    if (points.length === 1) panBesideCard(view, card.current, points[0]);
    const rings = L.layerGroup(
      points.map((at) => L.circleMarker(at, { radius: 10, color: 'white', weight: 2, fill: false, interactive: false }))
    ).addTo(view);
    return () => rings.remove();
  }, [selection, devices]);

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
  const search = (text) => {
    const next = text.trim();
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
      {selection && !unmatched && (
        <MapCard cardRef={card} onClose={() => setSelection(null)}>
          {failed ? (
            <FailureRetry error={failed} onRetry={retry} />
          ) : !devices ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
              <CircularProgress size={22} />
            </Box>
          ) : devices.length === 0 ? (
            <Box sx={emptyNoteSx}>{t('cs.userSearch.noResults')}</Box>
          ) : (
            <Box sx={{ '& > :last-child': { mb: 0 } }}>
              {devices.map((device) => (
                <DeviceCard key={device.deviceID} device={device} />
              ))}
              {(truncated || selection.total > DEVICE_LIMIT) && (
                <Typography sx={{ ...groupLabelSx, pt: '8px' }}>
                  {t('cs.worldMap.firstShown', { count: DEVICE_LIMIT })}
                </Typography>
              )}
            </Box>
          )}
        </MapCard>
      )}
    </MapPage>
  );
}

// 全畫面時地圖（卡片和人數一起）蓋滿整個視窗：在側欄和助理按鈕上面，失敗提示（z-index 9999）下面。
const fullSx = { position: 'fixed', inset: 0, zIndex: 'modal', height: 'auto', borderRadius: 0 };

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
      sx={{
        position: 'absolute',
        top: 82,
        display: { xs: 'none', sm: 'inline-flex' },
        right: 10,
        width: 34,
        height: 34,
        p: 0,
        borderRadius: '4px',
        border: '2px solid rgba(0,0,0,0.2)',
        bgcolor: 'common.white',
        color: '#333', // 和 Leaflet 的「＋ / －」同一組固定色
        '&:hover': { bgcolor: '#f4f4f4' },
      }}
    >
      {full ? <FullscreenExitRoundedIcon /> : <FullscreenRoundedIcon />}
    </IconButton>
  );
}

// 客服的世界地圖：全部 SESAME 裝置的位置，只能看。
export default function WorldMap() {
  const { loaded, failed, retry, ...data } = useWorldMap();
  // 已經有地圖時（每小時重讀）失敗只提示，地圖留著。
  useFailureToast(loaded && failed, 'pages/biz/world-map');
  if (loaded) return <WorldMapContent {...data} />;
  return <PcPage>{failed ? <FailureRetry error={failed} onRetry={retry} /> : <PageLoading />}</PcPage>;
}
