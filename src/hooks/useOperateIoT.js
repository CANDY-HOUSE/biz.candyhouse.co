import WebSocketManager from '@/websocket/WebSocketManager.ts';
import { useCallback } from 'react';
import { useWebSocket } from './useWebSocket.ts';
import { ACTION_TYPES } from '@constants/messageConstants.js';
import { getIotCallbacks, rejectIotRequests } from './useIotCallbackRegistry.js';
import { notificationCount, reportFailure } from '@/services/operationFailure';
import { reportCommandLocation } from '@/services/deviceLocation';
const useOperateIoT = () => {
  const iotReceive = (message) => {
    console.log({ '【iotReceive】': message });
    let op = message.op;
    let uuid;
    if (message.UUID === undefined && message.touch_id === undefined) {
      uuid = '';
    } else {
      if (message.UUID) {
        uuid = message.UUID;
      } else if (message.touch_id) {
        uuid = message.touch_id;
      }
    }
    const isValidUuid = uuid != null && uuid !== '';
    // 有的回报（录入状态）不带 UUID，是哪台设备写在 stpUUID 里：按设备登记的监听照样收得到
    const callbacks = getIotCallbacks(op, isValidUuid ? uuid : message.stpUUID);
    if (callbacks.length === 0) console.log(`没有回调函数: 操作名称为 "${op}"`);
    const shown = notificationCount();
    callbacks.forEach((callback) => {
      try {
        if (!isValidUuid) callback('', message);
        else callback(uuid, message.data ? message.data : message);
      } catch (error) {
        reportFailure(`hooks/useOperateIoT.${op}`, error);
      }
    });
    // 云端拒绝转发的指令（没有权限、出错）：等它的页面没有提示的话，在这里按标准格式提示。
    if (message.success === false) {
      if (!isValidUuid) rejectIotRequests(op, message);
      setTimeout(() => {
        if (notificationCount() === shown) reportFailure(`hooks/useOperateIoT.${op}`, message);
      });
    }
  };

  const handleBiz3OperateIoTResponse = useCallback((message) => {
    if (message.action === ACTION_TYPES.BIZ3_OPERATE_IOT) {
      iotReceive(message);
    }
  });
  useWebSocket(ACTION_TYPES.BIZ3_OPERATE_IOT, handleBiz3OperateIoTResponse);
  // 设备指令不排队：连不上就当场 reject，不在重连后补发一条过时的指令。
  const sendCmd = async (cmd) => {
    console.log('sendCmd', cmd);
    let message = {
      action: ACTION_TYPES.BIZ3_OPERATE_IOT,
      ...cmd,
    };
    // topic 是「三個字的前綴 + 裝置編號 + cmd」
    if (typeof cmd.topic === 'string') reportCommandLocation(cmd.topic.slice(3, -3), 'iot');
    await WebSocketManager.sendMessage(message, false);
  };

  return {
    sendCmd,
  };
};

export default useOperateIoT;
