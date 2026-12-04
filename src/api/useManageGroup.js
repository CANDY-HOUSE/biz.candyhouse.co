import { useCallback, useState } from 'react';
import { ACTION_TYPES } from '@constants/messageConstants';
import { useWebSocket, sendMessage } from '@hooks/useWebSocket.ts';
import { useCallbacks } from '../hooks/useCallbacks.js';

const useManageGroup = (gStripe) => {
  const init = { count: 0, Items: [] };
  const [deviceGroups, setDeviceGroups] = useState(init);
  const [deviceGroupsLoaded, setDeviceGroupsLoaded] = useState(false);
  const { registerCallback, invokeCallbacks } = useCallbacks();

  const getDeviceGroups = useCallback(() => {
    const companyID = gStripe.customerInfo.companyID;
    if (!companyID) return;
    sendMessage({
      action: ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP,
      cid: companyID,
      op: 'getGroups',
    });
  }, [gStripe.customerInfo.companyID]);

  const handleDeviceResponse = useCallback(
    (message) => {
      invokeCallbacks(message);
      switch (message.action) {
        case ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP:
          switch (message.op) {
            case 'getGroups':
              const data = {
                count: message.data.length,
                Items: message.data,
              };
              setDeviceGroups(data);
              setDeviceGroupsLoaded(true);
              break;
            case 'deleteGroups':
              getDeviceGroups();
              break;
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
    [invokeCallbacks, getDeviceGroups]
  );

  const handleDeviceToEmployeeResponse = useCallback(
    (message) => {
      invokeCallbacks(message);
      switch (message.action) {
        case ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE:
          // Handle employee device response
          break;
        default:
          break;
      }
    },
    [invokeCallbacks]
  );

  useWebSocket(ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP, handleDeviceResponse);

  const removeDeviceGroups = useCallback(
    (groupIds) => {
      const companyID = gStripe.customerInfo.companyID;
      if (!companyID) return;
      const objsWithCid = groupIds.map((obj) => ({
        ...obj,
        cid: companyID,
      }));
      sendMessage({
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP,
        objs: objsWithCid,
        op: 'deleteGroups',
      });
    },
    [gStripe.customerInfo.companyID]
  );

  const addDeviceGroup = useCallback(
    (name, ids, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      if (!companyID) return;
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
      sendMessage(messageData);
      registerCallback(messageData.action, messageData.op, cb);
    },
    [gStripe.customerInfo.companyID, registerCallback]
  );

  useWebSocket(ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE, handleDeviceToEmployeeResponse);

  const shareDeviceKeysToEmployees = useCallback(
    (items, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      if (!companyID) return;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE,
        items,
        op: 'add',
      };
      sendMessage(messageData);
      registerCallback(messageData.action, messageData.op, cb);
    },
    [gStripe.customerInfo.companyID, registerCallback]
  );

  const shareDeviceGroupKeysToEmployeeGroup = useCallback(
    (item, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      if (!companyID) return;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE,
        ...item,
        companyID,
        op: 'group',
      };
      sendMessage(messageData);
      registerCallback(messageData.action, messageData.op, cb);
    },
    [gStripe.customerInfo.companyID, registerCallback]
  );

  const getEmployeeDeviceKeys = useCallback(
    (subUUID, cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE,
        subUUID,
        op: 'get',
      };
      sendMessage(messageData);
      registerCallback(messageData.action, messageData.op, cb);
    },
    [registerCallback]
  );

  const removeEmployeeDeviceKey = useCallback(
    (data, cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE,
        ...data,
        op: 'del',
      };
      sendMessage(messageData);
      registerCallback(messageData.action, messageData.op, cb);
    },
    [registerCallback]
  );

  const updateGuestKeyTag = useCallback(
    (data, cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE,
        ...data,
        op: 'updateGuestTag',
      };
      sendMessage(messageData);
      registerCallback(messageData.action, messageData.op, cb);
    },
    [registerCallback]
  );

  const generateQRToken = useCallback(
    (data, cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE,
        ...data,
        op: 'generateQRToken',
      };
      sendMessage(messageData);
      registerCallback(messageData.action, messageData.op, cb);
    },
    [registerCallback]
  );

  const redeemQRToken = useCallback(
    (qrToken, cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_DEVICE,
        qrToken,
        op: 'redeemQRToken',
      };
      sendMessage(messageData);
      registerCallback(messageData.action, messageData.op, cb);
    },
    [registerCallback]
  );

  const getEmployeeGroup = useCallback(
    (gid, cb) => {
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP,
        gid,
        op: 'getBindUserGroup',
      };
      sendMessage(msgData);
      registerCallback(msgData.action, msgData.op, cb);
    },
    [registerCallback]
  );

  const removeEmployeeGroup = useCallback(
    (data, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      if (!companyID) return;
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP,
        cid: companyID,
        ...data,
        op: 'removeBindUserGroup',
      };
      sendMessage(msgData);
      registerCallback(msgData.action, msgData.op, cb);
    },
    [gStripe.customerInfo.companyID, registerCallback]
  );

  const removeDeviceInGroup = useCallback(
    (gid, uuids, items, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      if (!companyID) return;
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
      sendMessage(msgData);
      registerCallback(msgData.action, msgData.op, cb);
    },
    [gStripe.customerInfo.companyID, registerCallback]
  );

  const addDeviceInGroup = useCallback(
    (gid, uuids, items, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      if (!companyID) return;
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP,
        cid: companyID,
        gid,
        uuids,
        items,
        op: 'addBindDevice',
      };
      sendMessage(msgData);
      registerCallback(msgData.action, msgData.op, cb);
    },
    [gStripe.customerInfo.companyID, registerCallback]
  );

  useWebSocket(ACTION_TYPES.BIZ3_GET_DEVICEEMOLOYEEKEYS, handleDeviceResponse);

  const getDeviceEmployeeKeys = useCallback(
    ({ deviceUUID, limit }, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      if (!companyID) return;
      const op = limit > 0 ? 'getLimited' : 'get';
      const msgData = {
        action: ACTION_TYPES.BIZ3_GET_DEVICEEMOLOYEEKEYS,
        deviceUUID,
        companyID,
        limit,
        op,
      };
      sendMessage(msgData);
      registerCallback(msgData.action, msgData.op, cb);
    },
    [gStripe.customerInfo.companyID, registerCallback]
  );

  useWebSocket(ACTION_TYPES.BIZ3_GET_DEVICEHISTORY, handleDeviceResponse);

  const getDeviceHistory = useCallback(
    (list, cb, pageSize = null) => {
      const companyID = gStripe.customerInfo.companyID;
      if (!companyID) return;
      const msgData = {
        action: ACTION_TYPES.BIZ3_GET_DEVICEHISTORY,
        companyID,
        list,
        pageSize,
        op: 'getHistory',
      };
      sendMessage(msgData);
      registerCallback(msgData.action, msgData.op, cb);
    },
    [gStripe.customerInfo.companyID, registerCallback]
  );

  const makeInvisibleHistory = useCallback(
    ({ deviceUUID, timestamp }, cb) => {
      const msgData = {
        action: ACTION_TYPES.BIZ3_GET_DEVICEHISTORY,
        deviceUUID,
        timestamp,
        op: 'makeInvisible',
      };
      sendMessage(msgData);
      registerCallback(msgData.action, msgData.op, cb);
    },
    [registerCallback]
  );

  const getHistoryEnv = useCallback(
    ({ deviceUUID, timestamp }, cb) => {
      const msgData = {
        action: ACTION_TYPES.BIZ3_GET_DEVICEHISTORY,
        deviceUUID,
        timestamp,
        op: 'getEnv',
      };
      sendMessage(msgData);
      registerCallback(msgData.action, msgData.op, cb);
    },
    [registerCallback]
  );

  // 响应未带 op 时按 'get' 分发，回调按 action + op 注册
  const handleHub3ProLogResponse = useCallback(
    (message) => {
      invokeCallbacks({ ...message, op: message.op || 'get' });
    },
    [invokeCallbacks]
  );

  useWebSocket(ACTION_TYPES.BIZ3_GET_HUB3_PRO_DIAG, handleHub3ProLogResponse);

  // 发送 Hub3 Pro 分页查询，省略未设置的可选参数
  const sendHub3ProLogQuery = useCallback(
    (action, { deviceUUID, ...optional }, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      if (!companyID) return;
      const msgData = { action, companyID, deviceUUID, op: 'get' };
      Object.entries(optional).forEach(([key, value]) => {
        if (value) msgData[key] = value;
      });
      sendMessage(msgData);
      registerCallback(msgData.action, msgData.op, cb);
    },
    [gStripe.customerInfo.companyID, registerCallback]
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
      if (!companyID) return;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE_GROUP,
        obj: {
          cid: companyID,
          ...item,
        },
        op: 'update',
      };
      sendMessage(messageData);
      registerCallback(messageData.action, messageData.op, cb);
    },
    [gStripe.customerInfo.companyID, registerCallback]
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
