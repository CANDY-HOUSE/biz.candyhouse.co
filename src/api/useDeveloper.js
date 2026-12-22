import { useCallback } from 'react';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { ACTION_TYPES } from '@constants/messageConstants.js';
import { useCallbacks } from '../hooks/useCallbacks.js';
import { signCommand } from '@/services/commandSign';
import { biz3utils } from '@/utils/biz3utils.js';

const API = {
  WEBAPI_DEVICE_STATE: 'webapi_ssm_shadow_get',
  WEBAPI_DEVICE_HISTORY: 'webapi_history_get',
  WEBAPI_DEVICE_TRIGGER: 'webapi_cmd_send',
};

export const useDeveloper = (gStripe, gAuth) => {
  const { request, settleReply } = useCallbacks();

  const handleAPIInfoResponse = useCallback(
    (message) => {
      if (message.action !== ACTION_TYPES.BIZ3_INVOKE_WEBAPI) return;
      settleReply(message, `api/useDeveloper.${message.op}`);
      if (!message.success) return;
      switch (message.action) {
        case ACTION_TYPES.BIZ3_INVOKE_WEBAPI:
          gStripe.getDevApiInfo();
          break;
        default:
          break;
      }
    },
    [gAuth]
  );

  useWebSocket(ACTION_TYPES.BIZ3_INVOKE_WEBAPI, handleAPIInfoResponse);
  const invokeAPI = useCallback(
    async ({ func, query, body = {}, cb }) => {
      let msgData = {
        action: ACTION_TYPES.BIZ3_INVOKE_WEBAPI,
        op: func,
        apiKeyId: gStripe.apiKey.apiKeyId,
        query,
        body,
      };
      request(msgData, cb);
    },
    [gStripe.apiKey.apiKeyId, request]
  );

  const getIoTDeviceState = useCallback(
    async (device_id, cb) => {
      return invokeAPI({ func: API.WEBAPI_DEVICE_STATE, query: { device_id }, cb });
    },
    [invokeAPI]
  );

  const getDeviceHistory = useCallback(
    async (device_id, cb) => {
      return invokeAPI({
        func: API.WEBAPI_DEVICE_HISTORY,
        query: {
          device_id,
          page: 0,
          lg: 5,
          isBiz: true,
        },
        cb,
      });
    },
    [invokeAPI]
  );

  const triggerDevice = useCallback(
    async ({ device_id, cmd, sescretKey }, cb) => {
      let uuid = gStripe.customerInfo.subUUID;
      const history = biz3utils.uuidBuffer(uuid);
      const sign = await signCommand(device_id, sescretKey);
      return invokeAPI({
        func: API.WEBAPI_DEVICE_TRIGGER,
        body: { cmd, history, sign, device_id },
        cb,
      });
    },
    [invokeAPI, gStripe.customerInfo.subUUID]
  );

  return {
    getIoTDeviceState,
    getDeviceHistory,
    triggerDevice,
  };
};
