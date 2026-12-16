import { useEffect, useState } from 'react';
import {
  Button,
  Divider,
  ListItem,
  ListItemButton,
  ListItemText,
  Switch,
  Typography,
  SvgIcon,
  Box,
} from '@mui/material';
import { SvgArrow } from '@/assets/svg/svgLock';
import { lockSettingsInteraction } from './lockSettingsInteraction';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { useAppLockSettings } from '@/hooks/useAppLockSettings';
import useAssistantControl from '@/hooks/useAssistantControl';
import { autoLockSeconds, hasSensorLock, sensorLockSeconds } from '@/services/appLockSettings';
import LockSettingWheel from './LockSettingWheel';
import { PATHS } from '@/routes/manifest';
import { useSettingsNavigate } from '@/components/settingsSubPage';

const seconds = [0, ...autoLockSeconds];

export default function AppLockSettings({ deviceUUID, deviceModel }) {
  const { t } = useTranslation();
  const navigate = useSettingsNavigate();
  const location = useLocation();
  const { settings, connected, busy, readFailed, readOnly, retryRead, command } = useAppLockSettings(deviceUUID);
  const [sensorOpen, setSensorOpen] = useState(false);
  const [autoOpen, setAutoOpen] = useState(false);
  const [enabling, setEnabling] = useState(false);
  useEffect(() => {
    if (!connected) {
      setSensorOpen(false);
      setAutoOpen(false);
      setEnabling(false);
    }
  }, [connected]);
  const duration = (value) =>
    value === 65535
      ? t('lockSettings.immediate')
      : value === 0
        ? t('lockSettings.off')
        : value >= 3600
          ? t('lockSettings.hours', { count: value / 3600 })
          : value >= 60
            ? t('lockSettings.minutes', { count: value / 60 })
            : t('lockSettings.seconds', { count: value });
  const choose = async (operation, value, options) => {
    const result = await command(operation, value, options);
    if (result) {
      if (operation === 'sensorLock') setSensorOpen(false);
      else {
        setAutoOpen(false);
        setEnabling(false);
      }
    }
    return result;
  };
  const autoReady = connected && !busy && settings.autoLockSeconds !== undefined;
  const autoRow = useAssistantControl(
    'autoLock',
    deviceUUID,
    settings.autoLockSeconds,
    autoReady && !readOnly ? (value) => choose('autoLock', value, { throwOnError: true }) : null
  );
  const sensorReady = connected && !busy && settings.sensorLockSeconds !== undefined;
  const sensorRow = useAssistantControl(
    'sensorLock',
    deviceUUID,
    settings.sensorLockSeconds,
    hasSensorLock(deviceModel) && sensorReady && !readOnly
      ? (value) => choose('sensorLock', value, { throwOnError: true })
      : null
  );
  const autoEnabled = enabling || settings.autoLockSeconds > 0;
  return (
    <Box sx={lockSettingsInteraction}>
      <ListItemButton onClick={() => navigate({ pathname: PATHS.deviceSetting.angle, search: location.search })}>
        <ListItemText primary={t('pages.sesameAccessControlDevice.index.SetAngle')} />
        <SvgIcon component={SvgArrow} />
      </ListItemButton>
      <Divider variant="middle" sx={{ opacity: 0.4 }} />
      {hasSensorLock(deviceModel) && (
        <>
          <ListItemButton
            ref={sensorRow}
            aria-disabled={!sensorReady}
            onClick={() => {
              if (readOnly) command('sensorLock');
              else if (sensorReady) setSensorOpen(!sensorOpen);
            }}
          >
            <ListItemText primary={t('pages.sesameAccessControlDevice.index.LockWithOpenSensor')} />
            <Typography sx={{ color: 'title.other' }}>
              {settings.sensorLockSeconds === undefined ? '—' : duration(settings.sensorLockSeconds)}
            </Typography>
          </ListItemButton>
          {sensorOpen && (
            <LockSettingWheel
              title={t('pages.sesameAccessControlDevice.index.LockWithOpenSensor')}
              values={sensorLockSeconds}
              value={settings.sensorLockSeconds}
              label={duration}
              disabled={busy || !connected}
              onChange={(value) => choose('sensorLock', value)}
            />
          )}
          <Divider variant="middle" sx={{ opacity: 0.4 }} />
        </>
      )}
      <ListItem ref={autoRow}>
        <ListItemText primary={t('pages.sesameAccessControlDevice.index.AutoLockCountdown')} />
        {readFailed && settings.autoLockSeconds === undefined && (
          <Button onClick={retryRead}>{t('bizui.common.retry')}</Button>
        )}
        {settings.autoLockSeconds > 0 && (
          <Button
            disabled={!connected || busy}
            sx={{ color: 'title.other', minWidth: 0 }}
            onClick={() => (readOnly ? command('autoLock') : setAutoOpen(!autoOpen))}
          >
            {duration(settings.autoLockSeconds)}
          </Button>
        )}
        <Switch
          checked={autoEnabled}
          disabled={!autoReady}
          inputProps={{ 'aria-label': t('pages.sesameAccessControlDevice.index.AutoLockCountdown') }}
          onChange={(_, checked) => {
            if (readOnly) command('autoLock');
            else if (checked) {
              setEnabling(true);
              setAutoOpen(true);
            } else if (settings.autoLockSeconds > 0) choose('autoLock', 0);
            else {
              setAutoOpen(false);
              setEnabling(false);
            }
          }}
        />
      </ListItem>
      {autoOpen && (
        <LockSettingWheel
          title={t('pages.sesameAccessControlDevice.index.AutoLockCountdown')}
          values={seconds}
          value={settings.autoLockSeconds ?? 0}
          label={duration}
          disabled={busy || !connected}
          onChange={(value) => choose('autoLock', value)}
        />
      )}
      <Divider variant="middle" sx={{ opacity: 0.4 }} />
    </Box>
  );
}
