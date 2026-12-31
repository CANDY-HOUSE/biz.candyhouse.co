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

export const useDeveloper = (gStripe) => {
  const { write, once, settleReply } = useCallbacks();

  const handleAPIInfoResponse = useCallback(
    (message) => {
      if (message.action !== ACTION_TYPES.BIZ3_INVOKE_WEBAPI) return;
      settleReply(message, `api/useDeveloper.${message.op}`);
    },
    [settleReply]
  );

  useWebSocket(ACTION_TYPES.BIZ3_INVOKE_WEBAPI, handleAPIInfoResponse);
  const apiCall = useCallback(
    ({ func, query, body = {} }) => ({
      action: ACTION_TYPES.BIZ3_INVOKE_WEBAPI,
      op: func,
      apiKeyId: gStripe.apiKey.apiKeyId,
      query,
      body,
    }),
    [gStripe.apiKey.apiKeyId]
  );

  const getIoTDeviceState = useCallback(
    async (device_id, cb) => {
      // 只問一次：按一次「狀態」呼叫一次開發者自己的 Web API，每次呼叫都算進這把 API Key 的當月用量，回的是 IoT 裝置影子當下的內容（不在資料表裡）；雲端不留訂閱
      once(apiCall({ func: API.WEBAPI_DEVICE_STATE, query: { device_id } }), cb);
    },
    [apiCall, once]
  );

  const getDeviceHistory = useCallback(
    async (device_id, cb) => {
      // 只問一次：按一次「履歷」呼叫一次開發者自己的 Web API，每次呼叫都算進這把 API Key 的當月用量；雲端不留訂閱
      once(apiCall({ func: API.WEBAPI_DEVICE_HISTORY, query: { device_id, page: 0, lg: 5, isBiz: true } }), cb);
    },
    [apiCall, once]
  );

  const triggerDevice = useCallback(
    async ({ device_id, cmd, sescretKey }, cb) => {
      let uuid = gStripe.customerInfo.subUUID;
      const history = biz3utils.uuidBuffer(uuid);
      const sign = await signCommand(sescretKey);
      // 寫入：op 由 apiCall 填成 API.WEBAPI_DEVICE_TRIGGER（webapi_cmd_send，對裝置下指令）
      write(apiCall({ func: API.WEBAPI_DEVICE_TRIGGER, body: { cmd, history, sign, device_id } }), cb);
    },
    [apiCall, write, gStripe.customerInfo.subUUID]
  );

  return {
    getIoTDeviceState,
    getDeviceHistory,
    triggerDevice,
  };
};
