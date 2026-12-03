import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { bleStatusText } from '@/services/blePresentation';
import { deviceService } from '@/services/deviceService';
import StatusBar from './StatusBar';

/** Sticks right below the page's sticky PageHeader; pass top 0 when the header is outside the scroll area. */
export default function BleStatusBar({ deviceUUID, bluetoothOff, top }) {
  const devices = useSyncExternalStore(deviceService.subscribe, deviceService.getSnapshot);
  const device = devices[deviceUUID?.toUpperCase()];
  const { t } = useTranslation();
  return <StatusBar text={bleStatusText(device, bluetoothOff ?? device?.bluetoothOff, t)} top={top} />;
}
