import { usePageBack } from '@/hooks/usePageBack';
import PageHeader from '@/components/PageHeader';
import LockSettingsSlider from './LockSettingsSlider';
import { useContext, useEffect, useRef, useState } from 'react';
import { Box, IconButton, ListItem, ListItemText, Switch, Typography } from '@mui/material';
import MyLocationIcon from '@mui/icons-material/MyLocation';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import L from 'leaflet';
import { appAlwaysLocationOption, onNativeEvent, requestNative } from '@/services/appBridge';
import MapView from './MapView';
import markerIcon from '@assets/sesame-map-marker.png';
import { lockSettingsInteraction } from './lockSettingsInteraction';
import { Sheet, SheetText } from './Sheet';
import { groupCardSx, groupedRowsSx, groupLabelSx, screenPageSx } from './SettingsGroup';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { readAutoUnlockRegion, reportDeviceLocation } from '@/services/deviceLocation';

const ZOOM = 17;
const hasPoint = (data) => !!data && !(data.latitude === 0 && data.longitude === 0);
const validLocation = (data) => !!data && Number.isFinite(data.latitude) && Number.isFinite(data.longitude);
// Slider over the map: filled side matches the red circle, unfilled side is dark grey; white halo keeps both readable.
const FILLED = '#d32f2f';
const UNFILLED = '#424242';
const halo = '0 0 2px #fff, 0 0 4px #fff';
// System label of the location option that grants background access.
const ALWAYS_LOCATION_OPTION = appAlwaysLocationOption;

// Geofence storage, permissions and the foreground service stay native; the map and flow live here.
export default function AppAutoUnlock() {
  const { t } = useTranslation();
  const back = usePageBack();
  const [params] = useSearchParams();
  const deviceUUID = params.get('deviceUUID');
  const operationFailed = useOperationFailed();
  const { gManageDevice, gStripe } = useContext(GlobalStateContext);
  // 上傳地點時取當下的裝置與帳號：request 在掛載時的 effect 裡被長期持有。
  const uploader = useRef();
  uploader.current = [
    gManageDevice.companyDevices.find((d) => d.deviceUUID?.toUpperCase() === deviceUUID?.toUpperCase()),
    gStripe.customerInfo.subUUID,
  ];
  const map = useRef();
  const layers = useRef({});
  const active = useRef(false);
  const latest = useRef(null);
  // 伺服器是否已回答這台裝置設過的地點；回答前不把手機位置存成預設地點，否則會蓋掉伺服器上的設定。
  const synced = useRef(false);
  // Which permission step is waiting: 'locate' / 'enable' for the system dialog, 'settings' for app settings.
  const waiting = useRef(null);
  const [preferences, setPreferences] = useState({ radius: 150, autoUnlock: false });
  const [disclosure, setDisclosure] = useState(null);
  const error = (e) => {
    if (active.current) operationFailed('components/AppAutoUnlock.error', e);
  };
  const apply = (data) => {
    latest.current = data;
    setPreferences(data);
  };
  const save = (operation, data = {}) =>
    requestNative('autoUnlock', { deviceUUID, operation, ...data }).then(({ data }) => {
      if (active.current) apply(data);
      return data;
    });
  // 使用者設定或變更地點、半徑，或以既有地點開啟手ぶら解錠時，把該地點上傳到伺服器。
  const request = (operation, data) =>
    save(operation, data).then((data) => {
      if ((operation === 'region' || (operation === 'enable' && data.autoUnlock)) && hasPoint(data))
        reportDeviceLocation(...uploader.current, { region: data }).catch(error);
      return data;
    });
  // Store review requires the background-location disclosure before any location permission prompt.
  const askLocationPermission = (step) => {
    waiting.current = step;
    setDisclosure('permission');
  };
  // Like the original page: default the Sesame point to the first phone location, then keep the user's choice.
  const locate = async ({ recenter = false, ask = false } = {}) => {
    const { data } = await requestNative('currentLocation');
    if (!active.current || !latest.current) return;
    if (!validLocation(data)) {
      if (ask && latest.current.permission === 'none') await askLocationPermission(waiting.current || 'locate');
      return;
    }
    const point = [data.latitude, data.longitude];
    const { current: own } = layers;
    if (own.location) own.location.setLatLng(point);
    else if (map.current)
      own.location = L.circleMarker(point, {
        radius: 8,
        color: '#ffffff',
        weight: 2,
        fillColor: '#4285f4',
        fillOpacity: 1,
        interactive: false,
      }).addTo(map.current);
    if (synced.current && !hasPoint(latest.current)) {
      // 自動帶入的預設地點不是使用者設定的，只存在手機，不上傳。
      await save('region', { latitude: data.latitude, longitude: data.longitude });
      recenter = true;
    }
    if (recenter) map.current?.setView(point, ZOOM);
  };
  const closeDisclosure = () => {
    if (disclosure === 'permission') waiting.current = null;
    setDisclosure(null);
  };
  const confirmDisclosure = () => {
    setDisclosure(null);
    if (disclosure === 'permission') {
      request('requestPermission').catch(error);
      return;
    }
    waiting.current = 'settings';
    request('openSettings').catch(error);
  };
  const enable = async (value) => {
    const data = await request('enable', { value });
    if (!value || data.autoUnlock) return;
    if (data.permission === 'none') await askLocationPermission('enable');
    else setDisclosure('settings');
  };

  useEffect(() => {
    active.current = true;
    const view = map.current;
    view.on('click', ({ latlng }) => {
      const { lat, lng } = latlng.wrap();
      request('region', { latitude: lat, longitude: lng }).catch(error);
    });
    // This effect's map may already be removed when the reply arrives (deviceUUID changed, page left).
    let mounted = true;
    request('get')
      .then(async (data) => {
        if (!mounted) return undefined;
        if (hasPoint(data)) view.setView([data.latitude, data.longitude], ZOOM);
        // 藍點先出現；伺服器回答前 locate 不會存預設地點。
        locate().catch(error);
        // 以伺服器上這台裝置最後設定的地點為準，每支手機、每位持有鑰匙的人因此一致；存進手機，不再上傳。半徑各手機自己定。
        const region = await readAutoUnlockRegion(deviceUUID, uploader.current[1]);
        if (!mounted) return undefined;
        synced.current = true;
        // 手ぶら解錠開啟中的手機不套用：搬動生效中的範圍會讓手機當場判定「已離開」而自動解錠。
        // 使用者在等待期間自己改過（latest 已不是 data）也不套用。
        if (region && !data.autoUnlock && latest.current === data) {
          await save('region', region);
          if (!mounted) return undefined;
          view.setView([region.latitude, region.longitude], ZOOM);
        }
        return locate();
      })
      .catch(error);
    const off = onNativeEvent(({ type }) => {
      if (type === 'locationPermission') {
        const step = waiting.current;
        waiting.current = null;
        const next = step === 'enable' ? request('enable', { value: true }) : Promise.resolve(null);
        next
          .then((data) => {
            if (data && !data.autoUnlock && data.permission === 'foreground') setDisclosure('settings');
            return locate();
          })
          .catch(error);
      } else if (type === 'resume' && waiting.current === 'settings') {
        // Returning from app settings: enable only if "Allow all the time" was granted there.
        waiting.current = null;
        request('enable', { value: true }).catch(error);
      }
    });
    return () => {
      mounted = false;
      active.current = false;
      synced.current = false;
      waiting.current = null;
      off();
      layers.current = {};
    };
  }, [deviceUUID]);

  const { latitude, longitude, radius } = preferences;
  useEffect(() => {
    const view = map.current;
    const own = layers.current;
    if (!view) return;
    if (!hasPoint(preferences) || !Number.isFinite(latitude)) {
      own.marker?.remove();
      own.circle?.remove();
      own.marker = own.circle = null;
      return;
    }
    const point = [latitude, longitude];
    if (own.marker) {
      own.marker.setLatLng(point);
      own.circle.setLatLng(point).setRadius(radius);
      return;
    }
    // Same as the original map: app icon centred on the point and a borderless 0x30ff0000 fill.
    own.circle = L.circle(point, { radius, stroke: false, fillColor: '#ff0000', fillOpacity: 0x30 / 0xff }).addTo(view);
    own.marker = L.marker(point, {
      icon: L.icon({ iconUrl: markerIcon, iconSize: [48, 48], iconAnchor: [24, 24] }),
      interactive: false,
      keyboard: false,
    }).addTo(view);
  }, [latitude, longitude, radius]);

  return (
    <Box
      sx={{
        ...lockSettingsInteraction,
        ...screenPageSx,
      }}
    >
      <PageHeader onBack={back} />
      <Box sx={{ ...groupCardSx, ...groupedRowsSx, mx: '16px', mt: '8px', flexShrink: 0 }}>
        <ListItem>
          <ListItemText primary={t('lockExtras.autoUnlock')} />
          <Switch disableRipple checked={preferences.autoUnlock} onChange={(_, value) => enable(value).catch(error)} />
        </ListItem>
      </Box>
      <Typography
        sx={{
          ...groupLabelSx,
          mx: '16px',
          pt: '8px',
          pb: '12px',
          maxHeight: '30vh',
          overflow: 'auto',
          flexShrink: 0,
        }}
      >
        {t('lockExtras.autoHint')}
      </Typography>
      {/* 換裝置時整張地圖重建，回到預設範圍。 */}
      <MapView key={deviceUUID} mapRef={map} sx={{ flex: 1, minHeight: 0 }}>
        <IconButton
          aria-label={t('lockExtras.myLocation')}
          onClick={() => locate({ recenter: true, ask: true }).catch(error)}
          sx={{
            position: 'absolute',
            top: 12,
            right: 12,
            zIndex: 1000,
            width: 40,
            height: 40,
            borderRadius: '2px',
            bgcolor: 'rgba(255,255,255,0.9)',
            color: '#666',
            boxShadow: '0 1px 4px rgba(0,0,0,0.3)',
            '&:hover': { bgcolor: 'rgba(255,255,255,0.9)' },
          }}
        >
          <MyLocationIcon />
        </IconButton>
        {/* Floats over the map so the map shows through; only the slider itself takes touches. */}
        <Box
          sx={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 1000,
            px: 3,
            pt: 2,
            pb: 5,
            pointerEvents: 'none',
          }}
        >
          <LockSettingsSlider
            sx={{
              color: FILLED,
              pointerEvents: 'auto',
              '& .MuiSlider-track': { height: 6 },
              '& .MuiSlider-rail': { height: 6, backgroundColor: UNFILLED, opacity: 0.6 },
              '& .MuiSlider-thumb': { border: '3px solid #fff', boxShadow: '0 1px 4px rgba(0,0,0,0.4)' },
            }}
            aria-label={t('lockExtras.radius', { value: preferences.radius })}
            min={20}
            max={500}
            step={0.1}
            value={preferences.radius}
            valueLabelDisplay="auto"
            valueLabelFormat={(value) => Number(value.toFixed(1))}
            onChange={(_, value) => setPreferences((old) => ({ ...old, radius: value }))}
            onChangeCommitted={(_, value) =>
              request('region', { radius: value }).catch((e) => {
                error(e);
                if (active.current && latest.current) setPreferences(latest.current);
              })
            }
          />
          <Box sx={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, textShadow: halo }}>
            <Typography sx={{ color: FILLED, fontWeight: 'inherit' }}>20 m</Typography>
            <Typography sx={{ color: UNFILLED, fontWeight: 'inherit' }}>500 m</Typography>
          </Box>
        </Box>
      </MapView>
      <Sheet
        open={!!disclosure}
        title={t('lockExtras.locationTitle')}
        confirmLabel={t(disclosure === 'permission' ? 'lockExtras.continue' : 'lockExtras.openSettings')}
        onClose={closeDisclosure}
        onConfirm={confirmDisclosure}
      >
        <SheetText>{t('lockExtras.locationMessage', { option: t(ALWAYS_LOCATION_OPTION) })}</SheetText>
      </Sheet>
    </Box>
  );
}
