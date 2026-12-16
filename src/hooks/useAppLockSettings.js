import { requestNative } from '@/services/appBridge';
import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { deviceService, isAppHome } from '@/services/deviceService';
import { lockSettings } from '@/services/appLockSettings';
import { rememberBleSnapshot } from '@/services/bleSnapshot';
import { biz3utils } from '@/utils/biz3utils.js';
import { useAppOnlyNotice, useBleSnapshot } from './useBleSnapshot';
import { useFailureToast } from './useFailureToast';
import { failureReason } from '@/services/operationFailure';

// Settings come from BLE snapshots. Firmware version is read separately after DFU.
export function useAppLockSettings(deviceUUID) {
  const devices = useSyncExternalStore(deviceService.subscribe, deviceService.getSnapshot);
  const native = devices[deviceUUID.toUpperCase()];
  const connected = native?.bleConnected === true;
  const cached = useRef({});
  const [read, setRead] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  useFailureToast(error, 'hooks/useAppLockSettings.command');
  useFailureToast(readFailed, 'hooks/useAppLockSettings.read');
  const [refresh, setRefresh] = useState(0);
  const pending = useRef(false);
  const { gManageDevice } = useContext(GlobalStateContext);
  const cloud = useBleSnapshot(deviceUUID);
  const appOnly = useAppOnlyNotice();
  if (connected) cached.current = native.settings || {};
  // Last cloud values are only shown while disconnected; once connected the device is the only source.
  const settings = { ...(connected ? {} : cloud?.settings), ...read, ...cached.current, ...native?.settings };
  // SS2's autolock value is queried; OS3 settings are supplied in the snapshot.
  if (settings.autoLockSeconds === undefined) settings.autoLockSeconds = read.autoLockSeconds;
  const device = gManageDevice?.companyDevices.find(
    (item) => item.deviceUUID?.toUpperCase() === deviceUUID.toUpperCase()
  );
  const position =
    device?.stateInfo?.wm2State === true && Number.isFinite(device.stateInfo.position)
      ? Math.round((device.stateInfo.position * 360) / 1024)
      : undefined;
  const lastPosition = position ?? cloud?.settings?.position;
  if (!connected && !Number.isFinite(settings.position)) settings.position = lastPosition;
  useEffect(() => {
    let active = true;
    setReadFailed(false);
    if (connected)
      requestNative('lockSettings', { deviceUUID, operation: 'read' })
        .then(({ data }) => {
          rememberBleSnapshot(deviceUUID, 'settings', data);
          if (active) setRead(data);
        })
        .catch((e) => {
          if (active) setReadFailed(failureReason(e));
        });
    return () => {
      active = false;
    };
  }, [deviceUUID, connected, refresh]);
  const command = async (operation, value, { throwOnError = false } = {}) => {
    const ready =
      connected && (!throwOnError || deviceService.getSnapshot()[deviceUUID.toUpperCase()]?.bleConnected === true);
    if (pending.current || !ready) {
      if (throwOnError) throw new Error(pending.current ? 'DEVICE_BUSY' : 'BLE_DISCONNECTED');
      return null;
    }
    pending.current = true;
    setBusy(true);
    setError(false);
    try {
      const { data } = await requestNative(operation === 'toggle' ? 'command' : 'lockSettings', {
        deviceUUID,
        operation,
        value,
      });
      if (operation !== 'toggle') {
        if (throwOnError) {
          const setting = lockSettings[operation];
          if (setting && data?.[setting.field] !== value) throw new Error(setting.error);
        }
        cached.current = { ...cached.current, ...data };
        setRead((previous) => ({ ...previous, ...data }));
        rememberBleSnapshot(deviceUUID, 'settings', data);
      }
      return data || {};
    } catch (e) {
      if (throwOnError) throw e;
      setError(failureReason(e));
      return null;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  if (!isAppHome) {
    return {
      settings: {
        ...cloud?.settings,
        position: lastPosition,
        productType: biz3utils.getProductTypeFromModelName(device?.deviceModel),
      },
      connected: true,
      busy: false,
      readFailed: false,
      readOnly: true,
      command: async () => {
        appOnly();
        return null;
      },
      retryRead: () => {},
    };
  }
  return { settings, connected, busy, readFailed, command, retryRead: () => setRefresh((n) => n + 1) };
}
