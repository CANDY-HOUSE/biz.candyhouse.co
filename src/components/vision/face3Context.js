import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Box } from '@mui/material';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { isGuestAppSession } from '@/services/appSession';
import { gConfig } from '@constants/gConfig';
import Face3LiveSession from './Face3LiveSession';
import { getFace3Settings, putFace3Settings } from './face3Pro';
import { liveKitProtocol } from './protocols';
import { isFace3AiActive, useFace3AiSession } from './useFace3AiSession';
import { failureMessage, notifyOperationFailure } from '@/services/operationFailure';

/**
 * Vision（Face3）的共享环境：挂在路由之外（App 里包住页面），Vision 各组件从 useFace3Context() 取。
 *
 * ── 为什么不直接用全局 GlobalStateContext ──
 * 它的值每次渲染都是新对象：任何全局状态一变（提示条、设备列表、其他设备的推送……），
 * 订阅它的组件全部重渲。这里订阅一次，只把 Face3 用得到的东西放进一个 useMemo 的值里，
 * 只有这些东西变了，Vision 组件才跟着重渲。
 *
 * ── 实时画面会话 ──
 * 一台一路，可以同时看几台（各台各自唤醒、连接、通话、对话，互不影响；每一路的状态在 Face3LiveSession 里）。
 * Vision 首页正在看的那台，点进它的详情页时连接不断、直接带入。两个页面是不同的路由，
 * 换页时首页整个卸载；Face3LiveView 若放在页面里，连接就跟着关了。所以由这里按会话渲染
 * Face3LiveSession，每一路渲染进自己常驻的 hostEl；画面框（Face3Frame，首页的卡片和详情页共用）
 * 里放一个"槽位"（Face3LiveSlot），把这台的 hostEl 挂进去。
 *
 * 什么时候结束：每一路记着自己是在哪个页面（pathname）开的。离开那个页面就停 —— 包括从详情页
 * 返回首页、去别的页面；唯一例外是"从首页进入这台的详情页"（首页跳转时带上 carryFace3Live 的
 * location.state），这时带入这一路（首页上同时在看的其他台结束），页面记为详情页。同一页面内只改查询参数（pathname 不变）不算换页。
 * 按"开播的页面"而不是"上一个页面"判断：门铃推送从别的页面跳到 /vision?live=1 时，
 * 首页挂载就开播（列表已在内存里），和这次换页在同一次渲染里 —— 若按"换页了就停"，
 * 刚开的画面会被立刻关掉。
 *
 * ── AI 开关 ──
 * dev 连接共享 AI 会话，开关跟随后端状态；常规构建仍按本机偏好选择观看协议。
 * 登录态 = 已拿到登录用户信息且不是 APP 访客会话；未登录时一律显示关，开启时提示登录。
 */
const CARRY_STATE_KEY = 'carryFace3Live';
const uuidOf = (session) => session.device.deviceUUID.toUpperCase();
/* 按键存的状态：去掉几个键 / 设置或去掉一个键；内容没变时返回原对象，不引起重渲 */
const withoutKeys = (map, keys) => {
  const hit = keys.filter((key) => key in map);
  if (!hit.length) return map;
  const next = { ...map };
  hit.forEach((key) => delete next[key]);
  return next;
};
const withKey = (map, key, value) => {
  if (value == null) return withoutKeys(map, [key]);
  return map[key] === value ? map : { ...map, [key]: value };
};
const AI_ERROR_KEYS = {
  DEVICE_BUSY: 'face3.ai.busy',
  DEVICE_OR_WORKER_BUSY: 'face3.ai.busy',
  no_capacity: 'face3.ai.noCapacity',
  BRIDGE_MEDIA_TIMEOUT: 'face3.ai.deviceNoMedia',
  device_offline: 'face3.wakeOffline',
  not_bound: 'face3.wakeNotBound',
  not_authenticated: 'face3.ai.loginRequired',
};

/** 首页跳到详情页时作为 navigate 的 state：这台正在看就带入详情页，不断开 */
export const carryFace3Live = (deviceUUID) => ({ [CARRY_STATE_KEY]: String(deviceUUID || '').toUpperCase() });

const Face3Context = createContext(null);

export function Face3Provider({ children }) {
  const { t } = useTranslation();
  const { gFace3, gAuth, gStripe, gManageDevice, setSnackbarValue } = useContext(GlobalStateContext);
  /* Face3 列表 = 公司设备列表（getCompanyDevice，含在线 / WiFi / 电量）里的 sesame_face_3；
     原先单独发 Face3_qr op:'list'，已去掉。 */
  const companyDevices = gManageDevice.companyDevices;
  const face3Devices = useMemo(
    () => (companyDevices || []).filter((d) => d.deviceModel === gConfig.sesameDeviceModel.sesame_face_3),
    [companyDevices]
  );
  const {
    face3StreamStates,
    face3StreamReasons,
    listFace3Recordings,
    playFace3Recording,
    deleteFace3Recording,
    wakeFace3Device,
    wakeFace3ForAi,
    requestAiSession,
    onAiSessionState,
    listFace3AiChat,
    viewFace3Device,
    watchFace3,
    setFace3Premium: requestSaveSettings,
  } = gFace3;

  /* ── AI 开关 ── */
  const signedIn =
    gAuth.loginState !== gConfig.loginState.loginOut &&
    !isGuestAppSession() &&
    Boolean(gStripe.customerInfo.subUUID) &&
    gStripe.customerInfo.isAnonymous !== true;
  /* 页面上有画面框（Face3Frame）的那些设备：它们的 AI 状态要订阅。列表上一台一个，详情页一个；
     watchAiDevice(id) 登记，返回的函数注销 */
  const [watchedIds, setWatchedIds] = useState([]);
  const watchAiDevice = useCallback((deviceId) => {
    setWatchedIds((ids) => [...ids, deviceId]);
    return () =>
      setWatchedIds((ids) => {
        const index = ids.indexOf(deviceId);
        return index < 0 ? ids : [...ids.slice(0, index), ...ids.slice(index + 1)];
      });
  }, []);

  /* ── 高级功能的设置（云端一台一份；这次打开期间读到的那份在 face3Pro，不存本机）──
     watchSettings：画面框挂着的期间常驻读这台的（useFace3 的 watchFace3），返回的函数在画面框卸载时调；未登录不读（都当作没开）。
     别的画面、门铃自己改了这些开关，云端把新的一份推过来，这里照最后收到的那一份放进 face3Pro。
     还没读到过就失败时提示；读到过之后的失败（换了连线重读没成）照旧显示、不提示。
     saveSettings：先改界面上的那份（立刻跟着变），再存云端。各台另记一份「云端确认过的」开关：
     存上了、云端推过来了就记进去；这台在路上的保存都回来后，界面一律回到它 —— 没存上的那几项自然改回去，
     连点几下、有的成有的败时也不会停在和云端不一样的值上。没存上时提示。
     保存在路上时收到的那一份可能是存之前的：只记成「云端确认过的」，界面等保存都回来再跟上。 */
  const settled = useRef(new Map()); // 大写 UUID → 云端确认过的 { pro, aiReception, textChat }
  const saving = useRef(new Map()); // 大写 UUID → 在路上的保存数
  const watchSettings = useCallback(
    (deviceUUID) => {
      const id = String(deviceUUID || '').toUpperCase();
      if (!signedIn || !id) return undefined;
      return watchFace3('settingsGet', id, undefined, (response) => {
        if (!response?.success || !response.data) {
          if (!response?.success && !getFace3Settings(id).loaded)
            notifyOperationFailure(
              setSnackbarValue,
              'components/vision/face3Context.watchSettings',
              failureMessage(t, response)
            );
          return;
        }
        const { canEdit, pro, aiReception, textChat } = response.data;
        putFace3Settings(id, { loaded: true, canEdit: Boolean(canEdit) });
        /* 访客对话没存过时是开（云端给的就是 true）；这里只把明确的 false 当关 */
        const flags = { pro: pro === true, aiReception: aiReception === true, textChat: textChat !== false };
        settled.current.set(id, flags);
        if (!saving.current.get(id)) putFace3Settings(id, flags);
      });
    },
    [watchFace3, setSnackbarValue, signedIn, t]
  );
  const saveSettings = useCallback(
    async (deviceUUID, patch) => {
      const id = String(deviceUUID || '').toUpperCase();
      if (!signedIn) {
        setSnackbarValue({ open: true, severity: 'info', msg: t('face3.ai.loginRequired') });
        return false;
      }
      if (!settled.current.has(id)) {
        const { pro, aiReception, textChat } = getFace3Settings(id);
        settled.current.set(id, { pro, aiReception, textChat });
      }
      saving.current.set(id, (saving.current.get(id) || 0) + 1);
      putFace3Settings(id, patch);
      const response = await requestSaveSettings(id, patch);
      const left = saving.current.get(id) - 1;
      saving.current.set(id, left);
      if (response?.success) settled.current.set(id, { ...settled.current.get(id), ...patch });
      if (!left) putFace3Settings(id, settled.current.get(id));
      if (response?.success) return true;
      const denied = response?.message === 'no_permission';
      if (denied) putFace3Settings(id, { loaded: true, canEdit: false });
      notifyOperationFailure(
        setSnackbarValue,
        'components/vision/face3Context.saveSettings',
        failureMessage(t, response, t(denied ? 'face3.pro.ownerOnly' : 'face3.pro.saveFailed'))
      );
      return false;
    },
    [requestSaveSettings, setSnackbarValue, signedIn, t]
  );

  /* ── 实时画面会话（一台一路，可以同时看几台）── */
  const [sessions, setSessions] = useState([]); // [{ id, device, protocol, path, pausedForAi, wokenAt, startedAt, hostEl }]
  /* 各路回报的画面阶段与首次出画耗时：{ [会话编号]: { phase, wait } }，见 Face3LiveSession */
  const [liveInfo, setLiveInfo] = useState({});
  /* 文字代聊：各台的画面框给的那一层（消息、输入框都叠在画面上）和它读到的云端历史，按设备 UUID 存 */
  const [chatTargets, setChatTargets] = useState({});
  const [chatHistories, setChatHistories] = useState({});
  /* 点了某台对话的输入框、还没走到能打字：{ [设备 UUID]: { device, at } }。走的步骤见 Face3LiveSession */
  const [aiChatIntents, setAiChatIntents] = useState({});
  /* 点了「结束」、但 AI 还在进房间的路上（这时还停不了）：等它进来就让它退出。记的是设备 UUID */
  const aiExitWhenIn = useRef(new Set());
  /* 各路关闭直连的把手（开 AI 时先断开直连），按设备 UUID 登记 */
  const playbacks = useRef(new Map());
  const openingAi = useRef(new Set());
  const sessionRef = useRef({ seq: 0, pathname: '', sessions: [] });
  sessionRef.current.sessions = sessions;

  const stop = useCallback((deviceUUID) => {
    const id = String(deviceUUID || '').toUpperCase();
    setSessions((current) =>
      current.some((s) => uuidOf(s) === id) ? current.filter((s) => uuidOf(s) !== id) : current
    );
  }, []);

  /* 当前页面。渲染时就更新（而不是放进 effect）：页面在挂载的 effect 里调 start 时，
     要拿到的是这次的新页面，子组件的 effect 比这里的 effect 先跑 */
  const location = useLocation();
  sessionRef.current.pathname = location.pathname;

  /* 换页：还在开播的页面就留着；带着这台的 carry 标记进详情页就带入这一路；其余的结束 */
  useEffect(() => {
    const carried = location.state?.[CARRY_STATE_KEY];
    setSessions((current) => {
      const next = current.flatMap((s) => {
        if (s.path === location.pathname) return [s];
        return carried && uuidOf(s) === carried ? [{ ...s, path: location.pathname }] : [];
      });
      return next.length === current.length && next.every((s, i) => s === current[i]) ? current : next;
    });
  }, [location]);

  /** 开始看这台（记下在哪个页面开的）。已经在看这台就沿用当前连接（只更新设备信息）；别的台不受影响。 */
  const start = useCallback((device, protocol) => {
    const path = sessionRef.current.pathname;
    const id = device.deviceUUID.toUpperCase();
    const pausedForAi = openingAi.current.has(id);
    setSessions((current) => {
      if (current.some((s) => uuidOf(s) === id)) {
        return current.map((s) => (uuidOf(s) === id ? { ...s, device, path } : s));
      }
      /* 每一路一个常驻的画面容器，由这台的画面框挂到页面上（见 attach） */
      const hostEl = document.createElement('div');
      hostEl.style.cssText = 'position:absolute;inset:0;';
      /* startedAt：点「观看实时画面」的时刻，画面框据此显示等待计时（毫秒） */
      return [
        ...current,
        { id: ++sessionRef.current.seq, device, protocol, path, pausedForAi, startedAt: performance.now(), hostEl },
      ];
    });
  }, []);

  /** 槽位挂上这台的画面容器；返回摘下的函数。停不停由上面的换页规则决定，这里只管挂 / 摘 */
  const attach = useCallback((deviceUUID, slotEl) => {
    const hostEl = sessionRef.current.sessions.find((s) => uuidOf(s) === deviceUUID)?.hostEl;
    if (!hostEl) return undefined;
    slotEl.appendChild(hostEl);
    /* 媒体元素离开文档会被浏览器暂停（详情页是懒加载的，挂上前有一小段空档），挂回来补一次 play */
    hostEl.querySelectorAll('video').forEach((video) => {
      if (video.srcObject && video.paused) video.play().catch(() => {});
    });
    return () => {
      if (hostEl.parentNode === slotEl) slotEl.removeChild(hostEl);
    };
  }, []);

  const liveKey = sessions.map(uuidOf).join(',');
  /* 不看了的那些：回报过的阶段不留；点了输入框还没走完的也作废（实时画面被关掉即放弃） */
  const previousLive = useRef('');
  useEffect(() => {
    const before = previousLive.current ? previousLive.current.split(',') : [];
    previousLive.current = liveKey;
    const now = new Set(liveKey ? liveKey.split(',') : []);
    const gone = before.filter((id) => !now.has(id));
    if (gone.length) setAiChatIntents((current) => withoutKeys(current, gone));
    const ids = new Set(sessionRef.current.sessions.map((s) => String(s.id)));
    setLiveInfo((current) =>
      withoutKeys(
        current,
        Object.keys(current).filter((id) => !ids.has(id))
      )
    );
  }, [liveKey]);

  /* 按内容比较：画面框挂载 / 卸载、开始 / 结束看实时都会让这里重算，名单没变就不必重新订阅 */
  const aiDeviceKey = [...new Set([...watchedIds, ...(liveKey ? liveKey.split(',') : [])].filter(Boolean))]
    .sort()
    .join(',');
  const aiDeviceIds = useMemo(() => (aiDeviceKey ? aiDeviceKey.split(',') : []), [aiDeviceKey]);
  const showAiError = useCallback(
    (failure) => {
      const reason = typeof failure === 'string' ? failure : failure?.message;
      notifyOperationFailure(
        setSnackbarValue,
        'components/vision/face3Context.ai',
        failureMessage(t, failure, t(AI_ERROR_KEYS[reason] || 'face3.ai.requestFailed'))
      );
    },
    [setSnackbarValue, t]
  );
  const {
    sessions: aiSessions,
    pending: aiPending,
    toggle: toggleAiSession,
    refresh: refreshAiSession,
  } = useFace3AiSession({
    accountId: signedIn ? gStripe.customerInfo.subUUID : '',
    deviceIds: aiDeviceIds,
    request: requestAiSession,
    onSessionState: onAiSessionState,
    wake: wakeFace3ForAi,
    onError: showAiError,
  });

  const isAiOn = useCallback(
    (deviceId) => {
      if (!signedIn || !deviceId) return false;
      const id = deviceId.toUpperCase();
      return isFace3AiActive(aiSessions[id]);
    },
    [aiSessions, signedIn]
  );
  /* awake：AI 启动成功，云端已把设备叫醒，画面重连时不必再唤醒（见 Face3LiveView 的 wokenAt） */
  const setPausedForAi = useCallback((id, paused, awake = false) => {
    setSessions((current) =>
      current.some((s) => uuidOf(s) === id && Boolean(s.pausedForAi) !== paused)
        ? current.map((s) =>
            uuidOf(s) === id ? { ...s, pausedForAi: paused, wokenAt: awake ? Date.now() : s.wokenAt } : s
          )
        : current
    );
  }, []);
  const toggleAi = useCallback(
    (device, options) => {
      if (!signedIn) {
        setSnackbarValue({ open: true, severity: 'info', msg: t('face3.ai.loginRequired') });
        return;
      }
      const id = device.deviceUUID.toUpperCase();
      const prepare = () => {
        openingAi.current.add(id);
        if (playbacks.current.get(id)?.current?.closeDirectViewer(id)) setPausedForAi(id, true);
        return (awake) => {
          openingAi.current.delete(id);
          setPausedForAi(id, false, awake);
        };
      };
      toggleAiSession(id, prepare, options);
    },
    [setPausedForAi, setSnackbarValue, signedIn, t, toggleAiSession]
  );

  /* 点对话的输入框：记下这台要走到能打字。没在看实时时画面框先开实时（Face3Frame），之后的步骤由这台的 Face3LiveSession 接着走 */
  const beginAiChat = useCallback(
    (device) => {
      if (!signedIn) {
        setSnackbarValue({ open: true, severity: 'info', msg: t('face3.ai.loginRequired') });
        return;
      }
      const id = device.deviceUUID.toUpperCase();
      setAiChatIntents((current) => ({ ...current, [id]: { device, at: Date.now() } }));
    },
    [setSnackbarValue, signedIn, t]
  );
  useEffect(() => {
    aiExitWhenIn.current.forEach((id) => {
      if (aiPending[id]) return;
      aiExitWhenIn.current.delete(id);
      if (isFace3AiActive(aiSessions[id])) toggleAiSession(id, () => () => {});
    });
  }, [aiPending, aiSessions, toggleAiSession]);

  /* 交给各路 Face3LiveSession 的一组函数。经 ref 取最新的实现，这个对象本身不变，各路不会因它重渲 */
  const sessionApiRef = useRef(null);
  sessionApiRef.current = { stop, beginAiChat, toggleAi, toggleAiSession, refreshAiSession, showAiError };
  const sessionApi = useMemo(
    () => ({
      report: (id, info) => {
        setLiveInfo((current) => {
          const previous = current[id];
          return previous && previous.phase === info.phase && previous.wait === info.wait
            ? current
            : { ...current, [id]: info };
        });
      },
      switchProtocol: (id) =>
        setSessions((current) =>
          current.map((s) => (s.id === id && s.protocol !== liveKitProtocol ? { ...s, protocol: liveKitProtocol } : s))
        ),
      registerPlayback: (id, handle) => {
        playbacks.current.set(id, handle);
        return () => {
          if (playbacks.current.get(id) === handle) playbacks.current.delete(id);
        };
      },
      clearIntent: (id) => setAiChatIntents((current) => withoutKeys(current, [id])),
      exitAiWhenIn: (id) => aiExitWhenIn.current.add(id),
      stop: (id) => sessionApiRef.current.stop(id),
      beginAiChat: (device) => sessionApiRef.current.beginAiChat(device),
      toggleAi: (device, options) => sessionApiRef.current.toggleAi(device, options),
      toggleAiSession: (id, prepare) => sessionApiRef.current.toggleAiSession(id, prepare),
      refreshAiSession: (id) => sessionApiRef.current.refreshAiSession(id),
      showAiError: (reason) => sessionApiRef.current.showAiError(reason),
    }),
    []
  );

  const setChatTarget = useCallback(
    (deviceUUID, el) => setChatTargets((current) => withKey(current, deviceUUID, el)),
    []
  );
  const setChatHistory = useCallback(
    (deviceUUID, history) => setChatHistories((current) => withKey(current, deviceUUID, history)),
    []
  );

  /* 正在看的各台：{ [设备 UUID]: { id, startedAt, phase, wait } }。画面框据此判断自己这台是否在看 */
  const liveSessions = useMemo(
    () =>
      Object.fromEntries(
        sessions.map((s) => [
          uuidOf(s),
          {
            id: s.id,
            startedAt: s.startedAt,
            phase: liveInfo[s.id]?.phase || 'connecting',
            wait: liveInfo[s.id]?.wait || null,
          },
        ])
      ),
    [sessions, liveInfo]
  );

  const value = useMemo(
    () => ({
      devices: face3Devices,
      watchFace3,
      listFace3Recordings,
      playFace3Recording,
      deleteFace3Recording,
      notify: setSnackbarValue,
      isAiOn,
      toggleAi,
      beginAiChat,
      watchAiDevice,
      watchSettings,
      saveSettings,
      aiSessions,
      aiPending,
      liveSessions,
      start,
      stop,
      setChatTarget,
      setChatHistory,
      /* 未登录不读文字代聊的历史 */
      listAiChat: signedIn ? listFace3AiChat : null,
      attach,
    }),
    [
      face3Devices,
      watchFace3,
      listFace3Recordings,
      playFace3Recording,
      deleteFace3Recording,
      setSnackbarValue,
      isAiOn,
      toggleAi,
      beginAiChat,
      watchAiDevice,
      watchSettings,
      saveSettings,
      aiSessions,
      aiPending,
      liveSessions,
      start,
      stop,
      setChatTarget,
      setChatHistory,
      signedIn,
      listFace3AiChat,
      attach,
    ]
  );

  return (
    <Face3Context.Provider value={value}>
      {children}
      {sessions.map((s) => {
        const id = uuidOf(s);
        return (
          <Face3LiveSession
            key={s.id}
            session={s}
            aiSession={aiSessions[id]}
            aiPending={Boolean(aiPending[id])}
            intent={aiChatIntents[id]}
            chatTarget={chatTargets[id] || null}
            chatHistory={chatHistories[id] || null}
            streamState={face3StreamStates?.[s.device.deviceUUID]}
            streamReason={face3StreamReasons?.[s.device.deviceUUID]}
            wakeFace3Device={wakeFace3Device}
            viewFace3Device={viewFace3Device}
            setSnackbarValue={setSnackbarValue}
            api={sessionApi}
          />
        );
      })}
    </Face3Context.Provider>
  );
}

/**
 * {
 *   devices, watchFace3（常駐讀取，見 api/useFace3）, listFace3Recordings, playFace3Recording, deleteFace3Recording,
 *   notify(snackbarValue), isAiOn(deviceUUID), toggleAi(device),
 *   beginAiChat(device)（点了对话的输入框：请 AI 进房间、等它就绪，一路走到能打字）,
 *   watchAiDevice(deviceUUID)（画面框登记：订阅这台的 AI 状态；返回注销函数）, aiSessions, aiPending,
 *   watchSettings(deviceUUID)、saveSettings(deviceUUID, patch)（高级功能的设置：读 / 存云端，值在 face3Pro 里按设备订阅）,
 *   liveSessions（正在看的各台：{ [大写 UUID]: { id, startedAt, phase, wait（{ms, ok}：首次出画/出错耗时，未定为 null） } }）,
 *   start(device, protocol), stop(deviceUUID), attach(deviceUUID, el),
 *   setChatTarget(deviceUUID, el)、setChatHistory(deviceUUID, history)（这台的画面框给文字代聊的那一层和它读到的历史，
 *   Face3LiveView 把文字代聊渲染进去、与房间里收到的合并；给 null 即撤掉）, listAiChat（读历史的函数，未登录为 null）
 * }
 */
export const useFace3Context = () => useContext(Face3Context);

/** 页面里放实时画面的位置：铺满父级（16:9 画面框）。只在正在看这台时渲染它；换了会话请换 key。 */
export function Face3LiveSlot({ deviceUUID }) {
  const { attach } = useFace3Context();
  const ref = useRef(null);
  useLayoutEffect(() => attach(deviceUUID, ref.current), [attach, deviceUUID]);
  return <Box ref={ref} sx={{ position: 'absolute', inset: 0 }} />;
}
