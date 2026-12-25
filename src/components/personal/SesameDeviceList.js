import { requestNative } from '@/services/appBridge';
import { bleStateLabel } from '@/services/blePresentation';
import { reportFailure } from '@/services/operationFailure';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { reportDeviceLocation } from '@/services/deviceLocation';
import { useBotScripts } from '@/hooks/useBotScripts';
import { useAppOnlyNotice } from '@/hooks/useBleSnapshot';
import { isScriptBotModel } from '@/services/botScripts';
import { deviceService, isAppHome } from '@/services/deviceService';
import { isGuestKey } from '@/services/commandSign';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import BotScriptList from './BotScriptList';
import { cardSwitchRow, cardTrailingPad } from './deviceCardLayout';
import { DeviceCardFooter, DeviceCardNote, DeviceCardRow, DeviceCardSwitch, deviceCardSx } from './DeviceCard';
import React, { useState, useEffect, useRef, useCallback, useSyncExternalStore, useContext } from 'react';
import { Box, List, Collapse, Typography } from '@mui/material';
import DeviceLinkIcons from '@/components/DeviceLinkIcons';
import { BatteryBadge } from '../biz/device/BatteryLevel';
import VIotSwitch, { isLockButtonModel } from '../biz/device/VIotSwitch';
import { VerticalSortable, useSortableRow, arrayMove } from '@/components/VerticalSortable';
import { DataSearch } from '../biz/device/DataSearch';
import MobileHub3RemoteList from '@/components/MobileHub3RemoteList';
import { AirStatusSummary } from '@/pages/personal/devices/wifi-module/ir/components/AirRemoteStatus.js';
import DisclosureChevron from '@/components/DisclosureChevron';
import { ios, appSectionLabelSx, hoverSx } from '@/theme/appHomeStyle';
import ListEmpty from '@/components/ListEmpty';
import { listSearchSx } from '@/services/appNavigation';
import { useTranslation } from 'react-i18next';
import { gUtils } from '@/utils/gUtils';
import { Error } from '@mui/icons-material';
import { HUB3_OUTPUTS, isHub3OutputEnabled, hub3JemaMode } from '@/utils/hub3Outputs';

export const getDeviceLockState = (device) => {
  if (device.stateInfo?.hasOwnProperty('wm2State') && device.stateInfo.wm2State !== true) {
    return undefined;
  }
  if (gUtils.isHub3Pro(device.deviceModel)) {
    return device.stateInfo?.relayStatus === 1 ? 'unlocked' : 'locked';
  }
  return device.stateInfo?.CHSesame2Status;
};

// Hub3 Pro 分路继电器状态：relayIndex = 1 / 2
const getRelayLockState = (device, relayIndex) => {
  // 设备离线（wm2State !== true）时置为未知（灰色）
  if (device.stateInfo?.hasOwnProperty('wm2State') && device.stateInfo.wm2State !== true) {
    return undefined;
  }
  const info = device.stateInfo?.relayInfo || {};
  let status = info[`status${relayIndex}`];
  // 兼容旧数据：relayInfo 缺失时，第一路退回旧字段 relayStatus
  if (status === undefined && relayIndex === 1) {
    status = device.stateInfo?.relayStatus;
  }
  return Number(status) === 1 ? 'unlocked' : 'locked';
};

// Hub3 Pro JEM-A 门锁状态：jemaStatusN 0=解锁 1=上锁，2/缺省=未知（无监视线）
const getJemaLockState = (device, jemaIndex) => {
  if (device.stateInfo?.hasOwnProperty('wm2State') && device.stateInfo.wm2State !== true) {
    return undefined;
  }
  const status = Number((device.stateInfo?.relayInfo || {})[`jemaStatus${jemaIndex}`]);
  return status === 0 ? 'unlocked' : status === 1 ? 'locked' : undefined;
};

// Hub3 Pro 一行最多 4 个按钮（继电器 1/2、门锁 1/2），设置里关掉的那一路不显示
const Hub3ProOutputs = ({ device, gIot, localOnly, outputs, size, pad }) => {
  const relayInfo = device.stateInfo?.relayInfo;
  return outputs.map((o) => (
    <VIotSwitch
      key={`${o.kind}${o.index}`}
      model={device.deviceModel}
      deviceUUID={device.deviceUUID}
      gIot={gIot}
      shareKey={device.secretKey}
      size={size}
      pad={pad}
      disabled={localOnly}
      {...(o.kind === 'relay'
        ? { relayIndex: o.index, relayEnabled: !localOnly, defaultState: getRelayLockState(device, o.index) }
        : {
            jemaIndex: o.index,
            jemaMode: hub3JemaMode(relayInfo, o.index),
            defaultState: getJemaLockState(device, o.index),
          })}
    />
  ));
};

const SortableItemComponent = ({
  device,
  callRowClick,
  gIot,
  enableDrag,
  expanded,
  setExpanded,
  localOnly,
  selected,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    style,
    isDragging: sortableIsDragging,
  } = useSortableRow(device.deviceUUID, !enableDrag);

  const nativeDevices = useSyncExternalStore(deviceService.subscribe, deviceService.getSnapshot);
  const native = isAppHome ? nativeDevices[device.deviceUUID.toUpperCase()] : null;
  const { gStripe } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const bot = useBotScripts(device.deviceUUID, device.deviceModel, localOnly);
  const isScriptBot = bot.enabled;
  const webScripts = !isAppHome && isScriptBotModel(device.deviceModel);
  const appOnly = useAppOnlyNotice();
  const reportError = (error) => {
    // The offline list is also shown before the session is ready, outside the provider operationFailed needs.
    if (localOnly) return reportFailure('components/personal/SesameDeviceList.localCommand', error);
    operationFailed('components/personal/SesameDeviceList.reportError', error);
  };
  const runNative = (scriptIndex) =>
    requestNative('command', {
      deviceUUID: device.deviceUUID,
      ...(scriptIndex === undefined ? {} : { scriptIndex }),
    }).catch(reportError);
  // 云端标记只能用蓝牙的钥匙：锁按网关不在线显示。
  const bleOnly = device.bleOnly === true;
  const cloudDevice =
    bleOnly && isLockButtonModel(device.deviceModel)
      ? { ...device, stateInfo: { ...device.stateInfo, wm2State: false } }
      : device;
  const shownDevice = native?.bleConnected
    ? {
        ...device,
        stateInfo: { ...device.stateInfo, wm2State: true, CHSesame2Status: native.bleState.toLowerCase() },
      }
    : cloudDevice;
  const { t } = useTranslation();
  // 卡片下方的展開區：種類只由機種決定，沒有內容就沒有展開區。Hub3 与 Hub3 Pro 都有遥控器列表。
  const remoteList = device.stateInfo?.remoteList;
  const footer = localOnly
    ? null
    : device.deviceModel === 'hub_3' || gUtils.isHub3Pro(device.deviceModel)
      ? remoteList?.length > 0
        ? 'remotes'
        : null
      : isScriptBot || webScripts
        ? 'scripts'
        : null;
  // 遙控器清單預設展開，讓客人看得到裡面有東西；客人自己選過的以客人的為準。
  const isExpanded = !!footer && (expanded[device.deviceUUID] ?? footer === 'remotes');

  // 带着选中进来（如从视觉页点卡片）时把这台滚到可见处；在列表里点选不滚
  const cardRef = useRef(null);
  const setCardRef = useCallback(
    (node) => {
      setNodeRef(node);
      cardRef.current = node;
    },
    [setNodeRef]
  );
  useEffect(() => {
    if (!selected) return undefined;
    // App 切页时会滚回顶部，它的 effect 在这之后才执行，所以等下一帧再定位
    const frame = requestAnimationFrame(() => cardRef.current?.scrollIntoView({ block: 'center' }));
    return () => cancelAnimationFrame(frame);
  }, []);

  // 处理箭头图标点击事件
  const handleArrowClick = (e) => {
    e.stopPropagation();
    // 鍵盤拖曳進行中不切換，也不向原生 App 要腳本
    if (sortableIsDragging) return;
    setExpanded(device.deviceUUID, !isExpanded);
    if (isScriptBot && !isExpanded) requestNative('scripts', { deviceUUID: device.deviceUUID }).catch(reportError);
  };

  // 处理整个 item 点击事件
  const handleItemClick = (_e) => {
    callRowClick?.(device);
  };

  const handleSwitchClick = (e) => {
    e.stopPropagation();
  };

  const batteryLevel = native?.bleConnected
    ? (native.batteryPercentage ?? device.stateInfo?.batteryPercentage)
    : device.stateInfo?.batteryPercentage;
  // Hub3 Pro：继电器与 JEM-A 门锁按钮排一行，设置里关掉的那一路不显示
  const outputs = gUtils.isHub3Pro(device.deviceModel)
    ? HUB3_OUTPUTS.filter((o) => isHub3OutputEnabled(device.stateInfo?.relayInfo, o))
    : null;
  const switchRow = cardSwitchRow(outputs?.length);
  const hasFwUpdate =
    device.stateInfo?.currentFwVer && device.stateInfo?.currentFwVer !== device.stateInfo?.latestFwVer;

  return (
    <Box
      ref={setCardRef}
      style={style}
      sx={{
        ...deviceCardSx,
        zIndex: sortableIsDragging ? 1 : undefined,
        boxShadow: sortableIsDragging
          ? '0 8px 24px rgba(0,0,0,0.12)'
          : selected
            ? `inset 0 0 0 2px ${ios.tint}`
            : 'none',
        transition: 'box-shadow 0.2s ease',
      }}
    >
      <DeviceCardRow
        rowRef={setActivatorNodeRef}
        data-device-uuid={device.deviceUUID}
        {...attributes}
        {...listeners}
        onClick={handleItemClick}
        hasFooter={!!footer}
        sx={{
          cursor: callRowClick ? 'pointer' : undefined,
          transition: 'background-color 0.2s ease',
          '&:active:not(:has(button:active))': { bgcolor: ios.pressed },
          ...hoverSx({ bgcolor: ios.pressed }),
        }}
        status={
          <>
            {/* 讀不到狀態的裝置（stateInfo 沒有）不畫連線：沒連上和不知道是兩回事。 */}
            {device.stateInfo && <DeviceLinkIcons native={native} device={cloudDevice} />}
            <BatteryBadge level={batteryLevel} />
            {hasFwUpdate && <Error sx={{ color: 'error.main', fontSize: 19 }} />}
          </>
        }
        name={device.deviceName}
        nameTrailing={
          // Hub3 右侧没有开关：在名称这一行的右栏示意空调遥控器的状态
          !localOnly && device.deviceModel === 'hub_3' && <AirStatusSummary remoteList={remoteList} />
        }
        notes={
          native?.showBle &&
          !native.bleConnected &&
          native.bleState &&
          native.bleState !== 'noBleSignal' && (
            <DeviceCardNote sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {bleStateLabel(native.bleState)}
            </DeviceCardNote>
          )
        }
        trailing={
          <DeviceCardSwitch endInset={switchRow.endInset} onClick={handleSwitchClick}>
            {outputs ? (
              <Hub3ProOutputs
                device={device}
                gIot={gIot}
                localOnly={localOnly || isGuestKey(device.secretKey)}
                outputs={outputs}
                size={switchRow.size}
                pad={switchRow.pad}
              />
            ) : (
              <VIotSwitch
                model={device.deviceModel}
                deviceUUID={device.deviceUUID}
                gIot={gIot}
                defaultState={getDeviceLockState(shownDevice)}
                onCommandStart={
                  isAppHome && !localOnly
                    ? () => {
                        reportDeviceLocation(device, gStripe.customerInfo.subUUID, {
                          channel: native?.bleConnected ? 'ble' : 'iot',
                        });
                      }
                    : undefined
                }
                disabled={(localOnly || bleOnly) && !native?.bleConnected}
                onCommand={
                  native?.bleConnected
                    ? () => runNative(isScriptBot ? (localOnly ? native.scriptIndex : bot.selected) : undefined)
                    : undefined
                }
                position={
                  native?.bleConnected
                    ? native.position
                    : cloudDevice.stateInfo?.wm2State === true && Number.isFinite(cloudDevice.stateInfo?.position)
                      ? Math.trunc((cloudDevice.stateInfo.position * 360) / 1024)
                      : undefined
                }
                botIndex={isScriptBot && !localOnly ? bot.selected : native?.scriptIndex}
                shareKey={device.secretKey}
                size={switchRow.size}
                pad={switchRow.pad}
              />
            )}
          </DeviceCardSwitch>
        }
      />
      {footer && (
        <DeviceCardFooter
          {...listeners}
          onClick={handleArrowClick}
          aria-expanded={isExpanded}
          sx={isExpanded ? { color: ios.tint } : undefined}
        >
          {t(footer === 'remotes' ? 'pages.ir.remote.remoteControl' : 'botSettings.script')}
          <DisclosureChevron open={isExpanded} sx={isExpanded ? { color: ios.tint } : undefined} />
        </DeviceCardFooter>
      )}

      {footer && (
        <Collapse in={isExpanded} timeout="auto" unmountOnExit>
          <Box sx={{ pl: 3, pr: `${cardTrailingPad}px`, pb: 1 }}>
            {footer === 'remotes' ? (
              <MobileHub3RemoteList deviceUUID={device.deviceUUID} device={device} editable={false} />
            ) : (
              <BotScriptList
                scripts={bot.scripts}
                onReorder={webScripts ? appOnly : bot.reorder}
                onError={reportError}
                onRun={(scriptIndex) =>
                  webScripts && cloudDevice.stateInfo?.wm2State !== true
                    ? appOnly()
                    : native?.bleConnected
                      ? runNative(scriptIndex)
                      : gIot.sendCommandToWM2({
                          device_id: device.deviceUUID,
                          sescretKey: device.secretKey,
                          cmd: 170 + scriptIndex,
                        })
                }
              />
            )}
          </Box>
        </Collapse>
      )}
    </Box>
  );
};

// 客人對每台裝置展開區的選擇：{ [deviceUUID]: 是否展開 }。沒選過的裝置不在裡面，照預設顯示。
const expandedStorageKey = 'deviceList.expanded';

const loadExpanded = () => {
  try {
    return JSON.parse(localStorage.getItem(expandedStorageKey)) || {};
  } catch (_) {
    return {};
  }
};

// What a page shows in place of the list when there is no device at all (not a search without matches).
export const DevicesEmpty = ({ loading, onAdd }) => {
  const { t } = useTranslation();
  return (
    <ListEmpty loading={loading} onAdd={onAdd}>
      {t('appHome.noDevices')}
    </ListEmpty>
  );
};

/**
 * 裝置卡片本身（名稱、電量、狀態、開關、展開區），不含搜尋框和台數；裝置清單、裝置地圖和客服世界地圖的地點卡片畫的是同一張。
 * @param {boolean} [localOnly] 不能經雲端操作（離線清單；客服沒有這些裝置的鑰匙）：開關只顯示狀態，藍牙連著才按得下去，沒有展開區
 * @param {object} [sx] 套在整疊卡片外層
 */
export const SesameDeviceCards = ({ devices, gIot, callRowClick, onDragEnd, localOnly = false, selectedUUID, sx }) => {
  const [expanded, setExpandedState] = useState(loadExpanded);

  const setExpanded = (deviceUUID, open) => {
    const next = { ...expanded, [deviceUUID]: open };
    setExpandedState(next);
    try {
      localStorage.setItem(expandedStorageKey, JSON.stringify(next));
    } catch (_) {
      // Only the next launch loses the choice.
    }
  };

  return (
    <VerticalSortable
      ids={devices.map((device) => device.deviceUUID)}
      keyboard
      onMove={(from, to) => onDragEnd?.(arrayMove(devices, from, to), to)}
    >
      <List
        disablePadding
        sx={sx}
        onTouchMoveCapture={() => {
          if (isAppHome && document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
        }}
      >
        {devices.map((device) => (
          <SortableItemComponent
            key={device.deviceUUID}
            localOnly={localOnly}
            device={device}
            callRowClick={callRowClick}
            gIot={gIot}
            enableDrag={!!onDragEnd}
            expanded={expanded}
            setExpanded={setExpanded}
            selected={device.deviceUUID === selectedUUID}
          />
        ))}
      </List>
    </VerticalSortable>
  );
};

const SesameDeviceList = ({ devices, callSearch, callAdd, ...cards }) => {
  const { t } = useTranslation();
  return (
    <Box sx={{ width: '100%' }}>
      <Box sx={listSearchSx}>
        <DataSearch callSearch={callSearch} placeholder={t('appHome.searchDevices')} onAdd={callAdd} />
      </Box>
      <Typography sx={appSectionLabelSx}>{t('appHome.deviceCount', { count: devices.length })}</Typography>
      <SesameDeviceCards devices={devices} sx={{ px: '16px', pb: '16px' }} {...cards} />
    </Box>
  );
};

export default SesameDeviceList;
