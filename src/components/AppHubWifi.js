import { useRef, useState, useSyncExternalStore } from 'react';
import { Box, Drawer, IconButton, List, ListItemButton, ListItemIcon, ListItemText, Typography } from '@mui/material';
import { Close, Wifi, Wifi1Bar, Wifi2Bar } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { deviceService } from '@/services/deviceService';
import { lockSettingsInteraction } from './lockSettingsInteraction';
import AppRefreshIndicator from './AppRefreshIndicator';
import { failureReason, logOperationFailure } from '@/services/operationFailure';
import { Sheet, SheetField, sheetCardSx } from './Sheet';
import { useFailureToast, useOperationFailed } from '@/hooks/useFailureToast';
import BleStatusBar from './BleStatusBar';

export default function AppHubWifi({ deviceUUID, onClose, connectAfterPassword = false }) {
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();
  const devices = useSyncExternalStore(deviceService.subscribe, deviceService.getSnapshot);
  const device = devices[deviceUUID.toUpperCase()];
  const networks = [...(device?.hub?.wifiScan || [])].sort((a, b) => b.rssi - a.rssi);
  const scanning = !!device?.hub?.wifiScanning;
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [password, setPassword] = useState('');
  const [failed, setFailed] = useState(false);
  useFailureToast(failed || !!device?.hub?.wifiScanFailed, 'components/AppHubWifi');
  const [pullDistance, setPullDistance] = useState(0);
  const pull = useRef(null);
  const scanPending = useRef(false);
  const request = (operation, data = {}) => deviceService.request('hubSettings', { deviceUUID, operation, ...data });
  const scan = async () => {
    if (busy || scanning || scanPending.current || !device?.bleConnected) return;
    scanPending.current = true;
    setFailed(false);
    try {
      await request('scan', { refresh: true });
    } catch (e) {
      setFailed(failureReason(e));
    } finally {
      scanPending.current = false;
    }
  };
  const connect = async () => {
    if (busy || !device?.bleConnected) return;
    setBusy(true);
    try {
      await request('password', { password });
      // WM2 replies only after trying the AP; close now and leave the result to the network status.
      if (connectAfterPassword)
        request('connectWifi').catch(() =>
          logOperationFailure('components/AppHubWifi.connectWifi', 'hubWifi.connectFailed')
        );
      onClose();
    } catch (e) {
      operationFailed('components/AppHubWifi.password', e);
    } finally {
      setBusy(false);
    }
  };
  // The settings page owns scanning; this drawer subscribes and can explicitly refresh.
  return (
    <Drawer
      anchor="bottom"
      open
      onClose={() => !busy && onClose()}
      PaperProps={{ sx: { height: 'calc(100dvh - 8px)', borderRadius: '30px 30px 0 0', ...lockSettingsInteraction } }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 50, px: 1 }}>
        <Box sx={{ width: 40 }} />
        <Typography sx={{ flex: 1, textAlign: 'center', fontSize: 17, fontWeight: 600 }}>
          {t('hubWifi.title')}
        </Typography>
        <IconButton disabled={busy} onClick={onClose} aria-label={t('hubWifi.close')}>
          <Close />
        </IconButton>
      </Box>
      <BleStatusBar deviceUUID={deviceUUID} top={0} />
      <AppRefreshIndicator distance={pullDistance} refreshing={scanning} />
      <Box
        sx={{ flex: 1, overflowY: 'auto', overscrollBehavior: 'contain' }}
        onTouchStart={(e) => {
          setPullDistance(0);
          pull.current =
            !busy && !scanning && device?.bleConnected && e.currentTarget.scrollTop === 0 && e.touches.length === 1
              ? { x: e.touches[0].clientX, y: e.touches[0].clientY, distance: 0 }
              : null;
        }}
        onTouchMove={(e) => {
          if (!pull.current) return;
          const dy = e.touches[0].clientY - pull.current.y;
          const dx = Math.abs(e.touches[0].clientX - pull.current.x);
          if (e.touches.length !== 1 || dy < 0 || dx > Math.max(12, dy) || e.currentTarget.scrollTop > 0) {
            pull.current = null;
            setPullDistance(0);
            return;
          }
          pull.current.distance = Math.min(dy, 100);
          setPullDistance(pull.current.distance);
        }}
        onTouchCancel={() => {
          pull.current = null;
          setPullDistance(0);
        }}
        onTouchEnd={() => {
          if (pull.current?.distance >= 70) scan();
          pull.current = null;
          setPullDistance(0);
        }}
      >
        <List disablePadding>
          {networks.map(({ ssid, rssi }) => {
            const Signal = rssi > -50 ? Wifi : rssi > -70 ? Wifi2Bar : Wifi1Bar;
            return (
              <ListItemButton
                key={ssid}
                sx={{
                  height: 60,
                  '&::after': {
                    content: '""',
                    position: 'absolute',
                    left: 16,
                    right: 0,
                    bottom: 0,
                    borderBottom: '1px solid',
                    borderColor: 'divider',
                  },
                }}
                disabled={busy || !device?.bleConnected}
                onClick={async () => {
                  setBusy(true);
                  setFailed(false);
                  try {
                    await request('ssid', { ssid });
                    setSelected(ssid);
                    setPassword('');
                  } catch (e) {
                    setFailed(failureReason(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <ListItemIcon sx={{ minWidth: 40 }}>
                  <Signal sx={{ color: 'primary.main' }} />
                </ListItemIcon>
                <ListItemText primary={ssid} primaryTypographyProps={{ noWrap: true }} />
              </ListItemButton>
            );
          })}
        </List>
      </Box>
      <Typography sx={{ textAlign: 'center', p: 1, pb: 'max(8px, env(safe-area-inset-bottom))' }}>
        {t('hubWifi.refresh')}
      </Typography>
      <Sheet
        open={selected !== null}
        title={selected || ''}
        busy={busy}
        canConfirm={!!device?.bleConnected}
        confirmLabel={t('bizui.common.confirm')}
        onClose={() => setSelected(null)}
        onConfirm={connect}
      >
        <Box sx={sheetCardSx}>
          <SheetField
            autoFocus
            label={t('pages.sesameAccessControlDevice.index.WiFiPWD')}
            placeholder={t('hubWifi.password')}
            inputProps={{ autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false }}
            value={password}
            disabled={busy}
            onChange={setPassword}
            onEnter={connect}
          />
        </Box>
      </Sheet>
    </Drawer>
  );
}
