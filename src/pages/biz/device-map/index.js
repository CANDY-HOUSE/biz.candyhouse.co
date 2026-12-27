import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Box, ButtonBase } from '@mui/material';
import { alpha } from '@mui/system';
import { useTranslation } from 'react-i18next';
import L from 'leaflet';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import DeviceDetailPanel from '@/components/DeviceDetailPanel';
import { DetailPanelContext } from '@/components/detailPanelContext';
import MapPage, { MapCard, fitBesideCard, panBesideCard, pulseAt, useMapDetail } from '@/components/MapPage';
import { FailureRetry, PageLoading } from '@/components/deferredComponent';
import { PcPage, PcSection } from '@/components/PcGrouped';
import { SesameDeviceCards, getDeviceLockState } from '@/components/personal/SesameDeviceList';
import { emptyNoteSx } from '@/components/SettingsGroup';
import { ios } from '@/theme/appHomeStyle';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { devicePage } from '@/hooks/useNavigateUtils';
import useSearch, { textMatches } from '@/hooks/useSearch';
import { PATHS } from '@/routes/manifest';
import { removeDeviceMapLocation, setDeviceMapLocation } from '@/services/deviceLocation';
import longPressDrag from '@/utils/longPressDrag';

const PIN = 28;
// 兩個標記在畫面上的中心距離小於這個值就合成一個：圓點不重疊，中間留一點空隙。
const MERGE = 40;
const nameOf = (device) => device.deviceName || device.deviceUUID;
// 卡片關閉鈕左邊的按鈕。
const cardActionSx = {
  height: 30,
  px: '12px',
  borderRadius: '15px',
  fontSize: 13,
  fontWeight: 500,
  bgcolor: ios.fill,
  color: ios.secondaryLabel,
  '&[aria-pressed="true"]': { bgcolor: ios.tintFill, color: ios.tint },
};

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
  // 長按抬起來、正在拖的標記：白邊變粗（看起來變大）、影子變深。不縮放：縮放會連 Leaflet 定位用的 transform 一起放大，標記就離開手指了。
  '& .device-map-pin.lifted': {
    boxShadow: (theme) => `0 0 0 5px ${theme.palette.common.white}, ${theme.shadows[12]}`,
  },
};

function DeviceMapContent({ devices, locations, setDeviceLocation }) {
  const { t } = useTranslation();
  const { gIot } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const map = useRef(null);
  const card = useRef(null);
  // 開著的卡片：{ ids: 卡片裡的裝置 }。三種：
  // 地點卡片 { ids, at }：從標記點出來的，連續點的標記都加進 ids；at 是第一個標記的座標，只決定卡片打開時地圖移到哪裡。
  // 清單卡片 { ids, list: 'all' | 'unplaced' }；搜尋到、還沒有位置的裝置 { ids }。
  const [place, setPlace] = useState(null);
  // 使用者拖到新位置、等確認的那一台：{ deviceUUID, at: 新位置, back: 重畫標記（放回去） }；saving 是正在存。
  const [moving, setMoving] = useState(null);
  const [saving, setSaving] = useState(false);
  // 地點卡片上按了「移除位置」、等確認：這張卡片裡的裝置。
  const [removing, setRemoving] = useState(null);

  const pointOf = useMemo(
    () => new Map(locations.map(({ deviceUUID, latitude, longitude }) => [deviceUUID, [latitude, longitude]])),
    [locations]
  );
  // 搜尋和ビジョン頁同一套（DataSearch + useSearch）：只留下名稱符合的標記，地圖移到這些標記。
  // 名稱一台都不符合時，MapPage 把這段文字當成地址去查。
  const { rows, setQuery } = useSearch(devices, nameOf);
  // 打的是座標時，篩選清掉、標記全部回來，但地圖由 MapPage 移到座標，這裡不把地圖移到標記。
  // 使用者自己把標記拖到新位置存好之後也一樣：地圖留在原地。
  const keepView = useRef(false);
  const search = (text, coordinates) => {
    closeDetail.current();
    keepView.current = coordinates;
    setQuery(text);
    // 名稱符合、還沒有位置的裝置在地圖上沒有標記：用卡片列出來，從卡片拖到地圖上就有位置。
    const unplaced = text
      ? devices.filter((device) => !pointOf.has(device.deviceUUID) && textMatches(nameOf(device), text))
      : [];
    // 開著的地點卡片、清單卡片留著：接著打新地址把地圖移過去，再從卡片把裝置拖到地圖上。
    setPlace((current) =>
      unplaced.length > 0
        ? { ids: unplaced.map((device) => device.deviceUUID) }
        : current?.at || current?.list
          ? current
          : null
    );
  };
  // 名稱一台都不符合就不是在找裝置（MapPage 把這段文字當成地址去查）：標記全部留著，地圖不移到標記。
  const unmatched = rows.length === 0;
  const located = (unmatched ? devices : rows).filter((device) => pointOf.has(device.deviceUUID));

  // 左下角的按鈕把全部裝置列在和選中地點同一張卡片裡；卡片關閉鈕左邊的按鈕切換成只列還沒有位置的裝置（地圖上沒有標記），從卡片拖到地圖上就有位置。
  const unplaced = devices.filter((device) => !pointOf.has(device.deviceUUID));
  const unplacedShown = Boolean(place) && !place.at;
  const listDevices = (onlyUnplaced) =>
    setPlace({
      ids: (onlyUnplaced ? unplaced : devices).map((device) => device.deviceUUID),
      list: onlyUnplaced ? 'unplaced' : 'all',
    });

  // 只有裝置或座標變了才重畫：裝置狀態推播不會動到標記。
  const pointsKey = located.map((device) => `${device.deviceUUID} ${pointOf.get(device.deviceUUID)}`).join();
  const points = useMemo(
    () => located.map(({ deviceUUID }) => ({ deviceUUID, point: pointOf.get(deviceUUID) })),
    [pointsKey]
  );

  // 卡片只列出 ids 裡、搜尋後還符合的裝置；地點卡片裡的還要有位置（位置移除了就離開卡片）。一台都不剩就關掉卡片。
  // 打的是地址（名稱一台都不符合）就不篩：和標記一樣全部留著。
  const shown = place
    ? (unmatched ? devices : rows).filter(
        ({ deviceUUID }) => place.ids.includes(deviceUUID) && (!place.at || pointOf.has(deviceUUID))
      )
    : [];
  const shownIds = useRef([]);
  shownIds.current = shown.map((device) => device.deviceUUID);
  const shownKey = shownIds.current.join();

  // 點裝置卡片：不離開地圖，網址帶上這一台（和裝置清單選中一台同一組參數）。
  const { detailUUID, open, close: closeDetail } = useMapDetail();
  const detailOpen = shownIds.current.includes(detailUUID);
  // 網址帶著裝置進來時（重新整理、從子頁返回），卡片裡要有那一台：有位置就是地點卡片，還沒有位置就只列那一台。
  useEffect(() => {
    if (!detailUUID) return;
    const at = pointOf.get(detailUUID);
    setPlace((current) => (current?.ids.includes(detailUUID) ? current : { ids: [detailUUID], ...(at && { at }) }));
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
    // 標記只有這一種畫法：count 是這個標記有幾台。
    const pin = (at, count) =>
      L.marker(at, {
        icon: L.divIcon({
          className: 'device-map-pin',
          html: count > 1 ? String(count) : '',
          iconSize: [PIN, PIN],
        }),
        keyboard: false,
      }).addTo(markers);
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
        // 地點卡片開著時接著點別的標記：那些裝置加進同一張卡片，at 不變所以地圖不動，可以連續點。
        return setPlace((current) =>
          current?.at
            ? { ids: [...new Set([...current.ids, ...ids])], at: current.at }
            : { ids, at: bounds.getCenter() }
        );
      view.fitBounds(bounds, { padding: [PIN, PIN] });
    };
    // 長按抬起來、正在拖的那一台：marker 跟著手指（滑鼠）走，grab 是按下的地方離標記中心多遠。
    // 拖的期間地圖不跟著動，卡片變淡，看得到底下的地圖。
    let held;
    // 依目前縮放下的畫面距離合併，縮放變了就重算。放到最大就不合併，每一台畫在自己的座標上；
    // 只有座標完全相同的才是同一個標記。拖到一半縮放時標記留著，放下後才重畫。
    const draw = () => {
      if (held) return;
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
        const marker = pin(bounds.getCenter(), ids.length).on('click', () => select(ids, bounds));
        return { ids, bounds, marker };
      });
      highlight.current();
    };
    const pointer = (event) => view.mouseEventToContainerPoint(event);
    const lift = (deviceUUID, marker, event) => {
      view.dragging.disable();
      if (card.current) card.current.style.opacity = 0.3;
      marker.getElement().classList.add('lifted');
      marker.setZIndexOffset(2000);
      held = { deviceUUID, marker, grab: view.latLngToContainerPoint(marker.getLatLng()).subtract(pointer(event)) };
    };
    const move = (event) => held.marker.setLatLng(view.containerPointToLatLng(pointer(event).add(held.grab)));
    // 放下：放在地圖裡就問要不要存；沒拖、拖到地圖外面就重畫，標記回原位（從卡片拖出來的就沒有了）。
    // 問的期間標記留在新位置（held 還在，縮放不重畫），回答「取消」或存不了才放回去。
    const back = () => {
      held = undefined;
      draw();
    };
    const drop = (event) => {
      const { deviceUUID, marker } = held;
      view.dragging.enable();
      if (card.current) card.current.style.opacity = '';
      if (!event || !L.bounds([0, 0], view.getSize()).contains(pointer(event))) return back();
      marker.getElement().classList.remove('lifted');
      setMoving({ deviceUUID, at: marker.getLatLng().wrap(), back });
    };
    // 地圖和卡片共用一套長按（掛在兩者共同的外層）。按下時只記是哪幾台，長按成立時才照當下的標記決定：
    // 標記（記的是裝置陣列）只有一台就抬起來拖，多台和點一下一樣；
    // 卡片裡的一列（記的是 deviceUUID 字串；列裡的按鈕照舊）在指標下面畫一個標記拖到地圖上，
    // 同一個地點有多台時挑其中一台，還沒有位置的裝置也從這裡放上去。
    const offPress = longPressDrag(view.getContainer().parentElement, {
      pick: ({ target }) =>
        pins.find(({ marker }) => marker.getElement().contains(target))?.ids ??
        (target.closest('button') ? undefined : target.closest('[data-device-uuid]')?.dataset.deviceUuid),
      lift: (picked, event) => {
        if (typeof picked === 'string') return lift(picked, pin(view.mouseEventToLatLng(event), 1), event);
        const { ids, bounds, marker } = pins.find((item) => item.ids.includes(picked[0]));
        if (ids.length === 1) return lift(ids[0], marker, event);
        select(ids, bounds);
        return false;
      },
      move,
      drop,
    });
    // 點地圖上沒有標記的地方，關掉地點卡片（詳情面板開著就一起收掉）。
    const close = () => {
      closeDetail.current();
      setPlace(null);
    };
    view.on('zoomend', draw);
    view.on('click', close);
    if (points.length > 0 && !keepView.current && !unmatched)
      fitBesideCard(
        view,
        card.current,
        points.map(({ point }) => point),
        { maxZoom: 16, padding: [PIN, PIN] }
      );
    draw();
    return () => {
      view.off('zoomend', draw);
      view.off('click', close);
      offPress();
      markers.remove();
    };
  }, [points]);

  useEffect(() => highlight.current(), [shownKey]);

  // 地點卡片打開，地圖把第一個標記移到卡片以外的地方；打開一台的詳情面板（卡片變大），移的是那一台。
  useEffect(() => {
    if (place?.at && card.current) panBesideCard(map.current, card.current, place.at);
  }, [place?.at]);
  useEffect(() => {
    const at = detailOpen && pointOf.get(detailUUID);
    if (at) panBesideCard(map.current, card.current, at);
  }, [detailOpen]);

  const movingDevice = moving && devices.find((device) => device.deviceUUID === moving.deviceUUID);
  const cancelMove = () => {
    moving.back();
    setMoving(null);
  };
  // 存好了：標記留在新位置（座標換掉後重畫），地圖不重新對到全部標記。從清單卡片拖出來的，清單留著接著放下一台
  // （只列還沒有位置的那份清單少掉這一台）；地點卡片開著就把這一台加進去（和點標記一樣）；沒有卡片就開這一台的地點卡片。
  // 存不了：標記回去，原因提示出來。
  const saveMove = async () => {
    const { at, back } = moving;
    setSaving(true);
    try {
      await setDeviceMapLocation(movingDevice, { latitude: at.lat, longitude: at.lng });
      keepView.current = true;
      setDeviceLocation(moving.deviceUUID, at.lat, at.lng);
      const placed = moving.deviceUUID;
      setPlace((current) => {
        if (!current) return { ids: [placed], at };
        if (current.at) return { ...current, ids: [...new Set([...current.ids, placed])] };
        return current.list === 'all' ? current : { ...current, ids: current.ids.filter((id) => id !== placed) };
      });
    } catch (error) {
      back();
      operationFailed('pages/biz/device-map', error);
    }
    setSaving(false);
    setMoving(null);
  };

  // 把卡片裡的裝置的位置拿掉：一台一台送，拿掉一台，標記和卡片裡就少一台；中途失敗就停下，原因提示出來，剩下的留在地圖和卡片上。
  // 全部拿掉後卡片換成還沒有位置的清單，剛拿掉的就在裡面。
  const removeLocations = async () => {
    setSaving(true);
    try {
      for (const device of removing) {
        await removeDeviceMapLocation(device);
        keepView.current = true;
        setDeviceLocation(device.deviceUUID);
      }
      closeDetail.current();
      setPlace({ ids: [...unplaced, ...removing].map((device) => device.deviceUUID), list: 'unplaced' });
    } catch (error) {
      operationFailed('pages/biz/device-map', error);
    }
    setSaving(false);
    setRemoving(null);
  };

  // 點了標記出現的地點卡片：裡面就是裝置清單的那張裝置卡片，一台一張。點地圖空白處關閉。
  // 點裝置卡片後換成裝置清單旁邊的那個詳情面板。
  return (
    <MapPage mapRef={map} onSearch={search} unmatched={unmatched} placeholder={t('bizui.map.search')} sx={pinSx}>
      {shown.length > 0 && (
        <MapCard
          cardRef={card}
          onClose={() => setPlace(null)}
          action={
            place.at ? (
              <ButtonBase onClick={() => setRemoving(shown)} sx={{ ...cardActionSx, color: ios.red }}>
                {t('bizui.map.remove')}
              </ButtonBase>
            ) : (
              place.list &&
              unplaced.length > 0 && (
                <ButtonBase
                  aria-pressed={place.list === 'unplaced'}
                  onClick={() => listDevices(place.list !== 'unplaced')}
                  sx={cardActionSx}
                >
                  {t('bizui.map.unplaced', { count: unplaced.length })}
                </ButtonBase>
              )
            )
          }
          detail={
            detailOpen && (
              <DetailPanelContext.Provider value={panel}>
                <DeviceDetailPanel onBack={() => closeDetail.current()} />
              </DetailPanelContext.Provider>
            )
          }
        >
          {unplacedShown && (
            <Box sx={{ p: '0 6px 8px', fontSize: 13, color: ios.secondaryLabel }}>{t('bizui.map.unplacedHint')}</Box>
          )}
          <SesameDeviceCards
            devices={shown}
            gIot={gIot}
            callRowClick={(device) => open(devicePage(PATHS.deviceMap, device))}
            sx={{ p: 0, '& > :last-child': { mb: 0 } }}
          />
        </MapCard>
      )}
      {shown.length === 0 && devices.length > 0 && (
        <ButtonBase
          onClick={() => listDevices(false)}
          sx={{
            position: 'absolute',
            zIndex: 1,
            left: 12,
            bottom: 12,
            height: 36,
            px: '14px',
            borderRadius: '18px',
            bgcolor: ios.background,
            boxShadow: 4,
            fontSize: 14,
            fontWeight: 500,
            color: ios.label,
          }}
        >
          {t('bizui.map.all', { count: devices.length })}
        </ButtonBase>
      )}
      <ActionMenu
        open={Boolean(movingDevice)}
        title={movingDevice && t('bizui.map.moveConfirm', { name: nameOf(movingDevice) })}
        onClose={saving ? undefined : cancelMove}
      >
        <ActionMenuItem busy={saving} onClick={saveMove}>
          {t('bizui.common.save')}
        </ActionMenuItem>
      </ActionMenu>
      <ActionMenu
        open={Boolean(removing)}
        title={
          removing &&
          (removing.length === 1
            ? t('bizui.map.removeConfirm', { name: nameOf(removing[0]) })
            : t('bizui.map.removeConfirmCount', { count: removing.length }))
        }
        onClose={saving ? undefined : () => setRemoving(null)}
      >
        <ActionMenuItem danger busy={saving} onClick={removeLocations}>
          {t('bizui.map.remove')}
        </ActionMenuItem>
      </ActionMenu>
    </MapPage>
  );
}

// 個人空間和公司空間共用的裝置地圖（位置可以改：長按標記或卡片裡的一列，拖到新的地方；點標記出現的卡片就是裝置清單的卡片，可以直接操作裝置，再點卡片就在地圖上開那一台的詳情和設定）：裝置就是清單已經讀到的那一份，座標進頁時讀一次，用 deviceUUID 對上。
export default function DeviceMap() {
  const { t } = useTranslation();
  const { gManageDevice } = useContext(GlobalStateContext);
  const {
    companyDevices,
    devicesLoaded,
    deviceLocations,
    locationsLoaded,
    locationsFailed,
    getDeviceLocations,
    setDeviceLocation,
  } = gManageDevice;
  useEffect(() => {
    getDeviceLocations();
  }, [getDeviceLocations]);

  if (locationsLoaded && companyDevices.length > 0)
    return (
      <DeviceMapContent devices={companyDevices} locations={deviceLocations} setDeviceLocation={setDeviceLocation} />
    );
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
