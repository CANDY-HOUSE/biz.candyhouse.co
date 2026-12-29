import { useCallback, useState } from 'react';
import i18n from '@/i18n';
import { biz3utils } from '@/utils/biz3utils';
import { ACTION_TYPES } from '@constants/messageConstants';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { useCallbacks } from '../hooks/useCallbacks.js';

const useManageGroup = (gStripe) => {
  const init = { count: 0, Items: [] };
  const [deviceGroups, setDeviceGroups] = useState(init);
  const [deviceGroupsLoaded, setDeviceGroupsLoaded] = useState(false);
  // 讀取一律用 read（常駐讀取；getGroups、getBindUserGroup、getDeviceEmployeeKeys、一位成員持有的鑰匙、履歷的第一頁）：資料變了雲端推來的回包由 settleReply 交給同一個 callback。
  const { request, read, refuse, settleReply } = useCallbacks();

  const getDeviceGroups = useCallback(() => {
    const companyID = gStripe.customerInfo.companyID;
    if (!companyID) return;
    read(
      {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP,
        cid: companyID,
        op: 'getGroups',
      },
      (res) => {
        if (res.success) setDeviceGroups({ count: res.data.length, Items: res.data });
        setDeviceGroupsLoaded(true);
      }
    );
  }, [gStripe.customerInfo.companyID, read]);

  const handleDeviceResponse = useCallback(
    (message) => {
      settleReply(message, `api/useManageGroup.${message.op}`);
      if (!message.success) return;
      switch (message.action) {
        case ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP:
          switch (message.op) {
            case 'add':
              getDeviceGroups();
              break;
            default:
              break;
          }
          break;
        default:
          break;
      }
    },
    [settleReply, getDeviceGroups]
  );

  const handleDeviceToEmployeeResponse = useCallback(
    (message) => {
      settleReply(message, `api/useManageGroup.${message.op}`);
      switch (message.action) {
        case ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE:
          // Handle employee device response
          break;
        default:
          break;
      }
    },
    [settleReply]
  );

  useWebSocket(ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP, handleDeviceResponse);

  const removeDeviceGroups = useCallback(
    (groupIds) => {
      const companyID = gStripe.customerInfo.companyID;
      const objsWithCid = groupIds.map((obj) => ({
        ...obj,
        cid: companyID,
      }));
      const message = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP,
        objs: objsWithCid,
        op: 'deleteGroups',
      };
      const done = (res) => {
        if (res.success) getDeviceGroups();
      };
      if (!companyID) return refuse(message, done, 'no_company');
      request(message, done);
    },
    [gStripe.customerInfo.companyID, request, refuse, getDeviceGroups]
  );

  const addDeviceGroup = useCallback(
    (name, ids, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      const data = {
        name,
        cid: companyID,
        uuids: ids,
      };
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP,
        obj: { ...data },
        op: 'add',
      };
      if (!companyID) return refuse(messageData, cb, 'no_company');
      request(messageData, cb);
    },
    [gStripe.customerInfo.companyID, request, refuse]
  );

  useWebSocket(ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE, handleDeviceToEmployeeResponse);

  const shareDeviceKeysToEmployees = useCallback(
    (items, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE,
        items,
        op: 'add',
      };
      if (!companyID) return refuse(messageData, cb, 'no_company');
      request(messageData, cb);
    },
    [gStripe.customerInfo.companyID, request, refuse]
  );

  const shareDeviceGroupKeysToEmployeeGroup = useCallback(
    (item, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE,
        ...item,
        companyID,
        op: 'group',
      };
      if (!companyID) return refuse(messageData, cb, 'no_company');
      request(messageData, cb);
    },
    [gStripe.customerInfo.companyID, request, refuse]
  );

  // 回傳 release，畫面卸載時呼叫。
  const getEmployeeDeviceKeys = useCallback(
    (subUUID, cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE,
        subUUID,
        op: 'get',
      };
      return read(messageData, cb);
    },
    [read]
  );

  const removeEmployeeDeviceKey = useCallback(
    (data, cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE,
        ...data,
        op: 'del',
      };
      request(messageData, cb);
    },
    [request]
  );

  const updateGuestKeyTag = useCallback(
    (data, cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE,
        ...data,
        op: 'updateGuestTag',
      };
      request(messageData, cb);
    },
    [request]
  );

  const generateQRToken = useCallback(
    (data, cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE,
        ...data,
        op: 'generateQRToken',
      };
      request(messageData, cb);
    },
    [request]
  );

  const redeemQRToken = useCallback(
    (qrToken, cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE,
        qrToken,
        op: 'redeemQRToken',
      };
      request(messageData, cb);
    },
    [request]
  );

  const getEmployeeGroup = useCallback(
    (gid, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP,
        cid: companyID,
        gid,
        op: 'getBindUserGroup',
      };
      if (!companyID) return refuse(msgData, cb, 'no_company');
      read(msgData, cb);
    },
    [gStripe.customerInfo.companyID, read, refuse]
  );

  const removeEmployeeGroup = useCallback(
    (data, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP,
        cid: companyID,
        ...data,
        op: 'removeBindUserGroup',
      };
      if (!companyID) return refuse(msgData, cb, 'no_company');
      request(msgData, cb);
    },
    [gStripe.customerInfo.companyID, request, refuse]
  );

  const removeDeviceInGroup = useCallback(
    (gid, uuids, items, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      const params = items.map((item) => ({
        deviceUUID: item.deviceUUID,
        secretKey: item.secretKey,
      }));
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP,
        cid: companyID,
        gid,
        uuids,
        items: params,
        op: 'removeBindDevice',
      };
      if (!companyID) return refuse(msgData, cb, 'no_company');
      request(msgData, cb);
    },
    [gStripe.customerInfo.companyID, request, refuse]
  );

  const addDeviceInGroup = useCallback(
    (gid, uuids, items, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP,
        cid: companyID,
        gid,
        uuids,
        items,
        op: 'addBindDevice',
      };
      if (!companyID) return refuse(msgData, cb, 'no_company');
      request(msgData, cb);
    },
    [gStripe.customerInfo.companyID, request, refuse]
  );

  useWebSocket(ACTION_TYPES.BIZ3_GET_DEVICEEMOLOYEEKEYS, handleDeviceResponse);

  const getDeviceEmployeeKeys = useCallback(
    ({ deviceUUID, limit }, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      const op = limit > 0 ? 'getLimited' : 'get';
      const msgData = {
        action: ACTION_TYPES.BIZ3_GET_DEVICEEMOLOYEEKEYS,
        deviceUUID,
        companyID,
        limit,
        op,
      };
      if (!companyID) return refuse(msgData, cb, 'no_company');
      // 常駐讀取：鑰匙、成員、訪客鑰匙變了，雲端重跑同一個請求，把新清單（或失去權限後的空清單）推給同一個 callback。
      read(msgData, cb);
    },
    [gStripe.customerInfo.companyID, read, refuse]
  );

  useWebSocket(ACTION_TYPES.BIZ3_GET_DEVICEHISTORY, handleDeviceResponse);

  // 履歷的第一頁（list 裡沒有 lastKey）：常駐讀取，回傳 release。別處開關鎖多了一筆紀錄，雲端重跑這一筆、把新的第一頁推給同一個 cb。
  const watchDeviceHistory = useCallback(
    (list, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      const msgData = {
        action: ACTION_TYPES.BIZ3_GET_DEVICEHISTORY,
        companyID,
        list,
        lang: i18n.language,
        op: 'getHistory',
      };
      if (!companyID) return refuse(msgData, cb, 'no_company');
      return read(msgData, cb);
    },
    [gStripe.customerInfo.companyID, read, refuse]
  );

  // 往下接的舊紀錄（list 裡帶 lastKey）、匯出的各頁：雲端只答一次
  const getDeviceHistory = useCallback(
    (list, cb, pageSize = null) => {
      const companyID = gStripe.customerInfo.companyID;
      const msgData = {
        action: ACTION_TYPES.BIZ3_GET_DEVICEHISTORY,
        companyID,
        list,
        pageSize,
        requestId: biz3utils.generateUUID(),
        lang: i18n.language,
        op: 'getHistory',
      };
      if (!companyID) return refuse(msgData, cb, 'no_company');
      request(msgData, cb);
    },
    [gStripe.customerInfo.companyID, request, refuse]
  );

  const makeInvisibleHistory = useCallback(
    ({ deviceUUID, timestamp }, cb) => {
      const msgData = {
        action: ACTION_TYPES.BIZ3_GET_DEVICEHISTORY,
        deviceUUID,
        timestamp,
        op: 'makeInvisible',
      };
      request(msgData, cb);
    },
    [request]
  );

  const getHistoryEnv = useCallback(
    ({ deviceUUID, timestamp }, cb) => {
      const msgData = {
        action: ACTION_TYPES.BIZ3_GET_DEVICEHISTORY,
        deviceUUID,
        timestamp,
        op: 'getEnv',
      };
      request(msgData, cb);
    },
    [request]
  );

  // 响应未带 op 时按 'get' 分发，回调按 action + op 注册
  const handleHub3ProLogResponse = useCallback(
    (message) => {
      settleReply({ ...message, op: message.op || 'get' }, 'api/useManageGroup.hub3ProDiag');
    },
    [settleReply]
  );

  useWebSocket(ACTION_TYPES.BIZ3_GET_HUB3_PRO_DIAG, handleHub3ProLogResponse);

  // 发送 Hub3 Pro 分页查询，省略未设置的可选参数
  // 第一頁（沒有 lastKey）是常駐讀取，回傳 release；往下接的舊紀錄雲端只答一次，用 request
  const sendHub3ProLogQuery = useCallback(
    (action, { deviceUUID, ...optional }, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      const msgData = { action, companyID, deviceUUID, op: 'get' };
      if (!companyID) return refuse(msgData, cb, 'no_company');
      Object.entries(optional).forEach(([key, value]) => {
        if (value) msgData[key] = value;
      });
      return msgData.lastKey ? request(msgData, cb) : read(msgData, cb);
    },
    [gStripe.customerInfo.companyID, request, read, refuse]
  );

  // 查询 Hub3 Pro 设备诊断事件，按时间倒序分页；type 为空表示全部类型
  const getHub3ProDiag = useCallback(
    ({ deviceUUID, limit, type, lastKey }, cb) =>
      sendHub3ProLogQuery(ACTION_TYPES.BIZ3_GET_HUB3_PRO_DIAG, { deviceUUID, limit, type, lastKey }, cb),
    [sendHub3ProLogQuery]
  );

  const postDeviceGroupInfo = useCallback(
    (item, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP,
        obj: {
          cid: companyID,
          ...item,
        },
        op: 'update',
      };
      if (!companyID) return refuse(messageData, cb, 'no_company');
      request(messageData, cb);
    },
    [gStripe.customerInfo.companyID, request, refuse]
  );

  return {
    deviceGroups,
    deviceGroupsLoaded,
    getDeviceGroups,
    removeDeviceGroups,
    addDeviceGroup,
    shareDeviceKeysToEmployees,
    shareDeviceGroupKeysToEmployeeGroup,
    getEmployeeGroup,
    postDeviceGroupInfo,
    removeEmployeeGroup,
    removeDeviceInGroup,
    addDeviceInGroup,
    getDeviceEmployeeKeys,
    watchDeviceHistory,
    getDeviceHistory,
    getEmployeeDeviceKeys,
    removeEmployeeDeviceKey,
    updateGuestKeyTag,
    generateQRToken,
    redeemQRToken,
    makeInvisibleHistory,
    getHistoryEnv,
    getHub3ProDiag,
  };
};

export default useManageGroup;
