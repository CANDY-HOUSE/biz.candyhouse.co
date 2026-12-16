import { notifyNative } from '@/services/appBridge';
import { useContext, useEffect, useRef, useState } from 'react';
import { Box, Button, ButtonBase, Typography } from '@mui/material';
import { useSettingsBack, useSettingsSearchParams } from './settingsSubPage';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { isAppHome } from '@/services/deviceService';
import { useOperationFailed } from '@/hooks/useFailureToast';
import useAssistantControl from '@/hooks/useAssistantControl';
import { sensorIntervals } from '@/services/appLockSettings';
import { useAppLockSettings } from '@/hooks/useAppLockSettings';
import LockSettingWheel from './LockSettingWheel';
import LockCalibrationGraphic from './LockCalibrationGraphic';
import { lockSettingsInteraction } from './lockSettingsInteraction';
import BleStatusBar from './BleStatusBar';
import PageHeader from './PageHeader';
import locked from '@/assets/lock-settings/locked.svg';
import unlocked from '@/assets/lock-settings/unlocked.svg';
import { ios, hairline } from '@/theme/appHomeStyle';
import { groupCardSx, groupLabelSx, screenPageSx } from './SettingsGroup';
import { cloudCallback } from '@/services/cloudCallback';

const rowSx = {
  width: '100%',
  minHeight: 52,
  position: 'relative',
  justifyContent: 'flex-start',
  gap: '14px',
  px: '16px',
  py: '8px',
  fontSize: 17,
  color: ios.label,
  textAlign: 'left',
  '&:active': { bgcolor: ios.pressed },
  '&:not(:last-child)::after': {
    content: '""',
    position: 'absolute',
    left: 60,
    right: 0,
    bottom: 0,
    height: '1px',
    borderBottom: hairline,
  },
};
const groupSx = { ...groupCardSx, mx: '16px' };

export default function AppLockAngle() {
  const [params] = useSettingsSearchParams();
  return <LockAngle key={params.get('deviceUUID')} deviceUUID={params.get('deviceUUID') || ''} />;
}
function LockAngle({ deviceUUID }) {
  const { t } = useTranslation();
  const back = useSettingsBack();
  const { gManageDevice, setSnackbarValue } = useContext(GlobalStateContext);
  const { settings, connected, busy, readOnly, command } = useAppLockSettings(deviceUUID);
  const [frequencyOpen, setFrequencyOpen] = useState(false);
  const [pendingModel, setPendingModel] = useState(null);
  const [syncFailed, setSyncFailed] = useState(false);
  const operationFailed = useOperationFailed();
  const [syncing, setSyncing] = useState(false);
  const hold = useRef(null);
  const longPressed = useRef(false);
  const wheel = useRef(null);
  useEffect(() => () => clearTimeout(hold.current), []);
  useEffect(() => {
    if (!connected) setFrequencyOpen(false);
  }, [connected]);
  useEffect(() => {
    if (frequencyOpen) wheel.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [frequencyOpen]);
  const frequency = (ms) =>
    ms === 0 ? t('lockSettings.stopped') : t('lockSettings.hertz', { count: Math.round(1000 / ms) });
  const disabled = !connected || busy || syncing;
  const setIntervalValue = async (value, options) => {
    const result = await command('sensorInterval', value, options);
    if (result) setFrequencyOpen(false);
    return result;
  };
  const frequencyRow = useAssistantControl(
    'sensorInterval',
    deviceUUID,
    settings.sensorInterval,
    !disabled && !readOnly && settings.sensorInterval !== undefined
      ? (value) => setIntervalValue(value, { throwOnError: true })
      : null
  );
  // All entries stay visible; firmware without the capability answers with Coming soon.
  const coming = () => setSnackbarValue({ open: true, msg: t('bizui.credential.comingSoon'), severity: 'info' });
  const syncModel = async (model) => {
    setSyncing(true);
    setSyncFailed(false);
    try {
      const device = gManageDevice.companyDevices.find((d) => d.deviceUUID?.toUpperCase() === deviceUUID.toUpperCase());
      if (!device) throw new Error('Device unavailable');
      const updated = { ...device, deviceModel: model };
      await cloudCallback((cb) => gManageDevice.addSesameDevicesToBiz3([updated], cb));
      gManageDevice.updateDeviceState(updated);
      setPendingModel(null);
      setSyncFailed(false);
    } catch (e) {
      setSyncFailed(true);
      operationFailed('components/AppLockAngle.syncModel', e);
    } finally {
      setSyncing(false);
    }
  };
  const changeMode = async () => {
    if (![21, 32].includes(settings.productType)) return;
    if (isAppHome) notifyNative('haptic', { duration: 100 });
    const data = await command('slidingMode');
    if (data) {
      setPendingModel(data.deviceModel);
      await syncModel(data.deviceModel);
    }
  };
  const calibration = (operation, text, src, supported = true) => (
    <ButtonBase disabled={disabled} onClick={() => (supported ? command(operation) : coming())} sx={rowSx}>
      <Box sx={{ width: 30, flexShrink: 0, display: 'flex', justifyContent: 'center' }}>
        {src ? (
          <Box component="img" src={src} alt="" sx={{ width: 24, height: 24 }} />
        ) : (
          <Box sx={{ height: 28, borderLeft: '2px dashed #999' }} />
        )}
      </Box>
      <Box component="span">{text}</Box>
    </ButtonBase>
  );
  return (
    <Box
      sx={{
        ...lockSettingsInteraction,
        ...screenPageSx,
        color: ios.label,
      }}
    >
      <PageHeader onBack={back} title={t('pages.sesameAccessControlDevice.index.SetAngle')} />
      <BleStatusBar deviceUUID={deviceUUID} />
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', pb: '30px', overscrollBehavior: 'contain' }}>
        <Typography sx={{ mt: 2, px: 2, textAlign: 'center', fontSize: 17, color: ios.secondaryLabel }}>
          {t('lockSettings.configure')}
        </Typography>
        <Box sx={{ mt: 2 }}>
          <LockCalibrationGraphic
            settings={settings}
            disabled={disabled}
            onClick={() => {
              if (isAppHome) notifyNative('haptic', { duration: 100 });
              command('toggle');
            }}
            label={t('pages.sesameAccessControlDevice.index.SetAngle')}
          />
        </Box>
        <Typography sx={{ mt: '-16px', textAlign: 'center', fontSize: 22, fontWeight: 600, color: ios.label }}>
          {Number.isFinite(settings.position) ? `${settings.position}°` : '—'}
        </Typography>
        <Typography
          sx={{
            mt: '24px',
            mb: '16px',
            px: 4,
            textAlign: 'center',
            color: ios.secondaryLabel,
            fontSize: 13,
            whiteSpace: 'pre-line',
          }}
        >
          {t('lockSettings.instructions')}
        </Typography>
        <Box sx={groupSx}>
          {calibration('lockPosition', t('lockSettings.setLocked'), locked)}
          {calibration('unlockPosition', t('lockSettings.setUnlocked'), unlocked)}
          {calibration('switchPoint', t('lockSettings.switchPoint'), null, settings.switchPoint !== undefined)}
        </Box>
        {/* 机型已写进设备、还没同步到云端：留一个重试 */}
        {syncFailed && pendingModel && (
          <Button disabled={disabled} onClick={() => syncModel(pendingModel)}>
            {t('bizui.common.retry')}
          </Button>
        )}
        <Box sx={{ height: 400 }} />
        <Typography sx={{ ...groupLabelSx, mx: '16px', pb: '6px' }}>{t('lockSettings.frequencyHint')}</Typography>
        <Box sx={groupSx}>
          <ButtonBase
            ref={frequencyRow}
            disabled={disabled}
            onClick={() =>
              readOnly
                ? command('sensorInterval')
                : settings.sensorInterval !== undefined
                  ? setFrequencyOpen(!frequencyOpen)
                  : coming()
            }
            sx={{
              ...rowSx,
              justifyContent: 'space-between',
              gap: 2,
              '&:not(:last-child)::after': { ...rowSx['&:not(:last-child)::after'], left: 16 },
            }}
          >
            <Typography sx={{ fontSize: 17 }}>{t('lockSettings.frequency')}</Typography>
            <Typography sx={{ fontSize: 17, color: ios.secondaryLabel }}>
              {settings.sensorInterval !== undefined && frequency(settings.sensorInterval)}
            </Typography>
          </ButtonBase>
          {frequencyOpen && (
            <Box ref={wheel}>
              <LockSettingWheel
                title={t('lockSettings.frequency')}
                values={sensorIntervals}
                value={sensorIntervals.reduce((a, b) =>
                  Math.abs(b - settings.sensorInterval) < Math.abs(a - settings.sensorInterval) ? b : a
                )}
                label={frequency}
                disabled={disabled}
                onChange={setIntervalValue}
              />
            </Box>
          )}
          <ButtonBase
            disabled={disabled}
            onPointerDown={() => {
              longPressed.current = false;
              if (!settings.magnet) return;
              hold.current = setTimeout(() => {
                longPressed.current = true;
                changeMode();
              }, 700);
            }}
            onPointerUp={() => clearTimeout(hold.current)}
            onPointerCancel={() => clearTimeout(hold.current)}
            onPointerLeave={() => clearTimeout(hold.current)}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              if (!settings.magnet) coming();
              else if (!longPressed.current) command('magnet');
            }}
            sx={{
              ...rowSx,
              justifyContent: 'center',
              color: ios.red,
              userSelect: 'none',
            }}
          >
            {t('lockSettings.magnet')}
          </ButtonBase>
        </Box>
      </Box>
    </Box>
  );
}
