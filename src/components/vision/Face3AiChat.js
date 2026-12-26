import React, { Fragment, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import {
  Avatar,
  Box,
  Button,
  ButtonBase,
  CircularProgress,
  IconButton,
  Skeleton,
  TextField,
  Typography,
} from '@mui/material';
import { keyframes } from '@mui/system';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded';
import PersonOutlineRoundedIcon from '@mui/icons-material/PersonOutlineRounded';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { AI_SAY_MAX_CHARS, countChars } from './useFace3AiChat';
import { AiBotLineIcon } from './Face3Toolbar';
import { useFace3Settings } from './face3Pro';
import { ios } from '@/theme/appHomeStyle';
import { withFailureReason } from '@/services/operationFailure';

/* 发送失败的原因 → 文案。没列出的（网络、超时等）一律按发送失败 */
const SAY_ERROR_TEXT = {
  BUSY: 'face3.aiChat.errBusy',
  NOT_READY: 'face3.aiChat.errNotReady',
  INVALID_TEXT: 'face3.aiChat.errInvalid',
  NOT_ALLOWED: 'face3.aiChat.errNotAllowed',
  TAKEN_OVER: 'face3.aiChat.takenOver',
};

const NO_MESSAGES = [];
const NO_FEATURES = { say: false, transcript: false, takeover: false };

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

/* 对话放在哪由画面框定（见 Face3Frame）：平时叠在画面上；手机的设备详情页里画面下方有空，就放进页面（那一层带
   data-chat-dock）。下面每处样式先写叠在画面上的样子，再在 [DOCKED] 里写放进页面时的不同：位置改为顺着往下排，
   颜色改用页面的（跟随深浅色），不再需要毛玻璃和文字阴影 */
const DOCKED = '[data-chat-dock] &';
const PLAIN = { backdropFilter: 'none', WebkitBackdropFilter: 'none' };

/* 气泡叠在画面上时（画面在两种外观下都是深色）颜色固定、半透明、白字：
   右边是主人（主题色），左边是访客（深灰）和 AI（暗主题色）。每句都带头像，见 ChatAvatar */
const BUBBLE_STYLE = {
  owner: { bgcolor: 'rgba(40,174,177,0.92)', [DOCKED]: { ...PLAIN, bgcolor: 'primary.main' } },
  visitor: { bgcolor: 'rgba(44,44,46,0.72)', [DOCKED]: { ...PLAIN, bgcolor: ios.fill, color: 'text.primary' } },
  ai: { bgcolor: 'rgba(22,84,86,0.78)', [DOCKED]: { ...PLAIN, bgcolor: ios.tintFill, color: 'text.primary' } },
};

/* 打字和 AI 接管共用一个输入框：外框、发送键、切换按钮的位置和大小都不变，只有里面的内容和底色淡入淡出 */
const FADE = '200ms ease';
const blink = keyframes`0%, 60%, 100% { opacity: 0.25; } 30% { opacity: 1; }`;

/* 输入框里最右边的按钮：打字时是「AI 接管」，接管中是「换回打字」。两个名称叠在一起，宽度按长的算，切换时按钮不变宽窄 */
const SwitchButton = ({ takeover, disabled, onClick }) => {
  const { t } = useTranslation();
  const labels = [t('face3.aiChat.takeover'), t('face3.aiChat.backToTyping')];
  return (
    <ButtonBase
      onClick={onClick}
      disabled={disabled}
      aria-label={labels[takeover ? 1 : 0]}
      sx={{
        display: 'grid',
        flexShrink: 0,
        alignSelf: 'flex-end',
        height: 28,
        mr: '5px',
        mb: '5px',
        px: '8px',
        borderRadius: '14px',
        fontSize: 12,
        fontWeight: 500,
        whiteSpace: 'nowrap',
        color: '#FFFFFF',
        bgcolor: 'rgba(255,255,255,0.18)',
        /* 切换通常很快，等久了才变淡，免得闪一下 */
        '&.Mui-disabled': { opacity: 0.5, transition: 'opacity 200ms ease 800ms' },
        [DOCKED]: { color: 'primary.main', bgcolor: ios.tintFill },
      }}
    >
      {labels.map((label, index) => (
        <Box
          key={label}
          component="span"
          sx={{ gridArea: '1 / 1', opacity: index === (takeover ? 1 : 0) ? 1 : 0, transition: `opacity ${FADE}` }}
        >
          {label}
        </Box>
      ))}
    </ButtonBase>
  );
};

/* AI 接管中：盖在输入框的文字上，三个点轮流亮表示 AI 正在应答 */
const TakenOverStatus = ({ on }) => {
  const { t } = useTranslation();
  return (
    <Box
      aria-hidden={!on}
      sx={{
        position: 'absolute',
        inset: 0,
        pl: '14px',
        pr: '6px',
        display: 'flex',
        alignItems: 'center',
        pointerEvents: 'none',
        color: '#FFFFFF',
        fontSize: 15,
        opacity: on ? 1 : 0,
        transition: `opacity ${FADE}`,
        [DOCKED]: { color: 'primary.main' },
      }}
    >
      <AiBotLineIcon sx={{ fontSize: 18, mr: '6px', flexShrink: 0 }} />
      <Box
        component="span"
        role="status"
        sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500 }}
      >
        {t('face3.aiChat.takenOver')}
      </Box>
      <Box component="span" aria-hidden sx={{ display: 'inline-flex', gap: '3px', ml: '6px', flexShrink: 0 }}>
        {[0, 1, 2].map((index) => (
          <Box
            key={index}
            component="span"
            sx={{
              width: 4,
              height: 4,
              borderRadius: '50%',
              bgcolor: 'currentColor',
              animation: `${blink} 1.2s ${index * 0.2}s infinite`,
              '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
            }}
          />
        ))}
      </Box>
    </Box>
  );
};

const AVATAR_SIZE = 22;
const BUBBLE_HEIGHT = 28; // 一行字的气泡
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
      sx={{
        ...base,
        bgcolor: 'rgba(44,44,46,0.72)',
        color: 'rgba(255,255,255,0.5)',
        [DOCKED]: { bgcolor: ios.fill, color: ios.tertiaryLabel },
      }}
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
            {withFailureReason(t(SAY_ERROR_TEXT[message.reason] || 'face3.aiChat.errFailed'), message.detail)}
          </Typography>
          <Button size="small" onClick={() => onResend(message)} sx={{ minWidth: 0, px: 0.5, py: 0, fontSize: 12 }}>
            {t('face3.aiChat.resend')}
          </Button>
        </Box>
      )}
    </Box>
  );
}

/* 还没读到的消息：与气泡同高的灰条，让出头像的宽度，读到后原地换成消息。
   颜色只比背景稍微突出：叠在画面上时用浅色，放进页面时用页面的灰 */
const BubbleSkeleton = ({ mine = false, width }) => (
  <Skeleton
    animation="wave"
    variant="rectangular"
    width={width}
    height={BUBBLE_HEIGHT}
    sx={{
      flexShrink: 0,
      alignSelf: mine ? 'flex-end' : 'flex-start',
      mx: '28px',
      borderRadius: '14px',
      [mine ? 'borderBottomRightRadius' : 'borderBottomLeftRadius']: '6px',
      bgcolor: 'rgba(255,255,255,0.08)',
      /* 默认等 0.5 秒才开始扫，读得快时就看不到了 */
      '&::after': {
        background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.08), transparent)',
        animationDelay: '0s',
        animationDuration: '1.5s',
      },
      [DOCKED]: { bgcolor: ios.pressed },
    }}
  />
);
const HISTORY_SKELETON = [{ width: '56%' }, { width: '42%', mine: true }, { width: '50%' }];

/**
 * 文字代聊，渲染进画面框 Face3Frame 给的那一层：平时整个叠在画面框上，消息像直播留言一样在左下角；
 * 手机的设备详情页里放在画面下方的页面里（见 DOCKED），
 * 显示 / 隐藏的开关在高级功能的列表里（见 Face3Services）；输入框是对话的一部分，谈得上对话时接在消息下面（没有单独的开关）。
 * 右边是主人打的字（门铃上的 AI 替主人说出来），左边是访客说的话（AI 转写）和 AI 自己接待时说的话，
 * 三方按时间排成一条对话，隔得久或跨天时中间标出时间。
 * 只负责展示与输入；状态在 useFace3AiChat，云端历史在 useFace3AiChatHistory。看实时时由 Face3LiveView 渲染进
 * 画面框给的那一层，没在看时画面框自己放一份只显示历史、不能发送的。
 *
 * status：对话到了哪一步（输入框据此显示）
 *   'ready'      已开始聊天、AI 已就绪 —— 可以发送（features.say 为假时只显示访客转写）
 *   'starting'   点了输入框，正在路上：开实时、把 AI 请进房间、等它就绪（发送键转圈）
 *   'preparing'  已开始后 AI 暂时不可用（输入框灰着并提示）；还没开始时同下面三种
 *   'canStart'   AI 开着、实时画面已出画
 *   'aiOff'      在看实时，但这台没开 AI
 *   'notLive'    没在看实时画面
 *   后四种只要还没开始（started 为假），输入框都可以点：点了调 onStart，由外面一路走到 ready（见 face3Context 的 beginAiChat）
 * started：已经点过输入框、开始了这次对话
 * onStart（可选）：点输入框时调；不给就不能点（如设备离线）
 * onEnd（可选）：点发送键右边的「结束」时调 —— 通知 AI 结束对聊（退出房间），输入框回到没开始的样子，之后只看文字。
 *   转圈中、已开始时才有这个按钮
 * features：房间里 AI 声明的能力 { say, transcript, takeover }。takeover 为真是 AI 接管（它来应答访客，不能打字），
 *   为假是你打字、它只负责念
 * onTakeover(on)：点输入框里的「AI 接管」、接管中的「换回打字」时调；takeoverPending：正在切换
 * deviceUUID：哪台设备的对话（显示与否看这台的高级功能设置，见 face3Pro）
 * history（可选）：云端历史的读取状态 { status, next, loadingEarlier, loadEarlier, retry }（useFace3AiChatHistory），
 *   用来在顶部显示「查看更早的消息」、加载失败时的重试；还没读完时显示骨架屏（没给也按还没读完：外面马上就会读）
 */
export default function Face3AiChat({
  messages = NO_MESSAGES,
  features = NO_FEATURES,
  status = 'notLive',
  history,
  onSend,
  onResend,
  onStart,
  onEnd,
  onTakeover,
  takeoverPending = false,
  started = false,
  deviceUUID,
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
  const takenOver = started && features.takeover;
  const canType = ready && features.say && !takenOver;
  const sending = messages.some((message) => message.role === 'owner' && message.status === 'sending');
  const chars = countChars(draft.trim());
  const nearLimit = countChars(draft) >= AI_SAY_MAX_CHARS - 20;
  const canSend = canType && !sending && chars > 0 && chars <= AI_SAY_MAX_CHARS;

  /* 有新消息（或同一句转写变长）就滚到底；往上翻加载了更早的消息时保持当前看到的位置不动 */
  const last = messages[messages.length - 1];
  const lastKey = last ? `${last.id}:${last.text}` : '';
  const firstId = messages[0]?.id;
  const view = useRef({ first: undefined, last: undefined, height: 0 });
  /* 显示还是隐藏由高级功能列表里的开关定（见 face3Pro）。重新显示时当作第一次：滚到最新的一句 */
  const { pro, textChat } = useFace3Settings(deviceUUID);
  /* 对话放进页面时（外层带 data-chat-dock，由 Face3Frame 定）不挡画面，一直显示，不看 textChat */
  const [docked, setDocked] = useState(false);
  const hidden = !textChat && !docked;
  const wasHidden = useRef(hidden);
  if (wasHidden.current !== hidden) {
    wasHidden.current = hidden;
    if (!hidden) view.current = { first: undefined, last: undefined, height: 0 };
  }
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
  useLayoutEffect(() => {
    const layer = probeRef.current?.parentElement;
    if (!layer || typeof MutationObserver === 'undefined') return undefined;
    const read = () => setDocked(layer.hasAttribute('data-chat-dock'));
    read();
    const observer = new MutationObserver(read);
    observer.observe(layer, { attributes: true, attributeFilter: ['data-chat-dock'] });
    return () => observer.disconnect();
  }, []);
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
  if (status === 'starting') placeholder = t('face3.aiChat.starting');
  else if (!ready && !started) placeholder = t('face3.aiChat.start');
  else if (!ready) placeholder = t('face3.aiChat.hintPreparing');
  else if (!features.say) placeholder = t('face3.aiChat.noSay');
  const emptyText = ready && !features.say ? t('face3.aiChat.emptyListen') : t('face3.aiChat.emptySay');

  const historyRead = history?.status === 'ready' || history?.status === 'failed';

  const starting = status === 'starting';
  const canSwitch = started && ready;
  const aiAnswering = canSwitch && features.takeover;
  /* 可以打字、或刚切给 AI 时都用多行：切换时还是同一个输入框，不重新出现 */
  const multiline = ready && features.say;
  /* 整个对话（消息、输入框）都是高级功能的一项（文字对话，见 face3Pro）：没点亮时什么都不显示。
     输入框是对话的一部分：对话显示着它就在消息下面，不另设开关（隐藏对话时一起收起，草稿还在）。
     打字要靠房间里的 AI 替你说，所以还没开始时它是只读的（不能置灰 —— 置灰的输入框不收点击）：
     点它或光标落进去，外面就去开实时、把 AI 请进房间，期间发送键转圈，AI 就绪后光标自动落进去 */
  const inputOn = pro && !hidden;
  const inputRef = useRef(null);
  /* 提示文字一行放不下时：先把字缩小（最小 12px）；还放不下才换成两行小字（8–10px）。
     换行的只是提示文字，输入框永远是一行的高度。输入框宽度变了就重算 */
  const [hint, setHint] = useState(null);
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const pen = document.createElement('canvas').getContext('2d');
    if (!pen) return undefined;
    const observer = new ResizeObserver(() => {
      const style = getComputedStyle(el);
      pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const need = pen.measureText(placeholder).width + (parseFloat(style.letterSpacing) || 0) * placeholder.length;
      const room = el.clientWidth;
      const base = parseFloat(style.fontSize);
      const oneLine = Math.floor((base * room) / need);
      let next = null;
      if (room > 0 && need > room) {
        next =
          oneLine >= 12
            ? { fontSize: oneLine, whiteSpace: 'nowrap' }
            : {
                fontSize: Math.min(10, Math.max(8, Math.floor((base * room * 1.8) / need))),
                lineHeight: `${el.clientHeight / 2}px`,
              };
      }
      setHint((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [placeholder, multiline, shown, inputOn]);
  const wantFocus = useRef(false);
  const canBegin = Boolean(onStart) && !started && !starting && !ready;
  /* 发送按钮：对聊就绪后（或正在开始、转圈时）才有。还没开始时不摆一个点不了的按钮；
     AI 接管时按钮留着（禁用），换回打字时还是同一个 */
  const sendOn = (ready && features.say) || starting;
  const startChat = () => {
    if (!canBegin) return;
    wantFocus.current = true;
    onStart();
  };
  /* 没在看实时时点的是画面框自己那一份输入框，开了实时换成这一份：见到转圈就当作点过，就绪后一样落光标 */
  useEffect(() => {
    if (starting) wantFocus.current = true;
  }, [starting]);
  useEffect(() => {
    if (!canType || !wantFocus.current) return;
    wantFocus.current = false;
    inputRef.current?.focus();
  }, [canType]);

  return (
    <>
      <Box ref={probeRef} sx={{ height: 0 }} />

      {/* 消息：贴左下角，新的在下、旧的往上推，到顶部渐隐；往上滚可以看更早的。
          这一列自己接滚轮和手指（气泡之间的空隙也算），滚到头不带着外面的页面一起滚。
          它只占左下一块：播放按钮在正中、右边一竖排是记录按钮，都不被它挡住 */}
      {/* 放进页面时的小标题（与上面"事件录像"的小标题同一个样子）；叠在画面上时不显示 */}
      {pro && !hidden && (
        <Typography
          component="h2"
          sx={{
            display: 'none',
            [DOCKED]: { display: 'block' },
            flexShrink: 0,
            px: '16px',
            fontSize: 13,
            fontWeight: 500,
            lineHeight: '32px',
            color: ios.secondaryLabel,
          }}
        >
          {t('face3.aiChat.title')}
        </Typography>
      )}

      {/* 消息和输入框排成一列，贴在画面底部按钮那一行的上面：输入框多高，消息就让多高，两者间距固定。
          放进页面时这一层不参与排版 */}
      <Box
        sx={{
          position: 'absolute',
          left: 0,
          bottom: 38,
          /* 消息和输入框同宽。没在看实时时画面正中是播放按钮，这一列只占左边一条，不压到它 */
          width: status === 'notLive' ? '40%' : 'min(74%, 340px)',
          maxHeight: 'calc(100% - 38px)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          pointerEvents: 'none',
          [DOCKED]: { display: 'contents' },
        }}
      >
        {pro && !hidden && (
          <Box
            ref={listRef}
            role="log"
            aria-live="polite"
            aria-label={t('face3.aiChat.title')}
            aria-busy={!historyRead || Boolean(history.loadingEarlier)}
            sx={{
              flex: '0 1 auto',
              minHeight: 0,
              /* 底边贴着输入框，滚动时消息切在输入框上沿，不切在半空。最新一句和输入框之间的空隙放在里面。
                 上下两边都留一小段渐隐，宽度等于空隙，停着的那一句不会变淡 */
              pb: '12px',
              width: '100%',
              /* 一直排到画面框的顶边：停在半空会像被切了一刀。顶边留一小段渐隐 */
              overflowY: 'auto',
              scrollbarWidth: 'none',
              '&::-webkit-scrollbar': { display: 'none' },
              pl: '10px',
              pt: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              pointerEvents: 'auto',
              overscrollBehavior: 'contain',
              maskImage:
                'linear-gradient(to bottom, transparent 0, #000 12px, #000 calc(100% - 12px), transparent 100%)',
              WebkitMaskImage:
                'linear-gradient(to bottom, transparent 0, #000 12px, #000 calc(100% - 12px), transparent 100%)',
              /* 消息少时贴底；用首个子项的上外边距顶下去，消息多了仍能滚到最上面 */
              '& > :first-of-type': { mt: 'auto' },
              color: 'rgba(255,255,255,0.75)',
              fontSize: 12,
              textShadow: '0 0 2px rgba(0,0,0,0.8)',
              /* 放进页面：占满小标题和输入框之间的高度；
               右边让出全局 AI 助手的悬浮按钮（右 16px、宽 56px），最新的几句不被它盖住 */
              [DOCKED]: {
                position: 'static',
                flex: '1 1 0',
                minHeight: 0,
                width: 'auto',
                maxHeight: 'none',
                pl: '16px',
                pr: '80px',
                pt: '4px',
                pb: '8px',
                maskImage: 'none',
                WebkitMaskImage: 'none',
                color: ios.secondaryLabel,
                textShadow: 'none',
              },
            }}
          >
            {history?.loadingEarlier && <BubbleSkeleton {...HISTORY_SKELETON[0]} />}
            {history?.next && !history.loadingEarlier && (
              <Button
                size="small"
                onClick={history.loadEarlier}
                sx={{
                  alignSelf: 'flex-start',
                  flexShrink: 0,
                  height: BUBBLE_HEIGHT,
                  fontSize: 12,
                  color: '#FFFFFF',
                  [DOCKED]: { color: 'primary.main' },
                }}
              >
                {t('face3.aiChat.loadEarlier')}
              </Button>
            )}
            {history?.earlierFailed && (
              <Box sx={{ flexShrink: 0 }}>
                {withFailureReason(t('face3.aiChat.historyFailed'), history.earlierFailed)}
              </Box>
            )}
            {history?.status === 'failed' && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
                {withFailureReason(t('face3.aiChat.historyFailed'), history.reason)}
                <Button size="small" onClick={history.retry} sx={{ minWidth: 0, px: 0.5, py: 0, fontSize: 12 }}>
                  {t('bizui.common.retry')}
                </Button>
              </Box>
            )}
            {messages.length === 0 &&
              (historyRead ? (
                <Box sx={{ flexShrink: 0 }}>{emptyText}</Box>
              ) : (
                HISTORY_SKELETON.map((bubble, index) => <BubbleSkeleton key={index} {...bubble} />)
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

        {/* 输入框：接在消息那一列的下面、与它同宽，在画面底部按钮那一行的上面。还没开始时整块可点（开始聊天） */}
        {inputOn && (
          <Box
            sx={{
              position: 'relative',
              flexShrink: 0,
              ml: '10px',
              /* 输入框本身和消息同宽，发送按钮（32px + 间距 8px）在它右边 */
              width: sendOn ? 'calc(100% + 30px)' : 'calc(100% - 10px)',
              zIndex: 4,
              pointerEvents: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              [DOCKED]: {
                position: 'static',
                flexShrink: 0,
                width: 'auto',
                mx: '12px',
                mb: 'calc(10px + env(safe-area-inset-bottom))',
              },
            }}
          >
            {ready && !features.transcript && (
              <Box
                sx={{
                  fontSize: 11,
                  color: 'rgba(255,255,255,0.75)',
                  textShadow: '0 0 2px rgba(0,0,0,0.8)',
                  [DOCKED]: { px: '4px', color: ios.secondaryLabel, textShadow: 'none' },
                }}
              >
                {t('face3.aiChat.noTranscript')}
              </Box>
            )}
            {shown && (
              <Box
                sx={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'flex-end',
                  gap: '8px',
                  /* 放进页面时「结束」不跟着这一行，改按整块对话定位：到小标题那一行的右边 */
                  [DOCKED]: { position: 'static' },
                }}
              >
                <Box
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    display: 'flex',
                    borderRadius: '18px',
                    backdropFilter: 'blur(12px)',
                    WebkitBackdropFilter: 'blur(12px)',
                    /* 没在看时画面框是深灰底，和访客气泡同色的底会看不出这里能打字：用亮一档的底加一圈细边 */
                    bgcolor: aiAnswering ? BUBBLE_STYLE.ai.bgcolor : 'rgba(118,118,128,0.4)',
                    boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.28)',
                    transition: `background-color ${FADE}`,
                    [DOCKED]: { ...PLAIN, boxShadow: 'none', bgcolor: aiAnswering ? ios.tintFill : ios.fill },
                  }}
                >
                  <Box sx={{ position: 'relative', flex: 1, minWidth: 0 }}>
                    <TextField
                      value={draft}
                      onChange={(event) => setDraft(limitChars(event.target.value))}
                      onKeyDown={onKeyDown}
                      inputRef={inputRef}
                      onFocus={startChat}
                      onClick={startChat}
                      placeholder={placeholder}
                      disabled={!canType && !canBegin}
                      /* AI 就绪后才自动长高：自动长高的输入框跟着宽度重算高度，页面刚打开、画面框还在定宽时
                       会在同一帧里来回变，报 ResizeObserver loop。还没就绪时只是提示，固定一行高 */
                      multiline
                      rows={multiline ? undefined : 1}
                      maxRows={multiline ? 2 : undefined}
                      size="small"
                      fullWidth
                      inputProps={{ 'aria-label': placeholder, readOnly: !canType }}
                      InputProps={{
                        /* 字数快到上限时才显示，平时把位置留给文字 */
                        endAdornment: (
                          <>
                            {nearLimit && (
                              <Box
                                component="span"
                                sx={{
                                  alignSelf: 'flex-end',
                                  flexShrink: 0,
                                  pl: '8px',
                                  fontSize: 11,
                                  color: 'rgba(255,255,255,0.5)',
                                  [DOCKED]: { color: ios.tertiaryLabel },
                                }}
                              >
                                {countChars(draft)}/{AI_SAY_MAX_CHARS}
                              </Box>
                            )}
                          </>
                        ),
                      }}
                      sx={{
                        '& .MuiOutlinedInput-root': {
                          pl: '14px',
                          pr: canSwitch ? '4px' : '14px',
                          py: '8px',
                          color: '#FFFFFF',
                          opacity: aiAnswering ? 0 : 1,
                          transition: `opacity ${FADE}`,
                          /* 不小于 16px：再小，iOS 在光标落进去时会把整页放大，而且不会自己缩回去 */
                          fontSize: 16,
                          lineHeight: 1.4,
                          '& fieldset, &.Mui-focused fieldset': { border: 0 },
                        },
                        /* 提示放不下时（窄手机）末尾省略，不被按钮挡住半个字 */
                        '& textarea, & input': { WebkitTextFillColor: 'currentColor', p: 0, textOverflow: 'ellipsis' },
                        /* 单行时与多行的一行同高，就绪后换成多行时不差那 1px */
                        '& input': { height: '1.4em' },
                        '& textarea::placeholder, & input::placeholder': {
                          color: 'rgba(255,255,255,0.8)',
                          opacity: 1,
                          ...hint,
                        },
                        '& .Mui-disabled textarea, & .Mui-disabled input': {
                          WebkitTextFillColor: 'rgba(255,255,255,0.8)',
                        },
                        [DOCKED]: {
                          '& .MuiOutlinedInput-root': { color: 'text.primary' },
                          '& textarea::placeholder, & input::placeholder': { color: ios.secondaryLabel },
                          '& .Mui-disabled textarea, & .Mui-disabled input': {
                            WebkitTextFillColor: ios.secondaryLabel,
                          },
                        },
                      }}
                    />
                    {canSwitch && <TakenOverStatus on={aiAnswering} />}
                  </Box>
                  {canSwitch && (
                    <SwitchButton
                      takeover={aiAnswering}
                      disabled={takeoverPending}
                      onClick={() => {
                        wantFocus.current = aiAnswering;
                        onTakeover(!aiAnswering);
                      }}
                    />
                  )}
                </Box>
                {sendOn && (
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
                      '&.Mui-disabled': { bgcolor: 'rgba(118,118,128,0.4)', color: 'rgba(255,255,255,0.6)' },
                      [DOCKED]: { '&.Mui-disabled': { bgcolor: ios.fill, color: ios.tertiaryLabel } },
                    }}
                  >
                    {sending || starting ? (
                      <CircularProgress size={18} color="inherit" />
                    ) : (
                      <ArrowUpwardRoundedIcon sx={{ fontSize: 20 }} />
                    )}
                  </IconButton>
                )}
                {/* 结束：通知 AI 结束对聊（让它退出房间），输入框回到没开始的样子，之后只看文字。
                  接在这一行的右边、不占行内的宽度：它出现 / 消失时输入框不变宽窄（多行输入框跟着宽度重算高度，
                  同一帧里来回变会报 ResizeObserver loop） */}
                {onEnd && (starting || started) && (
                  <ButtonBase
                    onClick={onEnd}
                    sx={{
                      position: 'absolute',
                      left: 'calc(100% + 8px)',
                      bottom: 2,
                      height: 32,
                      px: '12px',
                      whiteSpace: 'nowrap',
                      borderRadius: '16px',
                      fontSize: 13,
                      color: '#FFFFFF',
                      bgcolor: 'rgba(44,44,46,0.72)',
                      backdropFilter: 'blur(12px)',
                      WebkitBackdropFilter: 'blur(12px)',
                      [DOCKED]: {
                        ...PLAIN,
                        left: 'auto',
                        right: 8,
                        bottom: 'auto',
                        top: 0,
                        px: '8px',
                        fontSize: 13,
                        fontWeight: 500,
                        color: 'primary.main',
                        bgcolor: 'transparent',
                      },
                    }}
                  >
                    {t('face3.aiChat.end')}
                  </ButtonBase>
                )}
              </Box>
            )}
          </Box>
        )}
      </Box>
    </>
  );
}

/**
 * 看实时时把文字代聊渲染进画面框给的那一层。slot 是 Face3Provider 的 aiChatSlot：
 * { target, status, started, onStart, onEnd, history }（status 按 AI 会话、出画与房间能力算出；onStart 即「开始聊天」；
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
      onEnd={slot.onEnd}
      onTakeover={chat.setTakeover}
      takeoverPending={chat.takeoverPending}
      deviceUUID={slot.deviceUUID}
    />,
    slot.target
  );
}
