import { isAppHome } from '@/services/deviceService';
import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { ACTION_TYPES } from '@constants/messageConstants.js';
import { gConfig } from '@constants/gConfig';
import { useCallbacks } from '../hooks/useCallbacks.js';
import { gUtils } from '@/utils/gUtils.js';
import { collectEnvInfo, ensureIdentifyId, isEnvReportEnabled } from '@/utils/envIdentity.js';
import { isMarketOp } from './useMarket.js';

export const personalSpace = 'ch_CandyhouseMobile';
const INIT_CUSTOMER = {
  name: '',
  companyID: '',
  id: null,
  invoice_settings: { default_payment_method: null },
  access: [],
  tag: [],
};
const NO_API_KEY = { apiKeyValue: '', apiKeyId: '', usedCount: 0 };

export const useStripeInfo = (gAuth) => {
  const [isPending, setIsPending] = useState(!isAppHome);
  const [customerInfo, setCustomerInfo] = useState(INIT_CUSTOMER);
  const [apiKey, setApiKey] = useState(NO_API_KEY);
  const [cardList, setCardList] = useState([]);
  const [quotas, setQuotasInfo] = useState({});
  const [companies, setCompanies] = useState([]);
  const { write, once, read, stalePush, refuse, settleReply } = useCallbacks();

  // Helper function to process tags and set access permissions
  const newTags = useCallback((res) => {
    if (!res) return res;
    if (res.isSesameApp) {
      return { ...res, access: [...res.access, gUtils.pageNames.developer] };
    }
    if (res.tag && res.tag.length > 0) {
      if (res.tag[0] === 'オーナー' || res.tag[0] === 'マネージャー') {
        return { ...res, access: gUtils.allTags };
      }
    }
    return res;
  }, []);

  const priorityCompany = useMemo(() => {
    if (!customerInfo.isSesameApp) {
      const target = companies.find((company) => company.companyID === customerInfo.companyID);
      return {
        ...customerInfo,
        subscriptionId: target?.feeLevel?.subscriptionId,
      };
    }
    // 个人空间代用的组织只从自己是オーナー或マネージャー的里面选，别人的组织不把 API キー和方案带进个人空间
    const managed = companies.filter(
      (company) =>
        !company.isSesameApp && [company.tag].flat().some((tag) => tag === 'オーナー' || tag === 'マネージャー')
    );
    const rootUser = managed.find((company) => company.feeLevel?.isRootUser === true);
    if (rootUser)
      return {
        ...rootUser,
        ...rootUser.feeLevel,
      };
    const maxLevelUser = managed.reduce((max, c) => (!max || c.feeLevel?.level > max.feeLevel?.level ? c : max), null);
    if (!maxLevelUser) return {};
    return {
      ...maxLevelUser,
      ...maxLevelUser.feeLevel,
    };
  }, [companies, customerInfo]);

  const priorityCompanyId = useMemo(() => {
    return priorityCompany?.companyID ?? null;
  }, [priorityCompany]);
  // 换了组织就清掉上一个组织的密钥，新的由开发者页读取
  useEffect(() => setApiKey(NO_API_KEY), [priorityCompanyId]);

  const isOwner = useMemo(() => {
    return priorityCompany?.tag && priorityCompany.tag[0] === 'オーナー';
  }, [priorityCompany]);
  // 組織名稱：オーナー或マネージャー可以改（雲端同一條規則）
  const canRename = isOwner || priorityCompany?.tag?.[0] === 'マネージャー';

  // 組織清單是常駐讀取：組織變了（建立、改名、刪除、被加入或移出），雲端重跑這一筆、把整份新清單推過來；換了連線由 read 重送。
  const getCompanies = useCallback(() => {
    if (isAppHome) {
      return;
    }
    const message = {
      action: ACTION_TYPES.BIZ3_MANAGE_COMPANY,
      op: 'get',
    };
    read(message);
  }, [read]);
  const current = useRef(customerInfo);
  current.current = customerInfo;
  // 登入資料正在讀（送出請求到該請求自己的回包之間，成功失敗都算回來了；雲端推送的回包不是誰在等的結果，不改它）。
  const reading = useRef(false);

  // 上报 web 环境信息，后端据此维护账户的 envId 与最近登录列表（仅正式域名）
  const reportEnv = useCallback(async () => {
    if (isAppHome || !isEnvReportEnabled()) return;
    write({
      action: ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE,
      op: 'reportEnv',
      appIdentifyId: await ensureIdentifyId(),
      env: collectEnvInfo(),
    });
  }, [write]);

  // 处理从 AWS API Gateway Hub3WebSocketAPI 响应的消息
  const handleBiz3GetCustomerInfoResponse = useCallback(
    (message) => {
      if (message.action === ACTION_TYPES.BIZ3_GET_LOGIN_INFO) {
        // 雲端推送（資料變了，雲端重跑原請求）：只換資料。換組織不會重連，雲端仍會推送先前選過的空間的登入資料：
        // 讀取失敗的、不是最近一次請求的都不收（常駐讀取，見 hooks/useCallbacks 的 read）。
        if (stalePush(message)) return;
        settleReply(message, 'api/useStripeInfo.getCustomerInfo');
        if (!message.liveRequest) reading.current = false;
        if (!message.success) {
          // 已有账号资料时（切换组织、刷新失败）回到原来的画面；首次读取失败时没有可显示的内容。
          if (customerInfo.companyID) setIsPending(false);
          return;
        }
        setIsPending(false);
        let customerInfoData = message.data.customerInfo;
        customerInfoData = newTags(customerInfoData);
        setCustomerInfo(customerInfoData);
        setQuotasInfo(message.data.quotas);
        localStorage.setItem('curLogin', customerInfoData.companyID);
        if (message.liveRequest) return;
        getCompanies();
        reportEnv(); // 拿到用户信息后再上报环境信息
      }
    },
    [newTags, getCompanies, reportEnv, settleReply, stalePush, customerInfo.companyID]
  );

  const getCardList = useCallback(() => {
    const customerId = priorityCompanyId;
    if (!customerId) return;
    const msgData = {
      action: ACTION_TYPES.BIZ3_MANAGE_PAYMENT,
      customerId,
      op: 'getPaymentMethods',
    };
    // 只問一次：卡片都在 Stripe，不在資料表裡，雲端宣告了 once()
    once(msgData);
  }, [priorityCompanyId, once]);

  const handlePaymentResponse = useCallback(
    (message) => {
      // 扩展市场的 op（market 开头）属于 useMarket 的请求，由它自己处理。
      if (message.action === ACTION_TYPES.BIZ3_MANAGE_PAYMENT && !isMarketOp(message.op)) {
        settleReply(message, `api/useStripeInfo.${message.op}`);
        if (!message.success) return;
        switch (message.op) {
          case 'getDevApiInfo':
            // 雲端推送（別處換了金鑰、改了 Webhook、用量變了）：換組織之前那一筆的不收
            if (stalePush(message)) break;
            const { apiKeyValue, apiKeyId, usedCount, webhook } = message.data;
            setApiKey({ apiKeyValue, apiKeyId, usedCount, webhook: webhook || null });
            break;
          case 'updateWebhook':
            setApiKey((prev) => ({ ...prev, webhook: message.data?.webhook || null }));
            break;
          case 'getClientSecret':
            break;
          case 'changeDefaultPayment':
            const isFind = cardList.find((item) => item.id === message.reqContext.defaultPaymentMethod);
            if (isFind) {
              setCardList((prevState) =>
                prevState.map((item) => ({
                  ...item,
                  isDefaultPay: item.id === message.reqContext.defaultPaymentMethod,
                }))
              );
            } else {
              getCardList();
            }
            break;
          case 'getPaymentMethods':
          case 'removePayment':
            setCardList(message.data);
            break;
          case 'payUpdateLevel':
            setTimeout(() => {
              window.location.reload();
            }, 200);
            break;
          default:
            break;
        }
      }
    },
    [cardList, getCardList, settleReply, stalePush]
  );

  const handleCompaniesResponse = useCallback(
    (message) => {
      if (message.action !== ACTION_TYPES.BIZ3_MANAGE_COMPANY) return;
      settleReply(message, `api/useStripeInfo.${message.op}`);
      switch (message.op) {
        case 'get':
          // 自己讀取的回覆與雲端推送的清單都是整份清單；讀取失敗的不收（畫面照舊顯示上一份）
          if (message.success) {
            setCompanies(message.data);
            // 目前組織顯示的名稱跟著清單（別處改了名）。
            setCustomerInfo((prev) => {
              const name = !prev.isSesameApp && message.data.find((row) => row.companyID === prev.companyID)?.name;
              return name && name !== prev.name ? { ...prev, name } : prev;
            });
            // 當下所在的組織已不在清單裡（被刪除、被移出）：和自己刪除組織時一樣，回到個人空間。
            // 自己讀取的回覆與雲端推送的清單都走這裡，登入資料回來之前可能來好幾份：正在讀登入資料（換組織途中、
            // 已經在要個人空間）就不判斷，等回來的那一份；讀失敗了，下一份清單再要一次。
            const { companyID, isSesameApp } = current.current;
            if (
              !isSesameApp &&
              companyID &&
              !reading.current &&
              !message.data.some((company) => company.companyID === companyID)
            ) {
              localStorage.setItem('curLogin', personalSpace);
              getCustomerInfo(personalSpace);
            }
          }
          break;
        case 'updateName':
          if (message.success) {
            setCompanies((prevCompanies) =>
              prevCompanies.map((company) =>
                company.companyID === message.data.companyID ? { ...company, name: message.data.name } : company
              )
            );
          }
          break;
        case 'add':
          if (message.success) {
            setCompanies((prevState) => [...prevState, message.data]);
          }
          break;
        case 'delete':
          if (message.success) {
            const { deletedCompanyId, curCompanyID } = message.data || {};
            setCompanies((prevState) => prevState.filter((company) => company.companyID !== deletedCompanyId));
            if (curCompanyID) {
              localStorage.setItem('curLogin', curCompanyID);
              getCustomerInfo(curCompanyID);
            }
          }
          break;
        default:
          break;
      }
    },
    [settleReply]
  );

  useWebSocket(ACTION_TYPES.BIZ3_GET_LOGIN_INFO, handleBiz3GetCustomerInfoResponse);
  useWebSocket(ACTION_TYPES.BIZ3_MANAGE_PAYMENT, handlePaymentResponse);
  useWebSocket(ACTION_TYPES.BIZ3_MANAGE_COMPANY, handleCompaniesResponse);

  const biz3GetCustomerInfo = useCallback(
    (space) => {
      const message = {
        action: ACTION_TYPES.BIZ3_GET_LOGIN_INFO,
        email: space || personalSpace,
      };
      reading.current = true;
      read(message);
      setIsPending(true);
    },
    [read]
  );

  const updateLevel = useCallback(
    ({ level, isUpgrade, isCancel = false, cb }) => {
      const customerInfo = priorityCompany;
      const subId = customerInfo.subscriptionId;
      const customerId = customerInfo.companyID;
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_PAYMENT,
        subId,
        isUpgrade,
        level,
        isCancel,
        customerId,
        op: 'payUpdateLevel',
      };
      if (!customerId) return refuse(msgData, cb, 'no_company');
      write(msgData, cb);
    },
    [priorityCompany, write, refuse]
  );

  const getClientSecret = useCallback(
    (cb) => {
      const customerInfo = priorityCompany;
      const customerId = customerInfo.companyID;
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_PAYMENT,
        customerId,
        op: 'getClientSecret',
      };
      if (!customerId) return refuse(msgData, cb, 'no_company');
      // 只問一次：每次由雲端向 Stripe 新開一筆，回的是當場發的短時效密鑰
      once(msgData, cb);
    },
    [priorityCompany, once, refuse]
  );

  const changeDefaultPay = useCallback(
    (defaultPaymentMethod, cb) => {
      const customerId = priorityCompany.companyID;
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_PAYMENT,
        customerId,
        defaultPaymentMethod,
        op: 'changeDefaultPayment',
      };
      if (!customerId) return refuse(msgData, cb, 'no_company');
      write(msgData, cb);
    },
    [priorityCompany, write, refuse]
  );

  const delCard = useCallback(
    (paymentId, cb) => {
      const customerId = priorityCompany.companyID;
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_PAYMENT,
        paymentId,
        customerId,
        op: 'removePayment',
      };
      if (!customerId) return refuse(msgData, cb, 'no_company');
      write(msgData, cb);
    },
    [priorityCompany, write, refuse]
  );

  const getCustomerInfo = useCallback(
    (email) => {
      biz3GetCustomerInfo(email);
    },
    [biz3GetCustomerInfo]
  );

  const getDevApiInfo = useCallback(
    (isUpdate = false, cb) => {
      const customerId = priorityCompanyId;
      const email = priorityCompany.employeeEmail;
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_PAYMENT,
        customerId,
        email,
        op: 'getDevApiInfo',
        update: isUpdate,
      };
      if (!customerId || !email) {
        if (cb) refuse(msgData, cb, customerId ? 'no_email' : 'no_company');
        return;
      }
      // 只讀不換金鑰的是常駐讀取：資料變了雲端重跑並推來新內容
      // 只問一次：update 為 true 是換一把新金鑰（op 沿用雲端的 getDevApiInfo），回包就是新金鑰；之後的變化由常駐的那一筆收
      if (isUpdate) once(msgData, cb);
      else read(msgData, cb);
    },
    [priorityCompanyId, customerInfo.employeeEmail, once, read, refuse]
  );

  // 编辑 webhook URL（仅オーナー），url 为空即删除配置
  const updateWebhook = useCallback(
    (url, cb) => {
      const customerId = priorityCompanyId;
      const msgData = {
        action: ACTION_TYPES.BIZ3_MANAGE_PAYMENT,
        customerId,
        url,
        op: 'updateWebhook',
      };
      if (!customerId) return refuse(msgData, cb, 'no_company');
      write(msgData, cb);
    },
    [priorityCompanyId, write, refuse]
  );

  const updateCompanyName = useCallback(
    (name, cb) => {
      const companyID = priorityCompanyId;
      const message = {
        action: ACTION_TYPES.BIZ3_MANAGE_COMPANY,
        obj: { companyID, name },
        op: 'updateName',
      };
      write(message, cb);
    },
    [write, priorityCompanyId]
  );

  const addCompany = useCallback(
    (name, employeeEmail, subUUID, cb) => {
      const message = {
        action: ACTION_TYPES.BIZ3_MANAGE_COMPANY,
        name,
        employeeEmail,
        subUUID,
        op: 'add',
      };
      write(message, cb);
    },
    [write]
  );

  const deleteCompany = useCallback(
    (cb) => {
      const message = {
        action: ACTION_TYPES.BIZ3_MANAGE_COMPANY,
        companyID: priorityCompanyId,
        op: 'delete',
      };
      write(message, cb);
    },
    [write, priorityCompanyId]
  );

  const getLevelConfig = useCallback(
    (cb) => {
      const customerId = priorityCompanyId;
      const message = {
        action: ACTION_TYPES.BIZ3_MANAGE_COMPANY,
        companyID: customerId,
        op: 'getPaymentConfig',
      };
      // 只問一次：資料在 Stripe，雲端沒有可跟的表
      once(message, cb);
    },
    [priorityCompanyId, once]
  );

  const reset = () => {
    reading.current = false;
    setCustomerInfo(INIT_CUSTOMER);
    setIsPending(false);
  };

  // 公司資料跟著登入狀態走：登出就清掉；瀏覽器登入就讀，curLogin 記的是上次選的公司。App 由 AppHomeRuntime 讀
  useEffect(() => {
    if (gAuth.loginState === gConfig.loginState.loginOut) reset();
    else if (!isAppHome && gAuth.loginState === gConfig.loginState.login)
      getCustomerInfo(localStorage.getItem('curLogin'));
  }, [gAuth.loginState]);

  return {
    customerInfo,
    setCustomerInfo,
    getCustomerInfo,
    isPending,
    getClientSecret,

    cardList,
    getCardList,
    delCard,
    changeDefaultPay,
    quotas,
    updateLevel,
    getLevelConfig,
    getDevApiInfo,
    updateWebhook,
    apiKey,

    isOwner,
    canRename,
    addCompany,
    deleteCompany,
    companies,
    updateCompanyName,
    priorityCompany,
  };
};
