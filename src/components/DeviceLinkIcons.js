import BluetoothIcon from '@mui/icons-material/Bluetooth';
import WifiIcon from '@mui/icons-material/Wifi';
import { ios } from '@/theme/appHomeStyle';
import { hubReachable } from '@/services/peripheralSettings';

const statusColor = (on) => (on ? ios.strongLabel : ios.tertiaryLabel);

/** 设备的两条通道：蓝牙（APP 与设备）、WiFi（设备经 Hub 到云端）。连着是深色，没连是浅色。
 *  native：deviceService 快照里这台设备的那一项；浏览器里没有，就不画蓝牙。 */
export default function DeviceLinkIcons({ native, device }) {
  return (
    <>
      {native?.showBle && <BluetoothIcon sx={{ fontSize: 19, color: statusColor(native.bleConnected) }} />}
      <WifiIcon sx={{ fontSize: 20, color: statusColor(hubReachable(device)) }} />
    </>
  );
}
