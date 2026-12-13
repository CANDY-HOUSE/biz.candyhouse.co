import { requestNative, notifyNative } from '@/services/appBridge';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { deviceService, isAppHome } from '@/services/deviceService';
import { failureReason } from '@/services/operationFailure';
import { useOperationFailed } from './useFailureToast';

export default function usePeripheralSettings(deviceUUID, wifi = false) {
  const devices = useSyncExternalStore(deviceService.subscribe, deviceService.getSnapshot);
  const native = devices[deviceUUID?.toUpperCase()];
  const session = useMemo(() => `settings_${Date.now()}_${Math.random()}`, [deviceUUID]);
  const [ready, setReady] = useState(false);
  const operationFailed = useOperationFailed();
  useEffect(() => {
    if (!isAppHome || !native || !deviceUUID) return;
    let active = true;
    let timer;
    let reported;
    const action = wifi ? 'hubSettings' : 'peripheralSettings';
    const watch = () =>
      requestNative(action, { deviceUUID, operation: 'watch', session })
        .then(() => {
          if (active) setReady(true);
        })
        .catch((e) => {
          if (!active) return;
          const reason = failureReason(e);
          // Retried every second while it keeps failing: the same failure is reported once.
          if (reported !== reason) {
            reported = reason;
            operationFailed('hooks/usePeripheralSettings.watch', e);
          }
          timer = setTimeout(watch, 1000);
        });
    watch();
    return () => {
      active = false;
      clearTimeout(timer);
      setReady(false);
      notifyNative(action, { deviceUUID, operation: 'unwatch', session });
    };
  }, [deviceUUID, !!native, session, wifi]);
  const request = (operation, extra = {}) =>
    requestNative('peripheralSettings', { deviceUUID, session, operation, ...extra });
  return { native, session, request, ready };
}
