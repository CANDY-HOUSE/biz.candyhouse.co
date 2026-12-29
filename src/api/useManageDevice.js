import { appSessionRevision } from '@/services/appSession';
import { createDevicePageCollector } from '@/services/devicePages';
import { createListRefresh } from '@/services/listRefresh';
import { isAppHome } from '@/services/deviceService';
import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { biz3utils } from '@/utils/biz3utils';
import { gUtils } from '@/utils/gUtils';
import { gConfig } from '@constants/gConfig';
import { ACTION_TYPES } from '@constants/messageConstants';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { inBackground, useCallbacks } from '../hooks/useCallbacks.js';
import { personalSpace } from './useStripeInfo';
import WebSocketManager, { WS_STATUS } from '@/websocket/WebSocketManager.ts';
import { fromFirstPageSource } from '@/websocket/liveEnvelope.js';
import { productTypeOf, setLocationDevices } from '@/services/deviceLocation';
import i18n from '@/i18n';
import { failureReason, logOperationFailure } from '@/services/operationFailure';

const PubedCompanyDevice = 'PubedCompanyDevice';
const PubedUserDevice = 'PubedUserDevice';
// 分頁送來的清單：每一頁的 op → 原請求的 op
const LIST_REQUEST = { [PubedCompanyDevice]: 'getCompanyDevice', [PubedUserDevice]: 'getUserDevice' };
const NO_LOCATIONS = { loaded: false, failed: null, list: [] };
export const useManageDevice = (gAuth, gStripe, setSnackbarValue) => {
  const [userDevices, setUserDevices] = useState([]); //个人用户所有设备
  const [devicesLoaded, setDevicesLoaded] = useState(false);
  const [companyDevices, setCompanyDevices] = useState([]); //公司用户所有设备
  const [deviceStatus, setDeviceStatus] = useState(null); //单个设备详情
  const [locations, setLocations] = useState(NO_LOCATIONS);
  // App 經藍牙讀到並上傳到雲端的設定：大寫的 deviceUUID → { settings, peripheral, bot, scripts }
  const [bleSnapshots, setBleSnapshots] = useState({});
  // 現在這一筆藍牙設定快照的讀取：{ deviceUUID（大寫）, failed（讀不到）, release }；還沒看過任何一台是 null
  const bleSnapshotRead = useRef(null);
  // 送指令時上傳手機位置要用的裝置和使用者（services/deviceLocation）
  useEffect(() => {
    setLocationDevices(companyDevices, gStripe.customerInfo.subUUID);
  }, [companyDevices, gStripe.customerInfo.subUUID]);
  const setLocationsReply = useCallback(
    (reply) =>
      setLocations(
        reply.success && Array.isArray(reply.data?.locations)
          ? { loaded: true, failed: null, list: reply.data.locations }
          : { loaded: false, failed: reply, list: [] }
      ),
    []
  );
  // 讀取一律用 read（常駐讀取；兩份清單、單一裝置的詳情、裝置地圖的座標、出廠資訊）：資料變了，雲端重跑原請求把新回包推過來（帶 liveRequest），
  // 和自己發的請求的回包走同一段處理。notifyList 例外，見 getDevicesNotifyStatus。
  const { request, read, stalePush, refuse, settleReply } = useCallbacks();
  // 分頁送來的清單：第 1 頁是誰送的（自己發的請求，或雲端推送的重跑）
  const firstPages = useRef(new Map());
  // A completed save may arrive after sign-out, an account switch, or unmount.
  const orderScope = useRef({ key: null, revision: 0 });
  const orderScopeKey = JSON.stringify([
    gAuth.loginState,
    gStripe.customerInfo.subUUID,
    gStripe.customerInfo.companyID,
    gStripe.customerInfo.isAnonymous,
  ]);
  if (orderScope.current.key !== orderScopeKey) {
    orderScope.current.key = orderScopeKey;
    orderScope.current.revision++;
  }
  useEffect(
    () => () => {
      orderScope.current.revision++;
    },
    []
  );

  const companyPages = useRef(createDevicePageCollector());
  const userPages = useRef(createDevicePageCollector());
  const [companyRefresh] = useState(() => createListRefresh(read, (message) => WebSocketManager.isQueued(message)));
  // APP 启动时和账号资料同时读的清单：账号资料到之前先放在这里，不提前结束离线画面。
  const earlyDevices = useRef(null);

  const handleManageDeviceResponse = useCallback(
    (message) => {
      if (message.action !== ACTION_TYPES.BIZ3_MANAGE_DEVICE) return;
      // 推送只收現在這一筆請求的（換了組織、換了裝置之前的不收）；推送不是這一次請求的結果，等待中的請求照常等自己的回包
      if (stalePush(message, LIST_REQUEST[message.op] ?? message.op)) return;
      if (message.op === 'getCompanyDevice' && !message.liveRequest) companyRefresh.settle();
      settleReply(
        message,
        `api/useManageDevice.${message.op}`,
        message.message === 'Limit Exceeded' ? i18n.t('manage.devices.limitExceeded') : undefined
      );
      if (!message.success) return;
      switch (message.op) {
        case PubedCompanyDevice:
        case PubedUserDevice:
          const {
            totalPage,
            data: { list, page },
          } = message.data;
          // 兩個來源同時在送時，後續頁只收送第 1 頁的那個來源的
          if (!fromFirstPageSource(firstPages.current, message.op, page, message.liveRequest ?? '')) break;
          const collector = message.op === PubedCompanyDevice ? companyPages : userPages;
          const complete = collector.current({ list, page, totalPage });
          if (complete !== null) {
            if (message.op === PubedCompanyDevice && !gStripe.customerInfo.companyID) {
              earlyDevices.current = complete;
            } else if (message.op === PubedCompanyDevice) {
              setCompanyDevices(complete);
              setDevicesLoaded(true);
            } else {
              setUserDevices(complete);
            }
          }
          break;
        case 'add':
          getCompanyDevices();
          break;
        case 'del':
          getCompanyDevices();
          break;
        case 'updateName':
          const context = message.reqContext;
          if (context && context.deviceUUID) {
            updateDeviceState({ deviceUUID: context.deviceUUID, deviceName: context.deviceName });
          }
          break;
        case 'getDeviceStatus':
          setDeviceStatus(message.data?.length > 0 ? message.data[0] : null);
          break;
        default:
          break;
      }
    },
    [gAuth, gStripe, stalePush]
  );

  useWebSocket(ACTION_TYPES.BIZ3_MANAGE_DEVICE, handleManageDeviceResponse);

  useEffect(() => {
    if (!isAppHome) return;
    return WebSocketManager.onStatusChange((status) => {
      if (status === WS_STATUS.DISCONNECTED) {
        setCompanyDevices((devices) =>
          devices.map((device) => ({ ...device, stateInfo: { ...device.stateInfo, wm2State: false } }))
        );
      }
    });
  }, []);

  useEffect(() => {
    const lost = () => {
      companyRefresh.lost();
      earlyDevices.current = null;
    };
    const stopLost = WebSocketManager.onSocketLost(lost);
    // 换账号时，上一个账号排队的请求会被丢弃，不会有回包。
    const stopAccount = WebSocketManager.onAccountChange(lost);
    return () => {
      stopLost();
      stopAccount();
    };
  }, [companyRefresh]);

  useEffect(() => {
    if (gAuth.loginState === gConfig.loginState.loginOut) {
      setUserDevices([]);
      setCompanyDevices([]);
      setDevicesLoaded(false);
      setDeviceStatus(null);
      setLocations(NO_LOCATIONS);
      setBleSnapshots({});
      watchBleSnapshot(null);
    }
  }, [gAuth.loginState]);

  // 按种类分出来的设备清单都直接从读到的数据算，读到的那一刻就有，不晚一拍。
  // 公司已有的门锁、认证机器：
  const filteredSsmDevices = useMemo(
    () => companyDevices.filter((item) => gUtils.isLockModel(item.deviceModel)),
    [companyDevices]
  );
  const filteredAccessControlDevices = useMemo(
    () => companyDevices.filter((item) => gUtils.isSesameAccessControlDevice(item.deviceModel)),
    [companyDevices]
  );

  // 还能加进公司的：自己是 owner、公司还没有的那些。
  const canChoosedAccessControlDevices = useMemo(
    () =>
      userDevices.filter(
        (item) =>
          gUtils.isSesameAccessControlDevice(item.deviceModel) &&
          gUtils.isDeviceKeyOwner(item.keyLevel) &&
          !filteredAccessControlDevices.some((it) => it.deviceUUID === item.deviceUUID)
      ),
    [userDevices, filteredAccessControlDevices]
  );
  const canChoosedSsmDevices = useMemo(
    () =>
      userDevices.filter(
        (item) =>
          gUtils.isLockModel(item.deviceModel) &&
          gUtils.isDeviceKeyOwner(item.keyLevel) &&
          !filteredSsmDevices.some((it) => it.deviceUUID === item.deviceUUID)
      ),
    [userDevices, filteredSsmDevices]
  );

  const updateDeviceState = useCallback((updatedDevice) => {
    const mergeStateInfo = (device) =>
      device?.deviceUUID === updatedDevice.deviceUUID
        ? {
            ...device,
            ...updatedDevice,
            stateInfo: updatedDevice.stateInfo
              ? { ...(device.stateInfo || {}), ...updatedDevice.stateInfo }
              : device.stateInfo,
          }
        : device;
    if (earlyDevices.current) earlyDevices.current = earlyDevices.current.map(mergeStateInfo);
    setCompanyDevices((prevDevices) => prevDevices.map(mergeStateInfo));
    setDeviceStatus((prevDevice) => mergeStateInfo(prevDevice));
  }, []);

  // APP 的空间固定，不必等账号资料回来才读清单。
  useEffect(() => {
    if (!isAppHome || gAuth.loginState !== gConfig.loginState.login) return;
    if (gStripe.customerInfo.companyID || !navigator.onLine) return;
    companyRefresh.request({
      action: ACTION_TYPES.BIZ3_MANAGE_DEVICE,
      op: 'getCompanyDevice',
      companyID: personalSpace,
    });
  }, [gAuth.loginState, gStripe.customerInfo.companyID, companyRefresh]);

  useEffect(() => {
    if (!gStripe.customerInfo.companyID) {
      return;
    }
    if (isAppHome) {
      const early = earlyDevices.current;
      earlyDevices.current = null;
      setDevicesLoaded(!!early);
      setCompanyDevices(early ?? []);
      if (early || companyRefresh.pending()) return;
      companyPages.current = createDevicePageCollector();
    }
    getCompanyDevices();
    if (!gStripe.customerInfo.isSesameApp) {
      getUserDevices();
    }
  }, [gStripe.customerInfo.companyID, gStripe.customerInfo.subUUID]);

  const getWifiState = useCallback(
    (touchId) => {
      let result = false;

      // 检查 filteredAccessControlDevices 是否为有效数组
      if (!Array.isArray(filteredAccessControlDevices)) {
        console.error('filteredAccessControlDevices is not a valid array');
        return result;
      }

      // 查找匹配的设备
      const matchedDevice = filteredAccessControlDevices.find((item) => item.deviceUUID === touchId);

      // 检查 stateInfo 和 wm2State 是否存在
      if (matchedDevice && matchedDevice.stateInfo && matchedDevice.stateInfo.wm2State !== undefined) {
        result = matchedDevice.stateInfo.wm2State;
      } else {
        result = false;
      }

      if (!result) {
        setSnackbarValue({ open: true, msg: i18n.t('manage.devices.checkHub3Connection') });
      }

      return result;
    },
    [filteredAccessControlDevices, setSnackbarValue]
  );

  const findTouchName = useCallback(
    (touchId) => {
      return filteredAccessControlDevices.find((item) => item.deviceUUID === touchId)?.deviceName ?? touchId;
    },
    [filteredAccessControlDevices]
  );

  const getUserDevices = useCallback(() => {
    let message = { action: ACTION_TYPES.BIZ3_MANAGE_DEVICE, op: 'getUserDevice' };
    read(message);
  }, [read]);

  const getCompanyDevices = useCallback(() => {
    const companyID = gStripe.customerInfo.companyID;
    if (!companyID) return;
    companyRefresh.request({ action: ACTION_TYPES.BIZ3_MANAGE_DEVICE, op: 'getCompanyDevice', companyID });
  }, [companyRefresh, gStripe.customerInfo.companyID]);

  const removeSesameDevices = useCallback(
    (items, cb) => {
      const companyID = gStripe.customerInfo.companyID;
      let message = { action: ACTION_TYPES.BIZ3_MANAGE_DEVICE, op: 'del', companyID, items };
      if (!companyID) return refuse(message, cb, 'no_company');
      // 删掉的当场从清单去掉：重新读的清单回来前，页面不该还画着它、替它发请求
      request(message, (reply) => {
        if (reply.success) {
          const removed = new Set(items.map((item) => item.deviceUUID.toUpperCase()));
          setCompanyDevices((devices) => devices.filter((device) => !removed.has(device.deviceUUID?.toUpperCase())));
        }
        cb(reply);
      });
    },
    [gStripe.customerInfo.companyID, request, refuse]
  );

  // 裝置地圖的座標：後端只回目前空間的裝置裡已有座標的那些。進地圖頁時讀；之後座標變了（別的連線在地圖上放了位置、
  // 手機送指令時上傳了位置），雲端把新的整份推過來，交給同一個 setLocationsReply。回傳 release，離開地圖頁時呼叫。
  // 讀取失敗留在 locationsFailed，不當成「沒有座標」。已經讀到過的，重讀期間照舊顯示。
  const getDeviceLocations = useCallback(() => {
    const companyID = gStripe.customerInfo.companyID;
    const message = { action: ACTION_TYPES.BIZ3_MANAGE_DEVICE, op: 'getLocations', companyID };
    setLocations((current) => (current.loaded ? current : NO_LOCATIONS));
    if (!companyID) return refuse(message, setLocationsReply, 'no_company');
    return read(message, setLocationsReply);
  }, [gStripe.customerInfo.companyID, read, refuse, setLocationsReply]);

  // 使用者在裝置地圖上把一台裝置放到新位置；沒給座標就是把位置拿掉。能改的裝置和讀得到的（getLocations）同一條規則：
  // 目前空間的裝置（組織空間是組織成員）。後端存好，手上的座標跟著換（原本沒有座標的就多一筆），不重讀；
  // 存不了就丟出那一則回覆。回覆用 requestId 對上這一次請求。
  const setDeviceLocation = useCallback(
    ({ deviceUUID, deviceModel }, point) =>
      new Promise((resolve, reject) => {
        const message = {
          action: ACTION_TYPES.BIZ3_MANAGE_DEVICE,
          requestId: biz3utils.generateUUID(),
          op: point ? 'setLocation' : 'removeLocation',
          companyID: gStripe.customerInfo.companyID,
          deviceUUID,
          ...(point && { deviceModel: productTypeOf(deviceModel), ...point }),
        };
        request(message, (reply) => {
          if (!reply.success) return reject(reply);
          setLocations((current) => ({
            ...current,
            list: [
              ...current.list.filter((item) => item.deviceUUID !== deviceUUID),
              ...(point ? [{ deviceUUID, ...point }] : []),
            ],
          }));
          resolve();
        });
      }),
    [gStripe.customerInfo.companyID, request]
  );

  // 地圖搜尋框的地址查詢（api/usePlaceSearch）。回覆用 requestId 對上這一次請求。
  const geocode = useCallback(
    (text, cb) =>
      request(
        { action: ACTION_TYPES.BIZ3_MANAGE_DEVICE, requestId: biz3utils.generateUUID(), op: 'geocode', text },
        cb
      ),
    [request]
  );

  const updateDeviceName = useCallback(
    ({ subUUID, deviceUUID, deviceName }, cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE,
        obj: {
          subUUID,
          deviceUUID,
          deviceName,
        },
        op: 'updateName',
      };
      request(messageData, cb);
    },
    [request]
  );

  const addSesameDevicesToBiz3 = useCallback(
    (items, cb) => {
      const message = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE,
        op: 'add',
        items,
        companyID: gStripe.customerInfo.companyID,
      };
      request(message, cb);
    },
    [gStripe.customerInfo.companyID, request]
  );

  // Hub3 LTE 继电器使能：把 enable1/enable2 写入后台 hub3_status.relay_info
  // 只传需要改动的那一路即可（enable1 或 enable2）
  const updateRelayEnable = useCallback(
    // 使能位：继电器 enable1/enable2，JEM-A 门锁 jemaEnable1/jemaEnable2，只发传了的
    ({ deviceUUID, enable1, enable2, jemaEnable1, jemaEnable2 }, cb) => {
      const enables = { enable1, enable2, jemaEnable1, jemaEnable2 };
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE,
        obj: {
          deviceUUID,
          ...Object.fromEntries(Object.entries(enables).filter(([, v]) => v !== undefined)),
        },
        op: 'updateRelayEnable',
      };
      request(messageData, cb);
    },
    [request]
  );

  const updateDeviceOrderKey = useCallback(
    (obj, cb, orderedIds) => {
      const revision = orderScope.current.revision;
      const sessionRevision = appSessionRevision();
      const message = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE,
        obj,
        op: 'updateDeviceOrderKey',
      };
      request(message, (response) => {
        if (revision !== orderScope.current.revision || sessionRevision !== appSessionRevision()) return;
        if (response.success && orderedIds) {
          const positions = new Map(orderedIds.map((id, index) => [id, index]));
          setCompanyDevices((devices) =>
            revision !== orderScope.current.revision || sessionRevision !== appSessionRevision()
              ? devices
              : [...devices].sort(
                  (a, b) => (positions.get(a.deviceUUID) ?? Infinity) - (positions.get(b.deviceUUID) ?? Infinity)
                )
          );
          // Fetch the server-generated order keys for the next move. The ordered
          // shared list also flows through the existing native persistence path.
          getCompanyDevices();
        }
        cb?.(response);
      });
    },
    [gStripe.customerInfo.companyID, request, getCompanyDevices]
  );

  const getDevicesNotifyStatus = useCallback(
    ({ pushToken, items }, cb) => {
      let companyID = gStripe.customerInfo.companyID;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE,
        companyID,
        pushToken,
        items,
        op: 'notifyList',
      };
      if (!companyID) return refuse(messageData, cb, 'no_company');
      // 只問一次：每台的通知狀態是雲端當場向推播服務問來的，不在資料表裡，資料變了雲端也無從重跑（雲端對這個 op 不留訂閱）。
      request(messageData, cb);
    },
    [gStripe.customerInfo.companyID, request, refuse]
  );

  const switchDeviceNotify = useCallback(
    ({ pushToken, deviceUUID, enablePush }, cb) => {
      let companyID = gStripe.customerInfo.companyID;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE,
        companyID,
        enablePush,
        deviceUUID,
        pushToken,
        op: 'notifyManage',
      };
      if (!companyID) return refuse(messageData, cb, 'no_company');
      request(messageData, cb);
    },
    [gStripe.customerInfo.companyID, request, refuse]
  );

  const switchRechargebleBattery = useCallback(
    ({ deviceUUID, isRechargeBattery }, cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE,
        deviceUUID,
        isRechargeBattery: isRechargeBattery ? 1 : 0,
        op: 'switchRecharge',
      };
      request(messageData, cb);
    },
    [request]
  );

  const getDeviceStatus = useCallback(
    (deviceUUID) => {
      if (!deviceUUID) return;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE,
        deviceUUID,
        op: 'getDeviceStatus',
      };
      read(messageData);
    },
    [read]
  );

  // 回傳 release，畫面卸載或換了裝置時呼叫。
  const getFactoryInfo = useCallback(
    (deviceUUID, cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_DEVICE,
        deviceUUID,
        op: 'getFactoryInfo',
      };
      if (!deviceUUID) return refuse(messageData, cb, 'no_device');
      return read(messageData, cb);
    },
    [read, refuse]
  );

  // App 經藍牙讀到並上傳的設定（鎖的設定、周邊的設定、Bot 的腳本），網頁與藍牙沒連上的 App 唯讀顯示。
  // 雲端只給已登入、手上是這台裝置 owner / manager 鑰匙的人。常駐讀取：App 上傳了新的設定，雲端把整份新的推過來。
  // 讀的只有這裡一處：畫面上的元件（hooks/useBleSnapshot）用 watchBleSnapshot 說現在看的是哪一台，自己不發請求；
  // 同一個畫面上幾個元件看同一台，說的是同一個值，請求就只有一筆。讀到的放在 bleSnapshots，照回包自己帶的 deviceUUID 記。
  // 元件卸載不放掉（別的元件可能還在看同一份）：看別台、登出時才放掉，之前那一台的推送就不再收。
  // 這一台的讀取還在等回包、或讀到了：再說一次看這一台不另外送。讀不到的那一筆不算數：再說一次看這一台（設定畫面再打開）就重新讀。
  // 不是使用者下的操作：讀不到只記錄，畫面照舊顯示「—」。
  const watchBleSnapshot = useCallback(
    (deviceUUID) => {
      const now = bleSnapshotRead.current;
      if (now?.deviceUUID === deviceUUID && !now.failed) return;
      now?.release();
      bleSnapshotRead.current = null;
      if (!deviceUUID) return;
      const next = { deviceUUID, failed: false };
      bleSnapshotRead.current = next;
      next.release = inBackground(() =>
        read({ action: ACTION_TYPES.BIZ3_MANAGE_DEVICE, op: 'getBleSnapshot', obj: { deviceUUID } }, (reply) => {
          next.failed = !reply.success;
          if (reply.success) setBleSnapshots((all) => ({ ...all, [reply.data.deviceUUID]: reply.data }));
          else logOperationFailure('api/useManageDevice.getBleSnapshot', failureReason(reply));
        })
      );
    },
    [read]
  );

  return {
    companyDevices,
    devicesLoaded,
    getCompanyDevices,
    filteredAccessControlDevices,
    userDevices,
    getUserDevices,
    canChoosedAccessControlDevices,
    canChoosedSsmDevices,
    removeSesameDevices, //移除设备
    addSesameDevicesToBiz3, //添加锁
    filteredSsmDevices, //ssm设备
    getWifiState,
    findTouchName,
    updateDeviceName,
    deviceLocations: locations.list,
    locationsLoaded: locations.loaded,
    locationsFailed: locations.failed,
    getDeviceLocations,
    setDeviceLocation,
    geocode,
    updateRelayEnable,
    updateDeviceState,
    updateDeviceOrderKey,
    getDevicesNotifyStatus,
    switchDeviceNotify,
    switchRechargebleBattery,
    deviceStatus,
    getDeviceStatus,
    getFactoryInfo,
    bleSnapshots,
    watchBleSnapshot,
  };
};
