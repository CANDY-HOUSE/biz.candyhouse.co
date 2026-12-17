import { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Box } from '@mui/material';
import { PATHS, routeOf } from '@/routes/manifest';
import deferredComponent from '@/components/deferredComponent';
import FactoryInfoDetail from '@/pages/biz/devices/factory-info';
import UpgradeSSMFirmware from '@/components/biz/device/UpgradeSSMFirmware';
import DeviceUserList from './DeviceUserList';
import MobileBatteryChart from './MobileBatteryChart';
import MobileDeviceModifyName from './MobileDeviceModifyName';
import MobileDeviceShareQRCode from './MobileDeviceShareQRCode';
import { groupedSurfaceSx, pageHostSx, surfaceSx } from './SettingsGroup';
import { ios } from '@/theme/appHomeStyle';
import { SettingsSubPageContext } from './settingsSubPage';
import AppLockAngle from './AppLockAngle';
import AppBotScript from './AppBotScript';
import AppCredentials from './AppCredentials';
import IrTypeList from '@/pages/personal/devices/wifi-module/ir/ir-type-list';
import Learn from '@/pages/personal/devices/wifi-module/ir/learn';
import RemoteAir from '@/pages/personal/devices/wifi-module/ir/remote-air';
import RemoteList from '@/pages/personal/devices/wifi-module/ir/remote-list';
import RemoteMatch from '@/pages/personal/devices/wifi-module/ir/remote-match';
import RemoteNonAir from '@/pages/personal/devices/wifi-module/ir/remote-non-air';

const Cards = deferredComponent(() => import('@biz/access-control/cards/cards'));
const Passwords = deferredComponent(() => import('@biz/access-control/password/passwords'));
const PasswordDetails = deferredComponent(() => import('@biz/access-control/password/passworddetails'));
const CardDetails = deferredComponent(() => import('@biz/cards/details/carddetails'));

const pages = {
  [PATHS.deviceSetting.user]: DeviceUserList,
  [PATHS.deviceSetting.rename]: MobileDeviceModifyName,
  [PATHS.deviceSetting.share]: MobileDeviceShareQRCode,
  [PATHS.deviceSetting.batteryTrend]: MobileBatteryChart,
  [PATHS.deviceSetting.factoryInfo]: FactoryInfoDetail,
  [PATHS.hub.ssmUpgrade]: UpgradeSSMFirmware,
  [PATHS.accessControl.cards]: Cards,
  [PATHS.accessControl.passwords]: Passwords,
  [PATHS.accessControl.passwordDetails]: PasswordDetails,
  [PATHS.cards.details]: CardDetails,
  [PATHS.deviceSetting.angle]: AppLockAngle,
  [PATHS.deviceSetting.botScript]: AppBotScript,
  [PATHS.deviceSetting.credentials]: AppCredentials,
  [PATHS.ir.type]: IrTypeList,
  [PATHS.ir.remotes]: RemoteList,
  [PATHS.ir.air]: RemoteAir,
  [PATHS.ir.nonAir]: RemoteNonAir,
  [PATHS.ir.match]: RemoteMatch,
  [PATHS.ir.learn]: Learn,
};

// Wraps a device's settings in the PC detail panel; pages open here one level at a time and back returns a level.
export default function SettingsSubPageHost({ children }) {
  const request = useLocation().state?.assistantRequest;
  const [stack, setStack] = useState([]);
  // 只有新的助理導覽會取代面板子頁。重新點選同一台裝置時，路由 key 也會改變。
  const page = stack[stack.length - 1];
  if (page && request && page.request !== request) setStack([]);
  const value = useMemo(
    () => ({
      page,
      open: (pathname, search, state) =>
        setStack((current) => [...current, { request, pathname, params: new URLSearchParams(search), state }]),
      close: () => setStack((current) => current.slice(0, -1)),
      replaceParams: (params) =>
        setStack((current) => [
          ...current.slice(0, -1),
          { ...current[current.length - 1], params: new URLSearchParams(params) },
        ]),
    }),
    [page, request]
  );
  const Page = page && pages[page.pathname];
  return (
    <SettingsSubPageContext.Provider value={value}>
      {Page ? (
        <Box
          sx={{
            height: '100%',
            overflow: 'auto',
            ...pageHostSx,
            // 和 Layout 同一個判斷：路由標了 grouped 的頁面在灰底上
            ...(routeOf(page.pathname)?.grouped ? groupedSurfaceSx : surfaceSx(ios.card)),
          }}
        >
          <Page key={stack.length} />
        </Box>
      ) : (
        children
      )}
    </SettingsSubPageContext.Provider>
  );
}
