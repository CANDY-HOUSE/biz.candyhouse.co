import { isAppLockModel } from '@/services/appLockSettings';
import { isAppHome } from '@/services/deviceService';
import { gUtils } from '@/utils/gUtils';
import { createSearchParams, useNavigate } from 'react-router-dom';
import { PATHS } from '@/routes/manifest';

export const deviceDetailPath = (device) => {
  const isAppGuest = isAppHome && Number(device.keyLevel) === 2;
  // Bot 1 keeps no device history; open its settings directly.
  if (isAppHome && device.deviceModel === 'ssmbot_1') return PATHS.deviceSetting.index;
  if (gUtils.isLockModel(device.deviceModel) || isAppLockModel(device.deviceModel)) {
    return isAppGuest ? PATHS.deviceSetting.index : PATHS.doors.item;
  }
  if (isAppGuest && gUtils.isOPSModel(device.deviceModel)) return PATHS.deviceSetting.index;
  if (gUtils.isWifiModel(device.deviceModel)) return PATHS.hub.index;
  return PATHS.accessControl.region;
};

export const devicePage = (pathname, { deviceUUID, keyLevel, deviceModel, deviceName }) => ({
  pathname,
  search: createSearchParams({
    deviceUUID,
    keyLevel,
    deviceModel,
    deviceName,
    ...(pathname === PATHS.deviceSetting.batteryTrend && { setting: 'true' }),
  }).toString(),
});

export const useNavigateUtils = () => {
  const navigate = useNavigate();

  const navigateToDeviceDetail = (device) => {
    if (!device) return;
    navigate(devicePage(deviceDetailPath(device), device));
  };

  const navigateToDeviceShare = (dids) => {
    if (!dids) return;
    navigate({
      pathname: PATHS.doors.share,
      search: createSearchParams({ dids }).toString(),
    });
  };

  const navigateToDeviceSetting = (device) => {
    if (!device) return;
    let path = '';
    if (
      gUtils.isLockModel(device.deviceModel) ||
      isAppLockModel(device.deviceModel) ||
      gUtils.isOPSModel(device.deviceModel)
    ) {
      path = PATHS.deviceSetting.index;
    }
    navigate(devicePage(path, device));
  };

  return {
    navigateToDeviceDetail,
    navigateToDeviceShare,
    navigateToDeviceSetting,
  };
};
