import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { ACTION_TYPES } from '@constants/messageConstants';
import { inBackground, useCallbacks } from '../hooks/useCallbacks.js';
import { iotRequest, localError, registerIotCallback, REPLY_TIMEOUT } from '@hooks/useIotCallbackRegistry';
import { cloudCallback } from '@/services/cloudCallback';
import { biz3utils } from '@/utils/biz3utils.js';
import useOperateIoT from '@hooks/useOperateIoT.js';
import { gConfig } from '@constants/gConfig.js';
import { Buffer } from 'buffer';
import debounce from 'lodash/debounce';
import i18n from '@/i18n';
import { credentialCountKey, credentialLimit, credentialPrefix } from '@/services/peripheralSettings';
import { isAppHome } from '@/services/deviceService';
import { sameId } from './useCloudChanges.js';
import { fromFirstPageSource } from '@/websocket/liveEnvelope.js';

const PubedCardLinkedDeviceIDs = 'pubCardLinkedIDs';
const PubedPasscodeLinkedDeviceIDs = 'pubPasscodeLinkedIDs';
// 经 Hub 对设备上的卡片、暗证番号做的事，每台 Hub 一次只做一件，做完隔 2 秒再做下一件：
// Hub 在 2 秒内只转发 5 条指令，多的直接丢掉。不同 Hub 下的设备各排各的。
// 轮到了才发现不用发的，回 NOT_SENT：后面不用隔这 2 秒。
const hubQueues = new Map();
const NOT_SENT = Symbol('not sent');
const hubGap = () => new Promise((resolve) => setTimeout(resolve, 2000));
const hubTurn = (hub, task) => {
  const run = (hubQueues.get(hub) || Promise.resolve()).then(task);
  hubQueues.set(
    hub,
    run.then((result) => result !== NOT_SENT && hubGap(), hubGap)
  );
  return run;
};
// 发给设备的一条指令（bytes 的第一个字节就是 op）
const deviceCmd = (deviceUUID, op, bytes) => ({
  topic: `stp${deviceUUID}cmd`,
  payload: Buffer.from(bytes).toString('base64'),
  op,
});
const enrollKey = (kind, deviceUUID) => `${kind}|${String(deviceUUID).toUpperCase()}`;
// 经 Hub 能改的两种（kind）：进出录入用的类型和 op、新增（只有暗证番号）和删除各自的 [指令, 回报的 op]、
// 换名字 UUID 的 op（指令和回报同一个）、设备回报里的那一条和它的 ID。新增的回报用的是「变更」那个 op；卡片删除的回报是 Hub 自己的编号 '12'。
const hubKinds = {
  card: {
    type: gConfig.sesameTouchProAuthType.card,
    mode: gConfig.cmdCode.SSM_OS3_CARD_MODE_SET,
    del: [gConfig.cmdCode.SSM_OS3_CARD_DELETE, '12'],
    change: gConfig.cmdCode.SSM_OS3_CARD_CHANGE,
    parse: (data) => biz3utils.parseHexStrToCardInfo(data.c),
    id: 'cardID',
  },
  passcode: {
    type: gConfig.sesameTouchProAuthType.password,
    mode: gConfig.cmdCode.SSM_OS3_PASSCODE_MODE_SET,
    add: [gConfig.cmdCode.SSM_OS3_PASSCODE_ADD, gConfig.cmdCode.SSM_OS3_PASSCODE_CHANGE],
    del: [gConfig.cmdCode.SSM_OS3_PASSCODE_DELETE, gConfig.cmdCode.SSM_OS3_PASSCODE_DELETE],
    change: gConfig.cmdCode.SSM_OS3_PASSCODE_CHANGE,
    parse: (data) => biz3utils.parseHexStrToPasscodeInfo(data.p),
    id: 'passwordID',
  },
};
// 设备回报里是不是这一种的这一条：是就返回解析出的它
const reportedItem = (kind, itemID) => (data) => {
  const item = hubKinds[kind].parse(data);
  return item?.[hubKinds[kind].id] === itemID.toUpperCase() ? item : null;
};

const AuthDataOpType = {
  getCards: 'getCards',
  getPasscodes: 'getPasscodes',
  getCardsByStpDevice: 'getCardsByStpDevice',
  issueOtp: 'issueOtp',
  getOtps: 'getOtps',
  renameOtp: 'renameOtp',
};
const listRequest = (op, deviceUUIDs) => ({
  action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA,
  obj: { devices: deviceUUIDs.join(',') },
  op,
});
// 分頁送來的清單，每一頁是哪個請求的
const PAGE_REQUEST = {
  [PubedCardLinkedDeviceIDs]: AuthDataOpType.getCards,
  [PubedPasscodeLinkedDeviceIDs]: AuthDataOpType.getPasscodes,
};
export const useManageAuthData = (gManageDevice, gStripe) => {
  // 这台设备挂在哪台 Hub 下（不知道的排在同一队）
  const devicesNow = useRef();
  devicesNow.current = gManageDevice.companyDevices;
  const hubOf = useCallback((deviceUUID) => {
    const uuid = String(deviceUUID).toUpperCase();
    return devicesNow.current?.find((item) => item.deviceUUID?.toUpperCase() === uuid)?.stateInfo?.wm2UUID || '';
  }, []);
  const [deviceCards, setDeviceCards] = useState({});
  const [devicePasscodes, setDevicePasscodes] = useState({});
  const listsNow = useRef();
  listsNow.current = { updateCardName: deviceCards, updatePasscodeName: devicePasscodes };
  const readersNow = useRef();
  readersNow.current = gManageDevice.filteredAccessControlDevices;
  // 每台设备的清单的第 1 页是谁送的（见 handleDeviceCardData）
  const firstPages = useRef(new Map());
  const { sendCmd } = useOperateIoT();
  const { request, read, stalePush, refuse, settleReply } = useCallbacks();
  // 整份清单读过没有（整份清单那一笔请求自己有了成功的回包），按 op 记。
  const [cardsRead, setCardsRead] = useState(false);
  const [passcodesRead, setPasscodesRead] = useState(false);
  // 整份清單現在的那一筆請求，按 op 記；沒發過、失敗了是空的。
  // 发之前就要同步记下，所以放 ref 不放 state：state 要等下一次渲染才变，同一轮里再调一次（两个页面同时挂上、
  // 开发模式下 effect 连跑两次）看到的还是「没发」，同一个请求就发出去两次。
  const wholeList = useRef({});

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
    wholeList.current = {};
    setCardsRead(false);
    setPasscodesRead(false);
  }, [gStripe.customerInfo.companyID]);

  // 整份清單是常駐讀取（hooks/useCallbacks 的 read）：資料變了雲端推來、換了連線重送，都由 useCallbacks 做。
  // 請求只送一筆；雲端把它拆成每台認證機器一份、各自訂閱，推送帶的是單台那一份的原文，所以把各份交給 read（parts）。
  // 「讀過沒有」只看這一筆請求自己的回包。
  const readWholeList = useCallback(
    (op) => {
      const ids = gManageDevice.filteredAccessControlDevices.map((item) => item.deviceUUID);
      if (!ids.length) return;
      const message = listRequest(op, ids);
      // 同樣內容發過（沒失敗）就不再發：認證機器到齊的那一輪，畫面（hooks/useAuthLists）和下面的 effect 都會來要
      if (wholeList.current[op]?.obj.devices === message.obj.devices) return;
      wholeList.current[op] = message;
      read(
        message,
        (reply) => {
          if (wholeList.current[op] !== message) return;
          if (!reply.success) wholeList.current[op] = null;
          else (op === AuthDataOpType.getCards ? setCardsRead : setPasscodesRead)(true);
        },
        ids.map((id) => listRequest(op, [id]))
      );
    },
    [gManageDevice.filteredAccessControlDevices, read]
  );

  // 给了 deviceIds：重读这几台的。没给：读整份清单（readWholeList）。
  const fetchList = useCallback(
    (op, deviceIds) => {
      // 带回调才会计时：30 秒没有回包按失败处理。
      if (deviceIds.length > 0) request(listRequest(op, deviceIds), () => {});
      else readWholeList(op);
    },
    [request, readWholeList]
  );
  const fetchNfcCards = useCallback((deviceIds = []) => fetchList(AuthDataOpType.getCards, deviceIds), [fetchList]);
  const fetchPasscodes = useCallback(
    (deviceIds = []) => fetchList(AuthDataOpType.getPasscodes, deviceIds),
    [fetchList]
  );

  useEffect(() => {
    // 数量变化时，清理对应数据
    if (isAppHome) {
      return;
    }
    refreshAuthData();
    // 發過的整份清單，照現在的認證機器再讀：請求內容變了
    Object.keys(wholeList.current).forEach((op) => wholeList.current[op] && readWholeList(op));
  }, [accessControlDevicesCount]);

  // source：这一页是谁送的。自己发的请求的回包是空字符串，云端推送的是原请求（liveRequest）。
  const handleDeviceCardData = useCallback((data, op, source = '') => {
    const { deviceUUID, page, list = [] } = data;
    const stateMap = {
      [PubedCardLinkedDeviceIDs]: setDeviceCards,
      [PubedPasscodeLinkedDeviceIDs]: setDevicePasscodes,
    };
    const setStateFunction = stateMap[op];
    if (!setStateFunction) return;
    // 换组织不会重连，云端仍会推送上一个组织的清单：不是现在的认证机器的不收（refreshAuthData 保证的同一件事）
    if (!readersNow.current.some((device) => sameId(device.deviceUUID, deviceUUID))) return;
    // 同一台的清单可能有两个来源同时在送：后续页只收送第 1 页的那个来源的
    if (!fromFirstPageSource(firstPages.current, `${op} ${deviceUUID}`, page, source)) return;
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
      if (!reply.success) return;
      switch (message.op) {
        case PubedCardLinkedDeviceIDs:
        case PubedPasscodeLinkedDeviceIDs:
          // 雲端推送的頁：不是現在這一筆整份清單裡任何一台的不收（換了認證機器之後少掉的那一台的）
          if (stalePush(message, PAGE_REQUEST[message.op])) break;
          handleDeviceCardData(message.data, message.op, message.liveRequest);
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
          // 名字写好了、清单里却还没有这一条（刚经 Hub 加的，清单那次重读赶在云端写记录之前）：重读这台的清单
          if (
            !listsNow.current[message.op][stpDeviceUUID]?.some(
              (card) => card[listIdKey] === message.reqContext[contextIdKey]
            )
          ) {
            (message.op === 'updateCardName' ? fetchNfcCards : fetchPasscodes)([stpDeviceUUID]);
            break;
          }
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
        default:
          break;
      }
    },
    [handleDeviceCardData, settleReply, stalePush]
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
        // companyID：卡片归属不属于某一台设备，云端据此通知同组织的其他画面
        handlePutCardName('updateCardOwner', { ...item, companyID: gStripe.customerInfo.companyID }, cb);
      }
    },
    [handlePutCardName, gStripe.customerInfo.companyID]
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

  // 发指令并等这个 op 的回报，直到 parse 认出要的那一条（返回它解析出的结果），别的就接着等。
  // 发不出去、10 秒内等不到，都 reject。
  // sentOp：发出去的指令不是 cmdCode 时给，云端拒绝转发时按它认。
  const waitItemChange = useCallback(async (cmdCode, deviceUUID, send, parse, sentOp) => {
    const until = Date.now() + REPLY_TIMEOUT;
    let item = parse(await iotRequest(cmdCode, deviceUUID, send, REPLY_TIMEOUT, sentOp));
    while (!item) {
      item = parse(await iotRequest(cmdCode, deviceUUID, () => {}, until - Date.now(), sentOp));
    }
    return item;
  }, []);

  // 经 Hub 给设备上的一条换一个新的名字 UUID（名字本身在云端，靠它对上），等设备报回同一个才算换好，返回它。
  // 设备里存的还是旧式明文名字、或这边读不到它存的 UUID 时用。
  const renameOnDevice = useCallback(
    (kind, deviceUUID, itemID) =>
      hubTurn(hubOf(deviceUUID), () => {
        const { change } = hubKinds[kind];
        const uuid = window.crypto.randomUUID();
        const idBytes = biz3utils.hexStringToUint8Array(itemID);
        const bytes = [change, idBytes.length, ...idBytes, ...biz3utils.hexStringToUint8Array(uuid.replace(/-/g, ''))];
        const same = reportedItem(kind, itemID);
        return waitItemChange(
          change,
          deviceUUID,
          () => sendCmd(deviceCmd(deviceUUID, change, bytes)),
          (data) => (same(data)?.nameUUID?.toLowerCase() === uuid ? uuid : null)
        );
      }),
    [hubOf, sendCmd, waitItemChange]
  );

  // 配置对象
  const UPDATE_CONFIGS = {
    card: {
      opType: 'updateCardName',
      idKey: 'cardID',
      uuidKey: 'cardNameUUID',
      kind: 'card',
      newUuidKey: 'cardNameUUID',
    },
    password: {
      opType: 'updatePasscodeName',
      idKey: 'keyBoardPassCode',
      uuidKey: 'keyBoardPassCodeNameUUID',
      kind: 'passcode',
      newUuidKey: 'keyBoardPassCodeNameUUID',
    },
  };

  const updateItemName = useCallback(
    (config, item, cb) => {
      const { opType, idKey, uuidKey, kind, newUuidKey } = config;
      if (biz3utils.isUUIDV4(item[uuidKey])) {
        handlePutCardName(opType, item, cb);
        return;
      }
      renameOnDevice(kind, item.stpDeviceUUID, item[idKey]).then(
        (uuid) => handlePutCardName(opType, { ...item, [newUuidKey]: uuid }, cb),
        (error) =>
          refuse(
            { action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA, op: opType },
            cb,
            error.local ? `device_${error.code}` : 'offline'
          )
      );
    },
    [handlePutCardName, renameOnDevice, refuse]
  );

  const updateCardName = useCallback((item, cb) => updateItemName(UPDATE_CONFIGS.card, item, cb), [updateItemName]);
  const updatePasswordName = useCallback(
    (item, cb) => updateItemName(UPDATE_CONFIGS.password, item, cb),
    [updateItemName]
  );

  const waitCardChange = useCallback(
    (deviceUUID, cardID, send) =>
      waitItemChange(
        gConfig.cmdCode.SSM_OS3_CARD_CHANGE,
        deviceUUID,
        send,
        (data) => {
          const card = biz3utils.parseHexStrToCardInfo(data.c);
          return card?.cardID === cardID ? card : null;
        },
        gConfig.cmdCode.SSM_OS3_CARD_ADD
      ),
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
    // 云端转发「读状态」指令的回执也是这个 op，不带设备
    if (!deviceUUID) return;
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
        // 一律存成布尔值，各处只判断 === true
        wm2State: [true, 'true'].includes(data.wifi_state),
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
        timer = setTimeout(() => fail(localError('timeout')), REPLY_TIMEOUT);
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

  // 经 Hub 问设备一次状态，返回它现在存着的这一种的数量。
  const readCount = useCallback(
    async (deviceUUID, kind) => {
      const op = gConfig.cmdCode.SSM2_ITEM_CODE_MECH_STATUS;
      const status = await iotRequest(op, deviceUUID, () => sendCmd(buildPaylodToFetch(deviceUUID, op)));
      return status[credentialCountKey[kind]];
    },
    [buildPaylodToFetch, sendCmd]
  );

  // 改完后读数量确认。设备忙（写闪存、蓝牙重连）时不回话，隔 2 秒再问，最多三次；
  // settling：设备不逐条回报的批量操作，数量还没变也再等。
  const confirmCount = useCallback(
    async (deviceUUID, kind, changed, settling) => {
      for (let attempt = 0; ; attempt++) {
        if (settling || attempt) await hubGap();
        let after;
        try {
          after = await readCount(deviceUUID, kind);
        } catch (error) {
          if (attempt === 2) throw error;
          continue;
        }
        if (changed(after)) return;
        if (attempt === 2 || !settling) throw localError('not_changed');
      }
    },
    [readCount]
  );

  // 经 Hub 新增（step 1）或删除（step -1）一条，返回设备回报的那一条。
  // 新增：设备对重复、已满的照样回报，所以前后各读一次数量。数量没变且加之前已满才算没加上（not_changed）；
  // 没满的就是设备上本来就有，也算加上了（云端照回报重写了记录，调用方接着写名字）。数量读不到不算失败。
  // 删除：设备回报了这一条，它就不在设备上了，不用再看数量。本来就不在的暗证番号设备照样回报；
  // 本来就不在的卡片设备不回报，按没有回复算。
  // 云端的记录由云端在收到设备回报时自己写、自己删，这里不动。
  const changeItem = useCallback(
    (kind, deviceUUID, itemID, step, payload) =>
      hubTurn(hubOf(deviceUUID), async () => {
        const { add, del } = hubKinds[kind];
        const before = step > 0 ? await readCount(deviceUUID, kind).catch(() => undefined) : undefined;
        const [op, reported] = step > 0 ? add : del;
        const item = await waitItemChange(
          reported,
          deviceUUID,
          () => sendCmd(deviceCmd(deviceUUID, op, payload)),
          reportedItem(kind, itemID),
          op
        );
        if (before !== undefined)
          await confirmCount(deviceUUID, kind, (after) => after > before).catch((error) => {
            if (error.code === 'not_changed' && before >= credentialLimit[kind]) throw error;
          });
        return item;
      }),
    [confirmCount, hubOf, readCount, sendCmd, waitItemChange]
  );

  // passwordID：biz3utils.formatPasscodeID 的结果（每位数字一个字节的十六进制，大写）
  const addPasscode = useCallback(
    (deviceUUID, passwordID) =>
      changeItem('passcode', deviceUUID, passwordID, 1, biz3utils.buildPayloadPasscodeAdd({ password: passwordID })),
    [changeItem]
  );

  // 每台设备每一种现在是不是在录入：true 在，false 不在，没有就是不知道。设备每次进出都回报，这里记下最近的一次；
  // 回报不带它自己的 UUID，是哪台写在 stpUUID 里。云端转发的回执也是这个 op，没有 stpUUID，这里不看。
  const [enrollModes, setEnrollModes] = useState({});
  const enrollModesNow = useRef(enrollModes);
  enrollModesNow.current = enrollModes;
  useEffect(() => {
    const offs = Object.entries(hubKinds).map(([kind, { mode }]) =>
      registerIotCallback(mode, (_uuid, data) => {
        if (!data.stpUUID) return;
        const key = enrollKey(kind, data.stpUUID);
        const on = data.status === 1;
        setEnrollModes((modes) => (modes[key] === on ? modes : { ...modes, [key]: on }));
      })
    );
    return () => offs.forEach((off) => off());
  }, []);
  const enrollOf = useCallback((kind, deviceUUID) => enrollModes[enrollKey(kind, deviceUUID)], [enrollModes]);

  // 经 Hub 让设备进入（on）或退出这一种的录入，等到设备回报它已是这个状态为止。
  // 发不发等轮到了再看：排在前面的进出都有了结果，这时记着的状态才作数。设备已经报了是这个状态的不发。
  // 指令一发出，这台就算不知道，等它回报；等不到就一直是不知道，下一次进、出都会照发。
  // 不知道时的退出（刷新过页面、别处让它进的、进入没等到回报）：照发一次、不等回报，它本来就没在录入的话没什么可等的。
  const setEnroll = useCallback(
    async (kind, deviceUUID, on) => {
      const key = enrollKey(kind, deviceUUID);
      await hubTurn(hubOf(deviceUUID), () => {
        const mode = enrollModesNow.current[key];
        if (mode === on) return NOT_SENT;
        const send = () =>
          sendCmd(biz3utils.buildPayloadModeSet({ uuid: deviceUUID, type: hubKinds[kind].type, insertOn: on }));
        if (!on && mode === undefined) return send();
        setEnrollModes((modes) => {
          const rest = { ...modes };
          delete rest[key];
          return rest;
        });
        return waitItemChange(hubKinds[kind].mode, deviceUUID, send, (data) => (data.status === 1) === on);
      });
    },
    [sendCmd, waitItemChange]
  );

  // itemID：卡片的 cardID 或暗证番号的 passwordID（十六进制，大写）
  const deleteItem = useCallback(
    (kind, deviceUUID, itemID) =>
      changeItem(
        kind,
        deviceUUID,
        itemID,
        -1,
        Uint8Array.from([hubKinds[kind].del[0], ...biz3utils.hexStringToUint8Array(itemID)])
      ),
    [changeItem]
  );

  // 批量删除：设备不逐条回报，只在删完后报一次数量。数量变少了，选中的就都不在设备上了，删云端记录。
  // 数量没变，分不清是这些本来就不在设备上、还是指令没到设备：改成逐条删，每条都有设备的回报，云端跟着回报删。
  const sendDelPasswordsCmd = useCallback(
    async (uuid, items) => {
      const dropped = await hubTurn(hubOf(uuid), async () => {
        const before = await readCount(uuid, 'passcode');
        const op = gConfig.cmdCode.STP_ITEM_CODE_PASSCODES_DELETE;
        const ids = items.map((item) => biz3utils.hexStringToUint8Array(item.passwordID));
        const payload = Uint8Array.from([op, ...ids.flatMap((id) => [id.length, ...id])]);
        // 云端转发后的回执不带设备：等到它，或者被拒绝
        await iotRequest(op, '', () => sendCmd(deviceCmd(uuid, op, payload)));
        return confirmCount(uuid, 'passcode', (after) => after < before, true).then(
          () => true,
          (error) => {
            if (error.code !== 'not_changed') throw error;
            return false;
          }
        );
      });
      try {
        if (dropped) await deletePasscodes(items.map(({ passwordID }) => ({ deviceID: uuid, passwordID })));
        else for (const { passwordID } of items) await deleteItem('passcode', uuid, passwordID);
      } finally {
        // 设备报数量变化时页面已取过一次列表，那时云端记录还在；逐条删到一半失败的，删掉的那几条也要反映
        fetchPasscodes([uuid]);
      }
    },
    [confirmCount, deleteItem, deletePasscodes, fetchPasscodes, readCount, sendCmd]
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
  // 回包的 reqContext 是請求的 obj 原樣回傳。回包寫明答的是哪個請求（reply.request）時，請求層已照請求原文交給這一筆
  // （services/replySettle 的 answers）；沒寫的（例如標上之後超過一個訊框、雲端原樣送出的回包）同一 op 仍照送出的先後交回來，
  // 未必就是這一次請求的，所以等著的請求各自按 reqContext 認領屬於自己的那條。
  // 回傳 release()（清單這種常駐讀取才有）：畫面不看這一筆了就呼叫。
  const otpWaiting = useRef([]);
  const sendOtpRequest = useCallback(
    (op, obj, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      const message = { action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA, op, obj: { companyID, ...obj } };
      if (!companyID || !obj.deviceUUID) {
        refuse(message, cb, companyID ? 'no_device' : 'no_company');
        return undefined;
      }
      const sameDevice = (value) => String(value || '').toUpperCase() === obj.deviceUUID.toUpperCase();
      const isMine = (response) => {
        const req = response.reqContext;
        if (!req) return sameDevice(response.data?.deviceUUID);
        return (
          sameDevice(req.deviceUUID) &&
          req.companyID === companyID &&
          (op !== AuthDataOpType.getOtps || req.limit === obj.limit)
        );
      };
      const claim = (match) => {
        const index = otpWaiting.current.findIndex(match);
        return index === -1 ? null : otpWaiting.current.splice(index, 1)[0];
      };
      otpWaiting.current.push({ message, isMine, cb });
      // 清單是常駐讀取：號碼被用掉、別處簽發、改名之後，雲端重跑這一筆、把整份新清單推過來。
      const standing = op === AuthDataOpType.getOtps;
      return (standing ? read : request)(message, (response) => {
        // 推送只會交給內容相同的那一筆讀取，所以就是這一筆的
        if (response.liveRequest) {
          cb?.(response);
          return;
        }
        // 本地合成的失败（发不出去、超时）认请求本身；它的回包已被别的请求交走时，失败归同一 op 里等得最久的。
        const waiter = response.local
          ? claim((it) => it.message === response.request) || claim((it) => it.message.op === op)
          : claim((it) => it.message.op === op && it.isMine(response));
        // 換了連線後重送的常駐讀取沒有人在等：回包是這一筆的、而且成功才交給它（背景重送的失敗不提示）
        (waiter ?? (standing && response.code === 200 && isMine(response) ? { cb } : null))?.cb?.(response);
      });
    },
    [gStripe.customerInfo.companyID, request, read, refuse]
  );

  // 持有鑰匙的人（owner / manager）讀一台裝置的憑證，五種都有；雲端照 user_devices 核對。都是常駐讀取：
  // 憑證或名稱變了（手機同步、在裝置上登記或刪除、改名），雲端重跑、把整份新的推過來，cb 再收到一次。
  // 回傳 release()，畫面不看了就呼叫。不是使用者下的操作：失敗不在這裡提示，由畫面自己決定（藍牙連著時雲端那份讀不到不算失敗）。
  const readDeviceCredentials = useCallback(
    (op, obj, cb) => inBackground(() => read({ action: ACTION_TYPES.BIZ3_MANAGE_AC_AUTHDATA, op, obj }, cb)),
    [read]
  );
  // 一種憑證的清單。回包 data: { items: [{ credentialId, name, type }] }，照登記的先後。
  const getCredentials = useCallback(
    (deviceUUID, kind, cb) =>
      readDeviceCredentials(
        'getCredentials',
        { deviceUUID: deviceUUID.toUpperCase(), kind: credentialPrefix(kind) },
        cb
      ),
    [readDeviceCredentials]
  );
  // 各種憑證的數量，一次問完。回包 data: { counts: { [credentialPrefix(kind)]: 筆數 } }。
  const getCredentialCounts = useCallback(
    (deviceUUID, kinds, cb) =>
      readDeviceCredentials(
        'getCredentialCounts',
        { deviceUUID: deviceUUID.toUpperCase(), kinds: kinds.map(credentialPrefix) },
        cb
      ),
    [readDeviceCredentials]
  );

  // 签发下一个 OTP：label 名称（≤64 字符，可空）。一次一个。
  // 回包 data: { deviceUUID, items: [{ passcode, count, nameUUID }] }（items 固定一条）；code 403 无权限，404 找不到设备密钥。
  const issueOtp = useCallback(
    ({ deviceUUID, label = '' }, cb) => sendOtpRequest(AuthDataOpType.issueOtp, { deviceUUID, label }, cb),
    [sendOtpRequest]
  );

  // 签发记录：最新的 limit 条，编号从大到小。回包 data: { deviceUUID, items: [{ count, passcode, label, status }], lastKey }，lastKey 为 null 表示没有更早的。
  // 常駐讀取：之後資料變了，cb 會再收到雲端推來的整份新清單（response.liveRequest 有值）。要看更早的，用更大的 limit 再讀；
  // 回傳 release()，不看這一筆了就呼叫。
  const getOtps = useCallback(
    ({ deviceUUID, limit = 50 }, cb) => sendOtpRequest(AuthDataOpType.getOtps, { deviceUUID, limit }, cb),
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
  const cardsLoaded = cardsRead || noReaders;
  const passcodesLoaded = passcodesRead || noReaders;

  return {
    cardsLoaded,
    passcodesLoaded,
    nfcCards,
    findCardsByCardID,
    getCardsByStpDevice,
    getCredentials,
    getCredentialCounts,
    updateCardName,
    updateCardOwner,
    waitCardChange,
    addPasscode,
    deleteItem,
    renameOnDevice,
    setEnroll,
    enrollOf,
    postCards,
    clearCards,
    fetchNfcCards,
    passcodes,
    postPasscodes,
    fetchPasscodes,
    clearPasswords,
    findPasscodesByPasscodeID,
    updatePasswordName,
    cardsRead,
    passcodesRead,

    sendDelCardsCmd,
    sendDelPasswordsCmd,
    getAllCards,
    getAllPasscodes,
    issueOtp,
    getOtps,
    renameOtp,
  };
};
