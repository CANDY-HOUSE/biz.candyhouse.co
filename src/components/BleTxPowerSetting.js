import { requestNative, notifyNative } from '@/services/appBridge';
import { useContext, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { deviceService, isAppHome } from '@/services/deviceService';
import { useAppOnlyNotice, useBleSnapshot } from '@/hooks/useBleSnapshot';
import { lockSettingsInteraction } from './lockSettingsInteraction';
import SettingsGroup from './SettingsGroup';
import SliderSetting from './SliderSetting';
import useAssistantControl from '@/hooks/useAssistantControl';
import useSliderWrite from '@/hooks/useSliderWrite';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { bluetoothPowerRange } from '@/services/peripheralSettings';

// BLE transmit power of a lock, bot or BLE peripheral: one slider row with a note below the card on when to raise it.
// Sits in the main settings, right above "remove device". The APP reads and writes it over Bluetooth;
// elsewhere it shows the latest value the cloud knows and points to the APP.
export default function BleTxPowerSetting({ deviceUUID, settingsAction = 'lockSettings', ready = true }) {
  const { t } = useTranslation();
  const { setSnackbarValue } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const devices = useSyncExternalStore(deviceService.subscribe, deviceService.getSnapshot);
  const native = devices[deviceUUID.toUpperCase()];
  const cloud = useBleSnapshot(deviceUUID);
  const appOnly = useAppOnlyNotice();
  const txPower = isAppHome && native?.bleConnected ? native.settings?.bleTxPower : cloud?.settings?.bleTxPower;
  const unsupported = txPower === undefined;
  const power = useSliderWrite(
    deviceUUID,
    txPower ?? bluetoothPowerRange.min,
    isAppHome && !!native?.bleConnected && !unsupported,
    (value) => requestNative(settingsAction, { deviceUUID, operation: 'txPower', value }),
    (error) => operationFailed('components/BleTxPowerSetting.error', error)
  );
  const row = useAssistantControl('bluetoothPower', deviceUUID, power.value, ready ? power.save : null, power.editing);
  return (
    <SettingsGroup footer={t('lockExtras.txPowerHint')} sx={lockSettingsInteraction} cardSx={{ overflow: 'visible' }}>
      <SliderSetting
        rowRef={row}
        label={t('lockExtras.txPower')}
        valueText={unsupported ? '—' : `${power.value} dBm`}
        {...bluetoothPowerRange}
        step={1}
        value={power.value}
        disabled={isAppHome && !native?.bleConnected}
        onChange={(_, value) => {
          if (!isAppHome || unsupported) return;
          if (value !== power.value) notifyNative('haptic');
          power.preview(value);
        }}
        onChangeCommitted={(_, value) => {
          if (!isAppHome) appOnly();
          else if (unsupported) setSnackbarValue({ open: true, msg: t('peripheral.unsupported') });
          else power.commit(value);
        }}
      />
    </SettingsGroup>
  );
}
