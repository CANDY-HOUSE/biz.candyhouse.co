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
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Box } from '@mui/material';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { isGuestAppSession } from '@/services/appSession';
import { gConfig } from '@constants/gConfig';
import { envConfig } from '@/env_config';
import Face3LiveView from './Face3LiveView';
import { liveKitProtocol, selectFace3Protocol } from './protocols';
import { isFace3AiActive, isFace3AiReady, useFace3AiSession } from './useFace3AiSession';
import { useFace3AiChatHistory } from './useFace3AiChatHistory';

/**
 * Vision（Face3）的共享环境：挂在路由之外（App 里包住页面），Vision 各组件从 useFace3Context() 取。
 *
 * ── 为什么不直接用全局 GlobalStateContext ──
 * 它的值每次渲染都是新对象：任何全局状态一变（提示条、设备列表、其他设备的推送……），
 * 订阅它的组件全部重渲。这里订阅一次，只把 Face3 用得到的东西放进一个 useMemo 的值里，
 * 只有这些东西变了，Vision 组件才跟着重渲。
 *
 * ── 实时画面会话 ──
 * Vision 首页正在看的那台，点进它的详情页时连接不断、直接带入。两个页面是不同的路由，
 * 换页时首页整个卸载；Face3LiveView 若放在页面里，连接就跟着关了。所以由这里渲染
 * Face3LiveView（同一时刻一路），渲染进一个常驻的 hostEl；页面只放一个"槽位"（Face3LiveSlot），
 * 把 hostEl 挂进自己的画面框。
 *
 * 什么时候结束：会话记着自己是在哪个页面（pathname）开的。离开那个页面就停 —— 包括从详情页
 * 返回首页、去别的页面；唯一例外是"从首页进入这台的详情页"（首页跳转时带上 carryFace3Live 的
 * location.state），这时带入，页面记为详情页。同一页面内只改查询参数（pathname 不变）不算换页。
 * 按"开播的页面"而不是"上一个页面"判断：门铃推送从别的页面跳到 /vision?live=1 时，
 * 首页挂载就开播（列表已在内存里），和这次换页在同一次渲染里 —— 若按"换页了就停"，
 * 刚开的画面会被立刻关掉。
 *
 * ── AI 开关 ──
 * dev 连接共享 AI 会话，开关跟随后端状态；常规构建仍按本机偏好选择观看协议。
 * 登录态 = 已拿到登录用户信息且不是 APP 访客会话；未登录时一律显示关，开启时提示登录。
 */
const CARRY_STATE_KEY = 'carryFace3Live';
/* 点「开始聊天」后最多等 AI 就绪这么久（AI 刚开时要建数字人，实测几十秒），超时提示稍后再试 */
const AI_CHAT_READY_WAIT_MS = 60000;
const NOT_STARTING = { id: 0, at: 0, confirmed: false };
const AI_ERROR_KEYS = {
  DEVICE_BUSY: 'face3.ai.busy',
  DEVICE_OR_WORKER_BUSY: 'face3.ai.busy',
  device_offline: 'face3.wakeOffline',
  not_bound: 'face3.wakeNotBound',
  not_authenticated: 'face3.ai.loginRequired',
};

/** 首页跳到详情页时作为 navigate 的 state：这台正在看就带入详情页，不断开 */
export const carryFace3Live = (deviceUUID) => ({ [CARRY_STATE_KEY]: String(deviceUUID || '').toUpperCase() });

/* localStorage 在无痕/禁用存储时会抛，读不到就当关；存不下就只在本次页面内生效 */
const aiPrefKey = (deviceUUID) => `face3.ai.${String(deviceUUID || '').toUpperCase()}`;
const loadAiPref = (deviceUUID) => {
  try {
    return localStorage.getItem(aiPrefKey(deviceUUID)) === '1';
  } catch (_) {
    return false;
  }
};
const saveAiPref = (deviceUUID, enabled) => {
  try {
    if (enabled) localStorage.setItem(aiPrefKey(deviceUUID), '1');
    else localStorage.removeItem(aiPrefKey(deviceUUID));
  } catch (_) {
    /* 只在本次页面内生效 */
  }
};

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
  } = gFace3;

  /* ── AI 开关 ── */
  const signedIn =
    gAuth.loginState !== gConfig.loginState.loginOut &&
    !isGuestAppSession() &&
    Boolean(gStripe.customerInfo.subUUID) &&
    gStripe.customerInfo.isAnonymous !== true;
  /* 本次页面内切换过的设备 -> 开关值；没切换过的读本机存储 */
  const [aiPrefs, setAiPrefs] = useState({});
  const [aiPanelDeviceId, watchAiDevice] = useState('');

  /* ── 实时画面会话 ── */
  const [session, setSession] = useState(null); // { id, device, protocol, path, startedAt }
  /* 当前会话的画面阶段（connecting | playing | error | ended），由 Face3LiveView 回报；
     按会话编号存，换了会话旧的回报不算数 */
  const [livePhase, setLivePhase] = useState({ id: 0, phase: 'connecting' });
  /* 本次会话点击到「首次」出画（或首次出错）的耗时，毫秒。之后断线重连再出画不覆盖（失败后重试出画除外） */
  const [liveWait, setLiveWait] = useState({ id: 0, ms: 0, ok: false });
  const [toolsTarget, setToolsTarget] = useState(null);
  /* 文字代聊：详情页画面下方常驻的文字代聊节点；当前会话房间里的 AI 是否声明了代聊能力（Face3LiveView 回报，
     按会话编号存，换了会话旧值不算数） */
  const [chatTarget, setChatTarget] = useState(null);
  const [liveAiChat, setLiveAiChat] = useState({ id: 0, available: false });
  /* 「开始聊天」：正在等 AI 就绪（按钮转圈：会话编号、这次点击的时刻、aiSession 状态是否已确认），
     已经开始（输入框可用）。都按会话编号存；等待的标识另记一份，收起后晚到的查询结果据此作废 */
  const [aiChatStarting, setAiChatStarting] = useState(NOT_STARTING);
  const [aiChatStarted, setAiChatStarted] = useState({ id: 0, started: false });
  const aiChatWaitRef = useRef(0);
  const livePlayback = useRef(null);
  const openingAi = useRef(new Set());
  const sessionRef = useRef(null); // seq：会话编号；hostEl：常驻的画面容器
  if (!sessionRef.current) {
    const hostEl = document.createElement('div');
    hostEl.style.cssText = 'position:absolute;inset:0;';
    sessionRef.current = { seq: 0, hostEl, pathname: '' };
  }
  const { hostEl } = sessionRef.current;

  const stop = useCallback(() => setSession(null), []);

  /* 当前页面。渲染时就更新（而不是放进 effect）：页面在挂载的 effect 里调 start 时，
     要拿到的是这次的新页面，子组件的 effect 比这里的 effect 先跑 */
  const location = useLocation();
  sessionRef.current.pathname = location.pathname;

  /* 换页：还在开播的页面就留着；带着这台的 carry 标记进详情页就带入；否则结束 */
  useEffect(() => {
    const carried = location.state?.[CARRY_STATE_KEY];
    setSession((current) => {
      if (!current || current.path === location.pathname) return current;
      if (carried && current.device.deviceUUID.toUpperCase() === carried) {
        return { ...current, path: location.pathname };
      }
      return null;
    });
  }, [location]);

  /** 开始看这台（记下在哪个页面开的）。已经在看同一台就沿用当前连接（只更新设备信息和协议）。 */
  const start = useCallback((device, protocol) => {
    const path = sessionRef.current.pathname;
    const id = device.deviceUUID.toUpperCase();
    const pausedForAi = openingAi.current.has(id);
    setSession((current) =>
      current?.device.deviceUUID.toUpperCase() === id
        ? { ...current, device, path, protocol: envConfig.isDev ? current.protocol : protocol }
        : /* startedAt：点「观看实时画面」的时刻，详情页据此显示等待计时（毫秒） */
          { id: ++sessionRef.current.seq, device, protocol, path, pausedForAi, startedAt: performance.now() }
    );
  }, []);

  /** 槽位挂上 hostEl；返回摘下的函数。停不停由上面的换页规则决定，这里只管挂 / 摘 */
  const attach = useCallback(
    (slotEl) => {
      slotEl.appendChild(hostEl);
      /* 媒体元素离开文档会被浏览器暂停（详情页是懒加载的，挂上前有一小段空档），挂回来补一次 play */
      hostEl.querySelectorAll('video').forEach((video) => {
        if (video.srcObject && video.paused) video.play().catch(() => {});
      });
      return () => {
        if (hostEl.parentNode === slotEl) slotEl.removeChild(hostEl);
      };
    },
    [hostEl]
  );

  const liveUUID = session?.device?.deviceUUID?.toUpperCase() || '';
  const sessionId = session?.id || 0;
  const sessionStartedAt = session?.startedAt || 0;
  const showAiError = useCallback(
    (reason) =>
      setSnackbarValue({ open: true, severity: 'warning', msg: t(AI_ERROR_KEYS[reason] || 'face3.ai.requestFailed') }),
    [setSnackbarValue, t]
  );
  const {
    sessions: aiSessions,
    pending: aiPending,
    toggle: toggleAiSession,
    refresh: refreshAiSession,
  } = useFace3AiSession({
    accountId: envConfig.isDev && signedIn ? gStripe.customerInfo.subUUID : '',
    panelDeviceId: aiPanelDeviceId,
    liveDeviceId: liveUUID,
    request: requestAiSession,
    onSessionState: onAiSessionState,
    wake: wakeFace3ForAi,
    onError: showAiError,
  });
  const sharedAiActive = envConfig.isDev && isFace3AiActive(aiSessions[liveUUID]);
  useEffect(() => {
    if (sharedAiActive) {
      setSession((current) =>
        current?.id === sessionId && current.protocol !== liveKitProtocol
          ? { ...current, protocol: liveKitProtocol }
          : current
      );
    }
  }, [sessionId, sharedAiActive]);

  const isAiOn = useCallback(
    (deviceId) => {
      if (!signedIn || !deviceId) return false;
      const id = deviceId.toUpperCase();
      if (envConfig.isDev) return isFace3AiActive(aiSessions[id]);
      return id in aiPrefs ? aiPrefs[id] : loadAiPref(id);
    },
    [aiPrefs, aiSessions, signedIn]
  );
  const toggleAi = useCallback(
    (device) => {
      if (!signedIn) {
        setSnackbarValue({ open: true, severity: 'info', msg: t('face3.ai.loginRequired') });
        return;
      }
      const id = device.deviceUUID.toUpperCase();
      if (envConfig.isDev) {
        toggleAiSession(id, () => {
          openingAi.current.add(id);
          if (livePlayback.current?.closeDirectViewer(id)) {
            setSession((current) =>
              current?.device.deviceUUID.toUpperCase() === id ? { ...current, pausedForAi: true } : current
            );
          }
          return () => {
            openingAi.current.delete(id);
            setSession((current) =>
              current?.pausedForAi && current.device.deviceUUID.toUpperCase() === id
                ? { ...current, pausedForAi: false }
                : current
            );
          };
        });
        return;
      }
      const enabled = !isAiOn(id);
      saveAiPref(id, enabled);
      setAiPrefs((prefs) => ({ ...prefs, [id]: enabled }));
      if (liveUUID === id) {
        setSession((current) =>
          current?.id === sessionId ? { ...current, protocol: selectFace3Protocol({ aiEnabled: enabled }) } : current
        );
      }
    },
    [isAiOn, liveUUID, sessionId, setSnackbarValue, signedIn, t, toggleAiSession]
  );
  const onLivePhase = useCallback(
    (phase) => {
      setLivePhase({ id: sessionId, phase });
      if ((phase === 'playing' || phase === 'error') && sessionStartedAt) {
        const ms = Math.round(performance.now() - sessionStartedAt);
        /* 首次定格后不覆盖，唯一例外：先失败、用户点画面里的重试（同一会话重连）后出画了 ——
           改成成功、耗时从点击算起，否则画面明明出来了标签还显示「未能出画」 */
        setLiveWait((cur) =>
          cur.id === sessionId && (cur.ok || phase === 'error') ? cur : { id: sessionId, ms, ok: phase === 'playing' }
        );
        /* 点击到出画的耗时，排查唤醒/建连慢时看这一行 */
        console.info(`[face3] click-to-${phase === 'playing' ? 'picture' : 'error'} ${ms} ms`);
      }
    },
    [sessionId, sessionStartedAt]
  );
  const onAiChatChange = useCallback((available) => setLiveAiChat({ id: sessionId, available }), [sessionId]);
  const currentLiveAiChat = liveAiChat.id === sessionId && liveAiChat.available;
  const currentLivePhase = livePhase.id === sessionId ? livePhase.phase : 'connecting';
  /* AI 已就绪可以对话：会话不在启动中 / 停止中，且房间里的 AI 已声明代聊能力 */
  const aiChatReady = currentLiveAiChat && isFace3AiReady(aiSessions[liveUUID]);
  const currentAiChatStarting = aiChatStarting.id === sessionId && aiChatStarting.at > 0;
  const currentAiChatStarted = sharedAiActive && aiChatStarted.id === sessionId && aiChatStarted.started;

  /* 点「开始聊天」：先转圈，立即查一次 aiSession 状态；没开 AI 或查询失败直接提示；
     确认开着后等它就绪（推送与房间里的能力声明会把它推到就绪），就绪后输入框可用（见下方 effect）。 */
  const startAiChat = useCallback(async () => {
    if (!liveUUID) return;
    const at = Date.now();
    aiChatWaitRef.current = at;
    setAiChatStarting({ id: sessionId, at, confirmed: false });
    const response = await refreshAiSession(liveUUID);
    if (aiChatWaitRef.current !== at) return; // 等待期间 AI 结束或又点了一次
    const failed = !response.success ? response.message : !isFace3AiActive(response.data?.session) && 'not_ready';
    if (!failed) {
      setAiChatStarting((current) => (current.at === at ? { ...current, confirmed: true } : current));
      return;
    }
    aiChatWaitRef.current = 0;
    setAiChatStarting(NOT_STARTING);
    setSnackbarValue({
      open: true,
      severity: 'warning',
      msg: t(failed === 'not_ready' ? 'face3.aiChat.errNotReady' : AI_ERROR_KEYS[failed] || 'face3.ai.requestFailed'),
    });
  }, [liveUUID, refreshAiSession, sessionId, setSnackbarValue, t]);
  /* 等就绪（状态已确认后）：就绪了就开始；AI 中途结束或等太久就放弃并提示 */
  useEffect(() => {
    if (!currentAiChatStarting) return undefined;
    const giveUp = () => {
      aiChatWaitRef.current = 0;
      setAiChatStarting(NOT_STARTING);
      setSnackbarValue({ open: true, severity: 'warning', msg: t('face3.aiChat.errNotReady') });
    };
    if (aiChatStarting.confirmed && aiChatReady) {
      aiChatWaitRef.current = 0;
      setAiChatStarting(NOT_STARTING);
      setAiChatStarted({ id: sessionId, started: true });
      return undefined;
    }
    if (!sharedAiActive) {
      giveUp();
      return undefined;
    }
    const timer = setTimeout(giveUp, Math.max(0, aiChatStarting.at + AI_CHAT_READY_WAIT_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [
    aiChatReady,
    aiChatStarting.at,
    aiChatStarting.confirmed,
    currentAiChatStarting,
    sessionId,
    setSnackbarValue,
    sharedAiActive,
    t,
  ]);
  /* AI 关了：下次开 AI 要重新点「开始聊天」 */
  useEffect(() => {
    if (!sharedAiActive) setAiChatStarted((current) => (current.started ? { id: 0, started: false } : current));
  }, [sharedAiActive]);

  /* 文字代聊的状态（正在看的这台；没在看实时的情况由详情页自己显示 notLive）：
     aiOff     没开 AI
     preparing AI 开着但实时画面还没出画，或已开始聊天后 AI 暂时不可用
     canStart  可以点「开始聊天」
     starting  点了，正在等 AI 就绪
     ready     已开始，可以发送 */
  let aiChatStatus = 'aiOff';
  if (sharedAiActive) {
    if (currentAiChatStarted) aiChatStatus = aiChatReady ? 'ready' : 'preparing';
    else if (currentAiChatStarting) aiChatStatus = 'starting';
    else aiChatStatus = currentLivePhase === 'playing' ? 'canStart' : 'preparing';
  }

  /* 文字代聊的历史（云端落库的对话文字）：打开的那台设备页一进来就读。实时画面开关、AI 会话开始或结束时重读，
     把看实时期间和 AI 自己接待时说的补进来。AI 会话只在 dev 开放，其他环境不读 */
  const panelLive = Boolean(aiPanelDeviceId) && liveUUID === aiPanelDeviceId;
  const panelAiSession = aiSessions[aiPanelDeviceId];
  const aiChatHistory = useFace3AiChatHistory({
    deviceId: envConfig.isDev && signedIn ? aiPanelDeviceId : '',
    list: listFace3AiChat,
    reloadKey: `${panelLive}|${panelAiSession?.sessionId || ''}|${isFace3AiActive(panelAiSession)}`,
  });

  /* 交给 Face3LiveView 的文字代聊接口：对话框放哪（target）、回报能不能用、状态、开始聊天、
     这台的历史（看实时时与房间里收到的合并显示） */
  const aiChatSlot = useMemo(
    () => ({
      target: chatTarget,
      onAvailableChange: onAiChatChange,
      status: aiChatStatus,
      onStart: startAiChat,
      history: panelLive ? aiChatHistory : null,
    }),
    [chatTarget, onAiChatChange, aiChatStatus, startAiChat, panelLive, aiChatHistory]
  );
  const currentLiveWait = liveWait.id === sessionId ? liveWait : null;
  const value = useMemo(
    () => ({
      devices: face3Devices,
      listFace3Recordings,
      playFace3Recording,
      deleteFace3Recording,
      notify: setSnackbarValue,
      isAiOn,
      toggleAi,
      watchAiDevice,
      aiSessions,
      aiPending,
      liveUUID,
      liveStartedAt: sessionStartedAt,
      livePhase: currentLivePhase,
      liveWait: currentLiveWait,
      start,
      stop,
      setToolsTarget,
      setChatTarget,
      aiChatHistory,
      attach,
    }),
    [
      face3Devices,
      listFace3Recordings,
      playFace3Recording,
      deleteFace3Recording,
      setSnackbarValue,
      isAiOn,
      toggleAi,
      watchAiDevice,
      aiSessions,
      aiPending,
      liveUUID,
      sessionStartedAt,
      currentLivePhase,
      currentLiveWait,
      start,
      stop,
      aiChatHistory,
      attach,
    ]
  );

  const liveDeviceUUID = session?.device?.deviceUUID;
  return (
    <Face3Context.Provider value={value}>
      {children}
      {session &&
        createPortal(
          <Face3LiveView
            key={session.id}
            device={session.device}
            protocol={sharedAiActive ? liveKitProtocol : session.protocol}
            sharedRoom={envConfig.isDev}
            paused={session.pausedForAi}
            playbackHandle={livePlayback}
            onClose={stop}
            onPhaseChange={onLivePhase}
            label="LIVE"
            toolsTarget={toolsTarget}
            aiChatSlot={aiChatSlot}
            streamState={face3StreamStates?.[liveDeviceUUID]}
            streamReason={face3StreamReasons?.[liveDeviceUUID]}
            wakeFace3Device={wakeFace3Device}
            viewFace3Device={viewFace3Device}
            setSnackbarValue={setSnackbarValue}
          />,
          hostEl
        )}
    </Face3Context.Provider>
  );
}

/**
 * {
 *   devices, listFace3Recordings, playFace3Recording, deleteFace3Recording,
 *   notify(snackbarValue), isAiOn(deviceUUID), toggleAi(device, enabled),
 *   liveUUID, liveStartedAt, livePhase, liveWait（{ms, ok}：首次出画/出错耗时）, start(device, protocol), stop(), setToolsTarget(el), attach(el),
 *   setChatTarget(el)（详情页画面下方常驻的文字代聊节点，看实时时 Face3LiveView 把对话渲染进去）,
 *   aiChatHistory（打开的那台设备的文字代聊历史，见 useFace3AiChatHistory）
 * }
 */
export const useFace3Context = () => useContext(Face3Context);

/** 页面里放实时画面的位置：铺满父级（16:9 画面框）。只在正在看这台时渲染它。 */
export function Face3LiveSlot() {
  const { attach } = useFace3Context();
  const ref = useRef(null);
  useLayoutEffect(() => attach(ref.current), [attach]);
  return <Box ref={ref} sx={{ position: 'absolute', inset: 0 }} />;
}
