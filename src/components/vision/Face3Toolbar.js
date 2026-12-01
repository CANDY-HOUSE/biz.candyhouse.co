import React, { useEffect, useState } from 'react';
import { Box, ButtonBase, CircularProgress, IconButton, SvgIcon } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import { useTranslation } from 'react-i18next';
import { ios } from '@/theme/appHomeStyle';

/**
 * 画面框上的各种按钮，以及它们用到的图标和录制计时。按"操作的是什么"放：
 *   画面右侧一竖排 —— 记录：看实时是拍照、录制（Face3LiveTools），放录像是下载、删除（Face3RecordingTools）
 *   画面右上角     —— 关闭（Face3FrameClose），它左边是全屏（在 Face3Frame 里）；画面正中 —— 播放（Face3PlayButton）
 *   画面底边一行   —— 左起是对话：AI 开关（Face3AiTool）、消息的显示 / 隐藏、笔（后两个在 Face3AiChat 里）；
 *                    正中是通话：话筒、扬声器、视频对讲（在 Face3LiveView 里）。位置见 FRAME_ROW
 */

/* 画面底边那一行各按钮的 left（按钮一格 32px）：AI 胶囊在最左（left 8，宽约 81），后面依次是消息开关、笔；
   通话那组在画面正中，画面框窄到正中放不下时就接在笔的后面（call 是它最靠左能到的位置）。
   三处分在三个组件里，位置都从这里取，改一个要看另外两个 */
export const FRAME_ROW = { messages: 96, pen: 128, call: 160 };

/* ── 图标 ──────────────────────────────────────────────────────────────────
 * 细线描边风格（圆角、无填充）。MUI 自带的 Outlined 图标镜头三角等部位仍是实心的，
 * 与设计参考不符，这里自绘。颜色跟随 currentColor（按下 / 开着时由外层变主题色）。 */
const LineIcon = ({ children, ...props }) => (
  <SvgIcon viewBox="0 0 24 24" {...props}>
    <g fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </g>
  </SvgIcon>
);

/** 拍照：相机 */
const SnapshotLineIcon = () => (
  <LineIcon>
    <path d="M4.5 7.5h2.8l1.5-2h6.4l1.5 2h2.8a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5V9a1.5 1.5 0 0 1 1.5-1.5z" />
    <circle cx="12" cy="13" r="3.25" />
  </LineIcon>
);

/** 录制：通用的录制按钮（圆环 + 实心圆点） */
const RecordLineIcon = () => (
  <LineIcon>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
  </LineIcon>
);

/** AI：数字机器人头像（天线、圆角头、两侧耳朵、竖线眼睛、一字嘴）。文字代聊里 AI 的头像也用它 */
export const AiBotLineIcon = (props) => (
  <LineIcon {...props}>
    <circle cx="12" cy="2.75" r="1" />
    <path d="M12 3.75V6" />
    <rect x="4.5" y="6" width="15" height="12.5" rx="3.5" />
    <path d="M2.5 10.75v3.5M21.5 10.75v3.5" />
    <path d="M9.25 10.5v2M14.75 10.5v2M10 15.25h4" />
  </LineIcon>
);

/** 下载：向下箭头 + 托盘 */
const DownloadLineIcon = () => (
  <LineIcon>
    <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5" />
    <path d="M4 15.5V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2.5" />
  </LineIcon>
);

/** 删除：垃圾桶 */
const DeleteLineIcon = () => (
  <LineIcon>
    <path d="M4 7h16M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2" />
    <path d="M6 7l1 12a1.5 1.5 0 0 0 1.5 1.4h7A1.5 1.5 0 0 0 17 19l1-12M10 11v6M14 11v6" />
  </LineIcon>
);

/* ── 录制计时 ────────────────────────────────────────────────────────────── */

const formatElapsed = (ms) => {
  const seconds = Math.floor(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
};

/**
 * 录制计时 mm:ss（画面正上方的 REC 用）。
 * 自己计时、自己刷新：只重渲这一小段文字，不带着整个实时画面组件重渲。
 * 每次在录制时长跨过整秒时刷新 —— 每秒只渲染一次。
 */
export function RecordingClock({ startedAt }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      timer = setTimeout(tick, 1000 - ((current - startedAt) % 1000));
    };
    tick();
    return () => clearTimeout(timer);
  }, [startedAt]);
  return formatElapsed(Math.max(0, now - startedAt));
}

/* ── 工具 ────────────────────────────────────────────────────────────────── */

/* 同一个工具两次按下间隔不到这么久，后一次不算（防连点：开始录制马上又停、对讲开了又关） */
const TOOL_PRESS_GAP_MS = 1000;

/** 防连点：上次按下的时刻记在按钮元素上（data-pressed-at），不为它挂钩子。画面上的视频对讲开关也用它 */
export const guardPress = (onClick) => (event) => {
  const button = event.currentTarget;
  const now = Date.now();
  if (now - Number(button.dataset.pressedAt || 0) < TOOL_PRESS_GAP_MS) return;
  button.dataset.pressedAt = String(now);
  onClick?.(event);
};

/**
 * 画面框正中的播放按钮：没在看时点它开始看实时，下面标着"● LIVE"（与出画后画面正上方的标签同一个样子）。
 * 画面框在两种外观下都是深色，所以颜色固定
 */
export const Face3PlayButton = ({ onClick, label }) => (
  <ButtonBase
    onClick={onClick}
    aria-label={label}
    sx={{
      flexDirection: 'column',
      gap: '10px',
      color: '#FFFFFF',
      '&:active .face3-play': { transform: 'scale(0.9)' },
    }}
  >
    <Box
      className="face3-play"
      sx={{
        width: 60,
        height: 60,
        borderRadius: '50%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: 'rgba(255,255,255,0.22)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        transition: `transform 0.2s ${ios.spring}`,
      }}
    >
      <PlayArrowRoundedIcon sx={{ fontSize: 36 }} />
    </Box>
    <Box
      component="span"
      sx={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: 11, fontWeight: 700, letterSpacing: '0.08em' }}
    >
      <Box component="span" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: '#FF3B30' }} />
      LIVE
    </Box>
  </ButtonBase>
);

/**
 * 画面框右上角的叉：结束正在看的内容（实时或录像），回到默认画面。两处用同一个，位置和样子一致。
 * 半透明深色圆底 + 白色粗叉（系统相册、相机里关闭按钮的样子），亮、暗画面上都看得清。
 * 与左上角画质标签、正上方 LIVE 同一条中线；看得见的圆只有 24px，可点范围用 ::after 向外扩到 44px
 */
export const Face3FrameClose = ({ onClick, label }) => (
  <IconButton
    onClick={onClick}
    aria-label={label}
    sx={{
      position: 'absolute',
      top: 16,
      right: 8,
      transform: 'translateY(-50%)',
      zIndex: 6,
      width: 24,
      height: 24,
      p: 0,
      color: '#FFFFFF',
      bgcolor: 'rgba(0,0,0,0.45)',
      backdropFilter: 'blur(20px)',
      WebkitBackdropFilter: 'blur(20px)',
      '&:hover': { bgcolor: 'rgba(0,0,0,0.45)' },
      '&::after': { content: '""', position: 'absolute', inset: -10 },
    }}
  >
    <CloseRoundedIcon sx={{ fontSize: 16, stroke: 'currentColor', strokeWidth: 1 }} />
  </IconButton>
);

/** 画面上的小按钮：无底色、白色图标，靠阴影在亮、暗画面上都看得清；开着 / 进行中是主题色 */
export const frameButtonSx = {
  width: 32,
  height: 32,
  color: '#FFFFFF',
  '& .MuiSvgIcon-root': { fontSize: 22 },
  filter: 'drop-shadow(0 0 2px rgba(0,0,0,0.8))',
  '&:hover': { bgcolor: 'transparent' },
  '&[aria-pressed="true"]': { color: 'primary.main' },
  '&.Mui-disabled': { color: 'rgba(255,255,255,0.4)' },
};

/** 画面右侧的一竖排（记录类的按钮），上下居中 */
const FrameTools = ({ children }) => (
  <Box
    sx={{
      position: 'absolute',
      right: 4,
      top: '50%',
      transform: 'translateY(-50%)',
      zIndex: 4,
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
    }}
  >
    {children}
  </Box>
);

const FrameTool = ({ icon, label, active, disabled, onClick }) => (
  <IconButton
    aria-label={label}
    aria-pressed={Boolean(active)}
    disabled={disabled}
    onClick={guardPress(onClick)}
    sx={frameButtonSx}
  >
    {icon}
  </IconButton>
);

/**
 * 看实时时的记录按钮：拍照、录制。出画后才显示（由 Face3LiveView 放）。
 * recordStartedAt：录制开始的时刻（ms），0 = 没在录。录了多久显示在画面正上方的 REC 计时里
 */
export function Face3LiveTools({
  snapshotBusy = false,
  onSnapshot,
  recordStartedAt = 0,
  recordSaving = false,
  onRecord,
}) {
  const { t } = useTranslation();
  const recording = recordStartedAt > 0;
  return (
    <FrameTools>
      {/* 拍照：截图、保存的这一小段时间亮起 */}
      <FrameTool label={t('face3.snapshot')} active={snapshotBusy} onClick={onSnapshot} icon={<SnapshotLineIcon />} />
      {/* 录制：录制中（及停止后保存的片刻）亮起；再按一次停止并保存 */}
      <FrameTool
        label={t(recording ? 'face3.recordStop' : 'face3.record')}
        active={recording || recordSaving}
        onClick={onRecord}
        icon={<RecordLineIcon />}
      />
    </FrameTools>
  );
}

/**
 * 放录像时的记录按钮：下载、删除（由详情页放，位置与看实时时的拍照、录制相同）。
 *   下载 —— 播放地址取到后可用，下载中亮起
 *   删除 —— 访客（只能看）置灰；按下先确认，删除中亮起
 */
export function Face3RecordingTools({
  canDownload = false,
  downloading = false,
  onDownload,
  canDelete = false,
  deleting = false,
  onDelete,
}) {
  const { t } = useTranslation();
  return (
    <FrameTools>
      <FrameTool
        label={t('face3.recordings.download')}
        active={downloading}
        disabled={!canDownload}
        onClick={onDownload}
        icon={<DownloadLineIcon />}
      />
      <FrameTool
        label={t('face3.recordings.delete')}
        active={deleting}
        disabled={!canDelete}
        onClick={onDelete}
        icon={<DeleteLineIcon />}
      />
    </FrameTools>
  );
}

/**
 * AI 开关：画面左下角第一个。它是例外，要醒目 —— 别的开关只有图标，它是一颗带底色的胶囊：机器人 + "AI" + 小开关。
 * 关着是半透明深色底，开着整颗是主题色；正在开 / 关时图标换成转圈。宽度固定（文字始终是 AI，状态写在 aria-label 里），
 * 右边的开关才好挨着它排。排队中（没有空闲的 AI）显示为开、可点：关掉即取消排队。
 */
export function Face3AiTool({ on = false, pending = false, stopping = false, queued = false, onToggle }) {
  const { t } = useTranslation();
  const label = stopping
    ? 'face3.ai.stopping'
    : pending
      ? 'face3.ai.updating'
      : queued
        ? 'face3.ai.queued'
        : 'face3.ai.label';
  return (
    <ButtonBase
      onClick={guardPress(onToggle)}
      disabled={pending || stopping}
      aria-pressed={on}
      aria-label={t(label)}
      sx={{
        height: 28,
        px: '8px',
        gap: '5px',
        borderRadius: 999,
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: 700,
        bgcolor: on ? 'primary.main' : 'rgba(0,0,0,0.5)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        transition: 'background-color 150ms',
        '& .MuiSvgIcon-root': { fontSize: 20 },
        '&.Mui-disabled': { opacity: 0.7 },
      }}
    >
      {pending || stopping ? <CircularProgress size={16} color="inherit" sx={{ m: '2px' }} /> : <AiBotLineIcon />}
      AI
      {/* 小开关只是样子：整颗胶囊就是开关，状态由 aria-pressed 告诉读屏 */}
      <Box
        component="span"
        aria-hidden="true"
        sx={{
          position: 'relative',
          width: 22,
          height: 12,
          borderRadius: 6,
          bgcolor: 'rgba(255,255,255,0.35)',
          '&::after': {
            content: '""',
            position: 'absolute',
            top: 2,
            left: on ? 12 : 2,
            width: 8,
            height: 8,
            borderRadius: '50%',
            bgcolor: '#FFFFFF',
            transition: 'left 150ms',
          },
        }}
      />
    </ButtonBase>
  );
}
