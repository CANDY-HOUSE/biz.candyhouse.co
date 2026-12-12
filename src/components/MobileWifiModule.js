import PageHeader from '@/components/PageHeader';
import WifiNetworkStatus from './WifiNetworkStatus';
import { resolveNetSwitchInfo } from './Hub3ProNetworkSwitch';
import PeripheralDeviceSetting from './PeripheralDeviceSetting';
import AppHubWifi from './AppHubWifi';
import { deviceDetailFor } from '@/services/deviceDetail';
import { deviceService, isAppHome } from '@/services/deviceService';
import BleStatusBar from './BleStatusBar';
import MobileDeviceSetting from '@/components/MobileDeviceSetting';
import SettingsGroup, { settingsHeaderSx, settingsPageSx } from './SettingsGroup';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import {
  Box,
  CircularProgress,
  Divider,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  SvgIcon,
  Switch,
  Typography,
} from '@mui/material';
import React, {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Error, QrCode } from '@mui/icons-material';
import ClearOutlinedIcon from '@mui/icons-material/ClearOutlined';
import { SvgArrow } from '@/assets/svg/svgLock';
import Hub3Connected from './Hub3Connected';
import { gConfig } from '@/constants/gConfig';
import { HUB3_OUTPUTS, JEMA_MODES, hub3JemaMode, hub3OutputEnableMap } from '@/utils/hub3Outputs';
import { Sheet, SheetText, sheetCardSx } from '@/components/Sheet';
import { CheckRow } from '@/components/biz/CheckTable';
import { iotRequest, registerIotCallback } from '@/hooks/useIotCallbackRegistry';
import { biz3utils } from '@/utils/biz3utils';
import { deviceModelDisplayName } from '@/constants/sesameDeviceModel';
import MobileQRCodeDialog from '@/components/MobileQRCodeDialog';
import UpgradeFirmware from '@/components/biz/device/UpgradeFirmware';
import MobileRemoveDevice from '@/components/MobileRemoveDevice';
import BatteryPercent from '@/components/biz/device/BatteryPercent';
import SliderSetting from '@/components/SliderSetting';
import { loadHub3LedPercent, saveHub3LedPercent } from '@/services/hub3LedCache';
import { PATHS } from '@/routes/manifest';
import { useSettingsNavigate } from '@/components/settingsSubPage';
import { useAppOnlyNotice } from '@/hooks/useBleSnapshot';
import { formatDateTime } from '@/utils/dateTime';
import { useOperationFailed } from '@/hooks/useFailureToast';

const MobileWifiModule = () => {
  const { gManageDevice } = useContext(GlobalStateContext);
  const [params] = useSearchParams();
  const id = params.get('deviceUUID');
  const model =
    gManageDevice.companyDevices.find((d) => d.deviceUUID?.toUpperCase() === id?.toUpperCase())?.deviceModel ||
    params.get('deviceModel');
  return model === 'wm_2' ? <PeripheralDeviceSetting /> : <ExistingWifiModule />;
};

const ExistingWifiModule = () => {
  const { gManageDevice, gIot, gMediaType, gStripe } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const [searchParams] = useSearchParams();
  const did = searchParams.get('deviceUUID') || '';
  const isFromApp = searchParams.get('fromType') === 'app';
  const appOnly = useAppOnlyNotice();
  const nativeDevices = useSyncExternalStore(deviceService.subscribe, deviceService.getSnapshot);
  const nativeDevice = nativeDevices[did.toUpperCase()];
  const hubReady = !!nativeDevice;
  const [wifiOpen, setWifiOpen] = useState(false);
  const [watchedHub, setWatchedHub] = useState('');
  useEffect(() => {
    // Registration can navigate here before the refreshed device list reaches the native controller.
    if (!isAppHome || !did || !hubReady) return;
    const session = crypto.randomUUID();
    let watching = false;
    // StrictMode setup/cleanup must not connect, disconnect, then reconnect the Hub.
    const start = setTimeout(() => {
      watching = true;
      deviceService
        .request('hubSettings', { deviceUUID: did, operation: 'watch', session })
        .then(() => {
          if (watching) setWatchedHub(did);
        })
        .catch((e) => {
          if (watching) operationFailed('components/MobileWifiModule.start', e);
        });
    }, 0);
    return () => {
      clearTimeout(start);
      if (watching) deviceService.notify('hubSettings', { deviceUUID: did, operation: 'unwatch', session });
      watching = false;
    };
  }, [did, hubReady]);
  useEffect(() => {
    if (!isAppHome || watchedHub !== did || !nativeDevice?.bleConnected) return;
    // One scan per connection; the drawer reuses these results, including an in-flight scan.
    const start = setTimeout(() => {
      deviceService.request('hubSettings', { deviceUUID: did, operation: 'scan' }).catch(() => {});
    }, 0);
    return () => clearTimeout(start);
  }, [did, watchedHub, nativeDevice?.bleConnected]);
  const [matterInfo, setMatterInfo] = useState({ manualCode: '', qrCode: '' });
  const [bleStatus, setBleStatus] = useState(null);
  const [internetStatus, setInternetStatus] = useState({
    isAPWork: false,
    isNetwork: false,
    isIoTWork: false,
    isBindingAPWork: false,
    isConnectingNetwork: false,
    isConnectingIoT: false,
  });
  // null 表示尚未从 Hub3 读到亮度，期间显示缓存值
  const [LEDBrightness, setLEDBrightness] = useState(null);
  const [isRequestMatter, setIsRequestMatter] = useState(false);
  const [networkConnectivity, setNetworkConnectivity] = useState({ wifi: false, lte: false, ethernet: false });
  const [relayEnable, setRelayEnable] = useState(() => hub3OutputEnableMap());
  // JEM-A 各路运行模式（0=A 1=B 2=E），以设备上报为准；modeMenu 为正在选模式的那一路，modePick 为弹窗里勾着的模式
  const [jemaModes, setJemaModes] = useState({ 1: 0, 2: 0 });
  const [modeMenu, setModeMenu] = useState(null);
  const [modePick, setModePick] = useState(0);
  const [isHub3Pro, setIsHub3Pro] = useState(searchParams.get('deviceModel') === gConfig.sesameDeviceModel.hub3_pro);
  const { t } = useTranslation();
  const navigate = useNavigate();
  const settingsNavigate = useSettingsNavigate();

  const openDeviceSubPage = (pathname, extraParams = {}) => {
    const url = new URL(window.location.href);
    const newSearchParams = new URLSearchParams(url.searchParams);
    newSearchParams.set('deviceUUID', did);
    newSearchParams.set('deviceName', currentDevice.deviceName || '');
    Object.entries(extraParams).forEach(([key, value]) => newSearchParams.set(key, value));
    settingsNavigate({
      pathname,
      search: newSearchParams.toString(),
    });
  };

  const currentDevice = useMemo(() => {
    return deviceDetailFor(did, gManageDevice.deviceStatus, gManageDevice.companyDevices);
  }, [did, gManageDevice.deviceStatus, gManageDevice.companyDevices]);

  // The home network's name and password are for the people who manage the hub, not for a guest key holder.
  const wifiCredentialsVisible = Number(currentDevice.keyLevel) < 2;

  useEffect(() => {
    gManageDevice.getDeviceStatus(did);
  }, [did, gManageDevice.getDeviceStatus]);

  // 来自 App 时 URL 没有 deviceModel，需要等后台返回 device 后才能确定设备类型，
  // 在确定之前不要渲染网络图标，避免先显示单 WiFi 再跳到 LAN/LTE/WiFi 的闪动。
  const isDeviceInfoResolved = useMemo(() => {
    if (!isFromApp) return true;
    return !!currentDevice.deviceModel;
  }, [isFromApp, currentDevice.deviceModel]);

  const hub3ProActiveNet = resolveNetSwitchInfo(currentDevice.stateInfo?.netSwitchInfo)?.active;

  useEffect(() => {
    if (!currentDevice.secretKey) {
      return;
    }
    setNetworkConnectivity({
      wifi: currentDevice.stateInfo?.wifiConnected ?? false,
      lte: currentDevice.stateInfo?.lteConnected ?? false,
      ethernet: currentDevice.stateInfo?.ethernetConnected ?? false,
    });
    // 继电器 / JEM-A 门锁使能：未写过的按默认（继电器 1、门锁 1 开，其余关）
    setRelayEnable(hub3OutputEnableMap(currentDevice.stateInfo?.relayInfo));
    setJemaModes({
      1: hub3JemaMode(currentDevice.stateInfo?.relayInfo, 1),
      2: hub3JemaMode(currentDevice.stateInfo?.relayInfo, 2),
    });
    setIsHub3Pro(currentDevice.deviceModel === gConfig.sesameDeviceModel.hub3_pro);
  }, [currentDevice]);

  useEffect(() => {
    if (!isAppHome || !nativeDevice?.bleConnected || !nativeDevice.hub) return;
    const hub = nativeDevice.hub;
    if (hub.network) setInternetStatus(hub.network);
    if (
      hub.wifiSsid !== undefined &&
      (hub.wifiSsid !== currentDevice.stateInfo?.wifiSsid ||
        (hub.wifiPwd || '') !== (currentDevice.stateInfo?.wifiPwd || ''))
    )
      gManageDevice.updateDeviceState({
        deviceUUID: currentDevice.deviceUUID || did,
        stateInfo: { wifiSsid: hub.wifiSsid, wifiPwd: hub.wifiPwd || '' },
      });
  }, [nativeDevice]);

  // 切换某一路继电器 / 门锁使能（enableKey 见 HUB3_OUTPUTS），乐观更新本地并写入后台 relay_info
  // 写失败时开关弹回原状态
  const handleToggleRelayEnable = useCallback(
    (enableKey, value) => {
      setRelayEnable((prev) => ({ ...prev, [enableKey]: value }));
      gManageDevice.updateRelayEnable(
        {
          deviceUUID: did,
          [enableKey]: value ? 1 : 0,
        },
        (response) => {
          if (response?.success === false) setRelayEnable((prev) => ({ ...prev, [enableKey]: !value }));
        }
      );
    },
    [did, gManageDevice]
  );

  // 设置某一路 JEM-A 的运行模式：下发 211 op=0x10+模式，设备存好后上报，页面随上报更新
  const handleSetJemaMode = useCallback(
    (channel, mode) => {
      setModeMenu(null);
      const previous = jemaModes[channel];
      setJemaModes((prev) => ({ ...prev, [channel]: mode }));
      gIot
        .sendCommandToHub3WithConnectionId({
          device_id: did,
          secretKey: currentDevice.secretKey,
          cmd: gConfig.cmdCode.HUB3_ITEM_CODE_JEMA,
          iotPayload: { channel, op: gConfig.hub3JemaOp.setModeBase + mode },
        })
        .catch((e) => {
          setJemaModes((prev) => ({ ...prev, [channel]: previous }));
          operationFailed('components/MobileWifiModule.handleSetJemaMode', e);
        });
    },
    [did, gIot, currentDevice.secretKey, jemaModes]
  );

  useEffect(() => {
    if (isAppHome && nativeDevice?.bleConnected && nativeDevice.hub?.network) return;
    let isIoTWork = currentDevice.stateInfo?.wm2State === true;
    setInternetStatus((prev) => ({
      ...prev,
      isAPWork: isIoTWork,
      isNetwork: isIoTWork,
      isIoTWork: isIoTWork,
    }));
  }, [currentDevice.stateInfo?.wm2State, nativeDevice?.bleConnected]);

  // 通知Hub3打开配网窗口，成功显示 Matter 码， 失败显示失败信息
  const handleOpenMatter = useCallback(async () => {
    setIsRequestMatter(true);
    const ask = (cmd) =>
      iotRequest(cmd, did, () =>
        gIot.sendCommandToHub3WithConnectionId({
          device_id: did,
          cmd,
          secretKey: currentDevice.secretKey,
        })
      );
    try {
      const { manualCode, qrCode } = await ask(gConfig.cmdCode.HUB3_MATTER_PAIRING_CODE);
      console.log('Fetched Matter QR Code and Manual Code from device:', qrCode, manualCode);
      const data = await ask(gConfig.cmdCode.HUB3_MATTER_PAIRING_WINDOW);
      console.log('[HUB3_MATTER_PAIRING_WINDOW]', did, data);
      // 根据 statusCode 在UI上显示不同内容， 打开配网窗口成功显示二维码， 否则显示失败信息
      if (data.statusCode === 0) {
        biz3utils.writeQrcode(qrCode, (ins) => {
          if (ins) {
            const url = ins.toDataURL(10, 0);
            console.log('QR code URL:', url);
            setMatterInfo({
              manualCode,
              qrCode: url,
            });
          }
        });
      } else {
        operationFailed(
          'components/MobileWifiModule.matterPairingWindow',
          { code: data.statusCode },
          t('manage.devices.matterPairingFailed')
        );
      }
    } catch (e) {
      operationFailed('components/MobileWifiModule.handleOpenMatter', e);
    } finally {
      setIsRequestMatter(false);
    }
  }, [currentDevice, t]);

  const handleChangeLEDBrightness = useCallback(
    (newValue) => {
      // 转为 0-255 范围, 传给 Hub3
      const ledDuty = new Uint8ClampedArray([(newValue * 255) / 100.0])[0];
      gIot
        .sendCommandToHub3WithConnectionId({
          device_id: did,
          cmd: gConfig.cmdCode.HUB3_ITEM_CODE_LED_DUTY,
          secretKey: currentDevice.secretKey,
          iotPayload: {
            op: gConfig.hub3LedDutyOp.set,
            duty: ledDuty,
          },
        })
        .then(() => saveHub3LedPercent(did, newValue))
        .catch((e) => {
          setLEDBrightness(loadHub3LedPercent(did));
          operationFailed('components/MobileWifiModule.handleChangeLEDBrightness', e);
        });
    },
    [currentDevice]
  );

  const handleClearWiFiSSID = useCallback(() => {
    gIot
      .sendCommandToHub3WithConnectionId({
        device_id: did,
        cmd: gConfig.cmdCode.HUB3_ITEM_CODE_CLEAR_WIFI_SSID,
        secretKey: currentDevice.secretKey,
        iotPayload: {},
      })
      .catch((e) => operationFailed('components/MobileWifiModule.handleClearWiFiSSID', e));
  }, [currentDevice, did]);

  const getLEDBrightness = () => {
    gIot
      .sendCommandToHub3WithConnectionId({
        device_id: did,
        cmd: gConfig.cmdCode.HUB3_ITEM_CODE_LED_DUTY,
        secretKey: currentDevice.secretKey,
        iotPayload: {
          op: gConfig.hub3LedDutyOp.get,
          duty: 100,
        },
      })
      .catch((e) => operationFailed('components/MobileWifiModule.getLEDBrightness', e));
    return registerIotCallback(
      gConfig.cmdCode.HUB3_ITEM_CODE_LED_DUTY,
      (iotDeviceUUID, data) => {
        console.log('[HUB3_ITEM_CODE_LED_DUTY]', iotDeviceUUID, data);
        if (data.ledDuty != null) {
          const dutyPercent = Math.round((data.ledDuty / 255) * 100);
          console.log('Updated LED duty from device:', dutyPercent);
          setLEDBrightness(dutyPercent);
          saveHub3LedPercent(did, dutyPercent);
        }
      },
      did
    );
  };

  // 刚配网时 Hub3 尚未连上 IoT，此时发出的查询会丢失，需等 IoT 上线后再查
  useEffect(() => {
    if (!currentDevice.secretKey || !internetStatus.isIoTWork) return;
    return getLEDBrightness();
  }, [currentDevice.secretKey, internetStatus.isIoTWork]);

  const requestBLEConnectFromApp = useCallback(({ deviceUUID }) => {
    const requestId = Date.now().toString();
    window[`deviceListCallback_${requestId}`] = (data) => {
      setBleStatus(data);
    };
    biz3utils.triggerBridge({
      action: 'requestBLEConnect',
      requestId: requestId,
      callbackName: `deviceListCallback_${requestId}`,
      deviceUUID,
    });
  }, []);

  const requestMonitorInternetFromApp = useCallback(() => {
    const requestId = Date.now().toString();
    window[`deviceListCallback_${requestId}`] = (data) => {
      const op = data['op'];
      if (op === 'onAPSettingChanged') {
        const { wifiSsid, wifiPwd } = data;
        gManageDevice.updateDeviceState({
          deviceUUID: did,
          stateInfo: {
            wifiSsid,
            wifiPwd,
          },
        });
      } else if (op === 'onMechStatus') {
        // eslint-disable-next-line
        const { op, ...others } = data;
        setInternetStatus(others);
      }
    };
    biz3utils.triggerBridge({
      action: 'requestMonitorInternet',
      requestId: requestId,
      callbackName: `deviceListCallback_${requestId}`,
    });
  }, []);

  const requestConfigureInternetFromApp = useCallback(({ deviceUUID }) => {
    const requestId = Date.now().toString();
    biz3utils.triggerBridge({
      action: 'requestConfigureInternet',
      requestId: requestId,
      deviceUUID,
    });
  }, []);

  const requestEnablePullRefresh = useCallback(() => {
    biz3utils.triggerBridge({
      action: 'requestEnablePullRefresh',
    });
  }, []);

  const handleDeleteWifiClick = useCallback(
    (e) => {
      e.stopPropagation();
      handleClearWiFiSSID();
    },
    [handleClearWiFiSSID]
  );

  const showBleStatus = useMemo(() => {
    if (!bleStatus) {
      return false;
    }
    return !isAppHome && !!bleStatus['bleStatus'] && bleStatus['bleStatus'] !== 'logined' && isFromApp;
  }, [bleStatus, isFromApp]);

  useLayoutEffect(() => {
    if (isAppHome) return;
    isFromApp && did && requestEnablePullRefresh();
    // 尝试连接 BLE
    isFromApp && did && requestBLEConnectFromApp({ deviceUUID: did });
  }, []);

  const bleAvailable = useMemo(() => {
    return isAppHome ? !!nativeDevice?.bleConnected : bleStatus && bleStatus['bleStatus'] === 'logined';
  }, [bleStatus, nativeDevice?.bleConnected]);

  useEffect(() => {
    if (isAppHome || !bleAvailable) return;
    // 监听配网变化
    requestMonitorInternetFromApp();
  }, [bleAvailable]);

  return (
    <Box
      data-refresh-disabled={nativeDevice?.hub?.otaProgress >= 0 && nativeDevice?.hub?.otaProgress < 100}
      sx={{
        height: '100dvh',
        overflow: 'auto',
        bgcolor: settingsPageSx.bgcolor,
        '&::-webkit-scrollbar': {
          display: 'none',
        },
        msOverflowStyle: 'none',
        scrollbarWidth: 'none',
      }}
    >
      {isAppHome && <PageHeader sx={settingsHeaderSx} onBack={() => navigate(-1)} title={currentDevice?.deviceName} />}
      {isAppHome && <BleStatusBar deviceUUID={did} />}
      {showBleStatus && (
        <Box
          sx={{
            bgcolor: 'error.main',
            p: 1,
            px: 2,
            display: 'flex',
            alignItems: 'center',
            color: 'white',
            fontWeight: 'bold',
          }}
        >
          <Typography>{bleStatus['bleStatus']}</Typography>
        </Box>
      )}
      <List disablePadding sx={settingsPageSx}>
        <MobileDeviceSetting />
        <SettingsGroup>
          <ListItem>
            <ListItemText primary={t('pages.sesameAccessControlDevice.index.DeviceModel')} />
            <Typography sx={{ color: 'title.other' }}>{deviceModelDisplayName(currentDevice.deviceModel)}</Typography>
          </ListItem>
          <Divider variant="middle" sx={{ opacity: 0.4 }} />
          {wifiCredentialsVisible && (
            <>
              {/* 蓝牙没连上时这一行置灰、点了不动：原因由页面顶部的状态条说明 */}
              <ListItem
                aria-disabled={isAppHome && !bleAvailable}
                sx={isAppHome && !bleAvailable ? { opacity: 0.38 } : undefined}
                onClick={() => {
                  if (isAppHome) {
                    if (!bleAvailable) return;
                    setWifiOpen(true);
                    // The native scan gate reuses an active scan or results less than 30 seconds old.
                    deviceService
                      .request('hubSettings', { deviceUUID: did, operation: 'scan' })
                      .catch((e) => operationFailed('components/MobileWifiModule.ExistingWifiModule', e));
                  } else if (isFromApp) requestConfigureInternetFromApp({ deviceUUID: did });
                  else appOnly();
                }}
              >
                <ListItemText
                  primary={
                    <Box sx={{ display: 'flex', alignItems: 'center' }}>
                      {t('pages.sesameAccessControlDevice.index.WiFiSSID')}
                      {currentDevice.stateInfo && !currentDevice.stateInfo?.wifiSsid && (
                        <ListItemIcon sx={{ minWidth: 'auto', color: 'error.main' }}>
                          <Error />
                        </ListItemIcon>
                      )}
                    </Box>
                  }
                />
                <Typography sx={{ color: 'title.other' }}>{currentDevice.stateInfo?.wifiSsid}</Typography>
                {currentDevice.stateInfo?.wifiSsid && isHub3Pro && (
                  <ListItemIcon
                    onClick={handleDeleteWifiClick}
                    sx={{
                      minWidth: 'auto',
                      color: 'title.other',
                      mr: -1,
                      p: 1,
                      cursor: 'pointer',
                      borderRadius: '4px',
                    }}
                  >
                    <ClearOutlinedIcon fontSize="medium" />
                  </ListItemIcon>
                )}
              </ListItem>
              <Divider variant="middle" sx={{ opacity: 0.4 }} />
              <ListItem>
                <ListItemText primary={t('pages.sesameAccessControlDevice.index.WiFiPWD')} />
                <Typography sx={{ color: 'title.other' }}>{currentDevice.stateInfo?.wifiPwd}</Typography>
              </ListItem>
              <Divider variant="middle" sx={{ opacity: 0.4 }} />
            </>
          )}
          <ListItem>
            <ListItemText primary={t('pages.sesameAccessControlDevice.index.InternetStatus')} />
            <WifiNetworkStatus
              status={internetStatus}
              resolved={isDeviceInfoResolved}
              hub3Pro={isHub3Pro}
              connectivity={networkConnectivity}
              activeNet={hub3ProActiveNet}
            />
          </ListItem>
          <Divider variant="middle" sx={{ opacity: 0.4 }} />
          {/* 仅 Hub3 Pro：网络掉线、接入方式、设备诊断、远程维护统一放在「网络与维护」下一级 */}
          {isHub3Pro && (
            <>
              <ListItem onClick={() => openDeviceSubPage(PATHS.deviceSetting.hub3ProOps)} sx={{ cursor: 'pointer' }}>
                <ListItemText primary={t('hub3ProOps.title')} />
                <SvgIcon component={SvgArrow} />
              </ListItem>
              <Divider variant="middle" sx={{ opacity: 0.4 }} />
            </>
          )}
          <UpgradeFirmware device={currentDevice} bleAvailable={bleAvailable} />
          <Divider variant="middle" sx={{ opacity: 0.4 }} />
          <SliderSetting
            label={t('pages.sesameAccessControlDevice.index.LED')}
            valueText={`${LEDBrightness ?? loadHub3LedPercent(did)}%`}
            value={LEDBrightness ?? loadHub3LedPercent(did)}
            onChange={(_, value) => setLEDBrightness(value)}
            onChangeCommitted={(_, value) => handleChangeLEDBrightness(value)}
          />
          <Divider variant="middle" sx={{ opacity: 0.4 }} />
          <BatteryPercent device={currentDevice} />
          {currentDevice?.stateInfo?.registerTime && (
            <ListItem>
              <ListItemText primary={t('pages.sesameAccessControlDevice.index.RegisterTime')} />
              <Typography sx={{ color: 'title.other' }}>
                {formatDateTime(Number(currentDevice.stateInfo.registerTime))}
              </Typography>
            </ListItem>
          )}
          <Divider variant="middle" sx={{ opacity: 0.4 }} />
          <ListItem onClick={() => openDeviceSubPage(PATHS.deviceSetting.factoryInfo)} sx={{ cursor: 'pointer' }}>
            <ListItemText primary={t('pages.sesameAccessControlDevice.index.UUID')} />
            <Typography
              sx={{
                color: 'title.other',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                fontSize: 'clamp(0.75rem, 2.5vw, 1rem)',
                minWidth: 0,
              }}
            >
              {did}
            </Typography>
            <SvgIcon component={SvgArrow} />
          </ListItem>
          {/* 手机端打开与锁相同的设备履历页；PC 端履历在详情页的履历栏 */}
          {isHub3Pro && gMediaType.isMobile && (
            <>
              <Divider variant="middle" sx={{ opacity: 0.4 }} />
              <ListItem
                onClick={() => openDeviceSubPage(PATHS.doors.item, { deviceModel: gConfig.sesameDeviceModel.hub3_pro })}
                sx={{ cursor: 'pointer' }}
              >
                <ListItemText primary={t('pages.sesameAccessControlDevice.index.history', '履歴')} />
                <SvgIcon component={SvgArrow} />
              </ListItem>
            </>
          )}
        </SettingsGroup>
        <SettingsGroup>
          {/* Hub3 Pro 隐藏 Matter 栏；其它机型仍显示 */}
          {!isHub3Pro && (
            <ListItem onClick={isRequestMatter ? null : handleOpenMatter}>
              <ListItemText primary={t('pages.sesameAccessControlDevice.index.Matter')} />
              <ListItemIcon sx={{ minWidth: 'auto', justifyContent: 'center', display: 'flex', alignItems: 'center' }}>
                {isRequestMatter ? <CircularProgress size={16} /> : <QrCode />}
                <SvgIcon component={SvgArrow} />
              </ListItemIcon>
            </ListItem>
          )}
          {/* 继电器 / JEM-A 门锁使能：放在 Matter 栏之后；关掉的那一路不在设备卡片上显示 */}
          {isHub3Pro &&
            HUB3_OUTPUTS.map((o) => (
              <React.Fragment key={o.enableKey}>
                <ListItem>
                  <ListItemText
                    primary={t(
                      `pages.sesameAccessControlDevice.index.${o.kind === 'relay' ? 'EnableRelay' : 'EnableJema'}${o.index}`
                    )}
                  />
                  <Switch
                    edge="end"
                    checked={relayEnable[o.enableKey]}
                    onChange={(e) => handleToggleRelayEnable(o.enableKey, e.target.checked)}
                  />
                </ListItem>
                <Divider variant="middle" sx={{ opacity: 0.4 }} />
                {o.kind === 'jema' && relayEnable[o.enableKey] && (
                  <>
                    <ListItem
                      onClick={() => {
                        setModePick(jemaModes[o.index]);
                        setModeMenu(o.index);
                      }}
                      sx={{ cursor: 'pointer' }}
                    >
                      <ListItemText primary={t('pages.sesameAccessControlDevice.index.JemaMode', { index: o.index })} />
                      <Typography sx={{ color: 'title.other' }}>
                        {t(`pages.sesameAccessControlDevice.index.JemaMode${JEMA_MODES[jemaModes[o.index]]}`)}
                      </Typography>
                      <SvgIcon component={SvgArrow} />
                    </ListItem>
                    <Divider variant="middle" sx={{ opacity: 0.4 }} />
                  </>
                )}
              </React.Fragment>
            ))}
        </SettingsGroup>
        <Hub3Connected device={currentDevice} did={did} />
        <MobileRemoveDevice
          deviceUUID={did}
          subUUID={gStripe.customerInfo.subUUID}
          deviceName={currentDevice?.deviceName}
        />
      </List>
      {wifiOpen && <AppHubWifi deviceUUID={did} onClose={() => setWifiOpen(false)} />}
      <Sheet
        open={modeMenu !== null}
        title={t('pages.sesameAccessControlDevice.index.JemaMode', { index: modeMenu })}
        maxWidth="sm"
        confirmLabel={t('deviceMember.opt.ok')}
        onClose={() => setModeMenu(null)}
        onConfirm={() => handleSetJemaMode(modeMenu, modePick)}
      >
        <SheetText>{t('pages.sesameAccessControlDevice.index.JemaModeHint')}</SheetText>
        <Box role="radiogroup" sx={sheetCardSx}>
          {JEMA_MODES.map((name, mode) => (
            <CheckRow
              key={name}
              single
              on={modePick === mode}
              onClick={() => setModePick(mode)}
              title={t(`pages.sesameAccessControlDevice.index.JemaMode${name}`)}
            />
          ))}
        </Box>
      </Sheet>
      <MobileQRCodeDialog
        onClose={() => {
          setMatterInfo({ qrCode: '', manualCode: '' });
        }}
        open={matterInfo.qrCode}
        qrCodeUrl={matterInfo.qrCode}
        userName={matterInfo.manualCode}
        title={`${t('pages.sesameAccessControlDevice.index.MatterPairingHint')}`}
        subtitle=" "
      />
    </Box>
  );
};

export default MobileWifiModule;
