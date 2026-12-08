import { cardMode } from './cardMode';
import { cmdCode } from './cmdCode';
import { sesameDeviceModel } from './sesameDeviceModel';
import { sesameTouchProAuthType } from './sesameTouchProAuthType';
import { loginState } from './loginState';

export const gConfig = {
  sesameDeviceModel,
  sesameTouchProAuthType,
  loginState,
  cmdCode,
  cardMode,
  hub3LedDutyOp: {
    set: 0x01,
    get: 0x02,
  },
  // Hub3 LTE 继电器分路控制：relayId 指定哪一路，action 指定开/关
  hub3RelayId: {
    relay1: 1,
    relay2: 2,
  },
  hub3RelayAction: {
    off: 0,
    on: 1,
  },
  // Hub3 Pro JEM-A 门锁口（命令 211：[channel, op, historyTag]）
  hub3JemaChannel: {
    jema1: 1,
    jema2: 2,
  },
  hub3JemaOp: {
    unlock: 0,
    lock: 1,
    toggle: 2,
    query: 3,
    setModeBase: 0x10, // 设置运行模式：op = setModeBase + hub3JemaMode
  },
  // JEM-A 运行模式，需与对接的操作盘设定一致：A 单次解锁（默认）、B 翻转、E 上锁时单次解锁 / 解锁时上锁
  hub3JemaMode: {
    A: 0,
    B: 1,
    E: 2,
  },
  // Hub3 Pro 接入方式（与固件 net_type_t 一致）
  hub3AccessMode: {
    auto: 0,
    ethernet: 1,
    wifi: 2,
    lte: 3,
  },
  // Hub3 Pro 重启方式（HUB3_ITEM_CODE_REBOOT 的 kind 字节）
  hub3RebootKind: {
    app: 0,
    os: 1,
  },
};
