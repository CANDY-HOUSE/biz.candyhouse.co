import PageHeader from '@/components/PageHeader';
import BackButton from '@/components/BackButton';
import WifiNetworkStatus from './WifiNetworkStatus';
import { SvgArrow } from '@/assets/svg/svgLock';
import React, { useContext, useEffect, useState, useRef } from 'react';
import {
  Box,
  CircularProgress,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItem,
  ListItemText,
  SvgIcon,
  Typography,
} from '@mui/material';
import { Close, DeleteOutline, Error } from '@mui/icons-material';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { deviceService, isAppHome } from '@/services/deviceService';
import { deviceDetailFor } from '@/services/deviceDetail';
import { deviceModelDisplayName } from '@/constants/sesameDeviceModel';
import {
  isBike,
  isSleepy,
  peripheralCapabilities,
  credentialLabels,
  radarCommand,
  radarDistance,
  radarValue,
  radarMaximumDistanceValue,
  shouldFixLegacyRadarValue,
} from '@/services/peripheralSettings';
import { isAppLockModel } from '@/services/appLockSettings';
import { isBotModel } from '@/services/botScripts';
import usePeripheralSettings from '@/hooks/usePeripheralSettings';
import MobileDeviceSetting from './MobileDeviceSetting';
import MobileBindDevice from './MobileBindDevice';
import MobileRemoveDevice from './MobileRemoveDevice';
import BleStatusBar from './BleStatusBar';
import BatteryPercent from './biz/device/BatteryPercent';
import UpgradeFirmware from './biz/device/UpgradeFirmware';
import LockSettingsExtras from './LockSettingsExtras';
import BleTxPowerSetting from './BleTxPowerSetting';
import SliderSetting from './SliderSetting';
import LockSettingWheel from './LockSettingWheel';
import AppHubWifi from './AppHubWifi';
import AppVoiceShortcut from './AppVoiceShortcut';
import Face3DeviceSettings from './vision/Face3DeviceSettings';
import Face3UnlockClipSetting from './vision/Face3UnlockClipSetting';
import Face3AiPromptSetting from './vision/Face3AiPromptSetting';
import { sesameDeviceModel } from '@/constants/sesameDeviceModel';
import { appHostSupports } from '@/services/appSession';
import { useAppOnlyNotice, useBleSnapshot } from '@/hooks/useBleSnapshot';
import { PATHS } from '@/routes/manifest';
import { useOpenCredential } from '@/hooks/useOpenCredential';
import { useSettingsNavigate } from '@/components/settingsSubPage';
import SettingsGroup, {
  disabledRowSx,
  groupLabelSx,
  nestedListSx,
  rowSeparatorSx,
  settingsHeaderSx,
  settingsPageSx,
} from './SettingsGroup';
import { useOperationFailed } from '@/hooks/useFailureToast';

export default function PeripheralDeviceSetting({ showBack = true }) {
  const { gManageDevice, gStripe } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const settingsNavigate = useSettingsNavigate();
  const location = useLocation();
  const id = params.get('deviceUUID') || '';
  const detail = deviceDetailFor(id, gManageDevice.deviceStatus, gManageDevice.companyDevices);
  const device = {
    ...detail,
    deviceUUID: id,
    deviceModel: detail.deviceModel || params.get('deviceModel') || '',
    stateInfo: { ...detail.stateInfo },
  };
  const model = device.deviceModel;
  const wifi = model === 'wm_2';
  const pcConnector = !isAppHome && !wifi && !isBike(model);
  const { native, request, ready } = usePeripheralSettings(id, wifi);
  const cloud = useBleSnapshot(wifi ? null : id);
  const appOnly = useAppOnlyNotice();
  const peripheral = !isAppHome
    ? cloud?.peripheral
    : native?.bleConnected
      ? native.peripheral
      : { ...cloud?.peripheral, ...native?.peripheral };
  if (native?.batteryPercentage != null) device.stateInfo.batteryPercentage = native.batteryPercentage;
  // The home network's name and password are for the people who manage the hub, not for a guest key holder.
  const wifiCredentialsVisible = Number(device.keyLevel) < 2;
  const sleeping = isAppHome && isSleepy(model) && !native?.peripheral?.setup;
  const offline = isAppHome && !native?.bleConnected;
  useEffect(() => {
    if (native?.batteryPercentage == null) return;
    const listed = gManageDevice.companyDevices.find((item) => item.deviceUUID?.toUpperCase() === id.toUpperCase());
    if (listed && listed.stateInfo?.batteryPercentage !== native.batteryPercentage) {
      gManageDevice.updateDeviceState({
        deviceUUID: listed.deviceUUID,
        stateInfo: { batteryPercentage: native.batteryPercentage },
      });
    }
  }, [id, native?.batteryPercentage]);
  const caps = peripheralCapabilities(model);
  // WM2 has to join WiFi before it is usable, so registration opens the network list first.
  const [wifiOpen, setWifiOpen] = useState(() => wifi && isAppHome && params.get('setup') === '1');
  useEffect(() => {
    if (!wifiOpen || !params.has('setup')) return;
    // Drop the flag so returning from a sub-page does not reopen the list.
    const next = new URLSearchParams(params);
    next.delete('setup');
    setParams(next, { replace: true });
  }, []);
  const [bindOpen, setBindOpen] = useState(false);
  const [bindingTarget, setBindingTarget] = useState(null);
  const [unbindingTarget, setUnbindingTarget] = useState(null);
  const [delayOpen, setDelayOpen] = useState(false);
  const trackingRadar = useRef(false);
  const fixingRadar = useRef(null);
  const lastBindingWarning = useRef(null);
  const [distance, setDistance] = useState(0);
  const [busy, setBusy] = useState(false);
  const listedBound = (device.stateInfo?.sesameDevices || []).map((d) => d.deviceUUID).filter(Boolean);
  // Before the first connection the APP reports an empty list, so the last uploaded one is shown instead.
  const bound =
    offline && !native?.peripheral?.bound?.length
      ? (cloud?.peripheral?.bound ?? listedBound)
      : native?.peripheral?.bound || listedBound;
  useEffect(() => {
    if (id) gManageDevice.getDeviceStatus(id);
  }, [id]);
  const fail = (e) => operationFailed('components/PeripheralDeviceSetting.fail', e);
  const available = () => {
    if (!isAppHome) {
      appOnly();
      return false;
    }
    return !!native?.bleConnected;
  };
  const run = async (op, body) => {
    if (busy || !available()) return false;
    setBusy(true);
    try {
      await request(op, body);
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!offline) return;
    setDelayOpen(false);
    setBindOpen(false);
  }, [offline]);
  useEffect(() => {
    const warning = native?.peripheral?.bindingWarning;
    if (!warning || lastBindingWarning.current === warning.revision) return;
    lastBindingWarning.current = warning.revision;
    operationFailed(
      'components/PeripheralDeviceSetting.bindingWarning',
      warning.code,
      t(`peripheral.${warning.code}`, { defaultValue: t('lockSettings.failed') })
    );
  }, [native?.peripheral?.bindingWarning?.revision]);
  useEffect(() => {
    const value = peripheral?.radar;
    if (value === undefined || !caps.includes('face')) return;
    if (isAppHome && shouldFixLegacyRadarValue(model, value)) {
      if (native?.bleConnected && fixingRadar.current !== `${id}:${value}`) {
        fixingRadar.current = `${id}:${value}`;
        request('radar', { value: radarMaximumDistanceValue(model), command: radarCommand(model) }).catch(fail);
      }
      return;
    }
    fixingRadar.current = null;
    if (!trackingRadar.current) setDistance(radarDistance(model, value));
  }, [id, model, peripheral?.radar, native?.bleConnected]);
  useEffect(() => {
    if (!wifi || !ready || !native?.bleConnected) return;
    deviceService.request('hubSettings', { deviceUUID: id, operation: 'scan' }).catch(fail);
  }, [wifi, ready, native?.bleConnected, id]);
  const row = (label, value, click) => (
    <React.Fragment key={label}>
      <ListItem onClick={click} sx={{ cursor: click ? 'pointer' : 'default', minHeight: 53 }}>
        <ListItemText primary={label} sx={{ flex: label === 'UUID' ? '0 0 auto' : 1, mr: 1 }} />
        <Typography
          component="div"
          sx={{
            color: 'text.secondary',
            textAlign: 'right',
            ...(label === 'UUID'
              ? { ml: 'auto', whiteSpace: 'nowrap', fontSize: 'clamp(10px, 2.9vw, 12px)', letterSpacing: 0 }
              : { overflowWrap: 'anywhere', maxWidth: '65%' }),
          }}
        >
          {value}
        </Typography>
        {label === 'UUID' && click && <SvgIcon component={SvgArrow} />}
      </ListItem>
      <Divider variant="middle" sx={{ opacity: 0.4 }} />
    </React.Fragment>
  );
  const openCredential = useOpenCredential();
  const openChild = (kind) =>
    openCredential({
      kind,
      deviceUUID: id,
      deviceName: device.deviceName || params.get('deviceName'),
      deviceModel: model,
    });
  const targets = gManageDevice.companyDevices.filter((target) => {
    if (
      !target.deviceUUID ||
      target.deviceUUID.toUpperCase() === id.toUpperCase() ||
      Number(target.keyLevel) === 2 ||
      bound.some((x) => x.toUpperCase() === target.deviceUUID.toUpperCase())
    )
      return false;
    if (wifi)
      return [
        'sesame_2',
        'sesame_4',
        'sesame_5',
        'sesame_5_pro',
        'sesame_5_us',
        'sesame_6',
        'sesame_6_pro',
        'BLE_Connector_1',
        'sesame_miwa',
        'sesame_6_pro_slidingdoor',
        'ssmbot_1',
        'bike_1',
      ].includes(target.deviceModel);
    const lockTarget = (d) =>
      isAppLockModel(d.deviceModel) ||
      isBike(d.deviceModel) ||
      isBotModel(d.deviceModel) ||
      d.deviceModel === 'hub_3_pro';
    if (!model.startsWith('open_sensor')) return lockTarget(target);
    const boundDevices = gManageDevice.companyDevices.filter((d) =>
      bound.some((x) => x.toUpperCase() === d.deviceUUID?.toUpperCase())
    );
    if (boundDevices.some(lockTarget)) return lockTarget(target);
    if (boundDevices.some((d) => ['hub_3', 'hub_3_pro'].includes(d.deviceModel)))
      return ['hub_3', 'hub_3_pro'].includes(target.deviceModel);
    return lockTarget(target) || target.deviceModel === 'hub_3';
  });
  const title = device.deviceName || params.get('deviceName') || model;
  const radarSetting = caps.includes('face') && (
    <SliderSetting
      label={t('accessCtl.auth.radarDetectionDistance')}
      valueText={peripheral?.radar === undefined ? '—' : `${distance}cm`}
      min={0}
      max={100}
      value={distance}
      disabled={isAppHome && !native?.bleConnected}
      onChange={(_, value) => {
        if (!isAppHome) return;
        trackingRadar.current = true;
        if (value !== distance && isAppHome) deviceService.notify('haptic');
        setDistance(value);
      }}
      onChangeCommitted={(_, value) => {
        trackingRadar.current = false;
        run('radar', { value: radarValue(model, value), command: radarCommand(model) }).then((sent) => {
          if (!sent && peripheral?.radar !== undefined) setDistance(radarDistance(model, peripheral.radar));
        });
      }}
    />
  );
  /* Face3 的雷达侦查距离放进「感应与声音」分组 */
  const face3Group = model === sesameDeviceModel.sesame_face_3;
  return (
    <Box sx={{ height: showBack ? '100dvh' : '100%', overflowY: 'auto', bgcolor: settingsPageSx.bgcolor }}>
      {showBack &&
        (isAppHome ? (
          <PageHeader sx={settingsHeaderSx} onBack={() => navigate(-1)} title={title} />
        ) : (
          <Box
            component="header"
            sx={{
              display: 'flex',
              alignItems: 'center',
              minHeight: 48,
              ...settingsHeaderSx,
              position: 'sticky',
              top: 0,
              zIndex: 1100,
            }}
          >
            <BackButton onClick={() => navigate(-1)}></BackButton>
            <Typography variant="h3">{title}</Typography>
          </Box>
        ))}
      {isAppHome && !sleeping && <BleStatusBar deviceUUID={id} top={showBack ? undefined : 0} />}
      <List disablePadding sx={settingsPageSx}>
        {!wifi && <MobileDeviceSetting />}
        <SettingsGroup>
          {row(t('pages.sesameAccessControlDevice.index.DeviceModel'), deviceModelDisplayName(model))}
          {model === 'remote_nano' && (
            <>
              {row(
                t('peripheral.triggerDelay'),
                t('peripheral.delayValue', { value: ((peripheral?.triggerDelay || 0) * 0.3).toFixed(1) }),
                offline || sleeping
                  ? undefined
                  : () => {
                      if (available()) setDelayOpen((open) => !open);
                    }
              )}
              {delayOpen && (
                <LockSettingWheel
                  values={[0, 10]}
                  value={peripheral?.triggerDelay || 0}
                  label={(value) => t('peripheral.delayValue', { value: (value * 0.3).toFixed(1) })}
                  title={t('peripheral.triggerDelay')}
                  disabled={busy || !native?.bleConnected}
                  onChange={async (value) => {
                    if (await run('triggerDelay', { value })) setDelayOpen(false);
                  }}
                />
              )}
            </>
          )}
          {wifi && (
            <>
              {wifiCredentialsVisible &&
                row(
                  'SSID',
                  native?.hub?.wifiSsid || '',
                  offline
                    ? undefined
                    : () => {
                        if (available()) setWifiOpen(true);
                      }
                )}
              {wifiCredentialsVisible &&
                row(
                  t('peripheral.password'),
                  native?.hub?.wifiPwd || '',
                  offline
                    ? undefined
                    : () => {
                        if (available()) setWifiOpen(true);
                      }
                )}
              {row(
                t('peripheral.network'),
                <WifiNetworkStatus
                  status={
                    native?.bleConnected
                      ? native?.hub?.network
                      : {
                          isAPWork: device.stateInfo?.wm2State === true,
                          isNetwork: device.stateInfo?.wm2State === true,
                          isIoTWork: device.stateInfo?.wm2State === true,
                        }
                  }
                />
              )}
            </>
          )}
          {caps.map((kind) =>
            row(t(`accessCtl.auth.${credentialLabels[kind]}`), <SvgIcon component={SvgArrow} />, () => openChild(kind))
          )}
          {isAppHome && appHostSupports('voiceShortcut') && <AppVoiceShortcut deviceUUID={id} deviceModel={model} />}
          <UpgradeFirmware
            key={id}
            device={device}
            Hub3DeviceUUID={device.stateInfo?.wm2UUID}
            readOnly={wifi || sleeping}
          />
          <Divider variant="middle" sx={{ opacity: 0.4 }} />
          {!wifi && <BatteryPercent device={device} />}
          {row('UUID', id, () =>
            settingsNavigate({ pathname: PATHS.deviceSetting.factoryInfo, search: location.search })
          )}
        </SettingsGroup>
        {sleeping && (
          <Typography sx={{ ...groupLabelSx, mx: '16px', mt: '-16px', mb: '24px', pt: '8px' }}>
            {t('peripheral.sleeping', {
              device: t(model === 'remote_nano' ? 'peripheral.nanoName' : 'peripheral.openSensorName'),
            })}
          </Typography>
        )}
        {/* 识别成功动画：Face3 一律显示；能否修改由云端按钥匙级别判定 */}
        {face3Group && <Face3UnlockClipSetting key={id} deviceUUID={id} />}
        {/* 门口 AI 的接待设定：Face3 一律显示；能否修改由云端按钥匙级别判定 */}
        {face3Group && <Face3AiPromptSetting key={`aiPrompt-${id}`} deviceUUID={id} />}
        {face3Group ? (
          <Face3DeviceSettings radar={radarSetting} radarNote={t('peripheral.radarDescription')} />
        ) : (
          radarSetting && (
            <SettingsGroup footer={t('peripheral.radarDescription')} cardSx={{ overflow: 'visible' }}>
              {radarSetting}
            </SettingsGroup>
          )
        )}
        {pcConnector && !isSleepy(model) && (
          <SettingsGroup header={t('peripheral.boundDevicesHint', { device: title })} cardSx={nestedListSx}>
            <MobileBindDevice
              device={
                peripheral?.bound
                  ? { ...device, stateInfo: { ...device.stateInfo, sesameDevices: peripheral.bound } }
                  : device
              }
              editable={false}
            />
          </SettingsGroup>
        )}
        {!pcConnector && !isBike(model) && !sleeping && (
          <SettingsGroup
            header={t(wifi ? 'peripheral.wifiBindHint' : 'peripheral.bindHint', { device: title })}
            cardSx={rowSeparatorSx}
          >
            {bound.map((target) => (
              <ListItem key={target}>
                <ListItemText
                  primary={
                    gManageDevice.companyDevices.find((d) => d.deviceUUID?.toUpperCase() === target.toUpperCase())
                      ?.deviceName || target
                  }
                />
                <IconButton
                  disabled={offline || busy || unbindingTarget === target}
                  aria-label={t('peripheral.removeBinding')}
                  onClick={async () => {
                    if (busy) return;
                    setUnbindingTarget(target);
                    try {
                      await run('unbind', { target });
                    } finally {
                      setUnbindingTarget(null);
                    }
                  }}
                >
                  <DeleteOutline />
                </IconButton>
              </ListItem>
            ))}
            <ListItem
              onClick={
                offline
                  ? undefined
                  : () => {
                      if (available()) setBindOpen(true);
                    }
              }
              aria-disabled={offline}
              sx={{ cursor: offline ? 'default' : 'pointer', minHeight: 53, gap: 1, ...(offline && disabledRowSx) }}
            >
              <Typography sx={{ fontSize: 17, color: 'primary.main' }}>{t('peripheral.addDevice')}</Typography>
              {!bound.length && <Error color="error" sx={{ fontSize: 22 }} />}
            </ListItem>
          </SettingsGroup>
        )}
        {!wifi && <BleTxPowerSetting deviceUUID={id} settingsAction="peripheralSettings" />}
        <MobileRemoveDevice deviceUUID={id} subUUID={gStripe.customerInfo.subUUID} deviceName={title} named />
        {!wifi && <LockSettingsExtras deviceUUID={id} autoUnlock={false} showPreferences={isBike(model)} />}
      </List>
      {wifiOpen && <AppHubWifi connectAfterPassword deviceUUID={id} onClose={() => setWifiOpen(false)} />}
      <Drawer
        anchor="bottom"
        open={bindOpen}
        onClose={() => setBindOpen(false)}
        PaperProps={{
          sx: {
            height: '65dvh',
            borderTopLeftRadius: '28px',
            borderTopRightRadius: '28px',
            overflow: 'hidden',
            pb: 'env(safe-area-inset-bottom)',
          },
        }}
      >
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', flexShrink: 0, bgcolor: 'background.paper' }}>
          <IconButton
            aria-label={t('pages.ir.remote.cancel')}
            onClick={() => setBindOpen(false)}
            sx={{ width: 48, height: 48 }}
          >
            <Close />
          </IconButton>
        </Box>
        <List sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
          {targets.length === 0 && (
            <ListItem>
              <ListItemText primary={t('peripheral.noDevices')} />
            </ListItem>
          )}
          {targets.map((target) => (
            <ListItem
              key={target.deviceUUID}
              aria-busy={bindingTarget === target.deviceUUID}
              onClick={async () => {
                if (busy || bindingTarget) return;
                setBindingTarget(target.deviceUUID);
                try {
                  if (await run('bind', { target: target.deviceUUID })) setBindOpen(false);
                } finally {
                  setBindingTarget(null);
                }
              }}
            >
              <ListItemText primary={target.deviceName || target.deviceModel} sx={{ flex: '0 1 auto' }} />
              {bindingTarget === target.deviceUUID && <CircularProgress size={18} sx={{ ml: '3px', flexShrink: 0 }} />}
            </ListItem>
          ))}
        </List>
      </Drawer>
    </Box>
  );
}
