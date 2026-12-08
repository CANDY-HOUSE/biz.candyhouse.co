import { bleStateLabel } from '@/services/blePresentation';
import { isBike, isPeripheralModel } from '@/services/peripheralSettings';
import { initializeBotScripts, isScriptBotModel } from '@/services/botScripts';
import { rememberGuestDevice } from '@/services/guestDevices';
import { forgetRemovedDevice, removedDevices } from '@/services/removedDevices';
import { forgetHub3LedPercent } from '@/services/hub3LedCache';
import { isAppLockModel } from '@/services/appLockSettings';
import { isGuestAppSession } from '@/services/appSession';
import { appTopBarHeight } from '@/services/appNavigation';
import { useTranslation } from 'react-i18next';
import { useContext, useEffect, useRef, useState } from 'react';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { cloudCallback } from '@/services/cloudCallback';
import { useNavigate } from 'react-router-dom';
import { Box, CircularProgress, List, ListItemButton, Divider, Stack, Typography } from '@mui/material';
import { Bluetooth, BluetoothConnected, BluetoothDisabled } from '@mui/icons-material';
import { deviceService } from '@/services/deviceService';
import WebSocketManager, { WS_STATUS } from '@/websocket/WebSocketManager.ts';
import AppRefreshIndicator from './AppRefreshIndicator';
import BleStatusBar from './BleStatusBar';
import { PATHS } from '@/routes/manifest';
import { ios } from '@/theme/appHomeStyle';
import { useOperationFailed } from '@/hooks/useFailureToast';

export default function AppRegistration() {
  const { t } = useTranslation();
  const { gManageDevice, gStripe, setSnackbarValue } = useContext(GlobalStateContext);
  const navigate = useNavigate();
  const active = useRef(false);
  const container = useRef(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [discovery, setDiscovery] = useState({ devices: [] });
  const [busy, setBusy] = useState('');
  const registering = useRef(false);
  const showNotice = (message) => setSnackbarValue({ open: true, severity: 'info', msg: message });
  const operationFailed = useOperationFailed();
  const start = async () => {
    setRefreshing(true);
    try {
      const owned = new Set(gManageDevice.companyDevices.map((item) => item.deviceUUID?.toUpperCase()));
      await deviceService.request('scanStart', { removedDevices: removedDevices().filter((id) => !owned.has(id)) });
    } catch (e) {
      operationFailed('components/AppRegistration.scanStart', e);
    } finally {
      if (active.current) setRefreshing(false);
    }
  };
  useEffect(() => {
    active.current = true;
    const unsubscribe = deviceService.onDiscovery((data) => {
      setDiscovery(data);
      if (data.error) operationFailed('components/AppRegistration.discovery', data.error);
    });
    start();
    return () => {
      active.current = false;
      unsubscribe();
      deviceService.notify('scanStop');
    };
  }, []);
  useEffect(() => {
    const element = container.current;
    setPullDistance(0);
    let origin = null;
    let distance = 0;
    const reset = () => {
      origin = null;
      distance = 0;
      setPullDistance(0);
    };
    const begin = (event) => {
      reset();
      if (busy || refreshing || event.touches.length !== 1 || window.scrollY > 0) return;
      for (let node = event.target; node instanceof Element; node = node.parentElement) {
        if (node.scrollTop > 0) return;
      }
      origin = { x: event.touches[0].clientX, y: event.touches[0].clientY };
    };
    const move = (event) => {
      if (event.touches.length !== 1 || event.defaultPrevented) return reset();
      if (!origin) return;
      const dy = event.touches[0].clientY - origin.y;
      const dx = Math.abs(event.touches[0].clientX - origin.x);
      if (dy < 0 || dx > Math.max(12, dy)) return reset();
      distance = Math.min(dy, 100);
      if (distance > 12) {
        if (event.cancelable) event.preventDefault();
        setPullDistance(distance);
      } else {
        setPullDistance(0);
      }
    };
    const end = () => {
      const refresh = distance > 70;
      reset();
      if (refresh) start();
    };
    element.addEventListener('touchstart', begin, { passive: true });
    element.addEventListener('touchmove', move, { passive: false });
    element.addEventListener('touchend', end);
    element.addEventListener('touchcancel', reset);
    return () => {
      element.removeEventListener('touchstart', begin);
      element.removeEventListener('touchmove', move);
      element.removeEventListener('touchend', end);
      element.removeEventListener('touchcancel', reset);
    };
  }, [busy, refreshing]);
  const register = async (device) => {
    if (registering.current) return;
    if (navigator.onLine === false || WebSocketManager.getStatus() !== WS_STATUS.CONNECTED) {
      showNotice(t('appHome.registrationNetworkRequired'));
      return;
    }
    if (discovery.bluetoothOff) {
      showNotice(t('lockSettings.connectBluetooth'));
      return;
    }
    registering.current = true;
    setBusy(device.deviceUUID);
    try {
      const result = await deviceService.request('register', { deviceUUID: device.deviceUUID });
      forgetRemovedDevice(device.deviceUUID);
      forgetHub3LedPercent(device.deviceUUID);
      await cloudCallback((cb) => gManageDevice.addSesameDevicesToBiz3([result.data], cb));
      if (isGuestAppSession() && gStripe.customerInfo.isAnonymous)
        rememberGuestDevice(gStripe.customerInfo.subUUID, result.data);
      await deviceService.request('keysUploaded', { deviceUUID: device.deviceUUID });
      if (isScriptBotModel(result.data.deviceModel)) {
        initializeBotScripts(device.deviceUUID, [], 0, true)
          .then((rows) =>
            gManageDevice.updateDeviceState({ deviceUUID: result.data.deviceUUID, stateInfo: { scriptList: rows } })
          )
          .catch((e) => operationFailed('components/AppRegistration.initializeBotScripts', e));
      }
      gManageDevice.getCompanyDevices(true);
      if (active.current) {
        navigate('/?appHome=1&fromType=app', { replace: true });
        const isHub = ['hub_3', 'hub_3_pro'].includes(result.data.deviceModel);
        const isPeripheral = isPeripheralModel(result.data.deviceModel) && !isBike(result.data.deviceModel);
        if (isAppLockModel(result.data.deviceModel) || isHub || isPeripheral) {
          const params = new URLSearchParams({
            appHome: '1',
            fromType: 'app',
            deviceUUID: device.deviceUUID,
            deviceModel: result.data.deviceModel,
            keyLevel: '0',
            setup: '1',
          });
          navigate({
            pathname: isHub ? PATHS.hub.index : isPeripheral ? PATHS.deviceSetting.index : PATHS.deviceSetting.angle,
            search: params.toString(),
          });
        }
      }
    } catch (e) {
      if (active.current) {
        operationFailed(
          'components/AppRegistration.register',
          e,
          e.message === 'Registration requires network'
            ? t('appHome.registrationNetworkRequired')
            : e.message === 'Bluetooth disconnected'
              ? t('lockSettings.connectBluetooth')
              : undefined
        );
      }
    } finally {
      registering.current = false;
      if (active.current) setBusy('');
    }
  };
  // Removed but not yet reset devices go after every registrable one
  const devices = [
    ...discovery.devices.filter((device) => !device.registered),
    ...discovery.devices.filter((device) => device.registered),
  ];
  return (
    <Box
      ref={container}
      sx={{
        minHeight: `calc(100dvh - ${appTopBarHeight}px)`,
        display: 'flex',
        flexDirection: 'column',
        touchAction: 'pan-y',
      }}
    >
      <AppRefreshIndicator distance={pullDistance} refreshing={refreshing} />
      <BleStatusBar bluetoothOff={discovery.bluetoothOff} top={0} />
      <List sx={{ px: 2, display: discovery.devices.length ? 'block' : 'none' }}>
        {devices.map((device) => {
          const connected = ['readyToRegister', 'bleConnecting', 'waitingGatt', 'bleLogining', 'registering'].includes(
            device.bleState
          );
          const Icon = discovery.bluetoothOff ? BluetoothDisabled : connected ? BluetoothConnected : Bluetooth;
          const distance = Number.isFinite(device.rssi) ? Math.floor(10 ** ((-device.rssi - 62) / 20) * 100) : null;
          return (
            <Box key={device.deviceUUID}>
              <ListItemButton
                disabled={Boolean(busy) || device.registered}
                onClick={() => register(device)}
                sx={{ py: 3, px: 0, display: 'block' }}
              >
                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                  <Typography sx={{ fontSize: 22, fontWeight: 600 }}>{device.name}</Typography>
                  <Stack direction="row" alignItems="center" sx={{ color: 'primary.main', whiteSpace: 'nowrap' }}>
                    <Typography variant="caption">{distance === null ? '' : `${distance} cm`}</Typography>
                    <Icon fontSize="small" />
                  </Stack>
                </Stack>
                <Stack
                  direction="row"
                  justifyContent="space-between"
                  spacing={1}
                  sx={{ mt: 1, color: 'text.disabled' }}
                >
                  <Typography sx={{ fontSize: 10, overflowWrap: 'anywhere' }}>{device.deviceUUID}</Typography>
                  <Typography sx={{ fontSize: 10, whiteSpace: 'nowrap' }}>
                    {device.registered ? t('appHome.resetToRegister') : bleStateLabel(device.bleState)}
                  </Typography>
                </Stack>
                {busy === device.deviceUUID && <CircularProgress />}
              </ListItemButton>
              <Divider />
            </Box>
          );
        })}
      </List>
      {!discovery.devices.length && (
        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', px: 2, py: 3 }}>
          <Typography sx={{ textAlign: 'center', fontSize: 17, mb: '20px', color: ios.label }}>
            {t('appHome.noBleDevices')}
          </Typography>
          <Typography sx={{ whiteSpace: 'pre-line', fontSize: 12, lineHeight: '22px', color: 'text.secondary' }}>
            {t('appHome.noBleDevicesDescription')}
          </Typography>
        </Box>
      )}
    </Box>
  );
}
