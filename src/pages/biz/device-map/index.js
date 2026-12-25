import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Box } from '@mui/material';
import { alpha } from '@mui/system';
import { useTranslation } from 'react-i18next';
import L from 'leaflet';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import DeviceDetailPanel from '@/components/DeviceDetailPanel';
import { DetailPanelContext } from '@/components/detailPanelContext';
import MapPage, { MapCard, panBesideCard, pulseAt } from '@/components/MapPage';
import { FailureRetry, PageLoading } from '@/components/deferredComponent';
import { PcPage, PcSection } from '@/components/PcGrouped';
import { SesameDeviceCards, getDeviceLockState } from '@/components/personal/SesameDeviceList';
import { emptyNoteSx } from '@/components/SettingsGroup';
import { devicePage } from '@/hooks/useNavigateUtils';
import { usePageBack } from '@/hooks/usePageBack';
import useSearch from '@/hooks/useSearch';
import { PATHS } from '@/routes/manifest';

const PIN = 28;
// 兩個標記在畫面上的中心距離小於這個值就合成一個：圓點不重疊，中間留一點空隙。
const MERGE = 40;
const nameOf = (device) => device.deviceName || device.deviceUUID;

// 標記只畫圓點和台數（數字）；裝置名稱是使用者輸入的文字，一律由 React 畫在地點卡片裡，不交給 Leaflet。
// 選中的標記反白，外面多一圈。
const pinSx = {
  '& .device-map-pin': {
    boxSizing: 'border-box',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '50%',
    border: '2px solid',
    borderColor: 'common.white',
    boxShadow: 2,
    bgcolor: 'primary.main',
    color: 'common.white',
    fontSize: 13,
    fontWeight: 700,
    transition: 'background-color 0.2s ease, box-shadow 0.2s ease',
  },
  '& .device-map-pin.selected': {
    borderColor: 'primary.main',
    boxShadow: (theme) => `0 0 0 5px ${alpha(theme.palette.primary.main, 0.3)}`,
    bgcolor: 'common.white',
    color: 'primary.main',
  },
};

function DeviceMapContent({ devices, locations }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const back = usePageBack();
  const { key, state } = useLocation();
  const [searchParams] = useSearchParams();
  const { gIot } = useContext(GlobalStateContext);
  const map = useRef(null);
  const card = useRef(null);
  // 選中的地點：{ ids: 這個標記的裝置, at: 標記的座標 }。
  const [place, setPlace] = useState(null);

  const pointOf = useMemo(
    () => new Map(locations.map(({ deviceUUID, latitude, longitude }) => [deviceUUID, [latitude, longitude]])),
    [locations]
  );
  // 搜尋和ビジョン頁同一套（DataSearch + useSearch）：只留下名稱符合的標記，地圖移到這些標記。
  // 名稱一台都不符合時，MapPage 把這段文字當成地址去查。
  const { rows, setQuery } = useSearch(devices, nameOf);
  // 打的是座標時，篩選清掉、標記全部回來，但地圖由 MapPage 移到座標，這裡不把地圖移到標記。
  const toCoordinates = useRef(false);
  const search = (text, coordinates) => {
    toCoordinates.current = coordinates;
    setQuery(text);
  };
  const located = rows.filter((device) => pointOf.has(device.deviceUUID));

  // 只有裝置或座標變了才重畫：裝置狀態推播不會動到標記。
  const pointsKey = located.map((device) => `${device.deviceUUID} ${pointOf.get(device.deviceUUID)}`).join();
  const points = useMemo(
    () => located.map(({ deviceUUID }) => ({ deviceUUID, point: pointOf.get(deviceUUID) })),
    [pointsKey]
  );

  // 卡片只列出選中地點裡、搜尋後還在地圖上的裝置；一台都不剩就關掉卡片。
  const shown = place ? located.filter((device) => place.ids.includes(device.deviceUUID)) : [];
  const shownIds = useRef([]);
  shownIds.current = shown.map((device) => device.deviceUUID);
  const shownKey = shownIds.current.join();

  // 點裝置卡片：不離開地圖，網址帶上這一台（和裝置清單選中一台同一組參數，詳情面板從網址讀裝置），
  // 多一筆瀏覽紀錄，所以返回（面板的返回鍵、瀏覽器或系統的返回）是收回短卡片；從獨立路由的子頁返回，這一台仍然開著。
  const open = (device) => navigate(devicePage(PATHS.deviceMap, device), { state: { openedOnMap: true } });
  const detailUUID = searchParams.get('deviceUUID');
  const detailOpen = shownIds.current.includes(detailUUID);
  // 收起面板：這一筆紀錄是在地圖上點卡片推進來的就退掉它；
  // 不是（貼上網址、書籤）就原地拿掉網址上的裝置，不會退到地圖以外的頁面。同一筆只收一次。
  const closeDetail = useRef();
  const closing = useRef(false);
  useEffect(() => {
    closing.current = false;
  }, [key]);
  closeDetail.current = () => {
    if (!detailUUID || closing.current) return;
    closing.current = true;
    if (state?.openedOnMap) back();
    else navigate(PATHS.deviceMap, { replace: true });
  };
  // 網址帶著裝置進來時（重新整理、從子頁返回），選中那一台所在的地點。
  useEffect(() => {
    const point = pointOf.get(detailUUID);
    if (point) setPlace((current) => (current?.ids.includes(detailUUID) ? current : { ids: [detailUUID], at: point }));
  }, [detailUUID, pointOf]);
  // 搜尋把開著的那一台濾掉就收起面板；這個地點一台都不剩就連卡片一起關。
  useEffect(() => {
    if (!place) return;
    if (!shownIds.current.includes(detailUUID)) closeDetail.current();
    if (!shownKey) setPlace(null);
  }, [place, shownKey, detailUUID]);
  const panel = useMemo(() => ({ onRemoved: () => closeDetail.current() }), []);

  const highlight = useRef();
  const pulse = useRef();
  // 鎖的狀態和上一次不一樣，就是這一台動了。
  const lockStates = useRef(new Map());
  useEffect(() => {
    located.forEach((device) => {
      const now = getDeviceLockState(device);
      const before = lockStates.current.get(device.deviceUUID);
      lockStates.current.set(device.deviceUUID, now);
      if (before && now && before !== now) pulse.current(device.deviceUUID);
    });
  });
  useEffect(() => {
    const view = map.current;
    const markers = L.layerGroup().addTo(view);
    let pins = [];
    highlight.current = () =>
      pins.forEach(({ ids, marker }) => {
        const selected = ids.some((id) => shownIds.current.includes(id));
        marker.getElement().classList.toggle('selected', selected);
        marker.setZIndexOffset(selected ? 1000 : 0);
      });
    pulse.current = (deviceUUID) => {
      const pin = pins.find(({ ids }) => ids.includes(deviceUUID));
      if (pin) pulseAt(view, pin.marker.getLatLng());
    };
    // 標記點下去：一台，或座標完全相同的多台，地圖留著，出現地點卡片；座標不同的多台就放大。
    const select = (ids, bounds) => {
      closeDetail.current();
      if (ids.length === 1 || bounds.getNorthEast().equals(bounds.getSouthWest()))
        return setPlace({ ids, at: bounds.getCenter() });
      setPlace(null);
      view.fitBounds(bounds, { padding: [PIN, PIN] });
    };
    // 依目前縮放下的畫面距離合併，縮放變了就重算。放到最大就不合併，每一台畫在自己的座標上；
    // 只有座標完全相同的才是同一個標記。
    const draw = () => {
      markers.clearLayers();
      const reach = view.getZoom() === view.getMaxZoom() ? 1 : MERGE;
      const groups = [];
      points.forEach(({ deviceUUID, point }) => {
        const pixel = view.project(point);
        const group = groups.find((item) => item.pixel.distanceTo(pixel) < reach);
        if (group) group.members.push({ deviceUUID, point });
        else groups.push({ pixel, members: [{ deviceUUID, point }] });
      });
      pins = groups.map(({ members }) => {
        const ids = members.map((member) => member.deviceUUID);
        const bounds = L.latLngBounds(members.map((member) => member.point));
        const marker = L.marker(bounds.getCenter(), {
          icon: L.divIcon({
            className: 'device-map-pin',
            html: ids.length > 1 ? String(ids.length) : '',
            iconSize: [PIN, PIN],
          }),
          keyboard: false,
        })
          .on('click', () => select(ids, bounds))
          .addTo(markers);
        return { ids, marker };
      });
      highlight.current();
    };
    // 點地圖上沒有標記的地方，關掉地點卡片（詳情面板開著就一起收掉）。
    const close = () => {
      closeDetail.current();
      setPlace(null);
    };
    view.on('zoomend', draw);
    view.on('click', close);
    if (points.length > 0 && !toCoordinates.current)
      view.fitBounds(L.latLngBounds(points.map(({ point }) => point)), { maxZoom: 16, padding: [PIN, PIN] });
    draw();
    return () => {
      view.off('zoomend', draw);
      view.off('click', close);
      markers.remove();
    };
  }, [points]);

  useEffect(() => highlight.current(), [shownKey]);

  // 選了地點，地圖就把那個標記移到卡片以外的地方。
  useEffect(() => {
    if (place && card.current) panBesideCard(map.current, card.current, place.at);
  }, [place, detailOpen]);

  // 點了標記出現的地點卡片：裡面就是裝置清單的那張裝置卡片，同一個地點有多台時一台一張。點地圖空白處關閉。
  // 點裝置卡片後換成裝置清單旁邊的那個詳情面板。
  return (
    <MapPage
      mapRef={map}
      onSearch={search}
      unmatched={rows.length === 0}
      placeholder={t('bizui.map.search')}
      sx={pinSx}
    >
      {shown.length > 0 && (
        <MapCard
          cardRef={card}
          onClose={() => setPlace(null)}
          detail={
            detailOpen && (
              <DetailPanelContext.Provider value={panel}>
                <DeviceDetailPanel onBack={() => closeDetail.current()} />
              </DetailPanelContext.Provider>
            )
          }
        >
          <SesameDeviceCards
            devices={shown}
            gIot={gIot}
            callRowClick={open}
            sx={{ p: 0, '& > :last-child': { mb: 0 } }}
          />
        </MapCard>
      )}
    </MapPage>
  );
}

// 個人空間和公司空間共用的裝置地圖（位置只能看；點標記出現的卡片就是裝置清單的卡片，可以直接操作裝置，再點卡片就在地圖上開那一台的詳情和設定）：裝置就是清單已經讀到的那一份，座標進頁時讀一次，用 deviceUUID 對上。
export default function DeviceMap() {
  const { t } = useTranslation();
  const { gManageDevice } = useContext(GlobalStateContext);
  const { companyDevices, devicesLoaded, deviceLocations, locationsLoaded, locationsFailed, getDeviceLocations } =
    gManageDevice;
  useEffect(() => {
    getDeviceLocations();
  }, [getDeviceLocations]);

  if (locationsLoaded && companyDevices.length > 0)
    return <DeviceMapContent devices={companyDevices} locations={deviceLocations} />;
  return (
    <PcPage>
      {locationsFailed ? (
        <FailureRetry error={locationsFailed} onRetry={getDeviceLocations} />
      ) : devicesLoaded && locationsLoaded ? (
        <PcSection>
          <Box sx={emptyNoteSx}>{t('bizui.table.empty')}</Box>
        </PcSection>
      ) : (
        <PageLoading />
      )}
    </PcPage>
  );
}
