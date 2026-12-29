import { requestNative, notifyNative } from '@/services/appBridge';
import { usePageBack } from '@/hooks/usePageBack';
import PageHeader from '@/components/PageHeader';
import WifiNetworkStatus from './WifiNetworkStatus';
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
  Typography,
} from '@mui/material';
import { Close, DeleteOutline, Error as ErrorIcon } from '@mui/icons-material';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { isAppHome } from '@/services/deviceService';
import { deviceDetailFor } from '@/services/deviceDetail';
import { deviceModelDisplayName } from '@/constants/sesameDeviceModel';
import {
  isBike,
  isSleepy,
  connectsOverAppBle,
  peripheralCapabilities,
  credentialLabels,
  radarCommand,
  radarDistance,
  radarDistanceRange,
  radarValue,
  shouldFixLegacyRadarValue,
  triggerDelayTicks,
  triggerDelaySeconds,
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
import AppHubWifi, { useSetupWifi } from './AppHubWifi';
import AppVoiceShortcut from './AppVoiceShortcut';
import Face3DeviceSettings from './vision/Face3DeviceSettings';
import Face3UnlockClipSetting from './vision/Face3UnlockClipSetting';
import Face3AiPromptSetting from './vision/Face3AiPromptSetting';
import Face3VoiceSetting from './vision/Face3VoiceSetting';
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
  scrollPageSx,
  settingsPageSx,
  SettingsRow,
} from './SettingsGroup';
import useAssistantControl from '@/hooks/useAssistantControl';
import useSliderWrite from '@/hooks/useSliderWrite';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { useDevice } from '@/hooks/useDevice';

export default function PeripheralDeviceSetting({ showBack = true }) {
  const { gManageDevice, gStripe } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const back = usePageBack();
  const settingsNavigate = useSettingsNavigate();
  const location = useLocation();
  const id = params.get('deviceUUID') || '';
  const detail = deviceDetailFor(id, gManageDevice.deviceStatus, [useDevice(id)]);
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
  // 云端不推送 WM2 自己上线、离线的变化：蓝牙读到它连上云端与否时，把清单里的那一条跟上
  const hubOnline = native?.bleConnected ? native.hub?.network?.isIoTWork : undefined;
  useEffect(() => {
    if (hubOnline == null) return;
    const listed = gManageDevice.companyDevices.find((item) => item.deviceUUID?.toUpperCase() === id.toUpperCase());
    if (listed && listed.stateInfo?.wm2State !== hubOnline) {
      gManageDevice.updateDeviceState({ deviceUUID: listed.deviceUUID, stateInfo: { wm2State: hubOnline } });
    }
  }, [id, hubOnline]);
  const caps = peripheralCapabilities(model);
  const [wifiOpen, setWifiOpen] = useSetupWifi(wifi);
  const [bindOpen, setBindOpen] = useState(false);
  const [bindingTarget, setBindingTarget] = useState(null);
  const [unbindingTarget, setUnbindingTarget] = useState(null);
  const [delayOpen, setDelayOpen] = useState(false);
  const fixingRadar = useRef(null);
  const [repairing, setRepairing] = useState(false);
  const lastBindingWarning = useRef(null);
  const [otherBusy, setBusy] = useState(false);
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
  const radarCm = peripheral?.radar === undefined ? undefined : radarDistance(model, peripheral.radar);
  const repairKey =
    isAppHome && caps.includes('face') && shouldFixLegacyRadarValue(model, peripheral?.radar)
      ? id + ':' + peripheral.radar
      : null;
  const radar = useSliderWrite(
    id,
    radarCm ?? 0,
    isAppHome && !offline && !otherBusy && caps.includes('face'),
    (cm) => request('radar', { value: radarValue(model, cm), command: radarCommand(model) }),
    fail
  );
  const busy = otherBusy || radar.editing;
  const send = async (op, body) => {
    setBusy(true);
    try {
      return await request(op, body);
    } finally {
      setBusy(false);
    }
  };
  const canBind = () => {
    if (!available()) return false;
    if (!busy) return true;
    fail(new Error('DEVICE_BUSY'));
    return false;
  };
  const run = async (op, body) => {
    try {
      await send(op, body);
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };
  const writeDelay = async (value) => {
    const result = await send('triggerDelay', { value });
    setDelayOpen(false);
    return result;
  };
  const writable =
    isAppHome && ready && !offline && !sleeping && !busy && (!repairKey || fixingRadar.current === repairKey);
  const radarRow = useAssistantControl(
    'radarDistance',
    id,
    radarCm,
    writable && !repairKey && radarCm !== undefined ? radar.save : null,
    radar.editing && !repairing
  );
  const delayRow = useAssistantControl(
    'triggerDelay',
    id,
    peripheral?.triggerDelay,
    writable && model === 'remote_nano' && peripheral?.triggerDelay !== undefined
      ? (seconds) => writeDelay(triggerDelayTicks.find((ticks) => triggerDelaySeconds(ticks) === seconds))
      : null
  );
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
  // 校正與手動拖曳共用雷達寫入佇列，校正期間仍可操作，完成後只送最後一次選值。
  useEffect(() => {
    if (!repairKey) {
      fixingRadar.current = null;
      return;
    }
    if (!ready || offline || busy || fixingRadar.current === repairKey) return;
    fixingRadar.current = repairKey;
    setRepairing(true);
    radar
      .save(radarDistanceRange.max)
      .catch(fail)
      .finally(() => setRepairing(false));
  }, [repairKey, ready, offline, busy]);
  useEffect(() => {
    if (!wifi || !ready || !native?.bleConnected) return;
    requestNative('hubSettings', { deviceUUID: id, operation: 'scan' }).catch(fail);
  }, [wifi, ready, native?.bleConnected, id]);
  const row = (label, value, click, valueSx, disabled) => (
    <React.Fragment key={label}>
      <SettingsRow label={label} value={value} valueSx={valueSx} onClick={click} disabled={disabled} />
      <Divider />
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
      rowRef={radarRow}
      label={t('accessCtl.auth.radarDetectionDistance')}
      valueText={peripheral?.radar === undefined ? '—' : `${radar.value}cm`}
      {...radarDistanceRange}
      value={radar.value}
      disabled={otherBusy || offline}
      onChange={(_, value) => {
        if (!isAppHome) return;
        setRepairing(false);
        if (value !== radar.value) notifyNative('haptic');
        radar.preview(value);
      }}
      onChangeCommitted={(_, value) => {
        if (available()) radar.commit(value);
      }}
    />
  );
  /* Face3 的雷达侦查距离放进「感应与声音」分组 */
  const face3Group = model === sesameDeviceModel.sesame_face_3;
  return (
    <Box sx={scrollPageSx}>
      {showBack && <PageHeader onBack={back} title={title} />}
      {isAppHome && !sleeping && connectsOverAppBle(model) && (
        <BleStatusBar deviceUUID={id} top={showBack ? undefined : 0} />
      )}
      <List disablePadding sx={settingsPageSx}>
        {!wifi && <MobileDeviceSetting />}
        <SettingsGroup>
          {row(t('pages.sesameAccessControlDevice.index.DeviceModel'), deviceModelDisplayName(model))}
          {model === 'remote_nano' && (
            <>
              <SettingsRow
                rowRef={delayRow}
                label={t('peripheral.triggerDelay')}
                value={t('peripheral.delayValue', {
                  value: triggerDelaySeconds(peripheral?.triggerDelay || 0).toFixed(1),
                })}
                open={delayOpen}
                disabled={offline || sleeping}
                onClick={() => {
                  if (available()) setDelayOpen((open) => !open);
                }}
              />
              <Divider />
              {delayOpen && (
                <LockSettingWheel
                  values={triggerDelayTicks}
                  value={peripheral?.triggerDelay || 0}
                  label={(value) => t('peripheral.delayValue', { value: triggerDelaySeconds(value).toFixed(1) })}
                  title={t('peripheral.triggerDelay')}
                  disabled={busy || !native?.bleConnected}
                  onChange={(value) => {
                    if (!busy && available()) writeDelay(value).catch(fail);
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
                  () => {
                    if (available()) setWifiOpen(true);
                  },
                  undefined,
                  offline
                )}
              {wifiCredentialsVisible &&
                row(
                  t('peripheral.password'),
                  native?.hub?.wifiPwd || '',
                  () => {
                    if (available()) setWifiOpen(true);
                  },
                  undefined,
                  offline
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
          {caps.map((kind) => row(t(`accessCtl.auth.${credentialLabels[kind]}`), undefined, () => openChild(kind)))}
          {isAppHome && appHostSupports('voiceShortcut') && <AppVoiceShortcut deviceUUID={id} deviceModel={model} />}
          <UpgradeFirmware
            key={id}
            device={device}
            Hub3DeviceUUID={device.stateInfo?.wm2UUID}
            readOnly={wifi || sleeping}
          />
          <Divider variant="middle" sx={{ opacity: 0.4 }} />
          {!wifi && <BatteryPercent device={device} />}
          {row(
            'UUID',
            id,
            () => settingsNavigate({ pathname: PATHS.deviceSetting.factoryInfo, search: location.search }),
            { maxWidth: 'none', whiteSpace: 'nowrap', fontSize: 'clamp(10px, 2.9vw, 12px)', letterSpacing: 0 }
          )}
        </SettingsGroup>
        {sleeping && (
          <Typography sx={{ ...groupLabelSx, mx: '16px', mt: '-16px', mb: '24px', pt: '8px' }}>
            {t('peripheral.sleeping', {
              device: t(model === 'remote_nano' ? 'peripheral.nanoName' : 'peripheral.openSensorName'),
            })}
          </Typography>
        )}
        {/* AI 管家：長相（形象）、聲音（音色）與做法（接待設定）說的是同一個東西，放同一組。Face3 一律顯示；能否修改由雲端按鑰匙級別判定 */}
        {face3Group && (
          <SettingsGroup header={t('face3.concierge.group')} footer={t('face3.concierge.hint')} cardSx={rowSeparatorSx}>
            <Face3UnlockClipSetting key={id} deviceUUID={id} />
            <Face3VoiceSetting key={`voice-${id}`} deviceUUID={id} />
            <Face3AiPromptSetting key={`aiPrompt-${id}`} deviceUUID={id} />
          </SettingsGroup>
        )}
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
                  disabled={offline || unbindingTarget === target}
                  aria-label={t('peripheral.removeBinding')}
                  onClick={async () => {
                    if (!canBind()) return;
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
              onClick={() => {
                if (available()) setBindOpen(true);
              }}
              aria-disabled={offline || undefined}
              sx={{ cursor: 'pointer', minHeight: 53, gap: 1, ...(offline && disabledRowSx) }}
            >
              <Typography sx={{ fontSize: 17, color: 'primary.main' }}>{t('peripheral.addDevice')}</Typography>
              {!bound.length && <ErrorIcon color="error" sx={{ fontSize: 22 }} />}
            </ListItem>
          </SettingsGroup>
        )}
        {!wifi && <BleTxPowerSetting deviceUUID={id} settingsAction="peripheralSettings" ready={writable} />}
        <MobileRemoveDevice deviceUUID={id} subUUID={gStripe.customerInfo.subUUID} deviceName={title} named />
        {!wifi && <LockSettingsExtras key={id} deviceUUID={id} autoUnlock={false} showPreferences={isBike(model)} />}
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
                if (!canBind()) return;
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
