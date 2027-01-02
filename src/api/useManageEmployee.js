import { appSessionRevision, isGuestAppSession } from '@/services/appSession';
import { createListRefresh } from '@/services/listRefresh';
import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gConfig } from '@constants/gConfig';
import { ACTION_TYPES } from '@constants/messageConstants';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { useCallbacks } from '../hooks/useCallbacks.js';
import WebSocketManager from '@/websocket/WebSocketManager.ts';
import { isAppHome } from '@/services/deviceService';
import { biz3utils } from '@/utils/biz3utils';
import { setEnvId } from '@/utils/envIdentity.js';
import { fromFirstPageSource } from '@/websocket/liveEnvelope.js';

const PubedEmployees = 'pubEmployees';
export const useManageEmployee = (gAuth, gStripe) => {
  const { t } = useTranslation();
  const init = { count: 0, Items: [] };
  const [employees, setEmployees] = useState(init);
  // The list request has been answered (its pages are pushed; an empty company pushes none).
  const [employeesLoaded, setEmployeesLoaded] = useState(false);
  // Contacts deleted moments ago; a refresh may be empty (no page pushed) or read before the delete settles.
  const recentlyDeleted = useRef(new Map());
  const withoutDeleted = (list) => {
    const now = Date.now();
    recentlyDeleted.current.forEach((until, id) => until < now && recentlyDeleted.current.delete(id));
    return list.filter((item) => !recentlyDeleted.current.has(item.subUUID));
  };
  const [employeeGroups, setEmployeeGroups] = useState(null);
  const [tags, setTags] = useState([]);
  const [tagsLoaded, setTagsLoaded] = useState(false);
  // 清單、群組、角色都用 read（常駐讀取）：資料變了雲端推來的回包由 settleReply 交給同一個 callback。
  const { write, once, read, stalePush, refuse, settleReply } = useCallbacks();
  // 成員名單分頁送來：第 1 頁是誰送的（自己發的請求，或雲端推送的重跑）
  const firstPages = useRef(new Map());
  const csChunk = useRef(null);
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

  const [employeeRefresh] = useState(() =>
    createListRefresh(
      (message) =>
        read(message, (reply) => {
          setEmployeesLoaded(true);
          // 推送不是這一次請求的結果，等待中的請求照常等它自己的回包
          if (!reply.liveRequest) employeeRefresh.settle();
        }),
      (message) => WebSocketManager.isQueued(message)
    )
  );
  // 换账号时，上一个账号排队的请求会被丢弃，不会有回包。
  useEffect(() => WebSocketManager.onAccountChange(employeeRefresh.lost), [employeeRefresh]);
  const getEmployees = useCallback(() => {
    let companyID = gStripe.customerInfo.companyID;
    if (!companyID) return;
    employeeRefresh.request({
      action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE,
      companyID,
      op: 'get',
    });
  }, [gStripe.customerInfo.companyID, employeeRefresh]);

  const getEmployeeGroups = useCallback(() => {
    let companyID = gStripe.customerInfo.companyID;
    if (!companyID) return;
    read(
      {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_GROUP,
        cid: companyID,
        op: 'getGroups',
      },
      (res) => setEmployeeGroups((prevState) => (res.success ? res.data : (prevState ?? [])))
    );
  }, [gStripe.customerInfo.companyID, read]);

  const getTags = useCallback(() => {
    let companyID = gStripe.customerInfo.companyID;
    if (!companyID) return;
    read(
      {
        action: ACTION_TYPES.BIZ3_MANAGE_ROLE,
        companyID,
        op: 'get',
      },
      (res) => {
        if (res.success) setTags(res.data);
        setTagsLoaded(true);
      }
    );
  }, [gStripe.customerInfo.companyID, read]);

  const handleEmployeeGroup = useCallback((message) => {
    switch (message.op) {
      case 'add':
        setEmployeeGroups((prevState) => [...prevState, { ...message.data }]);
        break;
      default:
        break;
    }
  }, []);

  const employeeError = useCallback(
    (reply) => {
      if (reply.success !== false || reply.local || reply.action !== ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE)
        return undefined;
      if (reply.message === 'Limit Exceeded') return t('contacts.limitExceeded');
      if (reply.message === 'ユーザーは存在しません') return t('contacts.userNotFound');
      if (reply.message === '必ず【メールアドレス】と【ユーザー名】を含めてください。')
        return t('contacts.invalidProfile');
      if (!gStripe.customerInfo.isSesameApp) return undefined;
      if (reply.op === 'add') return t('contacts.addFailed');
      if (reply.op === 'delete') return t('contacts.deleteFailed');
      return undefined;
    },
    [gStripe.customerInfo.isSesameApp, t]
  );

  const handleEmployee = useCallback(
    (message) => {
      switch (message.op) {
        case 'reportEnv':
          if (message.data?.environmentId) {
            setEnvId(message.data.environmentId);
          }
          break;
        case 'pubQueryByCS':
          csChunk.current?.(message);
          break;
        case PubedEmployees:
          const {
            totalCount,
            data: { list, page },
          } = message.data;
          // 推送的名單只收現在這個請求（op 'get'）的；兩個來源同時在送時，後續頁只收送第 1 頁的那個來源的
          if (stalePush(message, 'get')) break;
          if (!fromFirstPageSource(firstPages.current, PubedEmployees, page, message.liveRequest ?? '')) break;
          setEmployeesLoaded(true);
          setEmployees((prevState) => {
            const fresh = withoutDeleted(list);
            const count = totalCount - (list.length - fresh.length);
            if (page === 1) {
              return {
                count,
                Items: [...fresh],
              };
            } else {
              return {
                count: prevState.count,
                Items: [...prevState.Items, ...fresh],
              };
            }
          });
          break;
        case 'add':
          getEmployees();
          break;
        case 'update':
          getEmployees();
          break;
        case 'delete':
          getEmployees();
          break;
        default:
          break;
      }
    },
    [getEmployees, stalePush]
  );

  const handleRoleResponse = useCallback(
    (message) => {
      switch (message.op) {
        case 'delete':
          getTags();
          break;
        case 'post':
          getTags();
          break;
        default:
          break;
      }
    },
    [getTags]
  );

  const handleEmployeesResponse = useCallback(
    (message) => {
      // reportEnv is background telemetry sent by useStripeInfo, not an operation of the user's: its failure is not toasted.
      if (message.op !== 'reportEnv')
        settleReply(message, `api/useManageEmployee.${message.op}`, employeeError(message));
      if (!message.success) return;
      switch (message.action) {
        case ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE:
          handleEmployee(message);
          break;
        case ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_GROUP:
          handleEmployeeGroup(message);
          break;
        case ACTION_TYPES.BIZ3_MANAGE_ROLE:
          handleRoleResponse(message);
          break;
        default:
          break;
      }
    },
    [settleReply, employeeError, handleEmployee, handleEmployeeGroup, handleRoleResponse]
  );

  const findEmployeeById = useCallback(
    (id) => {
      let find = employees.Items.find((item) => item.subUUID === id);
      return find ?? {};
    },
    [employees.Items]
  );

  const postEmployeeInfo = useCallback(
    (data, cb) => {
      let companyID = gStripe.customerInfo.companyID;
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE,
        obj: {
          companyID,
          ...data,
        },
        op: 'update',
      };
      if (!companyID) return refuse(msgData, cb, 'no_company');
      write(msgData, cb);
    },
    [gStripe.customerInfo.companyID, write, refuse]
  );

  // Keep only the current session's display profile across route unmounts.
  const profileScope = `${orderScope.current.revision}:${appSessionRevision()}`;
  const [profile, setProfile] = useState({ scope: profileScope, data: {} });
  const profileVersion = useRef(0);
  if (profile.scope !== profileScope) {
    setProfile({ scope: profileScope, data: {} });
  }
  const currentUserProfile = profile.scope === profileScope ? profile.data : {};

  // 帶登入紀錄的那一種是常駐讀取（登入紀錄在資料表裡，多了一筆雲端會推過來），回傳 release，畫面卸載時呼叫。
  // excludeLogins 的只問一次：名字、信箱在帳號服務裡，不在資料表裡，變了雲端無從重跑（雲端對它不留訂閱）。
  const getCurrentUserInfo = useCallback(
    (cb, excludeLogins = false) => {
      const revision = orderScope.current.revision;
      const session = appSessionRevision();
      const version = profileVersion.current;
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE,
        op: 'currentInfo',
        ...(excludeLogins ? { excludeLogins: true } : {}),
      };
      const settled = (response) => {
        if (revision !== orderScope.current.revision || session !== appSessionRevision()) return;
        if (response.success && response.data && version === profileVersion.current) {
          const { name, email } = response.data;
          setProfile({ scope: `${revision}:${session}`, data: { name, email } });
        }
        cb?.(response);
      };
      // 只問一次：excludeLogins 的只有名字、信箱，在帳號服務裡，雲端對它不留訂閱（原因見上）
      return excludeLogins ? once(msgData, settled) : read(msgData, settled);
    },
    [once, read]
  );

  // 畫面只要名字、信箱時呼叫 wantCurrentUserProfile：登入後資料還是空的就向雲端問一次，幾個畫面同時要也只發一筆。
  const [profileWanted, setProfileWanted] = useState(false);
  const wantCurrentUserProfile = useCallback(() => setProfileWanted(true), []);
  const { subUUID, isAnonymous } = gStripe.customerInfo;
  const signedIn = !!subUUID && isAnonymous !== true && !isGuestAppSession();
  const profileLoaded = !!(currentUserProfile.name || currentUserProfile.email);
  useEffect(() => {
    if (profileWanted && signedIn && !profileLoaded) getCurrentUserInfo(undefined, true);
  }, [profileWanted, signedIn, profileLoaded, subUUID, getCurrentUserInfo]);

  const updateCurrentUserName = useCallback(
    (name, cb) => {
      const revision = orderScope.current.revision;
      const session = appSessionRevision();
      postEmployeeInfo({ Name: 'name', Value: name }, (response) => {
        if (revision !== orderScope.current.revision || session !== appSessionRevision()) return;
        if (response.success) {
          // An earlier profile read must not overwrite the newly saved name.
          profileVersion.current++;
          setProfile((previous) => ({
            scope: `${revision}:${session}`,
            data: { ...(previous.scope === `${revision}:${session}` ? previous.data : {}), name },
          }));
        }
        cb?.(response);
      });
    },
    [postEmployeeInfo]
  );

  // 返回的 Promise 等到雲端回覆才結束（成功失敗都結束），表格的刪除按鈕靠它知道還在等
  const removeEmployees = useCallback(
    (items, cb) => {
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE,
        items,
        op: 'delete',
      };
      return new Promise((resolve) => {
        write(msgData, (res) => {
          if (res?.success) {
            const ids = new Set(items.map((item) => item.subUUID).filter(Boolean));
            const until = Date.now() + 10000;
            ids.forEach((id) => recentlyDeleted.current.set(id, until));
            setEmployees((prev) => {
              const Items = (prev?.Items || []).filter((item) => !ids.has(item.subUUID));
              return {
                ...prev,
                count: Math.max(0, (prev?.count ?? Items.length) - ((prev?.Items?.length || 0) - Items.length)),
                Items,
              };
            });
          }
          cb && cb(res);
          resolve(res);
        });
      });
    },
    [write]
  );

  const addEmployeeGroup = useCallback(
    (item, cb) => {
      let companyID = gStripe.customerInfo.companyID;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_GROUP,
        obj: {
          cid: companyID,
          ...item,
        },
        op: 'add',
      };
      if (!companyID) return refuse(messageData, cb, 'no_company');
      write(messageData, cb);
    },
    [gStripe.customerInfo.companyID, write, refuse]
  );

  const postEmployeeGroupInfo = useCallback(
    (item, cb) => {
      let companyID = gStripe.customerInfo.companyID;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_GROUP,
        obj: {
          cid: companyID,
          ...item,
        },
        op: 'update',
      };
      if (!companyID) return refuse(messageData, cb, 'no_company');
      write(messageData, cb);
    },
    [gStripe.customerInfo.companyID, write, refuse]
  );

  const removeEmployeeGroups = useCallback(
    (gids) => {
      let companyID = gStripe.customerInfo.companyID;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_GROUP,
        objs: gids,
        cid: companyID,
        op: 'deleteGroups',
      };
      const done = (res) => {
        if (res.success) getEmployeeGroups();
      };
      if (!companyID) return refuse(messageData, done, 'no_company');
      write(messageData, done);
    },
    [gStripe.customerInfo.companyID, write, refuse, getEmployeeGroups]
  );

  const addEmployee = useCallback(
    (items, cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE,
        items,
        op: 'add',
      };
      write(messageData, cb);
    },
    [write]
  );

  const reorderEmployees = useCallback(
    (items, cb) => {
      const revision = orderScope.current.revision;
      const sessionRevision = appSessionRevision();
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE,
        items,
        op: 'order',
      };
      write(messageData, (response) => {
        if (revision !== orderScope.current.revision || sessionRevision !== appSessionRevision()) return;
        if (response.success) {
          const positions = new Map(items.map((item, index) => [item.friendUUID, index]));
          setEmployees((previous) =>
            revision !== orderScope.current.revision || sessionRevision !== appSessionRevision()
              ? previous
              : {
                  ...previous,
                  Items: [...previous.Items].sort(
                    (a, b) => (positions.get(a.subUUID) ?? Infinity) - (positions.get(b.subUUID) ?? Infinity)
                  ),
                }
          );
        }
        cb?.(response);
      });
    },
    [write]
  );

  const postTag = useCallback(
    (data, cb) => {
      let companyID = gStripe.customerInfo.companyID;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_ROLE,
        companyID,
        ...data,
        op: 'post',
      };
      if (!companyID) return refuse(messageData, cb, 'no_company');
      write(messageData, cb);
    },
    [gStripe.customerInfo.companyID, write, refuse]
  );

  const removeTag = useCallback(
    (data, cb) => {
      let companyID = gStripe.customerInfo.companyID;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_ROLE,
        companyID,
        ...data,
        op: 'delete',
      };
      if (!companyID) return refuse(messageData, cb, 'no_company');
      write(messageData, cb);
    },
    [gStripe.customerInfo.companyID, write, refuse]
  );

  const getDeviceGroup = useCallback(
    (gid, cb) => {
      let companyID = gStripe.customerInfo.companyID;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_GROUP,
        cid: companyID,
        gid,
        op: 'getBindDeviceGroup',
      };
      if (!companyID) return refuse(messageData, cb, 'no_company');
      read(messageData, cb);
    },
    [gStripe.customerInfo.companyID, read, refuse]
  );

  const addEmployeeInGroup = useCallback(
    (gid, uuids, items, cb) => {
      let companyID = gStripe.customerInfo.companyID;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_GROUP,
        cid: companyID,
        gid,
        uuids,
        items,
        op: 'addBindUser',
      };
      if (!companyID) return refuse(messageData, cb, 'no_company');
      write(messageData, cb);
    },
    [gStripe.customerInfo.companyID, write, refuse]
  );

  const removeEmployeeInGroup = useCallback(
    (gid, uuids, items, cb) => {
      let companyID = gStripe.customerInfo.companyID;
      const params = items.map((item) => ({
        subUUID: item.subUUID,
      }));
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_GROUP,
        cid: companyID,
        gid,
        uuids,
        items: params,
        op: 'removeBindUser',
      };
      if (!companyID) return refuse(messageData, cb, 'no_company');
      write(messageData, cb);
    },
    [gStripe.customerInfo.companyID, write, refuse]
  );

  const removeDeviceGroup = useCallback(
    (data, cb) => {
      let companyID = gStripe.customerInfo.companyID;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_GROUP,
        cid: companyID,
        ...data,
        op: 'removeBindDeviceGroup',
      };
      if (!companyID) return refuse(messageData, cb, 'no_company');
      write(messageData, cb);
    },
    [gStripe.customerInfo.companyID, write, refuse]
  );

  const queryByCS = useCallback(
    (keyword, cb) => {
      if (!keyword) return;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE,
        keyword,
        op: 'queryByCS',
      };
      let rowDatas = [];
      csChunk.current = (res) => {
        const { data = {}, totalPage } = res.data ?? {};
        const { totalCount = 0 } = res.data ?? {};
        const { list = [], page = 1 } = data;
        rowDatas = [...rowDatas, ...list];
        const isDone = page === totalPage;
        cb?.({ ...res, data: rowDatas, page, totalPage, totalCount, done: isDone });
      };
      // 只問一次：客服照關鍵字向帳號服務搜尋，按一次查一次
      once(messageData, (res) => {
        if (!res.success) cb?.(res);
      });
    },
    [once]
  );

  const confirmQueryByCS = useCallback(
    (email, cb) => {
      if (!email) return;
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE,
        email,
        op: 'confirmQueryByCS',
      };
      write(messageData, cb);
    },
    [write]
  );

  // 客服的世界地圖（api/useWorldMap）。openWorldMap、closeWorldMap 登記、取消這條連線的即時通知。
  const requestWorldMap = useCallback(
    // 寫入：op 由呼叫處給（openWorldMap、closeWorldMap：登記、取消這條連線的即時通知）
    (op, cb) => write({ action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE, requestId: biz3utils.generateUUID(), op }, cb),
    [write]
  );
  const getWorldMapDevices = useCallback(
    (fields, cb) =>
      // 只問一次：客服查別的客戶的裝置，位置的表（device_gps）雲端沒有接變更通知、持有人的姓名在帳號服務裡；卡片上的即時變化由 openWorldMap 登記的通知送來
      once(
        {
          action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE,
          requestId: biz3utils.generateUUID(),
          op: 'getWorldMapDevices',
          ...fields,
        },
        cb
      ),
    [once]
  );

  const getWorldMapStats = useCallback(
    // page：{ list, from }，只要某一份排名的下一頁；不給是全部內容
    (page, cb) =>
      // 只問一次：數是雲端每小時整理一次的檔案，沒有變更通知
      once(
        {
          action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE,
          requestId: biz3utils.generateUUID(),
          op: 'getWorldMapStats',
          ...page,
        },
        cb
      ),
    [once]
  );

  const getRepairAuthKey = useCallback(
    (cb) => {
      const messageData = {
        action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE,
        op: 'getRepairAuthKey',
      };
      // 只問一次：雲端回的是寫死的常數，沒有資料會變
      once(messageData, cb);
    },
    [once]
  );

  useEffect(() => {
    if (gAuth.loginState === gConfig.loginState.loginOut) {
      setEmployees(init);
      setEmployeesLoaded(false);
    }
  }, [gAuth.loginState]);

  useEffect(() => {
    if (isAppHome) {
      return;
    }
    getEmployees();
  }, [gStripe.customerInfo.companyID, getEmployees]);

  useWebSocket(ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE, handleEmployeesResponse);
  useWebSocket(ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE_GROUP, handleEmployeesResponse);
  useWebSocket(ACTION_TYPES.BIZ3_MANAGE_ROLE, handleEmployeesResponse);

  return {
    employees,
    employeesLoaded,
    getEmployees,
    getEmployeeGroups,
    employeeGroups,
    employeeGroupsLoaded: employeeGroups !== null,
    addEmployeeGroup,
    removeEmployeeGroups,
    addEmployee,
    removeEmployees,
    tags,
    tagsLoaded,
    getTags,
    removeTag,
    postTag,
    getDeviceGroup,
    addEmployeeInGroup,
    removeEmployeeInGroup,
    removeDeviceGroup,
    postEmployeeInfo,
    getCurrentUserInfo,
    currentUserProfile,
    wantCurrentUserProfile,
    updateCurrentUserName,
    postEmployeeGroupInfo,
    findEmployeeById,
    reorderEmployees,
    queryByCS,
    confirmQueryByCS,
    getRepairAuthKey,
    requestWorldMap,
    getWorldMapDevices,
    getWorldMapStats,
  };
};
//
