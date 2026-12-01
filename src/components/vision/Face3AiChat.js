import React, { Fragment, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Avatar, Box, Button, CircularProgress, IconButton, TextField, Typography } from '@mui/material';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded';
import PersonOutlineRoundedIcon from '@mui/icons-material/PersonOutlineRounded';
import { useTranslation } from 'react-i18next';
import { ios, hairline } from '@/theme/appHomeStyle';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { AI_SAY_MAX_CHARS, countChars } from './useFace3AiChat';
import { AiBotLineIcon } from './Face3Toolbar';

/* 发送失败的原因 → 文案。没列出的（网络、超时等）一律按发送失败 */
const SAY_ERROR_TEXT = {
  BUSY: 'face3.aiChat.errBusy',
  NOT_READY: 'face3.aiChat.errNotReady',
  INVALID_TEXT: 'face3.aiChat.errInvalid',
  NOT_ALLOWED: 'face3.aiChat.errNotAllowed',
};

/* 还不能发送时输入框里的提示（status 见 Face3AiChat 的说明） */
const HINT_TEXT = {
  notLive: 'face3.aiChat.hintNotLive',
  aiOff: 'face3.aiChat.hintAiOff',
  preparing: 'face3.aiChat.hintPreparing',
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

/* 气泡：右边是主人（主题色），左边是访客（灰）和 AI（浅主题色）。每句都带头像，见 ChatAvatar */
const BUBBLE_STYLE = {
  /* 主题色底配白字，与详情页「观看实时画面」按钮一致（主题默认的 contrastText 是深色） */
  owner: { bgcolor: 'primary.main', color: 'common.white' },
  visitor: { bgcolor: ios.pressedCard, color: 'text.primary' },
  ai: { bgcolor: ios.tintFill, color: 'text.primary' },
};

const AVATAR_SIZE = 28;
/* 主人自己的头像沿用 App 里账号头像的样式（灰色渐变 + 名字首字母，深浅色下都一样） */
const OWNER_AVATAR_BG = 'linear-gradient(180deg, #A5ABB8 0%, #858994 100%)';

/** 头像：AI 是主题色机器人（与工具栏 AI 开关同一个图标），访客是普通的默认头像（淡灰），主人是账号头像（没有名字时用人形） */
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
        <AiBotLineIcon sx={{ fontSize: 18 }} />
      </Avatar>
    );
  }
  if (role === 'owner') {
    return (
      <Avatar
        role="img"
        aria-label={t('face3.aiChat.me')}
        sx={{ ...base, background: OWNER_AVATAR_BG, color: 'common.white', fontSize: 14, fontWeight: 600 }}
      >
        {initial || <PersonOutlineRoundedIcon sx={{ fontSize: 20 }} />}
      </Avatar>
    );
  }
  /* 不放内容：MUI 默认画一个实心人形，即普通头像；颜色尽量淡 */
  return (
    <Avatar
      role="img"
      aria-label={t('face3.aiChat.visitor')}
      sx={{ ...base, bgcolor: ios.fill, color: ios.tertiaryLabel }}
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
      <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: '8px', maxWidth: '82%' }}>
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
            px: '14px',
            py: '8px',
            borderRadius: '18px',
            ...(mine ? { borderBottomRightRadius: '6px' } : { borderBottomLeftRadius: '6px' }),
            ...(BUBBLE_STYLE[message.role] || BUBBLE_STYLE.visitor),
            opacity: pending ? 0.6 : 1,
            fontSize: 15,
            lineHeight: 1.4,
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
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.25, mr: 4.5 }}>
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
 * 文字代聊（微信式），常驻在详情页实时画面下方：右边是主人打的字（门铃上的 AI 替主人说出来），
 * 左边是访客说的话（AI 转写）和 AI 自己接待时说的话，三方按时间排成一条对话，隔得久或跨天时中间标出时间。
 * 只负责展示与输入；状态在 useFace3AiChat，云端历史在 useFace3AiChatHistory。看实时时由 Face3LiveView 渲染进
 * 详情页给的节点，没在看时详情页自己放一份只显示历史、不能发送的。
 *
 * status：输入区显示什么
 *   'ready'      已开始聊天、AI 已就绪 —— 可以发送（features.say 为假时只显示访客转写）
 *   'canStart'   AI 开着、实时画面已出画 —— 显示「开始聊天」，点了调 onStart
 *   'starting'   点了「开始聊天」，正在等 AI 就绪（按钮转圈）
 *   'preparing'  AI 开着但还不能开始 / 暂时不可用
 *   'aiOff'      在看实时，但这台没开 AI
 *   'notLive'    没在看实时画面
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
     （开发模式弹红屏）。重新显示时输入框重新挂载、挂载时就量好高度；在绘制前同步渲染，不闪。草稿在本组件里，不丢 */
  const rootRef = useRef(null);
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const el = rootRef.current;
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
  if (!ready) placeholder = t(HINT_TEXT[status] || HINT_TEXT.notLive);
  else if (!features.say) placeholder = t('face3.aiChat.noSay');
  const emptyText = ready && !features.say ? t('face3.aiChat.emptyListen') : t('face3.aiChat.emptySay');

  return (
    <Box ref={rootRef} sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      {ready && !features.transcript && (
        <Typography sx={{ flexShrink: 0, px: 2, pb: 1, fontSize: 12, color: 'text.secondary' }}>
          {t('face3.aiChat.noTranscript')}
        </Typography>
      )}
      <Box
        ref={listRef}
        role="log"
        aria-live="polite"
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          px: 2,
          py: 1,
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        {history?.next && (
          <Button
            size="small"
            onClick={history.loadEarlier}
            disabled={history.loadingEarlier}
            startIcon={history.loadingEarlier ? <CircularProgress size={14} color="inherit" /> : null}
            sx={{ alignSelf: 'center', flexShrink: 0, fontSize: 12 }}
          >
            {t('face3.aiChat.loadEarlier')}
          </Button>
        )}
        {history?.status === 'failed' && (
          <Box sx={{ alignSelf: 'center', display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
            <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{t('face3.aiChat.historyFailed')}</Typography>
            <Button size="small" onClick={history.retry} sx={{ minWidth: 0, px: 0.5, py: 0, fontSize: 12 }}>
              {t('face3.retry')}
            </Button>
          </Box>
        )}
        {messages.length === 0 &&
          (history?.status === 'loading' ? (
            <CircularProgress size={24} sx={{ m: 'auto' }} />
          ) : (
            <Typography sx={{ m: 'auto', px: 2, textAlign: 'center', fontSize: 14, color: 'text.secondary' }}>
              {emptyText}
            </Typography>
          ))}
        {messages.map((message, index) => (
          <Fragment key={message.id}>
            {needsTimeLabel(message, messages[index - 1]) && (
              <Typography
                sx={{ alignSelf: 'center', flexShrink: 0, fontSize: 11, fontWeight: 500, color: ios.secondaryLabel }}
              >
                {timeLabel(message.at, i18n.language)}
              </Typography>
            )}
            <Bubble message={message} ownerInitial={ownerInitial} onResend={onResend} />
          </Fragment>
        ))}
      </Box>
      {status === 'canStart' || status === 'starting' ? (
        /* 还没开始：输入区是「开始聊天」，点了先查 AI 状态、等它就绪（转圈），就绪后换成输入框 */
        <Box sx={{ flexShrink: 0, px: 2, py: 1.5, borderTop: hairline }}>
          <Button
            fullWidth
            variant="contained"
            disableElevation
            disabled={status === 'starting'}
            onClick={() => onStart?.()}
            startIcon={status === 'starting' ? <CircularProgress size={18} color="inherit" /> : null}
            sx={{
              borderRadius: '12px',
              py: '10px',
              fontSize: 15,
              fontWeight: 600,
              textTransform: 'none',
              color: 'common.white',
              '&.Mui-disabled': { bgcolor: ios.fill, color: 'text.disabled' },
            }}
          >
            {t(status === 'starting' ? 'face3.aiChat.starting' : 'face3.aiChat.start')}
          </Button>
        </Box>
      ) : (
        shown && (
          <Box
            sx={{
              flexShrink: 0,
              display: 'flex',
              alignItems: 'flex-end',
              gap: '8px',
              px: 2,
              pt: '10px',
              pb: '6px',
              borderTop: hairline,
            }}
          >
            <TextField
              value={draft}
              onChange={(event) => setDraft(limitChars(event.target.value))}
              onKeyDown={onKeyDown}
              placeholder={placeholder}
              disabled={!canType}
              multiline
              maxRows={3}
              size="small"
              fullWidth
              inputProps={{ 'aria-label': placeholder }}
              helperText={`${countChars(draft)}/${AI_SAY_MAX_CHARS}`}
              FormHelperTextProps={{ sx: { textAlign: 'right', mx: '12px', fontSize: 11, color: ios.tertiaryLabel } }}
              sx={{
                '& .MuiOutlinedInput-root': {
                  borderRadius: '18px',
                  bgcolor: ios.fill,
                  fontSize: 15,
                  lineHeight: 1.4,
                  px: '14px',
                  py: '8px',
                  '& fieldset, &.Mui-focused fieldset': { border: 0 },
                },
                '& textarea::placeholder': { color: ios.secondaryLabel, opacity: 1 },
              }}
            />
            <IconButton
              color="primary"
              onClick={submit}
              disabled={!canSend}
              aria-label={t('face3.aiChat.send')}
              sx={{
                mb: '25px',
                width: 32,
                height: 32,
                flexShrink: 0,
                bgcolor: 'primary.main',
                color: 'common.white',
                '&:hover': { bgcolor: 'primary.main' },
                '&.Mui-disabled': { bgcolor: ios.fill, color: ios.tertiaryLabel },
              }}
            >
              {sending ? (
                <CircularProgress size={18} color="inherit" />
              ) : (
                <ArrowUpwardRoundedIcon sx={{ fontSize: 20 }} />
              )}
            </IconButton>
          </Box>
        )
      )}
    </Box>
  );
}

/**
 * 看实时时把文字代聊渲染进详情页给的节点（实时画面下方）。slot 是 Face3Provider 的 aiChatSlot：
 * { target, status, onStart, history }（status 按 AI 会话、出画与房间能力算出；onStart 即「开始聊天」；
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
      history={slot.history}
      onSend={chat.send}
      onResend={chat.resend}
      onStart={slot.onStart}
    />,
    slot.target
  );
}
