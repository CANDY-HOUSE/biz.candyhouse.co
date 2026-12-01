import React, { Fragment, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Avatar, Box, Button, CircularProgress, IconButton, TextField, Typography } from '@mui/material';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import CommentOutlinedIcon from '@mui/icons-material/CommentOutlined';
import CommentsDisabledOutlinedIcon from '@mui/icons-material/CommentsDisabledOutlined';
import EditOffOutlinedIcon from '@mui/icons-material/EditOffOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded';
import PersonOutlineRoundedIcon from '@mui/icons-material/PersonOutlineRounded';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { AI_SAY_MAX_CHARS, countChars } from './useFace3AiChat';
import { AiBotLineIcon, FRAME_ROW, frameButtonSx } from './Face3Toolbar';

/* 画面上的消息显示还是隐藏：记在这台设备的浏览器 / APP 里，下次打开、切到实时再切回来都照旧。读不了存储时只管当次 */
const HIDDEN_KEY = 'bizFace3ChatHidden';
const readHidden = () => {
  try {
    return localStorage.getItem(HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
};
const saveHidden = (hidden) => {
  try {
    localStorage.setItem(HIDDEN_KEY, hidden ? '1' : '0');
  } catch {
    /* 存不了就只管当次 */
  }
};

/* 发送失败的原因 → 文案。没列出的（网络、超时等）一律按发送失败 */
const SAY_ERROR_TEXT = {
  BUSY: 'face3.aiChat.errBusy',
  NOT_READY: 'face3.aiChat.errNotReady',
  INVALID_TEXT: 'face3.aiChat.errInvalid',
  NOT_ALLOWED: 'face3.aiChat.errNotAllowed',
};

const NO_MESSAGES = [];
const NO_FEATURES = { say: false, transcript: false };

/* 两句之间隔了这么久（或跨了天、换了一场 AI 会话）就在中间标一下时间，与微信一致 */
const TIME_GAP_MS = 5 * 60 * 1000;

const sameDay = (a, b) => a.toDateString() === b.toDateString();

/** 时间标签：今天只显示时刻，今年显示月日，更早的带年份；格式随界面语言 */
function timeLabel(at, language) {
  const date = new Date(at);
  const now = new Date();
  const clock = { hour: '2-digit', minute: '2-digit' };
  let options = { year: 'numeric', month: 'numeric', day: 'numeric', ...clock };
  if (sameDay(date, now)) options = clock;
  else if (date.getFullYear() === now.getFullYear()) options = { month: 'numeric', day: 'numeric', ...clock };
  try {
    return new Intl.DateTimeFormat(language, options).format(date);
  } catch {
    return date.toLocaleString();
  }
}

const needsTimeLabel = (message, previous) =>
  Number.isFinite(message.at) &&
  (!previous ||
    !Number.isFinite(previous.at) ||
    message.at - previous.at >= TIME_GAP_MS ||
    !sameDay(new Date(message.at), new Date(previous.at)) ||
    Boolean(message.sessionId && previous.sessionId && message.sessionId !== previous.sessionId));

/* 按字符截断（emoji 等占两个 UTF-16 单元的也算一个），与 Worker 的计数一致 */
const limitChars = (value) => {
  const chars = [...value];
  return chars.length > AI_SAY_MAX_CHARS ? chars.slice(0, AI_SAY_MAX_CHARS).join('') : value;
};

/* 气泡叠在画面上（画面在两种外观下都是深色，所以颜色固定、半透明、白字）：
   右边是主人（主题色），左边是访客（深灰）和 AI（暗主题色）。每句都带头像，见 ChatAvatar */
const BUBBLE_STYLE = {
  owner: { bgcolor: 'rgba(40,174,177,0.92)' },
  visitor: { bgcolor: 'rgba(44,44,46,0.72)' },
  ai: { bgcolor: 'rgba(22,84,86,0.78)' },
};

const AVATAR_SIZE = 22;
/* 主人自己的头像沿用 App 里账号头像的样式（灰色渐变 + 名字首字母，深浅色下都一样） */
const OWNER_AVATAR_BG = 'linear-gradient(180deg, #A5ABB8 0%, #858994 100%)';

/** 头像：AI 是主题色机器人（与画面上 AI 开关同一个图标），访客是普通的默认头像（淡灰），主人是账号头像（没有名字时用人形） */
function ChatAvatar({ role, initial }) {
  const { t } = useTranslation();
  const base = { width: AVATAR_SIZE, height: AVATAR_SIZE, flexShrink: 0 };
  if (role === 'ai') {
    return (
      <Avatar
        role="img"
        aria-label={t('face3.aiChat.ai')}
        sx={{ ...base, bgcolor: 'primary.main', color: 'common.white' }}
      >
        <AiBotLineIcon sx={{ fontSize: 15 }} />
      </Avatar>
    );
  }
  if (role === 'owner') {
    return (
      <Avatar
        role="img"
        aria-label={t('face3.aiChat.me')}
        sx={{ ...base, background: OWNER_AVATAR_BG, color: 'common.white', fontSize: 12, fontWeight: 600 }}
      >
        {initial || <PersonOutlineRoundedIcon sx={{ fontSize: 16 }} />}
      </Avatar>
    );
  }
  /* 不放内容：MUI 默认画一个实心人形，即普通头像；颜色尽量淡 */
  return (
    <Avatar
      role="img"
      aria-label={t('face3.aiChat.visitor')}
      sx={{ ...base, bgcolor: 'rgba(44,44,46,0.72)', color: 'rgba(255,255,255,0.5)' }}
    />
  );
}

function Bubble({ message, ownerInitial, onResend }) {
  const { t } = useTranslation();
  const mine = message.role === 'owner';
  const ai = message.role === 'ai';
  /* 访客还没说完（转写未定稿），或 AI 这句被打断：正文后面加省略号 */
  const pending = message.role === 'visitor' && !message.final;
  const cut = ai && message.interrupted;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start' }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: '6px', maxWidth: '100%' }}>
        {!mine && <ChatAvatar role={message.role} />}
        {mine && message.status === 'sending' && (
          <CircularProgress
            size={14}
            aria-label={t('face3.aiChat.sending')}
            sx={{ flexShrink: 0, alignSelf: 'center' }}
          />
        )}
        {mine && message.status === 'failed' && (
          <ErrorOutlineRoundedIcon color="error" sx={{ fontSize: 18, flexShrink: 0, alignSelf: 'center' }} />
        )}
        <Box
          sx={{
            px: '10px',
            py: '5px',
            borderRadius: '14px',
            color: '#FFFFFF',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            ...(mine ? { borderBottomRightRadius: '6px' } : { borderBottomLeftRadius: '6px' }),
            ...(BUBBLE_STYLE[message.role] || BUBBLE_STYLE.visitor),
            opacity: pending ? 0.6 : 1,
            fontSize: 13,
            lineHeight: 1.35,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {message.text}
          {(pending || cut) && '…'}
        </Box>
        {mine && <ChatAvatar role="owner" initial={ownerInitial} />}
      </Box>
      {mine && message.status === 'failed' && (
        /* 右边让出头像的宽度，与气泡对齐 */
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.25, mr: '28px' }}>
          <Typography sx={{ fontSize: 12, color: 'error.main' }}>
            {t(SAY_ERROR_TEXT[message.reason] || 'face3.aiChat.errFailed')}
          </Typography>
          <Button size="small" onClick={() => onResend(message)} sx={{ minWidth: 0, px: 0.5, py: 0, fontSize: 12 }}>
            {t('face3.aiChat.resend')}
          </Button>
        </Box>
      )}
    </Box>
  );
}

/**
 * 文字代聊，整个叠在画面框上（渲染进画面框 Face3Frame 给的那一层）：消息像直播留言一样在左下角，
 * 左下角还有消息的显示 / 隐藏；输入框只在能用时出现，在画面底部那一行按钮的上面。
 * 右边是主人打的字（门铃上的 AI 替主人说出来），左边是访客说的话（AI 转写）和 AI 自己接待时说的话，
 * 三方按时间排成一条对话，隔得久或跨天时中间标出时间。
 * 只负责展示与输入；状态在 useFace3AiChat，云端历史在 useFace3AiChatHistory。看实时时由 Face3LiveView 渲染进
 * 画面框给的那一层，没在看时画面框自己放一份只显示历史、不能发送的。
 *
 * status：对话到了哪一步（左下角的笔和输入框据此显示）
 *   'ready'      已开始聊天、AI 已就绪 —— 可以发送（features.say 为假时只显示访客转写）
 *   'canStart'   AI 开着、实时画面已出画 —— 笔可以点，点了调 onStart
 *   'starting'   点了笔，正在等 AI 就绪（笔转圈）
 *   'preparing'  AI 开着但还不能开始（笔灰着），或已开始后 AI 暂时不可用（输入框灰着并提示）—— 由 started 区分
 *   'aiOff'      在看实时，但这台没开 AI（没有笔）
 *   'notLive'    没在看实时画面（没有笔）
 * started：已经点过笔、开始了这次对话（输入框出现；之后笔只管收起 / 展开输入框）
 * features：房间里 AI 声明的能力 { say, transcript }
 * history（可选）：云端历史的读取状态 { status, next, loadingEarlier, loadEarlier, retry }（useFace3AiChatHistory），
 *   用来在顶部显示「查看更早的消息」、加载失败时的重试
 */
export default function Face3AiChat({
  messages = NO_MESSAGES,
  features = NO_FEATURES,
  status = 'notLive',
  history,
  onSend,
  onResend,
  onStart,
  started = false,
}) {
  const { t, i18n } = useTranslation();
  /* 主人头像用账号名字（没读到资料时用登录邮箱）的首字母；匿名或都取不到时用人形图标 */
  const { gManageEmployee, gStripe, gAuth } = useContext(GlobalStateContext);
  const anonymous = Boolean(gStripe?.customerInfo?.isAnonymous);
  const profile = gManageEmployee?.currentUserProfile || {};
  const profileName = profile.name || profile.email || '';
  const [loginEmail, setLoginEmail] = useState('');
  const askedLogin = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    /* 每次挂载最多问一次登录信息，取不到就一直用人形图标 */
    if (anonymous || profileName || askedLogin.current || !gAuth?.currentUserInfo) return;
    askedLogin.current = true;
    gAuth
      .currentUserInfo()
      .then((info) => {
        if (mounted.current) setLoginEmail(info?.attributes?.email || '');
      })
      .catch(() => {});
  }, [anonymous, profileName, gAuth]);
  const ownerInitial = anonymous
    ? ''
    : String(profileName || loginEmail)
        .charAt(0)
        .toUpperCase();
  const [draft, setDraft] = useState('');
  const listRef = useRef(null);
  const ready = status === 'ready';
  const canType = ready && features.say;
  const sending = messages.some((message) => message.role === 'owner' && message.status === 'sending');
  const chars = countChars(draft.trim());
  const canSend = canType && !sending && chars > 0 && chars <= AI_SAY_MAX_CHARS;

  /* 有新消息（或同一句转写变长）就滚到底；往上翻加载了更早的消息时保持当前看到的位置不动 */
  const last = messages[messages.length - 1];
  const lastKey = last ? `${last.id}:${last.text}` : '';
  const firstId = messages[0]?.id;
  const view = useRef({ first: undefined, last: undefined, height: 0 });
  const [hidden, setHidden] = useState(readHidden);
  const toggleHidden = () => {
    saveHidden(!hidden);
    /* 重新显示时当作第一次：滚到最新的一句 */
    view.current = { first: undefined, last: undefined, height: 0 };
    setHidden(!hidden);
  };
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const before = view.current;
    if (lastKey !== before.last) el.scrollTop = el.scrollHeight;
    else if (firstId !== before.first) el.scrollTop += el.scrollHeight - before.height;
    view.current = { first: firstId, last: lastKey, height: el.scrollHeight };
  });

  /* 所在面板被 display:none 收起时（如设备详情切到别的标签）先不渲染输入框：MUI 多行输入框在收起时把高度量成 0，
     再显示时在 ResizeObserver 回调里改回来，浏览器报「ResizeObserver loop completed with undelivered notifications」
     （开发模式弹红屏）。重新显示时输入框重新挂载、挂载时就量好高度；在绘制前同步渲染，不闪。草稿在本组件里，不丢。
     量的是一个高度恒为 0 的探针，不是装输入框的那一层：输入框一出现那一层就变高，量它等于回调里改了被量者自己的
     大小，同样会报上面那个错 */
  const probeRef = useRef(null);
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const el = probeRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) flushSync(() => setShown(true));
      else setShown(false);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const submit = () => {
    if (!canSend) return;
    if (onSend?.(draft)) setDraft('');
  };

  const onKeyDown = (event) => {
    /* 输入法组字时的回车是选词，不是发送 */
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    submit();
  };

  let placeholder = t('face3.aiChat.placeholder');
  if (!ready) placeholder = t('face3.aiChat.hintPreparing');
  else if (!features.say) placeholder = t('face3.aiChat.noSay');
  const emptyText = ready && !features.say ? t('face3.aiChat.emptyListen') : t('face3.aiChat.emptySay');

  /* 在看实时、而且这台开着 AI，才谈得上对话：左下角多一个「开始聊天」的开关；点了、AI 就绪后输入框才出现 */
  const chatOn = status !== 'notLive' && status !== 'aiOff';
  const starting = status === 'starting';
  /* started 由外面给（见 face3Context）：'preparing' 有两种 —— 还没出画所以还不能开始、开始之后 AI 暂时不可用 ——
     光看 status 分不出来 */
  const canStart = status === 'canStart';
  /* 开始之后还能把输入框收起来（再点一次笔），不挡画面；再点又出来。对话本身不结束，草稿也还在 */
  const [inputClosed, setInputClosed] = useState(false);
  const inputOn = started && !inputClosed;
  const togglePen = () => {
    if (canStart) {
      setInputClosed(false);
      onStart?.();
    } else if (started) setInputClosed(!inputClosed);
  };

  return (
    <>
      <Box ref={probeRef} sx={{ height: 0 }} />

      {/* 消息：贴左下角，新的在下、旧的往上推，到顶部渐隐；往上滚可以看更早的。
          这一列自己接滚轮和手指（气泡之间的空隙也算），滚到头不带着外面的页面一起滚。
          它只占左下一块：播放按钮在正中、右边一竖排是记录按钮，都不被它挡住 */}
      {!hidden && (
        <Box
          ref={listRef}
          role="log"
          aria-live="polite"
          aria-label={t('face3.aiChat.title')}
          sx={{
            position: 'absolute',
            left: 0,
            /* 让出画面底部那一行按钮；有输入框时再让出输入框 */
            bottom: inputOn ? 84 : 36,
            /* 没在看实时时画面正中是播放按钮，消息只占左边一条，不压到它 */
            width: status === 'notLive' ? '40%' : 'min(74%, 340px)',
            maxHeight: '60%',
            overflowY: 'auto',
            scrollbarWidth: 'none',
            '&::-webkit-scrollbar': { display: 'none' },
            pl: '10px',
            pt: '32px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            pointerEvents: 'auto',
            overscrollBehavior: 'contain',
            maskImage: 'linear-gradient(to bottom, transparent 0, #000 40px)',
            WebkitMaskImage: 'linear-gradient(to bottom, transparent 0, #000 40px)',
            /* 消息少时贴底；用首个子项的上外边距顶下去，消息多了仍能滚到最上面 */
            '& > :first-of-type': { mt: 'auto' },
            color: 'rgba(255,255,255,0.75)',
            fontSize: 12,
            textShadow: '0 0 2px rgba(0,0,0,0.8)',
          }}
        >
          {history?.next && (
            <Button
              size="small"
              onClick={history.loadEarlier}
              disabled={history.loadingEarlier}
              startIcon={history.loadingEarlier ? <CircularProgress size={12} color="inherit" /> : null}
              sx={{ alignSelf: 'flex-start', flexShrink: 0, fontSize: 12, color: '#FFFFFF' }}
            >
              {t('face3.aiChat.loadEarlier')}
            </Button>
          )}
          {history?.status === 'failed' && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
              {t('face3.aiChat.historyFailed')}
              <Button size="small" onClick={history.retry} sx={{ minWidth: 0, px: 0.5, py: 0, fontSize: 12 }}>
                {t('face3.retry')}
              </Button>
            </Box>
          )}
          {messages.length === 0 &&
            (history?.status === 'loading' ? (
              <CircularProgress size={16} color="inherit" sx={{ flexShrink: 0 }} />
            ) : (
              <Box sx={{ flexShrink: 0 }}>{emptyText}</Box>
            ))}
          {messages.map((message, index) => (
            <Fragment key={message.id}>
              {needsTimeLabel(message, messages[index - 1]) && (
                <Box sx={{ flexShrink: 0, pl: '28px', fontSize: 11, fontWeight: 500 }}>
                  {timeLabel(message.at, i18n.language)}
                </Box>
              )}
              <Bubble message={message} ownerInitial={ownerInitial} onResend={onResend} />
            </Fragment>
          ))}
        </Box>
      )}

      {/* 画面左下角一排是管对话的开关。从左到右：AI（画面框放的，见 Face3Frame；它是例外，一颗醒目的胶囊）、
          消息的显示 / 隐藏、开始聊天 —— 后两个和底部正中的通话开关一个样子：只有图标，关着带斜线、开着是主题色 */}
      <IconButton
        onClick={toggleHidden}
        aria-pressed={!hidden}
        aria-label={t(hidden ? 'face3.aiChat.show' : 'face3.aiChat.hide')}
        sx={{
          ...frameButtonSx,
          position: 'absolute',
          left: FRAME_ROW.messages,
          bottom: 0,
          zIndex: 4,
          pointerEvents: 'auto',
        }}
      >
        {hidden ? <CommentsDisabledOutlinedIcon /> : <CommentOutlinedIcon />}
      </IconButton>

      {/* 笔：打字对话的开关。第一次点是开始聊天 —— 先查 AI 状态、等它就绪（转圈），就绪后输入框出现；
          之后再点是收起 / 展开输入框 */}
      {chatOn && (
        <IconButton
          onClick={togglePen}
          disabled={!canStart && !started && !starting}
          aria-pressed={inputOn}
          aria-label={t(
            starting ? 'face3.aiChat.starting' : started ? 'face3.aiChat.placeholder' : 'face3.aiChat.start'
          )}
          sx={{
            ...frameButtonSx,
            position: 'absolute',
            left: FRAME_ROW.pen,
            bottom: 0,
            zIndex: 4,
            pointerEvents: 'auto',
          }}
        >
          {starting ? (
            <CircularProgress size={18} color="inherit" />
          ) : inputOn ? (
            <EditOutlinedIcon />
          ) : (
            <EditOffOutlinedIcon />
          )}
        </IconButton>
      )}

      {/* 输入框：叠在画面底部、按钮那一行的上面；右边让出记录按钮那一竖排 */}
      {inputOn && (
        <Box
          sx={{
            position: 'absolute',
            left: 10,
            right: 46,
            bottom: 38,
            zIndex: 4,
            pointerEvents: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          {ready && !features.transcript && (
            <Box sx={{ fontSize: 11, color: 'rgba(255,255,255,0.75)', textShadow: '0 0 2px rgba(0,0,0,0.8)' }}>
              {t('face3.aiChat.noTranscript')}
            </Box>
          )}
          {shown && (
            <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: '8px' }}>
              <TextField
                value={draft}
                onChange={(event) => setDraft(limitChars(event.target.value))}
                onKeyDown={onKeyDown}
                placeholder={placeholder}
                disabled={!canType}
                multiline
                maxRows={2}
                size="small"
                fullWidth
                inputProps={{ 'aria-label': placeholder }}
                InputProps={{
                  /* 字数：输入框里的右下角 */
                  endAdornment: (
                    <Box
                      component="span"
                      sx={{
                        alignSelf: 'flex-end',
                        flexShrink: 0,
                        pl: '8px',
                        fontSize: 11,
                        color: 'rgba(255,255,255,0.5)',
                      }}
                    >
                      {countChars(draft)}/{AI_SAY_MAX_CHARS}
                    </Box>
                  ),
                }}
                sx={{
                  '& .MuiOutlinedInput-root': {
                    borderRadius: '18px',
                    bgcolor: 'rgba(44,44,46,0.72)',
                    backdropFilter: 'blur(12px)',
                    WebkitBackdropFilter: 'blur(12px)',
                    color: '#FFFFFF',
                    fontSize: 14,
                    lineHeight: 1.4,
                    px: '14px',
                    py: '8px',
                    '& fieldset, &.Mui-focused fieldset': { border: 0 },
                  },
                  '& textarea': { WebkitTextFillColor: 'currentColor' },
                  '& textarea::placeholder': { color: 'rgba(255,255,255,0.6)', opacity: 1 },
                  '& .Mui-disabled textarea': { WebkitTextFillColor: 'rgba(255,255,255,0.6)' },
                }}
              />
              <IconButton
                onClick={submit}
                disabled={!canSend}
                aria-label={t('face3.aiChat.send')}
                sx={{
                  mb: '2px',
                  width: 32,
                  height: 32,
                  flexShrink: 0,
                  bgcolor: 'primary.main',
                  color: 'common.white',
                  '&:hover': { bgcolor: 'primary.main' },
                  '&.Mui-disabled': { bgcolor: 'rgba(44,44,46,0.72)', color: 'rgba(255,255,255,0.4)' },
                }}
              >
                {sending ? (
                  <CircularProgress size={18} color="inherit" />
                ) : (
                  <ArrowUpwardRoundedIcon sx={{ fontSize: 20 }} />
                )}
              </IconButton>
            </Box>
          )}
        </Box>
      )}
    </>
  );
}

/**
 * 看实时时把文字代聊渲染进画面框给的那一层。slot 是 Face3Provider 的 aiChatSlot：
 * { target, status, started, onStart, history }（status 按 AI 会话、出画与房间能力算出；onStart 即「开始聊天」；
 * history 为这台的云端历史，消息已由 useFace3AiChat 合并进 chat.messages）。
 * @param {{ chat: ReturnType<import('./useFace3AiChat').useFace3AiChat>, slot: object | undefined }} props
 */
export function Face3AiChatPortal({ chat, slot }) {
  if (!slot?.target) return null;
  return createPortal(
    <Face3AiChat
      messages={chat.messages}
      features={chat.features}
      status={slot.status}
      started={Boolean(slot.started)}
      history={slot.history}
      onSend={chat.send}
      onResend={chat.resend}
      onStart={slot.onStart}
    />,
    slot.target
  );
}
