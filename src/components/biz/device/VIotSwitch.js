import { notifyNative } from '@/services/appBridge';
import { isAppLockModel } from '@/services/appLockSettings';
import { isAppHome } from '@/services/deviceService';
import { Box, IconButton } from '@mui/material';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import Hider from '@/components/biz/Hider';
import { gUtils } from '@/utils/gUtils';
import { gConfig } from '@/constants/gConfig';
import { keyframes } from '@mui/system';
import LockRoundedIcon from '@mui/icons-material/LockRounded';
import LockOpenRoundedIcon from '@mui/icons-material/LockOpenRounded';
import MeetingRoomRoundedIcon from '@mui/icons-material/MeetingRoomRounded';
import DoorFrontRoundedIcon from '@mui/icons-material/DoorFrontRounded';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import { ios } from '@/theme/appHomeStyle';
import { useOperationFailed } from '@/hooks/useFailureToast';

const tintedTones = {
  locked: { bg: ios.redFill, fg: ios.red },
  unlocked: { bg: ios.tintFill, fg: ios.tint },
  unknown: { bg: ios.fill, fg: '#AEAEB2' },
};
// badge：右下角的小角标，标明 Hub3 Pro 的哪一路：继电器 R1/R2、JEM-A 门锁 J1/J2，配色相同
const badgeTone = { bg: '#fff', fg: ios.secondaryLabel, border: ios.separator };
const TintedIcon = ({ size, tone, Icon, badge }) => (
  <Box
    sx={{
      position: 'relative',
      width: size,
      height: size,
      borderRadius: '50%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      bgcolor: tintedTones[tone].bg,
      color: tintedTones[tone].fg,
      transition: `background-color 0.25s ease, color 0.25s ease, transform 0.2s ${ios.spring}`,
    }}
  >
    {Icon ? <Icon sx={{ fontSize: Math.round(size * 0.46) }} /> : null}
    {badge !== undefined && (
      <Box
        sx={{
          position: 'absolute',
          right: -2,
          bottom: -2,
          minWidth: 14,
          height: 14,
          px: '3px',
          boxSizing: 'border-box',
          borderRadius: '7px',
          bgcolor: badgeTone.bg,
          color: badgeTone.fg,
          border: `1px solid ${badgeTone.border}`,
          fontSize: 9,
          fontWeight: 700,
          lineHeight: '12px',
          textAlign: 'center',
        }}
      >
        {badge}
      </Box>
    )}
  </Box>
);
// An open sensor reads like a lock: closed in the locked colour, open in the unlocked one, grey while unknown.
const openSensorTones = { Closed: 'locked', Open: 'unlocked' };
// A 模式由操作盘自动上锁：点了解锁后先按「已解锁」亮这么久，之后回到原样
const JEMA_UNLOCK_SHOW_MS = 5000;
const os2LockModels = [gConfig.sesameDeviceModel.sesame_2, gConfig.sesameDeviceModel.sesame_4];
const lockTone = (checked) => (checked === undefined ? 'unknown' : checked ? 'unlocked' : 'locked');

// Bike / Bot 执行指令后按钮左右抖动（3% 宽度，60ms 往返），持续 1.5 秒
const shake = keyframes`from { transform: translateX(-3%); } to { transform: translateX(3%); }`;
const isShakeModel = (model) =>
  gUtils.isBotModel(model) ||
  model === gConfig.sesameDeviceModel.bike_1 ||
  model === gConfig.sesameDeviceModel.ssm_bike2 ||
  model === gConfig.sesameDeviceModel.ssm_bike3;
// Bike 1 不属于 isLockModel（列表点击直接进入设置页），但列表中同样显示开锁按钮
const isLockButtonModel = (model) => gUtils.isLockModel(model) || model === gConfig.sesameDeviceModel.bike_1;

const VIotSwitch = ({
  gIot,
  deviceUUID,
  shareKey,
  model = 'ssm_touch_pro',
  defaultState = undefined,
  relayIndex = gConfig.hub3RelayId.relay1,
  relayEnabled = true,
  jemaIndex,
  jemaMode = 0,
  onCommand,
  onCommandStart,
  position,
  size = 51,
  botIndex,
  disabled = false,
}) => {
  const operationFailed = useOperationFailed();
  const inFlight = useRef(false);
  const lastCommandAt = useRef(-Infinity);
  const [shaking, setShaking] = useState(false);
  const shakeTimer = useRef();
  const stopShake = () => {
    clearTimeout(shakeTimer.current);
    setShaking(false);
  };
  useEffect(() => () => clearTimeout(shakeTimer.current), []);
  const [jemaUnlocking, setJemaUnlocking] = useState(false);
  const jemaTimer = useRef();
  useEffect(() => () => clearTimeout(jemaTimer.current), []);
  const execute = async (command) => {
    const lock = isLockButtonModel(model);
    const now = performance.now();
    if (disabled || inFlight.current || (lock && now - lastCommandAt.current < 1000)) return;
    lastCommandAt.current = now;
    inFlight.current = true;
    if (isShakeModel(model)) {
      clearTimeout(shakeTimer.current);
      setShaking(true);
      shakeTimer.current = setTimeout(stopShake, 1500);
    }
    try {
      if (lock && isAppHome) notifyNative('haptic', { duration: 100 });
      onCommandStart?.();
      await command();
    } catch (error) {
      stopShake();
      operationFailed('components/biz/device/VIotSwitch.execute', error);
    } finally {
      inFlight.current = false;
    }
  };
  // Start from the known state so a remount (e.g. switching app tabs) doesn't flash the unknown state.
  const [checked, setChecked] = useState(() => (defaultState ? defaultState === 'unlocked' : undefined));
  const [isShow, setIsShow] = useState(true);

  useEffect(() => {
    if (deviceUUID) {
      if (deviceUUID.includes('----') || deviceUUID === '') {
        setIsShow(false);
      }
    }
  }, [model]);

  useEffect(() => {
    setChecked(defaultState ? defaultState === 'unlocked' : undefined);
  }, [defaultState]);

  const handleChange = (e) => {
    e.stopPropagation();
    execute(() => (onCommand ? onCommand() : gIot.sendCommandToWM2({ device_id: deviceUUID, sescretKey: shareKey })));
  };

  const stateView = useMemo(() => {
    if (gUtils.isBotModel(model)) {
      return (
        <IconButton
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            execute(() =>
              onCommand
                ? onCommand()
                : gIot.sendCommandToWM2({
                    device_id: deviceUUID,
                    sescretKey: shareKey,
                    cmd: Number.isInteger(botIndex) ? 170 + botIndex : 89,
                  })
            );
          }}
        >
          <TintedIcon size={size} tone={checked === undefined ? 'unknown' : 'unlocked'} Icon={PlayArrowRoundedIcon} />
        </IconButton>
      );
    }
    if (isLockButtonModel(model)) {
      return (
        <IconButton disabled={disabled} onClick={handleChange}>
          <TintedIcon size={size} tone={lockTone(checked)} Icon={checked ? LockOpenRoundedIcon : LockRoundedIcon} />
        </IconButton>
      );
    }
    if (gUtils.isOPSModel(model)) {
      return (
        <IconButton>
          <TintedIcon
            size={size}
            tone={openSensorTones[defaultState] || 'unknown'}
            Icon={defaultState === 'Open' ? MeetingRoomRoundedIcon : DoorFrontRoundedIcon}
          />
        </IconButton>
      );
    }
    // 按钮缩小后边距也跟着收，四个一行才放得下
    const hub3ButtonSx = size < 51 ? { p: '4px' } : undefined;
    if (gUtils.isHub3Pro(model) && Number.isInteger(jemaIndex)) {
      // JEM-A 门锁按运行模式动作：
      //   A 单次解锁：点一下发解锁，操作盘到时自动上锁
      //   B 翻转 / E：已上锁发解锁、已解锁发上锁；没有监视线（状态未知）时发翻转
      const isModeA = jemaMode === gConfig.hub3JemaMode.A;
      const jemaOp = isModeA
        ? gConfig.hub3JemaOp.unlock
        : checked === false
          ? gConfig.hub3JemaOp.unlock
          : checked === true
            ? gConfig.hub3JemaOp.lock
            : gConfig.hub3JemaOp.toggle;
      const unlocked = checked === true || jemaUnlocking;
      return (
        <IconButton
          disabled={disabled}
          sx={hub3ButtonSx}
          onClick={(e) => {
            e.stopPropagation();
            execute(async () => {
              await gIot.sendCommandToHub3WithConnectionId({
                device_id: deviceUUID,
                secretKey: shareKey,
                cmd: gConfig.cmdCode.HUB3_ITEM_CODE_JEMA,
                iotPayload: { channel: jemaIndex, op: jemaOp },
              });
              if (!isModeA) return; // B/E 的结果以监视线上报为准
              clearTimeout(jemaTimer.current);
              setJemaUnlocking(true);
              jemaTimer.current = setTimeout(() => setJemaUnlocking(false), JEMA_UNLOCK_SHOW_MS);
            });
          }}
        >
          <TintedIcon
            size={size}
            tone={unlocked ? 'unlocked' : lockTone(checked)}
            Icon={unlocked ? LockOpenRoundedIcon : LockRoundedIcon}
            badge={`J${jemaIndex}`}
          />
        </IconButton>
      );
    }
    if (gUtils.isHub3Pro(model)) {
      const disabled = relayEnabled === false;
      return (
        <IconButton
          disabled={disabled}
          sx={hub3ButtonSx}
          onClick={(e) => {
            e.stopPropagation();
            if (disabled) return;
            // 持续开/关：当前为开(checked=true) -> 发关，否则 -> 发开
            const action = checked ? gConfig.hub3RelayAction.off : gConfig.hub3RelayAction.on;
            execute(() =>
              gIot.sendCommandToHub3WithConnectionId({
                device_id: deviceUUID,
                secretKey: shareKey,
                cmd: gConfig.cmdCode.HUB3_ITEM_CODE_RELAY_SWITCH,
                iotPayload: { relayId: relayIndex, action },
              })
            );
          }}
        >
          <TintedIcon
            size={size}
            tone={disabled ? 'unknown' : lockTone(checked)}
            Icon={checked && !disabled ? LockOpenRoundedIcon : LockRoundedIcon}
            badge={`R${relayIndex}`}
          />
        </IconButton>
      );
    }
    return <></>;
  }, [
    checked,
    model,
    deviceUUID,
    shareKey,
    handleChange,
    relayIndex,
    relayEnabled,
    jemaIndex,
    jemaMode,
    jemaUnlocking,
    onCommand,
    botIndex,
    size,
  ]);
  return (
    <>
      <Hider show={isShow}>
        <Box
          sx={{
            position: 'relative',
            display: 'inline-flex',
            ...(shaking ? { animation: `${shake} 60ms linear infinite alternate` } : {}),
            '& .MuiIconButton-root:active > div': { transform: 'scale(0.9)' },
          }}
        >
          {stateView}
          {Number.isFinite(position) && isAppLockModel(model) && (
            <Box
              sx={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: size,
                height: size,
                transform: `translate(-50%, -50%) rotate(${-position}deg)`,
                // OS3 locks report the angle sparsely; ease between reports as the former native app did.
                transition: os2LockModels.includes(model) ? undefined : 'transform 0.5s ease-in-out',
                pointerEvents: 'none',
              }}
            >
              <Box
                sx={{
                  position: 'absolute',
                  right: 5,
                  top: '50%',
                  width: size > 51 ? 8 : 6,
                  height: size > 51 ? 8 : 6,
                  borderRadius: '50%',
                  bgcolor: checked === undefined ? 'info.light' : checked ? 'primary.main' : '#c74740',
                  transform: 'translateY(-50%)',
                }}
              />
            </Box>
          )}
        </Box>
      </Hider>
    </>
  );
};

export default VIotSwitch;
