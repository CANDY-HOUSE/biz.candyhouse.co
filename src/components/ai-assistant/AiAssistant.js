import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Box,
  ButtonBase,
  Drawer,
  GlobalStyles,
  IconButton,
  InputBase,
  Tooltip,
  Typography,
  alpha,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import EditNoteRoundedIcon from '@mui/icons-material/EditNoteRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import NorthWestRoundedIcon from '@mui/icons-material/NorthWestRounded';
import Bubble, { bubbleSx } from './Bubble';
import { ChannelDetail, ChannelList } from './ChannelHistory';
import { AssistantIcon, assistantGradient, platformOf } from './platforms';
import useAiAssistant from './useAiAssistant';

/* 本目录只依赖 React 与 MUI，不 import 宿主项目的模块（见 README.md）。
   颜色只用 MUI 主题里的标准色（background.paper、text.*、divider、action.*、primary），
   深浅色跟着宿主的主题走，不写死色值；唯一的例外是渠道标志自己的品牌色（见 platforms.js）。 */

/* 输入法组字中按回车是在确认候选，不是发送：isComposing 覆盖多数浏览器，
   部分 Safari 在确认候选的那次 keydown 上 isComposing 已经是 false，但 keyCode 仍是 229 */
const isComposing = (event) => event.nativeEvent?.isComposing || event.keyCode === 229;

/* 悬浮按钮：贴在左边或右边，可以拖，松手后贴到较近的一侧并记住位置（只记在这台设备上）；移动不到几像素算点击。
   能停的高度由 inset 定：离底部、离顶部都至少这么远，所以不会被宿主的顶栏、底栏盖住；初始停在最低处。
   面板保留停靠位置，按钮只保留本次拖动。即使浏览器不允许存储，开关面板也不会重置位置。 */
const FAB_SIZE = 56;
const FAB_KEY = 'aiAssistantFab';
/* 浏览器不给用 localStorage（无痕模式等）或存的内容坏了时，当作没存过 */
const stored = (run) => {
  try {
    return run(localStorage);
  } catch {
    return null;
  }
};
const AssistantFab = ({ label, inset, onOpen, pos, setPos, onLayout }) => {
  const theme = useTheme();
  const [at, setAt] = useState(null);
  const button = useRef(null);
  const dragging = Boolean(at);
  // 快速拖放时 React 可能把移动和松手合并渲染。停靠位置变化也要重新测量。
  useLayoutEffect(() => {
    if (!onLayout) return;
    if (dragging) {
      onLayout(null);
      return;
    }
    const report = () => {
      const rect = button.current.getBoundingClientRect();
      onLayout({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    };
    report();
    window.addEventListener('resize', report);
    return () => window.removeEventListener('resize', report);
  }, [onLayout, dragging, pos]);

  const drag = useRef(null);
  const end = (e) => {
    if (drag.current?.pointerId !== e.pointerId) return;
    drag.current.pointerId = null; // 保留 moved 以忽略松手后紧跟的 click，下一次按下时重置
    setAt(null);
  };
  return (
    <ButtonBase
      ref={button}
      disableRipple
      title={label}
      aria-label={label}
      onClick={(e) => {
        if (!e.detail || !drag.current?.moved) onOpen();
      }}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        drag.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const from = drag.current;
        if (from?.pointerId !== e.pointerId) return;
        if ((from.moved ||= Math.hypot(e.clientX - from.x, e.clientY - from.y) > 6))
          setAt({ x: e.clientX, y: e.clientY });
      }}
      onPointerUp={(e) => {
        if (drag.current?.pointerId !== e.pointerId) return;
        if (drag.current.moved) {
          const next = {
            left: e.clientX < window.innerWidth / 2,
            bottom: window.innerHeight - e.clientY - FAB_SIZE / 2,
          };
          setPos(next);
          stored((store) => store.setItem(FAB_KEY, JSON.stringify(next)));
        }
        end(e);
      }}
      onPointerCancel={end}
      onLostPointerCapture={end}
      sx={{
        position: 'fixed',
        zIndex: theme.zIndex.speedDial,
        width: FAB_SIZE,
        height: FAB_SIZE,
        borderRadius: '50%',
        backgroundImage: assistantGradient,
        boxShadow: [
          `inset 0 1px 1px ${alpha(theme.palette.common.white, 0.72)}`,
          `inset 0 -1px 1px ${alpha(theme.palette.primary.dark, 0.32)}`,
          `0 4px 12px ${alpha(theme.palette.primary.dark, 0.22)}`,
        ].join(', '),
        '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: 3 },
        '@media (prefers-reduced-motion: no-preference)': {
          transition: 'transform 360ms cubic-bezier(.18, 1.7, .38, 1)',
          '&:active': { transform: 'scale(.91)', transitionDuration: '85ms' },
        },
        touchAction: 'none',
        ...(at
          ? { left: at.x - FAB_SIZE / 2, top: at.y - FAB_SIZE / 2 }
          : {
              [pos?.left ? 'left' : 'right']: 16,
              bottom: Number.isFinite(pos?.bottom)
                ? `clamp(${inset}, ${pos.bottom}px, calc(100dvh - ${FAB_SIZE}px - ${inset}))`
                : inset,
            }),
      }}
    >
      <AssistantIcon sx={{ fontSize: 36, color: 'common.white' }} />
    </ButtonBase>
  );
};

/* 面板的圆角 */
const PANEL_RADIUS = '22px';
const GUIDED_HEIGHT = '50dvh';

/** 等待回复：对方气泡里三个跳动的点 */
const Thinking = ({ label }) => (
  <Box
    role="status"
    aria-label={label}
    sx={{
      ...bubbleSx(false),
      display: 'flex',
      gap: '5px',
      py: '14px',
      '@keyframes ai-assistant-dot': { '0%, 60%, 100%': { opacity: 0.3 }, '30%': { opacity: 1 } },
      '& span': {
        width: 7,
        height: 7,
        borderRadius: '50%',
        bgcolor: 'text.secondary',
        animation: 'ai-assistant-dot 1.2s infinite',
      },
      '& span:nth-of-type(2)': { animationDelay: '0.2s' },
      '& span:nth-of-type(3)': { animationDelay: '0.4s' },
    }}
  >
    <span />
    <span />
    <span />
  </Box>
);

/**
 * 欢迎说明下方的 LINE、X 官方账号入口。
 * template 形如「{LINE}・{X} の DM でも…」，花括号里的渠道换成带标志的链接（新页面打开），其余原样是文字
 */
function AlsoOn({ template, links, names }) {
  const hrefs = Object.fromEntries(links.map(({ platform, href }) => [platform, href]));
  return String(template ?? '')
    .split(/\{(\w+)\}/)
    .map((part, index) => {
      if (index % 2 === 0 || !hrefs[part]) return part;
      const { Icon, color } = platformOf(part);
      return (
        <Box
          key={part}
          component="a"
          href={hrefs[part]}
          target="_blank"
          rel="noopener noreferrer"
          /* display 写明：宿主的全局样式可能把链接设成块级，那样每个链接各占一行 */
          sx={{
            display: 'inline',
            whiteSpace: 'nowrap',
            fontWeight: 600,
            color: 'text.primary',
            textDecoration: 'none',
          }}
        >
          <Icon sx={{ mr: '3px', fontSize: '1.15em', verticalAlign: '-0.2em', color }} />
          {names?.[part] ?? part}
        </Box>
      );
    });
}

/** 还没有对话时：图标、一段说明（末尾带别处的入口，见 AlsoOn）、几句示例（一组列表，点一句就填进输入框，由用户自己发送） */
function Welcome({ labels, links, onPick }) {
  const theme = useTheme();
  return (
    <Box sx={{ my: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px', py: '12px' }}>
      <Box
        sx={{
          width: 56,
          height: 56,
          borderRadius: '50%',
          display: 'flex',
          '@media (max-height: 720px)': { display: 'none' },
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: alpha(theme.palette.primary.main, 0.14),
          color: 'primary.main',
        }}
      >
        <AssistantIcon sx={{ fontSize: 32 }} />
      </Box>
      <Typography
        sx={{
          maxWidth: 344,
          fontSize: 15,
          lineHeight: 1.45,
          color: 'text.secondary',
          textAlign: 'center',
          whiteSpace: 'pre-line',
          textWrap: 'balance',
        }}
      >
        {labels.intro}
        {links?.length > 0 && (
          <Box component="span" sx={{ display: 'block' }}>
            <AlsoOn template={labels.alsoOn} links={links} names={labels.platforms} />
          </Box>
        )}
      </Typography>
      {labels.examples?.length > 0 && (
        <Box
          sx={{ alignSelf: 'stretch', mt: '6px', borderRadius: '14px', overflow: 'hidden', bgcolor: 'action.hover' }}
        >
          {labels.examples.map((example, index) => (
            <ButtonBase
              key={example}
              onClick={() => onPick(example)}
              sx={{
                width: '100%',
                justifyContent: 'space-between',
                gap: '12px',
                px: '16px',
                py: '12px',
                /* 按钮默认用系统字体，这里跟面板一致 */
                fontFamily: 'inherit',
                fontSize: 15,
                textAlign: 'left',
                color: 'text.primary',
                borderTop: index ? `0.5px solid ${theme.palette.divider}` : 0,
              }}
            >
              {example}
              <NorthWestRoundedIcon sx={{ fontSize: 16, color: 'text.disabled', flexShrink: 0 }} />
            </ButtonBase>
          ))}
        </Box>
      )}
    </Box>
  );
}

/**
 * 右下角悬浮按钮 + 多轮对话面板。宽屏是浮在右侧、四周留边的圆角面板，窄屏是底部弹出的面板（上方带一条抓手）。
 * 标题居中，左边「对话记录」与「新对话」、右边圆底的关闭；输入框是一颗胶囊，发送按钮在胶囊里。
 * 对话记录是面板里的下一层（渠道列表 → 单个渠道或「全部」的只读消息），左上角换成返回；transport 没有 request 时不显示入口。
 *
 * 回车发送，Shift+Enter 换行，输入法组字中的回车不发送；等待回复时不能再发；「新对话」清空并换会话。
 *
 * @param {object} props
 * @param {object} props.transport  { send, subscribe, request? }，见 README「transport 契约」
 * @param {object} props.labels  见 README 的 labels 一节；未知错误码按 errors.INTERNAL_ERROR 显示
 * @param {Array<{ platform: string, href: string }>} [props.links]  同一个助手在别处的入口（如 LINE、X 的官方账号），写进欢迎页的说明里
 * @param {(data: object) => void} [props.onReply]
 * @param {number} [props.maxLength=500]
 * @param {number} [props.timeoutMs]
 * @param {string} [props.fabInset]  悬浮按钮离底部、离顶部至少多远（CSS 长度）；初始停在离底部这么远的地方，之后用户可以拖
 * @param {function} [props.onFabLayout] 嵌入时通知宿主按钮中心，拖动和面板显示期间为 null
 * @param {boolean} [props.hidden=false]  暂时不显示（按钮和面板都收起），对话保留；要清空对话就卸载组件
 */
export default function AiAssistant({
  transport,
  labels,
  links,
  onReply,
  maxLength = 500,
  timeoutMs,
  fabInset = 'calc(16px + env(safe-area-inset-bottom))',
  hidden = false,
  onFabLayout,
  initialConversation,
}) {
  const theme = useTheme();
  const compact = useMediaQuery(theme.breakpoints.down('sm'));
  // 抽屉滑出前不能恢复按钮，否则宿主会把仍在屏幕上的面板裁成一个白色圆点。
  const [resume] = useState(
    () => initialConversation || transport.conversation?.resume?.(transport.conversation.load())
  );
  const [panel, setPanel] = useState(resume ? 'open' : 'closed');
  const open = panel === 'open';
  const [guided, setGuided] = useState(Boolean(resume));
  useEffect(() => {
    if (open && !hidden) onFabLayout?.(null);
    if (!open) setGuided(false);
  }, [open, hidden, onFabLayout]);
  const close = () => setPanel('closing');
  const [fabPosition, setFabPosition] = useState(() => stored((store) => JSON.parse(store.getItem(FAB_KEY))));
  /* 'chat' | 'channels' | { key, platform, label }（某个渠道的记录）| { all: true, label, channels }（所有渠道合在一起） */
  const [view, setView] = useState('chat');
  const { input, setInput, messages, pending, send, reset } = useAiAssistant({
    transport,
    resume,
    active: open && !hidden && view === 'chat',
    lang: labels.lang,
    timeoutMs,
    maxLength,
    onReply: (reply) => {
      if (reply.uiAction && !onFabLayout) setGuided(true);
      onReply?.(reply);
    },
  });
  const browsable = typeof transport.request === 'function';
  const [list, setList] = useState(null);
  const inputRef = useRef(null);

  // 換頁恢復時，訊息比抽屜內的清單先就緒。等清單掛載後才捲到最新回覆。
  useLayoutEffect(() => {
    if (list) list.scrollTop = list.scrollHeight;
  }, [list, messages, pending, guided, compact]);

  const submit = () => {
    if (send(input)) setInput('');
  };

  const handleKeyDown = (event) => {
    if (event.key !== 'Enter' || event.shiftKey || isComposing(event)) return;
    event.preventDefault();
    submit();
  };

  const handleNewChat = () => {
    reset();
    inputRef.current?.focus();
  };

  const pickExample = (example) => {
    setInput(example);
    inputRef.current?.focus();
  };

  const canSend = !pending && Boolean(input.trim());
  const title = view === 'chat' ? labels.title : view === 'channels' ? labels.history : view.label;
  const back = () => setView(view === 'channels' ? 'chat' : 'channels');

  return (
    <>
      {open && !hidden && !onFabLayout && guided && compact && (
        <GlobalStyles styles={{ html: { '--assistant-inset': GUIDED_HEIGHT } }} />
      )}
      {panel === 'closed' && !hidden && (
        <AssistantFab
          onLayout={onFabLayout}
          pos={fabPosition}
          setPos={setFabPosition}
          label={labels.open}
          inset={fabInset}
          onOpen={() => setPanel('open')}
        />
      )}
      <Drawer
        anchor={compact ? 'bottom' : 'right'}
        open={open && !hidden}
        onClose={close}
        ModalProps={{ onTransitionExited: () => setPanel((state) => (state === 'closing' ? 'closed' : state)) }}
        slotProps={{ backdrop: { sx: { bgcolor: guided ? 'transparent' : 'rgba(0,0,0,0.3)' } } }}
        PaperProps={{
          sx: {
            bgcolor: 'background.paper',
            /* 深色下 MUI 会给浮起的面板叠一层发灰的渐变，去掉：面板就是主题的面板色 */
            backgroundImage: 'none',
            boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
            overflow: 'hidden',
            ...(compact
              ? {
                  height: guided ? GUIDED_HEIGHT : '85dvh',
                  borderTopLeftRadius: PANEL_RADIUS,
                  borderTopRightRadius: PANEL_RADIUS,
                }
              : {
                  top: 12,
                  right: 12,
                  bottom: 12,
                  height: 'auto',
                  width: 400,
                  maxWidth: 'calc(100vw - 24px)',
                  borderRadius: PANEL_RADIUS,
                }),
          },
        }}
      >
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
          {compact && (
            <Box
              sx={{ alignSelf: 'center', mt: '6px', width: 36, height: 5, borderRadius: 3, bgcolor: 'text.disabled' }}
            />
          )}
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: '88px minmax(0, 1fr) 88px',
              alignItems: 'center',
              px: '10px',
              pt: compact ? '4px' : '10px',
              pb: '6px',
            }}
          >
            {view === 'chat' ? (
              <Box sx={{ display: 'flex' }}>
                {browsable && (
                  <Tooltip title={labels.history}>
                    <IconButton
                      aria-label={labels.history}
                      onClick={() => setView('channels')}
                      sx={{ color: 'primary.main' }}
                    >
                      <HistoryRoundedIcon sx={{ fontSize: 24 }} />
                    </IconButton>
                  </Tooltip>
                )}
                <Tooltip title={labels.newChat}>
                  <span>
                    <IconButton
                      aria-label={labels.newChat}
                      onClick={handleNewChat}
                      disabled={!transport.conversation && messages.length === 0 && !pending}
                      sx={{ color: 'primary.main' }}
                    >
                      <EditNoteRoundedIcon sx={{ fontSize: 26 }} />
                    </IconButton>
                  </span>
                </Tooltip>
              </Box>
            ) : (
              <Tooltip title={labels.back}>
                <IconButton
                  aria-label={labels.back}
                  onClick={back}
                  sx={{ justifySelf: 'start', color: 'primary.main' }}
                >
                  <ChevronLeftRoundedIcon sx={{ fontSize: 30 }} />
                </IconButton>
              </Tooltip>
            )}
            <Typography
              component="h2"
              sx={{
                fontSize: 17,
                fontWeight: 600,
                textAlign: 'center',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {title}
            </Typography>
            <Tooltip title={labels.close}>
              <IconButton
                aria-label={labels.close}
                onClick={close}
                sx={{
                  justifySelf: 'end',
                  width: 30,
                  height: 30,
                  bgcolor: 'action.selected',
                  color: 'text.secondary',
                  '&:hover': { bgcolor: 'action.selected' },
                }}
              >
                <CloseRoundedIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
          </Box>

          {view === 'channels' && <ChannelList request={transport.request} labels={labels} onOpen={setView} />}
          {view !== 'chat' && view !== 'channels' && (
            <ChannelDetail request={transport.request} channel={view} labels={labels} />
          )}
          {view === 'chat' && (
            <>
              <Box
                ref={setList}
                role="log"
                aria-live="polite"
                sx={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  overscrollBehavior: 'contain',
                  px: '16px',
                  py: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  /* 对话长了靠这一列滚动，气泡不许被压扁（压扁了文字会溢出气泡、这一列也不滚） */
                  '& > *': { flexShrink: 0 },
                }}
              >
                {messages.length === 0 && !pending && <Welcome labels={labels} links={links} onPick={pickExample} />}
                {messages.map((message) => (
                  <Bubble key={message.id} message={message} labels={labels} />
                ))}
                {pending && <Thinking label={labels.thinking} />}
              </Box>

              <Box sx={{ px: '12px', pt: '6px', pb: 'calc(10px + env(safe-area-inset-bottom))' }}>
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'flex-end',
                    gap: '6px',
                    pl: '14px',
                    pr: '4px',
                    py: '4px',
                    borderRadius: '20px',
                    border: `1px solid ${theme.palette.divider}`,
                    bgcolor: 'action.hover',
                  }}
                >
                  <InputBase
                    inputRef={inputRef}
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={labels.placeholder}
                    multiline
                    maxRows={4}
                    fullWidth
                    autoFocus={!compact}
                    inputProps={{ maxLength, 'aria-label': labels.placeholder }}
                    /* 16px 避免 iOS 聚焦时放大。整像素行高稳定多行测量，24px 加上下各 3px 与发送按钮等高。 */
                    sx={{ py: '3px', fontSize: 16, lineHeight: 1.5 }}
                  />
                  <Tooltip title={labels.send}>
                    <span>
                      <IconButton
                        aria-label={labels.send}
                        onClick={submit}
                        disabled={!canSend}
                        sx={{
                          width: 30,
                          height: 30,
                          bgcolor: 'primary.main',
                          color: 'common.white',
                          '&:hover': { bgcolor: 'primary.main' },
                          '&.Mui-disabled': { bgcolor: 'action.selected', color: 'text.disabled' },
                        }}
                      >
                        <ArrowUpwardRoundedIcon sx={{ fontSize: 20 }} />
                      </IconButton>
                    </span>
                  </Tooltip>
                </Box>
              </Box>
            </>
          )}
        </Box>
      </Drawer>
    </>
  );
}
