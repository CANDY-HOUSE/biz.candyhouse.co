import { usePageBack } from '@/hooks/usePageBack';
import PageHeader from '@/components/PageHeader';
import PeripheralDeviceSetting from './PeripheralDeviceSetting';
import { isPeripheralModel } from '@/services/peripheralSettings';
import { isBotModel, isScriptBotModel } from '@/services/botScripts';
import AppBotSettings from './AppBotSettings';
import AppBotMode from './AppBotMode';
import { isAppLockModel } from '@/services/appLockSettings';
import { deviceService, isAppHome } from '@/services/deviceService';
import { appHostSupports } from '@/services/appSession';
import LockSettingsExtras from './LockSettingsExtras';
import BleTxPowerSetting from './BleTxPowerSetting';
import AppLockSettings from './AppLockSettings';
import AppVoiceShortcut from './AppVoiceShortcut';
import React, { useContext, useMemo, useSyncExternalStore } from 'react';
import BleStatusBar from './BleStatusBar';
import MobileDeviceSetting from './MobileDeviceSetting';
import { Box, Divider, List, ListItem, ListItemText, Typography, SvgIcon } from '@mui/material';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { useTranslation } from 'react-i18next';
import MobileRemoveDevice from './MobileRemoveDevice';
import { useSearchParams } from 'react-router-dom';
import { SvgArrow } from '@/assets/svg/svgLock';
import BatteryPercent from './biz/device/BatteryPercent';
import UpgradeFirmware from './biz/device/UpgradeFirmware';
import { gConfig } from '@/constants/gConfig';
import { gUtils } from '@/utils/gUtils';
import { deviceModelDisplayName } from '@/constants/sesameDeviceModel';
import SliderSetting from './SliderSetting';
import { PATHS } from '@/routes/manifest';
import { useOpenCredential } from '@/hooks/useOpenCredential';
import { useSettingsNavigate } from '@/components/settingsSubPage';
import SettingsGroup, { scrollPageSx, settingsPageSx } from './SettingsGroup';
import { formatDateTime } from '@/utils/dateTime';
import { deviceDetailFor } from '@/services/deviceDetail';

export default function DeviceSetting(props) {
  const { gManageDevice } = useContext(GlobalStateContext);
  const [params] = useSearchParams();
  const id = params.get('deviceUUID');
  const model =
    gManageDevice.companyDevices.find((d) => d.deviceUUID?.toUpperCase() === id?.toUpperCase())?.deviceModel ||
    params.get('deviceModel');
  return isPeripheralModel(model) ? <PeripheralDeviceSetting {...props} /> : <ExistingDeviceSetting {...props} />;
}

function ExistingDeviceSetting({ showBack = true }) {
  const { gStripe, gManageDevice, setSnackbarValue } = useContext(GlobalStateContext);
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const back = usePageBack();
  const settingsNavigate = useSettingsNavigate();
  const did = searchParams.get('deviceUUID') || '';
  const deviceModel =
    gManageDevice.companyDevices.find((item) => item.deviceUUID?.toUpperCase() === did.toUpperCase())?.deviceModel ||
    searchParams.get('deviceModel') ||
    '';
  const deviceName = searchParams.get('deviceName') || '';
  const isGuest = Number(searchParams.get('keyLevel')) === 2;

  // 不在自己清單上的裝置（客服的世界地圖）用 getDeviceStatus 讀到的那一台。
  const currentDevice = useMemo(() => {
    return (
      gManageDevice.companyDevices.find((item) => item.deviceUUID?.toUpperCase() === did.toUpperCase()) ||
      deviceDetailFor(did, gManageDevice.deviceStatus)
    );
  }, [gManageDevice.companyDevices, gManageDevice.deviceStatus, did]);
  const nativeDevices = useSyncExternalStore(deviceService.subscribe, deviceService.getSnapshot);
  const nativeBattery = isAppHome ? nativeDevices[did.toUpperCase()]?.batteryPercentage : null;

  const onClickSetAngle = () => {
    setSnackbarValue({
      open: true,
      msg: t('bizui.credential.comingSoon'),
      severity: 'info',
    });
  };

  const openFactoryInfo = () => {
    const url = new URL(window.location.href);
    const newSearchParams = new URLSearchParams(url.searchParams);
    newSearchParams.set('deviceUUID', did);
    newSearchParams.set('deviceName', currentDevice.deviceName || deviceName);
    settingsNavigate({
      pathname: PATHS.deviceSetting.factoryInfo,
      search: newSearchParams.toString(),
    });
  };

  const openCredential = useOpenCredential();
  const handleClickAuth = (type) =>
    openCredential({
      kind: type === gConfig.sesameTouchProAuthType.card ? 'card' : 'passcode',
      deviceUUID: did,
      deviceName,
      deviceModel,
    });

  const subFunctionsComp = useMemo(() => {
    return gUtils.isLockModel(deviceModel) || isAppLockModel(deviceModel) ? (
      isAppLockModel(deviceModel) ? (
        isGuest ? null : (
          <AppLockSettings key={`settings:${did}`} deviceUUID={did} deviceModel={deviceModel} />
        )
      ) : null
    ) : (
      <>
        {gUtils.isShowType(deviceModel, gConfig.sesameTouchProAuthType.card) && (
          <>
            <ListItem onClick={() => handleClickAuth(gConfig.sesameTouchProAuthType.card)}>
              <ListItemText primary={t('accessCtl.auth.manageCard')} />
              <SvgIcon component={SvgArrow} />
            </ListItem>
            <Divider variant="middle" sx={{ opacity: 0.4 }} />
          </>
        )}
        {gUtils.isShowType(deviceModel, gConfig.sesameTouchProAuthType.finger) && (
          <>
            <ListItem onClick={onClickSetAngle}>
              <ListItemText primary={t('accessCtl.auth.manageFingerprint')} />
              <SvgIcon component={SvgArrow} />
            </ListItem>
            <Divider variant="middle" sx={{ opacity: 0.4 }} />
          </>
        )}
        {gUtils.isShowType(deviceModel, gConfig.sesameTouchProAuthType.password) && (
          <>
            <ListItem onClick={() => handleClickAuth(gConfig.sesameTouchProAuthType.password)}>
              <ListItemText primary={t('accessCtl.auth.managePasscode')} />
              <SvgIcon component={SvgArrow} />
            </ListItem>
            <Divider variant="middle" sx={{ opacity: 0.4 }} />
          </>
        )}
        {gUtils.isShowType(deviceModel, gConfig.sesameTouchProAuthType.face) && (
          <>
            <ListItem onClick={onClickSetAngle}>
              <ListItemText primary={t('accessCtl.auth.manageFace')} />
              <SvgIcon component={SvgArrow} />
            </ListItem>
            <Divider variant="middle" sx={{ opacity: 0.4 }} />
          </>
        )}
        {gUtils.isShowType(deviceModel, gConfig.sesameTouchProAuthType.palm) && (
          <>
            <ListItem onClick={onClickSetAngle}>
              <ListItemText primary={t('accessCtl.auth.managePalmVeins')} />
              <SvgIcon component={SvgArrow} />
            </ListItem>
            <Divider variant="middle" sx={{ opacity: 0.4 }} />
          </>
        )}
      </>
    );
  }, [deviceModel, onClickSetAngle, isGuest]);

  return (
    <Box
      sx={{
        ...scrollPageSx,
        '&::-webkit-scrollbar': {
          display: 'none',
        },
        msOverflowStyle: 'none',
        scrollbarWidth: 'none',
      }}
    >
      {showBack && <PageHeader onBack={back} title={currentDevice.deviceName || deviceName} />}
      {isAppHome && <BleStatusBar deviceUUID={did} top={showBack ? undefined : 0} />}
      <List disablePadding sx={settingsPageSx}>
        <MobileDeviceSetting />
        <SettingsGroup>
          <ListItem>
            <ListItemText primary={t('pages.sesameAccessControlDevice.index.DeviceModel')} />
            <Typography sx={{ color: 'title.other' }}>{deviceModelDisplayName(deviceModel)}</Typography>
          </ListItem>
          <Divider variant="middle" sx={{ opacity: 0.4 }} />
          {deviceModel === 'ssmbot_1' &&
            (isAppHome || !isGuest ? (
              <AppBotMode key={`botMode:${did}`} deviceUUID={did} />
            ) : (
              <>
                <ListItem onClick={onClickSetAngle}>
                  <ListItemText primary={t('botSettings.mode')} />
                </ListItem>
                <Divider variant="middle" sx={{ opacity: 0.4 }} />
              </>
            ))}
          {isScriptBotModel(deviceModel) ? <AppBotSettings deviceUUID={did} /> : subFunctionsComp}
          {!isAppHome && isAppLockModel(deviceModel) && (
            <>
              <ListItem
                onClick={() => setSnackbarValue({ open: true, msg: t('lockSettings.useApp'), severity: 'info' })}
              >
                <ListItemText primary={t('pages.sesameAccessControlDevice.index.SiriCustomPhrase')} />
              </ListItem>
              <Divider variant="middle" sx={{ opacity: 0.4 }} />
            </>
          )}
          {isAppHome && appHostSupports('voiceShortcut') && (
            <AppVoiceShortcut deviceUUID={did} deviceModel={deviceModel} />
          )}
          <UpgradeFirmware
            key={`firmware:${did}`}
            device={currentDevice}
            Hub3DeviceUUID={currentDevice.stateInfo?.wm2UUID}
          />
          <Divider variant="middle" sx={{ opacity: 0.4 }} />
          <BatteryPercent
            device={
              nativeBattery != null
                ? { ...currentDevice, stateInfo: { ...currentDevice.stateInfo, batteryPercentage: nativeBattery } }
                : currentDevice
            }
          />

          {currentDevice?.stateInfo?.registerTime && (
            <>
              <ListItem>
                <ListItemText primary={t('pages.sesameAccessControlDevice.index.RegisterTime')} />
                <Typography sx={{ color: 'title.other' }}>
                  {formatDateTime(Number(currentDevice.stateInfo.registerTime))}
                </Typography>
              </ListItem>
              <Divider variant="middle" sx={{ opacity: 0.4 }} />
            </>
          )}
          <ListItem onClick={openFactoryInfo} sx={{ cursor: 'pointer' }}>
            <ListItemText primary="UUID" sx={{ flexShrink: 0, mr: 1 }} />
            <Typography
              sx={{
                color: 'text.secondary',
                fontSize: 'clamp(10px, 2.9vw, 12px)',
                whiteSpace: 'nowrap',
                ml: 'auto',
              }}
            >
              {did}
            </Typography>
            <SvgIcon component={SvgArrow} />
          </ListItem>
          <Divider variant="middle" sx={{ opacity: 0.4 }} />
          {gUtils.isShowType(deviceModel, gConfig.sesameTouchProAuthType.face) && (
            <SliderSetting
              label={t('accessCtl.auth.radarDetectionDistance')}
              valueText="—"
              value={0}
              onChangeCommitted={onClickSetAngle}
            />
          )}
        </SettingsGroup>
        {(isAppLockModel(deviceModel) || isBotModel(deviceModel)) && (
          <BleTxPowerSetting key={`txPower:${did}`} deviceUUID={did} />
        )}
        <MobileRemoveDevice
          deviceUUID={did}
          subUUID={gStripe.customerInfo.subUUID}
          deviceName={currentDevice.deviceName || deviceName}
          named={isAppLockModel(deviceModel) || isBotModel(deviceModel)}
        />
        {(isAppLockModel(deviceModel) || isBotModel(deviceModel)) && (
          <LockSettingsExtras key={`extras:${did}`} deviceUUID={did} autoUnlock={!isBotModel(deviceModel)} />
        )}
      </List>
    </Box>
  );
}
