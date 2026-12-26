import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Box, ButtonBase, CircularProgress, IconButton, Typography } from '@mui/material';
import FullscreenRoundedIcon from '@mui/icons-material/FullscreenRounded';
import FullscreenExitRoundedIcon from '@mui/icons-material/FullscreenExitRounded';
import { useTranslation } from 'react-i18next';
import { ReactComponent as VisionIcon } from '@assets/svg/vision.svg';
import { Face3PlayButton, frameButtonSx, frameRoundButtonSx } from './Face3Toolbar';
import { Face3LiveSlot, useFace3Context } from './face3Context';
import { isFace3AiActive, isFace3AiQueued } from './useFace3AiSession';
import { useFace3AiChatHistory } from './useFace3AiChatHistory';
import { selectFace3Protocol } from './protocols';
import { relativeTime } from './face3Utils';
import Face3AiChat from './Face3AiChat';
import Face3Services, { TextChatLineIcon } from './Face3Services';
import { isFace3ProOn, useFace3Settings } from './face3Pro';
import useAppLayer from '@/hooks/useAppLayer';
import { useCloudChange } from '@/api/useCloudChanges';

/**
 * 点播放后的等待计时，精确到毫秒，叠在画面左上角（画质标签下面）。
 * result 为空：出画前，每帧刷新；result = { ms, ok }：首次出画（ok）或出错后定格显示。
 */
function LiveWaitBadge({ startedAt, result }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => performance.now());
  const frozen = Boolean(result);
  useEffect(() => {
    if (frozen) return undefined;
    let raf = 0;
    const tick = () => {
      setNow(performance.now());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [frozen]);
  const ms = frozen ? result.ms : Math.max(0, now - startedAt);
  const seconds = (ms / 1000).toFixed(3);
  let text = `${t('face3.waitingLive')} ${seconds} s`;
  if (frozen) text = result.ok ? `${t('face3.wakeTook')} ${seconds} s` : `${t('face3.wakeFailedAfter')} · ${seconds} s`;
  return (
    <Box
      role={frozen ? 'status' : 'timer'}
      aria-label={text}
      sx={{
        position: 'absolute',
        top: 30,
        left: 8,
        zIndex: 6,
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        borderRadius: 999,
        px: '8px',
        py: '2px',
        fontSize: 11,
        fontWeight: 600,
        lineHeight: '16px',
        bgcolor: 'rgba(0,0,0,0.45)',
        color: frozen && !result.ok ? '#FFD60A' : 'rgba(255,255,255,0.85)',
        fontVariantNumeric: 'tabular-nums',
        pointerEvents: 'none',
      }}
    >
      {!frozen && <CircularProgress size={10} thickness={6} color="inherit" />}
      {text}
    </Box>
  );
}

/**
 * 一台 Face3 的画面框（16:9），以及叠在它上面的一切。Vision 列表的每张卡片和设备详情页用的是同一个，
 * 所以两处看到的、能做的完全一样；详情页只是在它下面多了事件录像（见 Face3DevicePanel）。
 *
 *   - 没在看：正中是播放按钮（标着 ● LIVE），点了看实时；离线时那里写"离线 · 多久以前"
 *   - 看实时：画面由 Face3Provider 里这台的会话渲染进来（Face3LiveSlot），通话、拍照、录制由 Face3LiveView 自己放；
 *     几张卡片可以同时看，各看各的
 *   - 左下角：高级功能入口（任何时候都在，点开是 总开关和它点亮的功能，见 Face3Services）；消息从左下往上排。
 *     没在看时这里放一份只看历史的；看实时时 Face3LiveView 把能发送的那份渲染进同一层。
 *     对话显示还是隐藏由高级功能入口右边的对话按钮定（这台设备的 textChat 设置，存在云端，见 face3Pro）
 *   - 右上角、叉的左边是全屏：在看实时或放录像时出现。全屏 = 画面框铺满整个窗口（上面的按钮都跟着），
 *     浏览器支持时同时让页面进系统全屏；APP 里没有系统全屏，铺满窗口就是全屏。
 *     画面框里的东西都渲染在一个常驻的容器里，平时挂在画面框的位置，全屏时整个挪到 body 下 ——
 *     只是挪 DOM，不重新挂载，正在放的画面、打了一半的字都不受影响
 *   - 各按钮的位置见 Face3Toolbar
 *
 * 这台的 AI 状态、文字代聊历史由画面框自己订阅 / 读取（列表上每张卡片各管各的）。
 *
 * device：这台设备（列表里的那条；还没有时详情页给 { deviceUUID, deviceName }，当作离线）
 * recording（可选）：详情页选中录像时放进来的内容（播放器和它的按钮），这时不显示播放按钮和对话
 * onStartLive（可选）：点播放、开始看实时之前回调（详情页用来停掉正在放的录像）
 * chatDock（可选）：页面里留给文字对话的一块（DOM 元素）。给了，对话就放进那里、不叠在画面上（手机的设备详情页，
 *   画面下方有空）；全屏时那一块被盖住，对话回到画面上
 * sx：画面框外形（圆角、外边距、在列里怎么伸缩）
 */
export default function Face3Frame({ device, recording = null, onStartLive, chatDock = null, sx }) {
  const { t } = useTranslation();
  const {
    isAiOn,
    toggleAi,
    beginAiChat,
    watchAiDevice,
    loadSettings,
    saveSettings,
    aiSessions,
    aiPending,
    liveSessions,
    start,
    setChatTarget,
    setChatHistory,
    listAiChat,
  } = useFace3Context();
  const deviceUUID = (device?.deviceUUID || '').toUpperCase();
  const settings = useFace3Settings(deviceUUID);
  useEffect(() => (deviceUUID ? watchAiDevice(deviceUUID) : undefined), [deviceUUID, watchAiDevice]);
  /* 这台的高级功能设置：画面框一出现就从云端读一次；页面重新显示时再读（门铃上改过的在这里跟上） */
  useEffect(() => {
    loadSettings(deviceUUID);
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadSettings(deviceUUID, true);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [deviceUUID, loadSettings]);
  /* 别的画面（另一台电脑、手机）改了这台的设置：云端通知后重读 */
  useCloudChange('face3Settings', deviceUUID, () => loadSettings(deviceUUID, true));

  /* 这台的实时会话（没在看时为 undefined）。同时在看别的台不影响这里 */
  const liveSession = deviceUUID ? liveSessions[deviceUUID] : undefined;
  const live = Boolean(liveSession);
  const aiSession = aiSessions[deviceUUID];
  const aiStopping = aiSession?.state === 'STOPPING';
  /* 文字代聊的历史（云端落库的对话文字）：一进来就读。实时画面开关、AI 会话开始或结束时重读，
     把看实时期间和 AI 自己接待时说的补进来。看实时时交给 Face3Provider，与房间里收到的合并显示 */
  const history = useFace3AiChatHistory({
    deviceId: deviceUUID,
    list: listAiChat,
    reloadKey: `${live}|${aiSession?.sessionId || ''}|${isFace3AiActive(aiSession)}`,
  });
  const chatHistory = deviceUUID && history.deviceId === deviceUUID ? history : null;
  useEffect(() => {
    if (!live) return undefined;
    setChatHistory(deviceUUID, chatHistory);
    return () => setChatHistory(deviceUUID, null);
  }, [live, deviceUUID, chatHistory, setChatHistory]);

  /* 全屏：画面框铺满窗口。进系统全屏的是整个页面而不是画面框 —— 确认框、提示条挂在 body 上，
     只让画面框全屏的话它们会看不见。按 Esc 等方式退出系统全屏时，画面框跟着还原。
     铺满窗口要挪到 body 下：留在原处的话，所在的面板（sticky 等）自成一层，怎么调 z-index 也盖不住标题栏。
     z-index 1250：在标题栏、悬浮按钮之上，确认框、提示条之下 */
  const [full, setFull] = useState(false);
  const slotRef = useRef(null);
  const [host] = useState(() => document.createElement('div'));
  /* 文字对话那一层也是常驻的容器：平时叠在画面上（挂在 host 里），页面给了 chatDock 且没全屏时挪进 chatDock。
     带 data-chat-dock 时对话换成页面里的样子（见 Face3AiChat 的 DOCKED）；叠在画面上时这一层自己不接鼠标，里面的东西才接 */
  const [chatHost] = useState(() => document.createElement('div'));
  const docked = Boolean(chatDock) && !full;
  useLayoutEffect(() => {
    host.style.cssText = full
      ? 'position:fixed;inset:0;z-index:1250;background:#2A2A2E;'
      : 'position:absolute;inset:0;';
    chatHost.style.cssText = docked
      ? 'position:absolute;inset:0;display:flex;flex-direction:column;'
      : 'position:absolute;inset:0;z-index:1;pointer-events:none;';
    chatHost.toggleAttribute('data-chat-dock', docked);
    /* 挪动会丢两样东西，挪完补回来：
       正在放的画面可能被浏览器暂停 —— 挪之前在放的补一次 play（用户自己暂停的不动）；
       消息那一列的滚动位置会归零（跳到最旧的一句）—— 按"最下面一句下方还藏着多少"还原，画面框变大变小，底边都停在原来那句 */
    const playing = [...host.querySelectorAll('video')].filter((video) => !video.paused);
    const logs = [host, chatHost]
      .flatMap((el) => [...el.querySelectorAll('[role="log"]')])
      .map((log) => [log, log.scrollHeight - log.scrollTop - log.clientHeight]);
    (full ? document.body : slotRef.current).appendChild(host);
    (docked ? chatDock : host).appendChild(chatHost);
    playing.forEach((video) => video.play().catch(() => {}));
    logs.forEach(([log, below]) => {
      log.scrollTop = log.scrollHeight - log.clientHeight - below;
    });
  }, [full, host, chatHost, chatDock, docked]);
  /* 卸载时带走容器。和上面同为 layout effect：两者的清理、重跑顺序才是固定的（先摘、后挂） */
  useLayoutEffect(
    () => () => {
      host.remove();
      chatHost.remove();
    },
    [host, chatHost]
  );
  /* 看实时时，对话由 Face3LiveView 渲染进这一层 */
  useEffect(() => {
    if (!live) return undefined;
    setChatTarget(deviceUUID, chatHost);
    return () => setChatTarget(deviceUUID, null);
  }, [live, deviceUUID, chatHost, setChatTarget]);
  /* APP 里按系统返回键：先退出全屏，而不是离开页面或退出 APP */
  useAppLayer(full, () => setFull(false));
  const toggleFull = () => {
    if (full) {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    } else document.documentElement.requestFullscreen?.()?.catch(() => {});
    setFull(!full);
  };
  useEffect(() => {
    if (!full) return undefined;
    const onChange = () => !document.fullscreenElement && setFull(false);
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    };
  }, [full]);

  /* 在线状态来自 Face3 列表；列表里还没有这台时当作离线，不给开实时 */
  const online = device?.stateInfo?.wm2State === true;
  const lastSeenAt = Number(device?.stateInfo?.lastSeenAt) || 0;
  /* 不自动开实时：开实时要唤醒设备（耗电、计费），等用户点 */
  const startLive = () => {
    onStartLive?.();
    start(device, selectFace3Protocol({ proEnabled: isFace3ProOn(deviceUUID) }));
  };

  /* 没在看实时时点对话的输入框：先开实时，后面请 AI 进房间、等它就绪由 Face3Provider 接着走 */
  const beginChat = () => {
    beginAiChat(device);
    startLive();
  };

  const renderContent = () => {
    if (live) return <Face3LiveSlot key={liveSession.id} deviceUUID={deviceUUID} />;
    if (recording) return recording;
    /* 什么都没播：Vision logo 下面是播放按钮；离线时换成"离线 · 多久以前" */
    return (
      <Box
        sx={{
          position: 'absolute',
          inset: 0,
          /* 在文字代聊那一层之上：播放按钮不被消息挡住；空白处不接鼠标，消息仍然能滚 */
          zIndex: 2,
          pointerEvents: 'none',
          '& > *': { pointerEvents: 'auto' },
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '16px',
        }}
      >
        <Box sx={{ display: 'flex', color: online ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.22)' }}>
          <VisionIcon width={48} height={48} />
        </Box>
        {online ? (
          <Face3PlayButton onClick={startLive} label={t('face3.watchLive')} />
        ) : (
          <Typography sx={{ fontSize: 14, color: 'rgba(255,255,255,0.6)' }}>
            {lastSeenAt > 0 ? `${t('face3.offline')} · ${relativeTime(t, lastSeenAt)}` : t('face3.offline')}
          </Typography>
        )}
      </Box>
    );
  };

  return (
    <>
      <Box
        ref={slotRef}
        sx={{ position: 'relative', aspectRatio: '16 / 9', bgcolor: '#2A2A2E', overflow: 'hidden', ...sx }}
      />
      {/* The content is drawn into host (a node placed in the slot, or on the whole page when full screen). */}
      {device &&
        createPortal(
          <>
            {renderContent()}
            {/* 文字代聊（消息、输入框）在 chatHost 那一层。看实时时由 Face3LiveView 渲染进去（AI 就绪才能发送），
              没在看时放一份看历史的，点它的输入框就开实时并请 AI 进来。
              叠在画面上时放录像不显示（对话是实时的事，也免得挡住进度条）；放在页面里挡不到，照常显示 */}
            {!live &&
              (!recording || docked) &&
              createPortal(
                <Face3AiChat
                  deviceUUID={deviceUUID}
                  status="notLive"
                  messages={chatHistory?.messages}
                  history={chatHistory || undefined}
                  onStart={online ? beginChat : undefined}
                />,
                chatHost
              )}
            {/* 高级功能入口：画面左下角那一排的第一个，点开是纵向排着的 总开关和它点亮的功能（AI 开关在里面）。
              任何时候都能点（没在看实时也能开着 AI 让它接待）；放录像时往上让出进度条那一行 */}
            <Box
              sx={{ position: 'absolute', left: 8, bottom: recording && !live ? 40 : 2, zIndex: 4, display: 'flex' }}
            >
              <Face3Services
                deviceUUID={deviceUUID}
                onLoad={loadSettings}
                onSave={saveSettings}
                aiOn={isAiOn(deviceUUID) && !aiStopping}
                aiPending={aiPending[deviceUUID]}
                aiStopping={aiStopping}
                aiQueued={isFace3AiQueued(aiSession)}
                onEndAi={() => toggleAi(device)}
              />
              {/* 对话按钮：高级功能点亮时才有；对话放进页面（不叠在画面上）时不需要，不显示。对话显示 / 隐藏，改的是这台的 textChat 设置；这个账号不能改时不可点 */}
              {settings.pro && !docked && (
                <ButtonBase
                  onClick={() => saveSettings(deviceUUID, { textChat: !settings.textChat })}
                  aria-label={t('face3.aiChat.title')}
                  aria-pressed={settings.textChat}
                  disabled={settings.loaded && !settings.canEdit}
                  sx={{ ...frameRoundButtonSx, ml: '8px' }}
                >
                  <TextChatLineIcon />
                </ButtonBase>
              )}
            </Box>
            {(live || recording || full) && (
              <IconButton
                onClick={toggleFull}
                aria-label={t(full ? 'face3.exitFullscreen' : 'face3.fullscreen')}
                sx={{ ...frameButtonSx, position: 'absolute', top: 0, right: 40, zIndex: 6 }}
              >
                {full ? <FullscreenExitRoundedIcon /> : <FullscreenRoundedIcon />}
              </IconButton>
            )}
            {/* 点了播放之后：出画前毫秒计时；首次出画（或出错）后定格为「本次唤醒耗时 / 未能出画 x.xxx s」，结束观看才消失 */}
            {live && liveSession.startedAt && (
              <LiveWaitBadge startedAt={liveSession.startedAt} result={liveSession.wait} />
            )}
          </>,
          host
        )}
    </>
  );
}
