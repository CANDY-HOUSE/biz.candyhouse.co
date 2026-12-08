import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { ACTION_TYPES } from '@constants/messageConstants';
import { useCallbacks } from '../hooks/useCallbacks.js';
import { iotRequest, registerIotCallback } from '@hooks/useIotCallbackRegistry';
import { cloudCallback } from '@/services/cloudCallback';
import { biz3utils } from '@/utils/biz3utils.js';
import useOperateIoT from '@hooks/useOperateIoT.js';
import { gConfig } from '@constants/gConfig.js';
import { Buffer } from 'buffer';
import { debounce } from 'lodash';
import i18n from '@/i18n';

const PubedCardLinkedDeviceIDs = 'pubCardLinkedIDs';
const PubedPasscodeLinkedDeviceIDs = 'pubPasscodeLinkedIDs';
// 服务端推送：某台设备的一次性密码有变化（签发、被用掉、改名、设备重新注册；也包括第三方用 WebAPI 签发的）
const PubedOtpChanged = 'pubOtpChanged';
const AuthDataOpType = {
  getCards: 'getCards',
  getPasscodes: 'getPasscodes',
  getCardsByStpDevice: 'getCardsByStpDevice',
  issueOtp: 'issueOtp',
  getOtps: 'getOtps',
  renameOtp: 'renameOtp',
};
export const useManageAuthData = (gManageDevice, gStripe) => {
  const [deviceCards, setDeviceCards] = useState({});
  const [devicePasscodes, setDevicePasscodes] = useState({});
  const { sendCmd } = useOperateIoT();
  const { request, refuse, settleReply } = useCallbacks();
  const [nfcCardFetchState, setNfcCardFetchState] = useState({ start: false, done: false });
  const [passcodeFetchState, setPasscodeFetchState] = useState({ start: false, done: false });
  // 最近一次收到的 pubOtpChanged：{ deviceUUID, at }。OtpPanel 看到自己那台设备就重新取列表
  const [otpChange, setOtpChange] = useState(null);

  const accessControlDevicesCount = useMemo(
    () => gManageDevice.filteredAccessControlDevices.length,
    [gManageDevice.filteredAccessControlDevices]
  );

  const refreshAuthData = useCallback(() => {
    const validDeviceUUIDs = gManageDevice.filteredAccessControlDevices.map((it) => it.deviceUUID);
    setDeviceCards((prevDeviceCards) => {
      return Object.fromEntries(
        Object.entries(prevDeviceCards).filter(([deviceUUID]) => validDeviceUUIDs.includes(deviceUUID))
      );
    });
    setDevicePasscodes((prevDeviceCards) => {
      return Object.fromEntries(
        Object.entries(prevDeviceCards).filter(([deviceUUID]) => validDeviceUUIDs.includes(deviceUUID))
      );
    });
  }, [gManageDevice.filteredAccessControlDevices]);

  useEffect(() => {
    setNfcCardFetchState({ start: false, done: false });
    setPasscodeFetchState({ start: false, done: false });
  }, [gStripe.customerInfo.companyID]);

  const getAuthenticationData = useCallback(({ op, devices = [] }) => {
    if (!devices.length) {
      return;
    }
    let deviceIds = devices.map((item) => item.deviceUUID).join(',');
    let message = {
      action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA,
      obj: {
        devices: deviceIds,
      },
      op,
    };
    // 带回调才会计时：30 秒没有回包按失败处理。
    request(message, () => {});
  }, []);

  const fetchNfcCards = useCallback(
    (deviceIds = []) => {
      if (deviceIds.length > 0) {
        getAuthenticationData({
          op: AuthDataOpType.getCards,
          devices: deviceIds.map((deviceUUID) => ({ deviceUUID })),
        });
        return;
      }
      const devices = gManageDevice.filteredAccessControlDevices;
      if (nfcCardFetchState.start) return;
      setNfcCardFetchState({ start: true, done: false });
      getAuthenticationData({ op: AuthDataOpType.getCards, devices });
    },
    [gManageDevice.filteredAccessControlDevices, nfcCardFetchState, getAuthenticationData]
  );

  const fetchPasscodes = useCallback(
    (deviceIds = []) => {
      if (deviceIds.length > 0) {
        getAuthenticationData({
          op: AuthDataOpType.getPasscodes,
          devices: deviceIds.map((deviceUUID) => ({ deviceUUID })),
        });
        return;
      }
      const devices = gManageDevice.filteredAccessControlDevices;
      if (passcodeFetchState.start) return;
      setPasscodeFetchState({ start: true, done: false });
      getAuthenticationData({ op: AuthDataOpType.getPasscodes, devices });
    },
    [gManageDevice.filteredAccessControlDevices, passcodeFetchState, getAuthenticationData]
  );

  useEffect(() => {
    // 数量变化时，清理对应数据
    if (gStripe.isFromApp) {
      return;
    }
    refreshAuthData();
    if (nfcCardFetchState.done || passcodeFetchState.done) {
      const devices = gManageDevice.filteredAccessControlDevices;
      if (nfcCardFetchState.done) {
        getAuthenticationData({ op: AuthDataOpType.getCards, devices });
      }
      if (passcodeFetchState.done) {
        getAuthenticationData({ op: AuthDataOpType.getPasscodes, devices });
      }
    }
  }, [accessControlDevicesCount]);

  const handleDeviceCardData = useCallback((data, op) => {
    const { deviceUUID, page, list = [] } = data;
    const stateMap = {
      [PubedCardLinkedDeviceIDs]: setDeviceCards,
      [PubedPasscodeLinkedDeviceIDs]: setDevicePasscodes,
    };
    const setStateFunction = stateMap[op];
    if (!setStateFunction) return;
    setStateFunction((prevState) => {
      const currentItems = prevState[deviceUUID] || [];
      const newItemsList = page === 1 ? [...list] : [...currentItems, ...list];
      return {
        ...prevState,
        [deviceUUID]: newItemsList,
      };
    });
  }, []);

  const passcodes = useMemo(() => {
    const { cardIDMap, cards } = Object.entries(devicePasscodes).reduce(
      (result, [deviceUUID, deviceCards]) => {
        deviceCards.forEach((card) => {
          const { passwordID } = card;
          if (!result.cardIDMap[passwordID]) {
            result.cardIDMap[passwordID] = new Set();
          }
          result.cardIDMap[passwordID].add(deviceUUID);
          result.cards.push(card);
        });
        return result;
      },
      { cardIDMap: {}, cards: [] }
    );
    return cards.map((card) => ({
      ...card,
      uuids: Array.from(cardIDMap[card.passwordID]),
    }));
  }, [devicePasscodes]);

  const nfcCards = useMemo(() => {
    const { cardIDMap, cards } = Object.entries(deviceCards).reduce(
      (result, [deviceUUID, deviceCards]) => {
        deviceCards.forEach((card) => {
          const { cardID } = card;
          if (!result.cardIDMap[cardID]) {
            result.cardIDMap[cardID] = new Set();
          }
          result.cardIDMap[cardID].add(deviceUUID);
          result.cards.push(card);
        });
        return result;
      },
      { cardIDMap: {}, cards: [] }
    );
    return cards.map((card) => ({
      ...card,
      uuids: Array.from(cardIDMap[card.cardID]),
    }));
  }, [deviceCards]);

  const handleAuthDataResponse = useCallback(
    (message) => {
      if (message.action !== ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA) return;
      // 后端删记录失败时回的仍是 code 200，原因在 data 里。
      const reply =
        (message.op === 'delCards' || message.op === 'delPasscodes') && message.data?.success === false
          ? { ...message, success: false, code: undefined, message: message.data.message }
          : message;
      settleReply(
        reply,
        `api/useManageAuthData.${message.op}`,
        reply.code === 'device_timeout' ? i18n.t('admin.authData.checkHubConnection') : undefined
      );
      if (!reply.success) {
        // 没读到就不算读过：留着「未读到」，下次进页面再读。
        if (message.op === AuthDataOpType.getPasscodes)
          setPasscodeFetchState((prev) => (prev.done ? prev : { start: false, done: false }));
        if (message.op === AuthDataOpType.getCards)
          setNfcCardFetchState((prev) => (prev.done ? prev : { start: false, done: false }));
        return;
      }
      switch (message.op) {
        case AuthDataOpType.getPasscodes:
          setPasscodeFetchState((prev) => ({ ...prev, done: true }));
          break;
        case AuthDataOpType.getCards:
          setNfcCardFetchState((prev) => ({ ...prev, done: true }));
          break;
        case PubedCardLinkedDeviceIDs:
          handleDeviceCardData(message.data, PubedCardLinkedDeviceIDs);
          break;
        case PubedPasscodeLinkedDeviceIDs:
          handleDeviceCardData(message.data, PubedPasscodeLinkedDeviceIDs);
          break;
        case 'updateCardName':
        case 'updatePasscodeName':
          const stateMap = {
            updateCardName: {
              listIdKey: 'cardID',
              contextIdKey: 'cardID',
              nameUUIDKey: 'cardNameUUID',
              function: setDeviceCards,
            },
            updatePasscodeName: {
              listIdKey: 'passwordID',
              contextIdKey: 'keyBoardPassCode',
              nameUUIDKey: 'keyBoardPassCodeNameUUID',
              function: setDevicePasscodes,
            },
          };
          const { function: updateFunction, listIdKey, contextIdKey, nameUUIDKey } = stateMap[message.op] || {};
          const { name, stpDeviceUUID } = message.reqContext;
          updateFunction((prevDeviceCards) => {
            if (!prevDeviceCards[stpDeviceUUID]) {
              console.warn(`Device ${stpDeviceUUID} not found or has no cards`);
              return prevDeviceCards;
            }
            const cards = prevDeviceCards[stpDeviceUUID];
            const cardIndex = cards.findIndex((card) => card[listIdKey] === message.reqContext[contextIdKey]);
            if (cardIndex === -1) {
              return prevDeviceCards;
            }
            const updatedCards = [...cards];
            updatedCards[cardIndex] = {
              ...updatedCards[cardIndex],
            };
            if (name !== undefined) {
              updatedCards[cardIndex].name = name;
            }
            updatedCards[cardIndex].nameUUID = message.reqContext[nameUUIDKey];
            return {
              ...prevDeviceCards,
              [stpDeviceUUID]: updatedCards,
            };
          });
          break;
        case 'updateCardOwner':
          const { cardID, ownerSubUUID } = message.reqContext;
          if ('ownerSubUUID' in message.reqContext) {
            setDeviceCards((prevDeviceCards) => {
              const updatedDeviceCards = { ...prevDeviceCards };
              for (const deviceUUID in updatedDeviceCards) {
                const cards = updatedDeviceCards[deviceUUID];
                const updatedCards = cards.map((card) => {
                  if (cardID === card.cardID) {
                    return {
                      ...card,
                      subUUID: ownerSubUUID,
                    };
                  } else {
                    return card;
                  }
                });
                updatedDeviceCards[deviceUUID] = updatedCards;
              }
              return updatedDeviceCards;
            });
            return;
          }
          break;
        case PubedOtpChanged:
          if (message.data?.deviceUUID) setOtpChange({ deviceUUID: message.data.deviceUUID, at: Date.now() });
          break;
        case 'postCards':
        case 'postPasscodes':
          // fetchNfcCards();
          break;
        case 'delCards':
          // fetchNfcCards();
          break;
        default:
          break;
      }
    },
    [handleDeviceCardData, settleReply]
  );

  const findCardsByCardID = useCallback(
    (cardID) => {
      return nfcCards.filter((item) => item.cardID === cardID) || [];
    },
    [nfcCards]
  );

  const findPasscodesByPasscodeID = useCallback(
    (cardID) => {
      return passcodes.filter((item) => item.passwordID === cardID) || [];
    },
    [passcodes]
  );

  useWebSocket(ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA, handleAuthDataResponse);

  const clearCards = useCallback(
    (deviceUUID, cb) => {
      let message = {
        action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA,
        obj: {
          devices: deviceUUID,
        },
        op: 'clearCards',
      };
      if (!deviceUUID) {
        refuse(message, cb, 'no_device');
        return;
      }
      request(message, cb);
    },
    [request, refuse]
  );

  const clearPasswords = useCallback(
    (deviceUUID, cb) => {
      let message = {
        action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA,
        obj: {
          devices: deviceUUID,
        },
        op: 'clearPasscodes',
      };
      if (!deviceUUID) {
        refuse(message, cb, 'no_device');
        return;
      }
      request(message, cb);
    },
    [request, refuse]
  );

  const handlePutCardName = useCallback(
    (op, item, cb) => {
      let message = {
        action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA,
        obj: {
          ...item,
        },
        op,
      };
      request(message, cb);
    },
    [request]
  );

  const updateCardOwner = useCallback(
    (item, cb) => {
      if ('ownerSubUUID' in item) {
        handlePutCardName('updateCardOwner', item, cb);
      }
    },
    [handlePutCardName]
  );

  const deleteCards = useCallback(async (items) => {
    if (!items || !items.length) {
      return;
    }
    let message = {
      action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA,
      items,
      op: 'delCards',
    };
    await cloudCallback((cb) => request(message, cb));
  }, []);

  const deletePasscodes = useCallback(async (items) => {
    if (!items || !items.length) {
      return;
    }
    let message = {
      action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA,
      items,
      op: 'delPasscodes',
    };
    await cloudCallback((cb) => request(message, cb));
  }, []);

  const postCards = useCallback(
    ({ deviceUUID, list, cb }) => {
      let message = {
        action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA,
        deviceUUID,
        list,
        op: 'postCards',
      };
      if (list.length < 1) {
        refuse(message, cb, 'empty_list');
        return;
      }
      request(message, cb);
    },
    [request, refuse]
  );

  const postPasscodes = useCallback(
    ({ deviceUUID, list, cb }) => {
      let message = {
        action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA,
        deviceUUID,
        list,
        op: 'postPasscodes',
      };
      if (list.length < 1) {
        refuse(message, cb, 'empty_list');
        return;
      }
      request(message, cb);
    },
    [request, refuse]
  );

  // 配置对象
  const UPDATE_CONFIGS = {
    card: {
      opType: 'updateCardName',
      idKey: 'cardID',
      uuidKey: 'cardNameUUID',
      cmdCode: gConfig.cmdCode.SSM_OS3_CARD_CHANGE,
      newUuidKey: 'cardNameUUID',
    },
    password: {
      opType: 'updatePasscodeName',
      idKey: 'keyBoardPassCode',
      uuidKey: 'keyBoardPassCodeNameUUID',
      cmdCode: gConfig.cmdCode.SSM_OS3_PASSCODE_CHANGE,
      newUuidKey: 'keyBoardPassCodeNameUUID',
    },
  };

  const updateItemName = useCallback(
    (config, item, cb) => {
      const { opType, idKey, uuidKey, cmdCode, newUuidKey } = config;
      const { stpDeviceUUID } = item;
      const id = item[idKey];
      const uuidValue = item[uuidKey];

      if (biz3utils.isUUIDV4(uuidValue)) {
        handlePutCardName(opType, item, cb);
      } else {
        // 不是 uuid 格式，调用 hub3-蓝牙 修改为该格式，同 App 逻辑
        let idBuff = biz3utils.hexStringToUint8Array(id);
        let uuid = window.crypto.randomUUID();
        let nameUUIDBuff = biz3utils.hexStringToUint8Array(uuid.replace(/-/g, ''));
        let payloadSize = 1 + 1 + idBuff.length + nameUUIDBuff.length;
        let payloadU8A = new Uint8Array(payloadSize);
        payloadU8A[0] = cmdCode;
        payloadU8A[1] = idBuff.length;
        payloadU8A.set(idBuff, 2);
        payloadU8A.set(nameUUIDBuff, 2 + idBuff.length);
        let payload = Buffer.from(payloadU8A).toString('base64');
        iotRequest(
          cmdCode,
          stpDeviceUUID,
          () =>
            sendCmd({
              topic: `stp${stpDeviceUUID}cmd`,
              payload,
              op: cmdCode,
            }),
          15000
        ).then(
          () => {
            const senParam = {
              ...item,
              [newUuidKey]: uuid,
            };
            handlePutCardName(opType, senParam, cb);
          },
          (error) =>
            refuse(
              { action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA, op: opType },
              cb,
              error.local ? `device_${error.code}` : 'offline'
            )
        );
      }
    },
    [handlePutCardName, sendCmd, refuse]
  );

  const updateCardName = useCallback((item, cb) => updateItemName(UPDATE_CONFIGS.card, item, cb), [updateItemName]);
  const updatePasswordName = useCallback(
    (item, cb) => updateItemName(UPDATE_CONFIGS.password, item, cb),
    [updateItemName]
  );

  // 发指令（加卡 / 加密码）并等这台设备回报这一条的变更，返回解析出的条目。它回报的是别的条目就接着等；
  // 发不出去、10 秒内等不到，都 reject。
  const waitItemChange = useCallback(async (cmdCode, deviceUUID, send, parse) => {
    const until = Date.now() + 10000;
    let item = parse(await iotRequest(cmdCode, deviceUUID, send, 10000));
    while (!item) {
      item = parse(await iotRequest(cmdCode, deviceUUID, () => {}, until - Date.now()));
    }
    return item;
  }, []);

  const waitCardChange = useCallback(
    (deviceUUID, cardID, send) =>
      waitItemChange(gConfig.cmdCode.SSM_OS3_CARD_CHANGE, deviceUUID, send, (data) => {
        const card = biz3utils.parseHexStrToCardInfo(data.c);
        return card?.cardID === cardID ? card : null;
      }),
    [waitItemChange]
  );

  const waitPasscodeChange = useCallback(
    (deviceUUID, passwordID, send) =>
      waitItemChange(gConfig.cmdCode.SSM_OS3_PASSCODE_CHANGE, deviceUUID, send, (data) => {
        const passcode = biz3utils.parseHexStrToPasscodeInfo(data.p);
        return passcode?.passwordID === passwordID ? passcode : null;
      }),
    [waitItemChange]
  );

  const debouncedFetchNfcCards = debounce(
    (deviceUUID) => {
      fetchNfcCards([deviceUUID]);
    },
    1500,
    {
      leading: false, // 不在延迟开始前执行
      trailing: true, // 在延迟结束后执行
      maxWait: 3000, // 最大等待时间为3秒
    }
  );

  const debouncedFetchPasscodes = debounce(
    (deviceUUID) => {
      fetchPasscodes([deviceUUID]);
    },
    1500,
    {
      leading: false, // 不在延迟开始前执行
      trailing: true, // 在延迟结束后执行
      maxWait: 3000, // 最大等待时间为3秒
    }
  );

  registerIotCallback(gConfig.cmdCode.SSM_OS3_CARD_NOTIFY, (deviceUUID, data) => {
    debouncedFetchNfcCards([data.stpUUID]);
  });
  registerIotCallback(gConfig.cmdCode.SSM_OS3_PASSCODE_NOTIFY, (deviceUUID, data) => {
    debouncedFetchPasscodes([data.stpUUID]);
  });
  registerIotCallback(gConfig.cmdCode.SSM2_ITEM_CODE_MECH_STATUS, (deviceUUID, data) => {
    console.log('updateMechStatus', deviceUUID, data);
    // 在 companyDevices 里找到对应的设备， 更新设备状态
    // 创建新数组，避免直接修改原始数组
    const target = gManageDevice.companyDevices.find((device) => device.deviceUUID === deviceUUID);
    if (target) {
      // 如果卡片数量发生变化，重新获取卡片列表
      if (target.stateInfo?.cards_num !== data.cards_num) {
        debouncedFetchNfcCards([deviceUUID]);
      }
      if (target.stateInfo?.keyboards_num !== data.keyboards_num) {
        debouncedFetchPasscodes([deviceUUID]);
      }
    }
    gManageDevice.updateDeviceState({
      deviceUUID,
      stateInfo: {
        wm2State: data.wifi_state,
        cards_num: data.cards_num,
        fingerprints_num: data.fingerprints_num,
        keyboards_num: data.keyboards_num,
      },
    });
  });

  const buildPaylodToFetch = useCallback((uuid, code) => {
    if (!uuid) {
      console.log('buildPaylodToFetch uuid is empty');
      return;
    }
    // 声明一个空的 Uint8Array
    let payload = new Uint8Array(1);
    // 在 payload 中添加一个字节
    payload[0] = code;
    console.log('[cards][payload]', payload);
    // base64 编码
    let base64 = Buffer.from(payload).toString('base64');
    // 发送命令
    let cmd = {
      topic: `stp${uuid}cmd`,
      payload: base64,
      op: code,
    };
    console.log('[cards][message]', cmd);
    return cmd;
  }, []);

  //获取所有卡片
  const getAllCards = useCallback(
    async (uuid) => {
      console.log('获取所有卡片', uuid);
      await sendCmd(buildPaylodToFetch(uuid, gConfig.cmdCode.SSM_OS3_CARD_GET));
    },
    [buildPaylodToFetch, sendCmd]
  );

  const getAllPasscodes = useCallback(
    async (uuid) => {
      console.log('获取所有密码', uuid);
      await sendCmd(buildPaylodToFetch(uuid, gConfig.cmdCode.SSM_OS3_PASSCODE_GET));
    },
    [buildPaylodToFetch, sendCmd]
  );

  // 根据卡片计算 卡片ID 数据 的大小
  const getCardsDataSize = useCallback((items) => {
    return items.reduce((acc, item) => {
      let cardID = item.cardID.replace(/-/g, ''); // 去掉卡片ID中的分隔符
      console.log('[cardID]', cardID);
      let cardIDArray = biz3utils.hexStringToUint8Array(cardID); // 16进制字符串转换为Uint8Array
      console.log('[cardIDArray]', cardIDArray);
      let cardIdLen = cardIDArray.length;
      return acc + cardIdLen + 1;
    }, 0);
  }, []);

  const getPasswordsDataSize = useCallback((items) => {
    return items.reduce((acc, item) => {
      let passwordIDArray = biz3utils.hexStringToUint8Array(item.passwordID); // 假设 passwordID 是一个 16 进制字符串
      let passwordIdLen = passwordIDArray.length;
      return acc + passwordIdLen + 1;
    }, 0);
  }, []);

  // 批量删除：云端转发指令后的回执只带发出去的内容，不带设备的执行结果；收到回执就按发出去的内容删云端记录。
  // 转发被拒、10 秒没有回执、云端记录没删掉，都 reject。
  const sendDeleteCmd = useCallback(
    (cmd, deleteRecords) =>
      new Promise((resolve, reject) => {
        let timer;
        const off = registerIotCallback(cmd.op, (_deviceUUID, data) => {
          if (data.success !== false && data.reqContext?.topic !== cmd.topic) return;
          clearTimeout(timer);
          off();
          if (data.success === false) {
            reject(Object.assign(new Error(data.message || ''), { code: data.code }));
            return;
          }
          const payload = data.reqContext.payload;
          const topic = data.reqContext.topic;
          const deviceID = topic.substring(3, topic.length - 3);
          deleteRecords(deviceID, biz3utils.extractCardIDsFromBase64(payload)).then(resolve, reject);
        });
        const fail = (error) => {
          clearTimeout(timer);
          off();
          reject(error);
        };
        timer = setTimeout(() => fail(Object.assign(new Error(''), { code: 'timeout', local: true })), 10000);
        sendCmd(cmd).catch(fail);
      }),
    [sendCmd]
  );

  const sendDelCardsCmd = useCallback(
    async (uuid, items) => {
      console.log('删除卡片', uuid, items);
      if (!Array.isArray(items) || items.length === 0) {
        console.log('No items to process');
        return;
      }
      if (!uuid) {
        return;
      }
      // 发送指令
      let cardsDataSize = getCardsDataSize(items);
      let payload = new Uint8Array(1 + cardsDataSize);
      payload[0] = gConfig.cmdCode.STP_ITEM_CODE_CARDS_DELETE;
      let offset = 1;
      for (let i = 0; i < items.length; i++) {
        let cardID = items[i].cardID.replace(/-/g, '');
        let cardIDArray = biz3utils.hexStringToUint8Array(cardID);
        let cardIdLen = cardIDArray.length;
        payload[offset] = cardIdLen;
        offset += 1;
        payload.set(cardIDArray, offset);
        offset += cardIDArray.length;
      }
      console.log('[sendDelCardsCmd][payload]', payload);
      let base64 = Buffer.from(payload).toString('base64');
      let cmd = {
        topic: `stp${uuid}cmd`,
        payload: base64,
        op: gConfig.cmdCode.STP_ITEM_CODE_CARDS_DELETE,
      };
      await sendDeleteCmd(cmd, (deviceID, cardIds) =>
        deleteCards(
          cardIds.map((item) => {
            return {
              deviceID: deviceID,
              cardID: item,
            };
          })
        )
      );
    },
    [deleteCards, getCardsDataSize, sendDeleteCmd]
  );

  const sendDelPasswordsCmd = useCallback(
    async (uuid, items) => {
      console.log('删除密码', uuid, items);
      if (!Array.isArray(items) || items.length === 0) {
        console.log('No items to process');
        return;
      }
      if (!uuid) {
        return;
      }
      let passwordsDataSize = getPasswordsDataSize(items);
      console.log('[passwordsDataSize]', passwordsDataSize);
      let payload = new Uint8Array(1 + passwordsDataSize);
      payload[0] = gConfig.cmdCode.STP_ITEM_CODE_PASSCODES_DELETE;
      let offset = 1;
      for (let i = 0; i < items.length; i++) {
        let passwordIDArray = biz3utils.hexStringToUint8Array(items[i].passwordID);
        console.log('[passwordIDArray]', passwordIDArray);
        let passwordIDLen = passwordIDArray.length;
        payload[offset] = passwordIDLen;
        offset += 1;
        payload.set(passwordIDArray, offset);
        offset += passwordIDArray.length;
      }
      console.log('[sendDelPasswordsCmd][payload]', payload);
      let base64 = Buffer.from(payload).toString('base64');
      let cmd = {
        topic: `stp${uuid}cmd`,
        payload: base64,
        op: gConfig.cmdCode.STP_ITEM_CODE_PASSCODES_DELETE,
      };
      console.log('[sendDelPasswordsCmd][message]', cmd);
      await sendDeleteCmd(cmd, (deviceID, passcodeIds) =>
        deletePasscodes(
          passcodeIds.map((passwordID) => {
            return {
              deviceID,
              passwordID,
            };
          })
        )
      );
    },
    [deletePasscodes, getPasswordsDataSize, sendDeleteCmd]
  );

  /**
   * 查询某台 stpDevice 上曾经用过的全部卡片。
   *
   * 与 getCards 的区别：getCards 只回传当前与设备关联的卡片（读 candyhouse_sesame_card，
   * 会被 clearCards / delCards 清掉）；这里按 nfc_card 表的 stpDeviceUUID 索引检索，
   * 那张表只写不删，所以能拿到设备上曾经登録过的卡片。
   *
   * 请求：{ action, op: 'getCardsByStpDevice', obj: { stpDeviceUUID, lastKey, pageSize } }
   * 响应：{ action, op: 'getCardsByStpDevice', data: { list, lastKey, total } }
   *
   * 后端已按 cardID 去重（同一张卡每次改名/登録都会新增一条记录），
   * lastKey 是去重后列表上的不透明游标，为空表示已取完。
   */
  const getCardsByStpDevice = useCallback(
    ({ stpDeviceUUID, lastKey = null, pageSize = 500 }, cb) => {
      let message = {
        action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA,
        obj: {
          stpDeviceUUID,
          lastKey,
          pageSize,
        },
        op: AuthDataOpType.getCardsByStpDevice,
      };
      if (!stpDeviceUUID) {
        console.log('getCardsByStpDevice stpDeviceUUID is empty');
        refuse(message, cb, 'no_device');
        return;
      }
      request(message, cb);
    },
    [request, refuse]
  );

  // 一次性按键密码（OTP）：签发与签发记录都只走云端，不经过蓝牙或 Hub。
  // 回包的 reqContext 是请求的 obj 原样回传；同一 op 的回包按发出的先后交回来，未必就是这一次请求的
  // （别的设备或别的分页的回包先到），所以等着的请求各自按 reqContext 认领属于自己的那条。
  const otpWaiting = useRef([]);
  const sendOtpRequest = useCallback(
    (op, obj, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      const message = { action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA, op, obj: { companyID, ...obj } };
      if (!companyID || !obj.deviceUUID) {
        refuse(message, cb, companyID ? 'no_device' : 'no_company');
        return;
      }
      const sameDevice = (value) => String(value || '').toUpperCase() === obj.deviceUUID.toUpperCase();
      const isMine = (response) => {
        const req = response.reqContext;
        if (!req) return sameDevice(response.data?.deviceUUID);
        return (
          sameDevice(req.deviceUUID) &&
          req.companyID === companyID &&
          (op !== AuthDataOpType.getOtps || (req.lastKey ?? null) === (obj.lastKey ?? null))
        );
      };
      const claim = (match) => {
        const index = otpWaiting.current.findIndex(match);
        return index === -1 ? null : otpWaiting.current.splice(index, 1)[0];
      };
      otpWaiting.current.push({ message, isMine, cb });
      request(message, (response) => {
        // 本地合成的失败（发不出去、超时）认请求本身；它的回包已被别的请求交走时，失败归同一 op 里等得最久的。
        const waiter = response.local
          ? claim((it) => it.message === response.request) || claim((it) => it.message.op === op)
          : claim((it) => it.message.op === op && it.isMine(response));
        waiter?.cb?.(response);
      });
    },
    [gStripe.customerInfo.companyID, request, refuse]
  );

  // 签发下一个 OTP：label 名称（≤64 字符，可空）。一次一个。
  // 回包 data: { deviceUUID, items: [{ passcode, count, nameUUID }] }（items 固定一条）；code 403 无权限，404 找不到设备密钥。
  const issueOtp = useCallback(
    ({ deviceUUID, label = '' }, cb) => sendOtpRequest(AuthDataOpType.issueOtp, { deviceUUID, label }, cb),
    [sendOtpRequest]
  );

  // 签发记录，按编号从大到小分页。回包 data: { deviceUUID, items: [{ count, passcode, label, status }], lastKey }，lastKey 为 null 表示没有更多。
  const getOtps = useCallback(
    ({ deviceUUID, limit = 50, lastKey = null }, cb) =>
      sendOtpRequest(AuthDataOpType.getOtps, { deviceUUID, limit, lastKey }, cb),
    [sendOtpRequest]
  );

  // 改名：给第 count 号改名称（可空）。回包 code 200 成功。
  const renameOtp = useCallback(
    ({ deviceUUID, count, label = '' }, cb) =>
      sendOtpRequest(AuthDataOpType.renameOtp, { deviceUUID, count, label }, cb),
    [sendOtpRequest]
  );

  // Read: the request was answered, or the account has no readers to ask.
  const noReaders = gManageDevice.devicesLoaded && gManageDevice.filteredAccessControlDevices.length === 0;
  const cardsLoaded = nfcCardFetchState.done || noReaders;
  const passcodesLoaded = passcodeFetchState.done || noReaders;

  return {
    cardsLoaded,
    passcodesLoaded,
    nfcCards,
    findCardsByCardID,
    getCardsByStpDevice,
    updateCardName,
    updateCardOwner,
    waitCardChange,
    waitPasscodeChange,
    postCards,
    clearCards,
    fetchNfcCards,
    passcodes,
    postPasscodes,
    fetchPasscodes,
    clearPasswords,
    findPasscodesByPasscodeID,
    updatePasswordName,
    nfcCardFetchState,
    passcodeFetchState,

    sendDelCardsCmd,
    sendDelPasswordsCmd,
    getAllCards,
    getAllPasscodes,
    issueOtp,
    getOtps,
    renameOtp,
    otpChange,
  };
};
