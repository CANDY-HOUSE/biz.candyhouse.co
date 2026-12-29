import { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { normalizeLanguage } from '@/i18n';
import { Box, ThemeProvider } from '@mui/material';
import { onNativeEvent, requestNative } from '@/services/appBridge';
import { themeFor } from '@/theme/theme';
import { useAppearance } from '@/theme/appearance';
import SesameDeviceList, { DevicesEmpty } from './personal/SesameDeviceList';
import { deviceService } from '@/services/deviceService';
import { guestHadNoDevices } from '@/services/guestDevices';
import useSearch from '@/hooks/useSearch';
import { failureReason, reportFailure } from '@/services/operationFailure';

// Share only within this bootstrap lifetime, so session initialization does not clear the local list.
export const AppOfflineStateContext = createContext(null);

// This screen has no cloud session and sends no cloud commands or pending uploads.
export default function AppOfflineDevices({ retry, connecting }) {
  const { i18n } = useTranslation();
  const appearance = useAppearance();
  const retryRef = useRef(retry);
  const connectingRef = useRef(connecting);
  retryRef.current = retry;
  connectingRef.current = connecting;
  useEffect(() => {
    let retrying = false;
    let lastFailure = null;
    const reconnect = async () => {
      if (!navigator.onLine || document.hidden || connectingRef.current || retrying) return;
      retrying = true;
      try {
        await retryRef.current();
        lastFailure = null;
      } catch (error) {
        const reason = failureReason(error);
        // Retried every 15 seconds while it keeps failing: the same failure is reported once.
        if (lastFailure !== reason) {
          lastFailure = reason;
          reportFailure('components/AppOfflineDevices.reconnect', error);
        }
      } finally {
        retrying = false;
      }
    };
    window.addEventListener('online', reconnect);
    document.addEventListener('visibilitychange', reconnect);
    const off = onNativeEvent(({ type }) => {
      if (type === 'resume') reconnect();
    });
    const timer = window.setInterval(reconnect, 15000);
    return () => {
      window.removeEventListener('online', reconnect);
      document.removeEventListener('visibilitychange', reconnect);
      window.clearInterval(timer);
      off();
    };
  }, []);
  const { devices, setDevices } = useContext(AppOfflineStateContext);
  const offlineDevices = useMemo(
    () => (devices || []).map((device) => ({ ...device, stateInfo: { wm2State: false } })),
    [devices]
  );
  const { rows: visibleDevices, setQuery } = useSearch(offlineDevices, (device) => device.deviceName);
  useEffect(() => {
    let active = true;
    const refreshDevices = () =>
      requestNative('offlineDevices')
        .then(({ data }) => {
          if (!active) return;
          setDevices(data.devices);
          if (data.language) i18n.changeLanguage(normalizeLanguage(data.language) || 'en');
        })
        .catch((error) => {
          if (active) reportFailure('components/AppOfflineDevices.loadDevices', error);
        });
    const off = onNativeEvent(({ type, data }) => {
      if (type === 'resume') refreshDevices();
      if (type === 'snapshot') deviceService.receiveSnapshot(data);
    });
    refreshDevices();
    return () => {
      active = false;
      off();
    };
  }, [i18n, setDevices]);
  return (
    <ThemeProvider theme={themeFor(appearance)}>
      <Box sx={{ width: '100%' }}>
        {devices?.length ? (
          <SesameDeviceList devices={visibleDevices} callSearch={setQuery} localOnly />
        ) : (
          // No local key to show: a spinner while the cloud list can still arrive, the hint when it cannot
          // or when this guest had no device last time.
          <DevicesEmpty loading={navigator.onLine && !(devices && guestHadNoDevices())} />
        )}
      </Box>
    </ThemeProvider>
  );
}
