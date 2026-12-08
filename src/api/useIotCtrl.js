import { useCallback } from 'react';
import { Cmac } from '@/utils/Cmac';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { ACTION_TYPES } from '@constants/messageConstants.js';
import { biz3utils } from '@/utils/biz3utils.js';
import WebSocketManager from '../websocket/WebSocketManager.ts';
import { isAppHome } from '@/services/deviceService';
import { appIotHistoryPrefix } from '@/services/appBridge';
import { Buffer } from 'buffer';
import { gConfig } from '@constants/gConfig.js';
import useOperateIoT from '@/hooks/useOperateIoT';
import { getEnvId } from '@/utils/envIdentity.js';

// APP 内 IoT 开关锁的历史标签类型（APP 用户 WIFI 类型，历史记录显示 wifi icon），由宿主决定；PC 不设，沿用 BIZ 类型
const APP_IOT_HISTORY_PREFIX = appIotHistoryPrefix;
const UNLOGIN_HISTORY_UUID = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
const PubedDeviceStateChange = 'pubDeviceStateChange';
const PubedUserDeviceChange = 'pubUserDeviceChange';

// IoT 开关锁命令携带的历史标签：2 字节前缀 + 16 字节 UUID，base64；
// 未取得 envId/subUUID（访客）时按协议使用全 ff，云端显示为未登入用户
const iotHistoryTag = (subUUID) =>
  biz3utils.uuidBuffer(getEnvId() || subUUID || UNLOGIN_HISTORY_UUID, APP_IOT_HISTORY_PREFIX);

export const useIotCtrl = (gAuth, gStripe, gManageDevice) => {
  const { sendCmd } = useOperateIoT();

  const handleTriggerResponse = useCallback(
    (message) => {
      switch (message.action) {
        case ACTION_TYPES.BIZ3_TRIGGER_LOCKER:
          if (message.op === PubedDeviceStateChange) {
            gManageDevice.updateDeviceState(message.data);
          } else if (message.op === PubedUserDeviceChange) {
            gManageDevice.getCompanyDevices();
          }
          break;
        default:
          break;
      }
    },
    [gAuth]
  );

  useWebSocket(ACTION_TYPES.BIZ3_TRIGGER_LOCKER, handleTriggerResponse);

  const sendCommandToWM2 = useCallback(
    async ({ device_id, cmd = 88, sescretKey }) => {
      const sign = await Cmac.cmacTime(sescretKey);
      const history = iotHistoryTag(gStripe.customerInfo.subUUID);
      const msgData = {
        action: ACTION_TYPES.BIZ3_TRIGGER_LOCKER,
        cmd,
        sign,
        history,
        device_id,
      };
      await WebSocketManager.sendMessage(msgData, false);
    },
    [gStripe.customerInfo.subUUID]
  );

  const handleSesameItemOperation = useCallback((iotPayload, payloadArray) => {
    const sesameId = iotPayload.sesameId;
    const cleanSesameId = sesameId?.replace(/-/g, '') ?? '';
    const sesameIdArray = biz3utils.hexStringToUint8Array(cleanSesameId);

    const sesameSecretKey = iotPayload.ssmSecKa;
    // 固件按固定结构校验长度（nickName 为空时至少 92 字节），删除时只比对 UUID；
    // 只有 Hub3 上报 UUID、本地没有该设备钥匙时补 16 字节 0 占位，否则命令会被固件静默丢弃
    const secretKeyArray = sesameSecretKey ? biz3utils.hexStringToUint8Array(sesameSecretKey) : new Uint8Array(16);

    const nickName = iotPayload.nickName || '';
    const nickNameArray = biz3utils.stringToUint8Array(nickName);
    const NICKNAME_LENGTH_BYTE_SIZE = 1;
    const PRODUCT_TYPE_BYTE_SIZE = 1;
    const MATTER_PRODUCT_TYPE_BYTE_SIZE = 1;

    if (nickNameArray.length > 255) {
      throw new Error('Nickname too long to fit in one-byte length field');
    }
    const nickNameArrayLength = nickNameArray.length;

    const productTypeValue = biz3utils.getProductTypeFromModelName(iotPayload.deviceModel);
    const productTypeArray = new Uint8Array([productTypeValue]);

    const matterProductTypeValue = biz3utils.getMatterProductTypeFromModelName(iotPayload.deviceModel);
    const matterProductTypeArray = new Uint8Array([matterProductTypeValue]);

    // 构造 payload 数组
    const iotPayloadArrayLength =
      sesameIdArray.length +
      secretKeyArray.length +
      NICKNAME_LENGTH_BYTE_SIZE +
      nickNameArray.length +
      PRODUCT_TYPE_BYTE_SIZE +
      MATTER_PRODUCT_TYPE_BYTE_SIZE;

    const iotPayloadArray = new Uint8Array(iotPayloadArrayLength);
    let offset = 0;
    iotPayloadArray.set(sesameIdArray, offset);
    offset += sesameIdArray.length;
    iotPayloadArray.set(secretKeyArray, offset);
    offset += secretKeyArray.length;
    iotPayloadArray[offset] = nickNameArrayLength;
    offset += NICKNAME_LENGTH_BYTE_SIZE;
    iotPayloadArray.set(nickNameArray, offset);
    offset += nickNameArrayLength;
    iotPayloadArray.set(productTypeArray, offset);
    offset += PRODUCT_TYPE_BYTE_SIZE;
    iotPayloadArray.set(matterProductTypeArray, offset);

    // 合并到 payloadArray 并返回结果
    const newPayloadArray = new Uint8Array(payloadArray.length + iotPayloadArray.length);
    newPayloadArray.set(payloadArray, 0);
    newPayloadArray.set(iotPayloadArray, payloadArray.length);

    return newPayloadArray;
  }, []);

  // DFU 用这个， 需要传 connectionId， 方便 Hub3 回报 DFU 结果
  const sendCommandToHub3WithConnectionId = useCallback(
    async ({ device_id, hub3_id, cmd = gConfig.cmdCode.ssmOSUpdate, secretKey, iotPayload = {} }) => {
      if (!hub3_id) {
        hub3_id = device_id;
      }
      // 旧 Hub 3 用末段 MAC, Hub 3 Pro 用完整 uuid —— 与固件订阅的 topic 一致
      const topic = `wm2${biz3utils.hub3TopicId(hub3_id)}cmd`;
      console.log('==> topic', topic);

      const sign = await Cmac.cmacTime(secretKey);
      const signArray = biz3utils.hexStringToUint8Array(sign);

      const cmdArray = new Uint8Array(1);
      cmdArray[0] = cmd;

      // device_id 转为 Uint8Array
      const didArray = biz3utils.stringToUint8Array(device_id);

      /* 使用 BIZ3_OPERATE_IOT 时， connectionId 在云端自动添加 , 
         本来想借用 sendCommandToWM2， 把 connectionId 添加到 history 中 ， 
          WebSocketManager.getConnectionId() 方法已实现， 暂时保留此方法
         */
      // 取得 connectionId 并转为 Uint8Array
      // const cid = WebSocketManager.getConnectionId(); // base64 字符串
      // console.log('==> cid', cid);
      // const cidArray = Buffer.from(cid, 'base64');
      // console.log('==> cidArray', cidArray);

      // 拼接 signArray + cmdArray + didArray + cidArray
      // const totalLength = signArray.length + cmdArray.length + didArray.length + cidArray.length;

      const totalLength = signArray.length + cmdArray.length + didArray.length;
      let payloadArray = new Uint8Array(totalLength);
      let offset = 0;
      payloadArray.set(signArray, offset);
      offset += signArray.length;
      payloadArray.set(cmdArray, offset);
      offset += cmdArray.length;
      payloadArray.set(didArray, offset);
      offset += didArray.length;
      // payloadArray.set(cidArray, offset);

      if (Object.keys(iotPayload).length > 0) {
        switch (cmd) {
          case gConfig.cmdCode.SSM3_ITEM_REMOVE_SESAME:
            /* SSM3_ITEM_REMOVE_SESAME 与 SSM3_ITEM_ADD_SESAME 的逻辑一样 */
            payloadArray = handleSesameItemOperation(iotPayload, payloadArray);
            break;
          case gConfig.cmdCode.SSM3_ITEM_ADD_SESAME:
            payloadArray = handleSesameItemOperation(iotPayload, payloadArray);
            break;

          case gConfig.cmdCode.HUB3_ITEM_CODE_LED_DUTY:
            {
              const op = iotPayload.op;
              const duty = iotPayload.duty;

              // 参数有效性检查
              if (op === undefined || duty === undefined) {
                console.error('Missing required parameters: op or duty');
                return;
              }

              // 边界检查确保值在Uint8范围内
              if (op < 0 || op > 255 || duty < 0 || duty > 255) {
                console.error('Parameters out of range for Uint8Array: op=', op, ', duty=', duty);
                return;
              }

              const iotPayloadArray = new Uint8Array(2);
              iotPayloadArray[0] = op;
              iotPayloadArray[1] = duty;

              // 合并到 payloadArray
              const newPayloadArray = new Uint8Array(payloadArray.length + iotPayloadArray.length);
              newPayloadArray.set(payloadArray, 0);
              newPayloadArray.set(iotPayloadArray, payloadArray.length);
              payloadArray = newPayloadArray;
            }
            break;

          case gConfig.cmdCode.HUB3_ITEM_CODE_RELAY_SWITCH:
            {
              // Hub3 继电器分路开关命令：payload = [relayId(1B), action(1B), historyTag(18B)]
              // relayId: 1=继电器一, 2=继电器二；action: 0=关, 1=开；historyTag 同开关锁命令
              const relayId = iotPayload.relayId !== undefined ? iotPayload.relayId : gConfig.hub3RelayId.relay1;
              const action = iotPayload.action !== undefined ? iotPayload.action : gConfig.hub3RelayAction.on;

              // 边界检查确保值在Uint8范围内
              if (relayId < 0 || relayId > 255 || action < 0 || action > 255) {
                console.error('Parameters out of range for Uint8Array: relayId=', relayId, ', action=', action);
                return;
              }

              const tagArray = Buffer.from(iotHistoryTag(gStripe.customerInfo.subUUID), 'base64');
              const iotPayloadArray = new Uint8Array(2 + tagArray.length);
              iotPayloadArray[0] = relayId;
              iotPayloadArray[1] = action;
              iotPayloadArray.set(tagArray, 2);

              // 合并到 payloadArray
              const newPayloadArray = new Uint8Array(payloadArray.length + iotPayloadArray.length);
              newPayloadArray.set(payloadArray, 0);
              newPayloadArray.set(iotPayloadArray, payloadArray.length);
              payloadArray = newPayloadArray;
            }
            break;
          case gConfig.cmdCode.HUB3_ITEM_CODE_JEMA:
            {
              // Hub3 Pro JEM-A 门锁口命令：payload = [channel(1B), op(1B), historyTag(18B)]
              // channel: 1=门锁一, 2=门锁二；op: 0=解锁 1=上锁 2=翻转 3=查询 0x10+模式=设置运行模式；historyTag 同开关锁命令
              const channel = iotPayload.channel;
              const op = iotPayload.op !== undefined ? iotPayload.op : gConfig.hub3JemaOp.unlock;
              const isSetMode =
                op >= gConfig.hub3JemaOp.setModeBase && op <= gConfig.hub3JemaOp.setModeBase + gConfig.hub3JemaMode.E;
              if (![1, 2].includes(channel) || !Number.isInteger(op) || ((op < 0 || op > 3) && !isSetMode)) {
                console.error('Invalid JEM-A command: channel=', channel, ', op=', op);
                return;
              }

              const tagArray = Buffer.from(iotHistoryTag(gStripe.customerInfo.subUUID), 'base64');
              const iotPayloadArray = new Uint8Array(2 + tagArray.length);
              iotPayloadArray[0] = channel;
              iotPayloadArray[1] = op;
              iotPayloadArray.set(tagArray, 2);

              const newPayloadArray = new Uint8Array(payloadArray.length + iotPayloadArray.length);
              newPayloadArray.set(payloadArray, 0);
              newPayloadArray.set(iotPayloadArray, payloadArray.length);
              payloadArray = newPayloadArray;
            }
            break;
          case gConfig.cmdCode.HUB3_ITEM_CODE_CLEAR_WIFI_SSID:
            break;

          case gConfig.cmdCode.HUB3_ITEM_CODE_ACCESS_MODE:
            {
              // Hub3 Pro 接入方式：payload = [mode(1B)]，0=自动 1=有线LAN 2=WiFi 3=SIM
              const mode = iotPayload.mode;
              if (!Number.isInteger(mode) || mode < 0 || mode > 3) {
                console.error('Invalid access mode:', mode);
                return;
              }
              const newPayloadArray = new Uint8Array(payloadArray.length + 1);
              newPayloadArray.set(payloadArray, 0);
              newPayloadArray[payloadArray.length] = mode;
              payloadArray = newPayloadArray;
            }
            break;

          case gConfig.cmdCode.HUB3_ITEM_CODE_REBOOT:
            {
              // Hub3 Pro 重启：payload = [kind(1B)]，0=reboot-app 1=reboot-os
              const kind = iotPayload.kind;
              if (!Object.values(gConfig.hub3RebootKind).includes(kind)) {
                console.error('Invalid reboot kind:', kind);
                return;
              }
              const newPayloadArray = new Uint8Array(payloadArray.length + 1);
              newPayloadArray.set(payloadArray, 0);
              newPayloadArray[payloadArray.length] = kind;
              payloadArray = newPayloadArray;
            }
            break;

          default:
            console.warn('Unsupported cmd for iotPayload:', cmd);
            break;
        }
      }
      const payload = Buffer.from(payloadArray).toString('base64');
      await sendCmd({ topic, payload, op: 'cmd' }, !isAppHome);
    },
    [sendCmd, handleSesameItemOperation, gStripe.customerInfo.subUUID]
  );

  return {
    sendCommandToWM2,
    sendCommandToHub3WithConnectionId,
  };
};
