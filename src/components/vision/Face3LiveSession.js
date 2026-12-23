import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import Face3LiveView from './Face3LiveView';
import { liveKitProtocol } from './protocols';
import { isFace3AiActive, isFace3AiReady } from './useFace3AiSession';
import { notifyOperationFailure } from '@/services/operationFailure';

/* 点「开始聊天」后最多等 AI 就绪这么久（AI 刚开时要建数字人，实测几十秒），超时提示稍后再试 */
const AI_CHAT_READY_WAIT_MS = 60000;
/* 点输入框到能打字最多等这么久：要唤醒设备出画、把 AI 请进房间（冷启动约 25～30 秒）、再等它就绪 */
const AI_CHAT_BEGIN_WAIT_MS = 120000;
const NOT_STARTING = { at: 0, confirmed: false };
const AI_CHAT_LOG_SCOPE = 'components/vision/Face3LiveSession.aiChat';

/**
 * 一路实时画面会话：一台正在看的设备一个，由 Face3Provider 按会话编号（key）渲染。
 * 这一路自己的状态都在这里 —— 画面阶段、首次出画耗时、文字代聊走到哪一步、为打字临时请进来的 AI ——
 * 所以同时看几台互不影响；换了会话（关掉再开）就是新的一份，不必再按会话编号核对旧值。
 * 画面（Face3LiveView）渲染进这一路常驻的容器 session.hostEl，由画面框的槽位（Face3LiveSlot）挂到页面上。
 *
 * session       { id, device, protocol, path, pausedForAi, wokenAt, startedAt, hostEl }
 * aiSession     这台的 AI 会话（云端状态），aiPending：开关请求是否在路上
 * intent        点了这台对话的输入框、还没走到能打字：{ device, at }（没有时为 undefined）
 * chatTarget    这台的画面框给文字代聊的那一层；chatHistory：画面框读到的云端历史
 * api           Face3Provider 给的一组不变的函数：
 *                 report(sessionId, { phase, wait })   画面阶段与首次出画耗时回报给画面框
 *                 switchProtocol(sessionId)           AI 开着时这一路改走 LiveKit
 *                 registerPlayback(uuid, ref)          登记关闭直连的把手（开 AI 时用），返回注销函数
 *                 stop(uuid)、beginAiChat(device)、clearIntent(uuid)、toggleAi(device, { relay })、
 *                 toggleAiSession(uuid, prepare)、refreshAiSession(uuid)、exitAiWhenIn(uuid)
 */
export default function Face3LiveSession({
  session,
  aiSession,
  aiPending,
  intent,
  chatTarget,
  chatHistory,
  streamState,
  streamReason,
  wakeFace3Device,
  viewFace3Device,
  setSnackbarValue,
  api,
}) {
  const { t } = useTranslation();
  const { id: sessionId, device, startedAt } = session;
  const uuid = device.deviceUUID.toUpperCase();

  /* 画面阶段（connecting | playing | error | ended），由 Face3LiveView 回报 */
  const [phase, setPhase] = useState('connecting');
  /* 点击到「首次」出画（或首次出错）的耗时，毫秒。之后断线重连再出画不覆盖（失败后重试出画除外） */
  const [wait, setWait] = useState(null);
  useEffect(() => api.report(sessionId, { phase, wait }), [api, sessionId, phase, wait]);

  /* 房间里的 AI 是否声明了代聊能力（Face3LiveView 回报） */
  const [aiChatAvailable, setAiChatAvailable] = useState(false);
  /* 「开始聊天」：正在等 AI 就绪（这次点击的时刻、aiSession 状态是否已确认），已经开始（输入框可用）。
     等待的标识另记一份，收起后晚到的查询结果据此作废 */
  const [aiChatStarting, setAiChatStarting] = useState(NOT_STARTING);
  const [aiChatStarted, setAiChatStarted] = useState(false);
  const aiChatWaitRef = useRef(0);
  const intentSteps = useRef({ at: 0, asked: false, sawPending: false });
  /* 为了打字临时请进来的 AI：on 表示是这一路请的，active 表示它已经进来过。不看这台了就把它关掉（见卸载时的清理） */
  const summonedAi = useRef({ on: false, active: false });
  const playback = useRef(null);
  useEffect(() => api.registerPlayback(uuid, playback), [api, uuid]);

  const sharedAiActive = isFace3AiActive(aiSession);
  /* 为了打字才打开这一路、AI 还没开：先请 AI，画面等它有结果再连。请 AI 时云端会叫醒设备，画面抢先连就要多唤醒一次 */
  const [summonFirst, setSummonFirst] = useState(Boolean(intent) && !sharedAiActive);
  useEffect(() => {
    if (summonFirst && (session.pausedForAi || sharedAiActive || !intent)) setSummonFirst(false);
  }, [intent, session.pausedForAi, sharedAiActive, summonFirst]);
  useEffect(() => {
    if (sharedAiActive && session.protocol !== liveKitProtocol) api.switchProtocol(sessionId);
  }, [api, session.protocol, sessionId, sharedAiActive]);

  const onLivePhase = useCallback(
    (next) => {
      setPhase(next);
      if ((next === 'playing' || next === 'error') && startedAt) {
        const ms = Math.round(performance.now() - startedAt);
        /* 首次定格后不覆盖，唯一例外：先失败、用户点画面里的重试（同一会话重连）后出画了 ——
           改成成功、耗时从点击算起，否则画面明明出来了标签还显示「未能出画」 */
        setWait((cur) => (cur && (cur.ok || next === 'error') ? cur : { ms, ok: next === 'playing' }));
        /* 点击到出画的耗时，排查唤醒/建连慢时看这一行 */
        console.info(`[face3] click-to-${next === 'playing' ? 'picture' : 'error'} ${ms} ms`);
      }
    },
    [startedAt]
  );

  /* AI 已就绪可以对话：会话不在启动中 / 停止中，且房间里的 AI 已声明代聊能力 */
  const aiChatReady = aiChatAvailable && isFace3AiReady(aiSession);
  const starting = aiChatStarting.at > 0;
  const started = sharedAiActive && aiChatStarted;

  /* 点「开始聊天」：先转圈，立即查一次 aiSession 状态；没开 AI 或查询失败直接提示；
     确认开着后等它就绪（推送与房间里的能力声明会把它推到就绪），就绪后输入框可用（见下方 effect）。 */
  const startAiChat = useCallback(async () => {
    const at = Date.now();
    aiChatWaitRef.current = at;
    setAiChatStarting({ at, confirmed: false });
    const response = await api.refreshAiSession(uuid);
    if (aiChatWaitRef.current !== at) return; // 等待期间 AI 结束或又点了一次
    const failed = !response.success ? response : !isFace3AiActive(response.data?.session) && 'not_ready';
    if (!failed) {
      setAiChatStarting((current) => (current.at === at ? { ...current, confirmed: true } : current));
      return;
    }
    aiChatWaitRef.current = 0;
    setAiChatStarting(NOT_STARTING);
    if (failed === 'not_ready') {
      notifyOperationFailure(setSnackbarValue, AI_CHAT_LOG_SCOPE, t('face3.aiChat.errNotReady'));
    } else api.showAiError(failed);
  }, [api, setSnackbarValue, t, uuid]);
  /* 等就绪（状态已确认后）：就绪了就开始；AI 中途结束或等太久就放弃并提示 */
  useEffect(() => {
    if (!starting) return undefined;
    const giveUp = () => {
      aiChatWaitRef.current = 0;
      setAiChatStarting(NOT_STARTING);
      notifyOperationFailure(setSnackbarValue, AI_CHAT_LOG_SCOPE, t('face3.aiChat.errNotReady'));
    };
    if (aiChatStarting.confirmed && aiChatReady) {
      aiChatWaitRef.current = 0;
      setAiChatStarting(NOT_STARTING);
      setAiChatStarted(true);
      return undefined;
    }
    if (!sharedAiActive) {
      giveUp();
      return undefined;
    }
    const timer = setTimeout(giveUp, Math.max(0, aiChatStarting.at + AI_CHAT_READY_WAIT_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [aiChatReady, aiChatStarting.at, aiChatStarting.confirmed, starting, setSnackbarValue, sharedAiActive, t]);

  /* 点对话的输入框（Face3Provider 的 beginAiChat 记下 intent）：一路走到能打字，中间输入框转圈 ——
       这台没开 AI     把 AI 请进房间，只替你念字（relay；这一次是临时的，见 summonedAi）
       AI 开着、已出画 开始聊天（startAiChat：查状态、等就绪，之后的转圈和超时归它）
     请 AI 失败（开关那边已提示）、实时画面出错：安静地放弃；等太久：提示后放弃。
     实时画面被关掉时这一路卸载，intent 由 Face3Provider 清掉 */
  const intentAt = intent?.at || 0;
  const intentDevice = intent?.device;
  useEffect(() => {
    if (!intentAt) return undefined;
    if (intentSteps.current.at !== intentAt) intentSteps.current = { at: intentAt, asked: false, sawPending: false };
    const steps = intentSteps.current;
    const drop = () => api.clearIntent(uuid);
    if (started || starting || phase === 'error') {
      drop();
      return undefined;
    }
    if (!sharedAiActive) {
      if (!steps.asked) {
        if (!aiPending) {
          steps.asked = true;
          summonedAi.current = { on: true, active: false };
          api.toggleAi(intentDevice, { relay: true });
        }
      } else if (aiPending) {
        steps.sawPending = true;
      } else if (steps.sawPending) {
        summonedAi.current = { on: false, active: false };
        drop();
        return undefined;
      }
    } else if (phase === 'playing') {
      drop();
      startAiChat();
      return undefined;
    }
    const timer = setTimeout(
      () => {
        api.clearIntent(uuid);
        notifyOperationFailure(setSnackbarValue, AI_CHAT_LOG_SCOPE, t('face3.aiChat.errNotReady'));
      },
      Math.max(0, intentAt + AI_CHAT_BEGIN_WAIT_MS - Date.now())
    );
    return () => clearTimeout(timer);
  }, [
    aiPending,
    api,
    intentAt,
    intentDevice,
    phase,
    setSnackbarValue,
    sharedAiActive,
    startAiChat,
    started,
    starting,
    t,
    uuid,
  ]);

  /* 点发送键右边的「结束」：收起输入框回到没开始的样子，并让 AI 退出房间（它是为了替你说话才在的）。
     AI 还在进房间的路上时交给 Face3Provider 记下，等它进来再让它退出 */
  const endAiChat = useCallback(() => {
    aiChatWaitRef.current = 0;
    api.clearIntent(uuid);
    setAiChatStarting(NOT_STARTING);
    setAiChatStarted(false);
    summonedAi.current = { on: false, active: false };
    if (aiPending) api.exitAiWhenIn(uuid);
    else if (isFace3AiActive(aiSession)) api.toggleAiSession(uuid, () => () => {});
  }, [aiPending, aiSession, api, uuid]);

  /* 临时请进来的 AI：它自己结束了、或被手动关过，就不再管 */
  useEffect(() => {
    const summoned = summonedAi.current;
    if (!summoned.on) return;
    if (sharedAiActive) summoned.active = true;
    else if (summoned.active) summonedAi.current = { on: false, active: false };
  }, [sharedAiActive]);
  /* 不看这台实时了（这一路卸载）：临时请进来的 AI 还在就关掉 */
  const latest = useRef({ aiSession, api });
  latest.current = { aiSession, api };
  useEffect(
    () => () => {
      if (!summonedAi.current.on) return;
      summonedAi.current = { on: false, active: false };
      if (isFace3AiActive(latest.current.aiSession)) latest.current.api.toggleAiSession(uuid, () => () => {});
    },
    [uuid]
  );
  /* AI 关了：下次开 AI 要重新点「开始聊天」 */
  useEffect(() => {
    if (!sharedAiActive) setAiChatStarted(false);
  }, [sharedAiActive]);

  /* 文字代聊的状态（没在看实时的情况由画面框自己显示 notLive）：
     aiOff     没开 AI
     preparing AI 开着但实时画面还没出画，或已开始聊天后 AI 暂时不可用
     canStart  可以点「开始聊天」
     starting  点了输入框，正在请 AI 进房间 / 等出画 / 等 AI 就绪
     ready     已开始，可以发送 */
  let aiChatStatus = 'aiOff';
  if (sharedAiActive) {
    if (started) aiChatStatus = aiChatReady ? 'ready' : 'preparing';
    else if (starting) aiChatStatus = 'starting';
    else aiChatStatus = phase === 'playing' ? 'canStart' : 'preparing';
  }
  /* 点了输入框、还在路上（请 AI 进房间、等出画）：一律算 starting */
  if (intentAt && !started) aiChatStatus = 'starting';

  const beginChat = useCallback(() => api.beginAiChat(device), [api, device]);
  /* 交给 Face3LiveView 的文字代聊接口：渲染进哪一层（target）、回报能不能用、状态、是否已开始（started）、
     开始聊天、结束聊天（onEnd）、这台的历史（看实时时与房间里收到的合并显示） */
  const aiChatSlot = useMemo(
    () => ({
      target: chatTarget,
      onAvailableChange: setAiChatAvailable,
      status: aiChatStatus,
      started,
      onStart: beginChat,
      onEnd: endAiChat,
      history: chatHistory,
      deviceUUID: uuid,
    }),
    [chatTarget, aiChatStatus, started, beginChat, endAiChat, chatHistory, uuid]
  );
  const close = useCallback(() => api.stop(uuid), [api, uuid]);

  return createPortal(
    <Face3LiveView
      device={device}
      protocol={sharedAiActive ? liveKitProtocol : session.protocol}
      sharedRoom
      paused={session.pausedForAi || summonFirst}
      wokenAt={session.wokenAt}
      playbackHandle={playback}
      onClose={close}
      onPhaseChange={onLivePhase}
      label="LIVE"
      aiChatSlot={aiChatSlot}
      streamState={streamState}
      streamReason={streamReason}
      wakeFace3Device={wakeFace3Device}
      viewFace3Device={viewFace3Device}
      setSnackbarValue={setSnackbarValue}
    />,
    session.hostEl
  );
}
