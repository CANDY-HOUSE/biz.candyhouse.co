import { requestNative, notifyNative } from '@/services/appBridge';
import { useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { deviceService, isAppHome } from '@/services/deviceService';
import { useAppOnlyNotice, useBleSnapshot } from '@/hooks/useBleSnapshot';
import { lockSettingsInteraction } from './lockSettingsInteraction';
import SettingsGroup from './SettingsGroup';
import SliderSetting from './SliderSetting';
import { useOperationFailed } from '@/hooks/useFailureToast';

const MIN_DBM = -4;
const MAX_DBM = 20;

// BLE transmit power of a lock, bot or BLE peripheral: one slider row with a note below the card on when to raise it.
// Sits in the main settings, right above "remove device". The APP reads and writes it over Bluetooth;
// elsewhere it shows the latest value the cloud knows and points to the APP.
export default function BleTxPowerSetting({ deviceUUID, settingsAction = 'lockSettings' }) {
  const { t } = useTranslation();
  const { setSnackbarValue } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const devices = useSyncExternalStore(deviceService.subscribe, deviceService.getSnapshot);
  const native = devices[deviceUUID.toUpperCase()];
  const cloud = useBleSnapshot(deviceUUID);
  const appOnly = useAppOnlyNotice();
  const txPower = isAppHome && native?.bleConnected ? native.settings?.bleTxPower : cloud?.settings?.bleTxPower;
  const unsupported = txPower === undefined;
  const [power, setPower] = useState(MIN_DBM);
  useEffect(() => {
    setPower(txPower ?? MIN_DBM);
  }, [deviceUUID, txPower]);
  const error = (e) => operationFailed('components/BleTxPowerSetting.error', e);
  return (
    <SettingsGroup footer={t('lockExtras.txPowerHint')} sx={lockSettingsInteraction} cardSx={{ overflow: 'visible' }}>
      <SliderSetting
        label={t('lockExtras.txPower')}
        valueText={unsupported ? '—' : `${power ?? MIN_DBM} dBm`}
        min={MIN_DBM}
        max={MAX_DBM}
        step={1}
        value={power ?? MIN_DBM}
        disabled={isAppHome && !native?.bleConnected}
        onChange={(_, value) => {
          if (!isAppHome || unsupported) return;
          if (value !== power) notifyNative('haptic');
          setPower(value);
        }}
        onChangeCommitted={(_, value) => {
          if (!isAppHome) appOnly();
          else if (unsupported) setSnackbarValue({ open: true, msg: t('peripheral.unsupported') });
          else
            requestNative(settingsAction, { deviceUUID, operation: 'txPower', value }).catch((e) => {
              error(e);
              setPower(txPower ?? MIN_DBM);
            });
        }}
      />
    </SettingsGroup>
  );
}
