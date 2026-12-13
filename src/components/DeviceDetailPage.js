import { usePageBack } from '@/hooks/usePageBack';
import { useContext, useMemo } from 'react';
import { Box, IconButton } from '@mui/material';
import { MoreHoriz } from '@mui/icons-material';
import { createSearchParams, useNavigate, useSearchParams } from 'react-router-dom';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { gConfig } from '@constants/gConfig';
import { gUtils } from '@/utils/gUtils';
import { isAppHome } from '@/services/deviceService';
import { deviceDetailFor } from '@/services/deviceDetail';
import { useNavigateUtils } from '@/hooks/useNavigateUtils';
import { PATHS } from '@/routes/manifest';
import PageHeader from './PageHeader';
import DeviceDetailPanel from './DeviceDetailPanel';
import DeviceHistory from './DeviceHistory';
import DeviceSetting from './DeviceSetting';
import MobileWifiModule from './MobileWifiModule';
import Face3DevicePanel from './vision/Face3DevicePanel';
import { pageHostSx, screenPageSx, surfaceSx } from './SettingsGroup';
import { ios } from '@/theme/appHomeStyle';

// 標題列下面那一格：裝著自己捲動的頁面
const sectionSx = { flex: 1, minHeight: 0, overflow: 'hidden', ...pageHostSx };

const useDeviceQuery = () => {
  const { gManageDevice } = useContext(GlobalStateContext);
  const [searchParams] = useSearchParams();
  const did = searchParams.get('deviceUUID') || '';
  const device = useMemo(
    () => gManageDevice.companyDevices.find((item) => item.deviceUUID?.toUpperCase() === did.toUpperCase()) || {},
    [gManageDevice.companyDevices, did]
  );
  return { did, device, searchParams, deviceName: searchParams.get('deviceName') || '' };
};

// Wider than a phone, every device page is the same sectioned panel the PC list shows beside itself.
const WidePage = () => {
  const back = usePageBack();
  return (
    <Box sx={{ height: 'var(--page-viewport-height)', p: '8px 16px 16px' }}>
      <DeviceDetailPanel onBack={back} />
    </Box>
  );
};

const PhoneLockPage = () => {
  const back = usePageBack();
  const { navigateToDeviceSetting } = useNavigateUtils();
  const { device, deviceName, searchParams } = useDeviceQuery();
  // Hub3 Pro 从履历入口进入，没有锁设置页，不显示「更多」
  const isHub3Pro = (device.deviceModel || searchParams.get('deviceModel')) === gConfig.sesameDeviceModel.hub3_pro;
  return (
    <Box sx={screenPageSx}>
      <PageHeader
        onBack={back}
        // The list carries renames made in device settings; the query keeps the name from entry.
        title={device.deviceName || deviceName}
        action={
          !isHub3Pro && (
            <IconButton onClick={() => navigateToDeviceSetting(device)} disableRipple>
              <MoreHoriz sx={{ color: ios.label }} />
            </IconButton>
          )
        }
      />
      <Box sx={sectionSx}>
        <DeviceHistory />
      </Box>
    </Box>
  );
};

const PhoneRegionPage = () => {
  const navigate = useNavigate();
  const back = usePageBack();
  const { navigateToDeviceSetting } = useNavigateUtils();
  const { did, device, deviceName, searchParams } = useDeviceQuery();
  const isFace3 = (device.deviceModel || searchParams.get('deviceModel')) === gConfig.sesameDeviceModel.sesame_face_3;
  const isOps = gUtils.isOPSModel(device.deviceModel);
  const keyLevel = device.keyLevel ?? searchParams.get('keyLevel');
  const openFace3Setting = () =>
    navigate({
      pathname: PATHS.deviceSetting.index,
      search: createSearchParams({
        deviceUUID: did,
        keyLevel: String(keyLevel ?? ''),
        deviceModel: gConfig.sesameDeviceModel.sesame_face_3,
        deviceName: device.deviceName || deviceName,
      }).toString(),
    });
  return (
    <Box sx={isFace3 ? { ...screenPageSx, ...surfaceSx(ios.card) } : screenPageSx}>
      <PageHeader
        onBack={back}
        title={deviceName}
        action={
          (isOps || isFace3) && (
            <IconButton onClick={() => (isFace3 ? openFace3Setting() : navigateToDeviceSetting(device))} disableRipple>
              <MoreHoriz sx={{ color: ios.label }} />
            </IconButton>
          )
        }
      />
      <Box sx={sectionSx}>
        {isFace3 ? (
          <Box sx={{ height: '100%', overflowY: 'auto' }}>
            <Face3DevicePanel deviceUUID={did} deviceName={device.deviceName || deviceName} keyLevel={keyLevel} />
          </Box>
        ) : isOps ? (
          <DeviceHistory />
        ) : (
          <DeviceSetting showBack={false} />
        )}
      </Box>
    </Box>
  );
};

const PhoneHubPage = () => {
  const back = usePageBack();
  const { deviceName } = useDeviceQuery();
  return (
    <Box sx={screenPageSx}>
      <PageHeader onBack={back} title={deviceName} />
      <Box sx={sectionSx}>
        <MobileWifiModule />
      </Box>
    </Box>
  );
};

const useWide = () => {
  const { gMediaType } = useContext(GlobalStateContext);
  return !isAppHome && !gMediaType.isMobile;
};

export function LockDetailPage() {
  return useWide() ? <WidePage /> : <PhoneLockPage />;
}

export function RegionDetailPage() {
  return useWide() ? <WidePage /> : <PhoneRegionPage />;
}

export function HubDetailPage() {
  const wide = useWide();
  const { gManageDevice } = useContext(GlobalStateContext);
  const { did, searchParams } = useDeviceQuery();
  const model = deviceDetailFor(did, gManageDevice.deviceStatus, gManageDevice.companyDevices).deviceModel;
  // The APP Hub page and WM2 draw their own header so the Wi-Fi drawer can cover it.
  if (isAppHome || model === 'wm_2' || searchParams.get('deviceModel') === 'wm_2') return <MobileWifiModule />;
  return wide ? <WidePage /> : <PhoneHubPage />;
}
