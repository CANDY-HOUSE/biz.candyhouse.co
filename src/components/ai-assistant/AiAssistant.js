import { useEffect, useRef, useState } from 'react';
import {
  Box,
  ButtonBase,
  Drawer,
  Fab,
  IconButton,
  InputBase,
  Tooltip,
  Typography,
  alpha,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import AutoAwesomeRoundedIcon from '@mui/icons-material/AutoAwesomeRounded';
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import EditNoteRoundedIcon from '@mui/icons-material/EditNoteRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import NorthWestRoundedIcon from '@mui/icons-material/NorthWestRounded';
import Bubble, { bubbleSx } from './Bubble';
import { ChannelDetail, ChannelList } from './ChannelHistory';
import useAiAssistant from './useAiAssistant';

/* 本目录只依赖 React 与 MUI，不 import 宿主项目的模块（见 README.md）。
   颜色只用 MUI 主题里的标准色（background.paper、text.*、divider、action.*、primary），
   深浅色跟着宿主的主题走，不写死色值。 */

/* 输入法组字中按回车是在确认候选，不是发送：isComposing 覆盖多数浏览器，
   部分 Safari 在确认候选的那次 keydown 上 isComposing 已经是 false，但 keyCode 仍是 229 */
const isComposing = (event) => event.nativeEvent?.isComposing || event.keyCode === 229;

/* 面板的圆角 */
const PANEL_RADIUS = '22px';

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

/** 还没有对话时：图标、一句说明、几句示例（一组列表，点一句就填进输入框，由用户自己发送） */
function Welcome({ labels, onPick }) {
  const theme = useTheme();
  return (
    <Box sx={{ my: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px', py: '12px' }}>
      <Box
        sx={{
          width: 56,
          height: 56,
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: alpha(theme.palette.primary.main, 0.14),
          color: 'primary.main',
        }}
      >
        <AutoAwesomeRoundedIcon sx={{ fontSize: 28 }} />
      </Box>
      <Typography sx={{ maxWidth: 300, fontSize: 15, lineHeight: 1.45, color: 'text.secondary', textAlign: 'center' }}>
        {labels.intro}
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
 * 对话记录是面板里的下一层（渠道列表 → 单个渠道的只读消息），左上角换成返回；transport 没有 request 时不显示入口。
 *
 * 回车发送，Shift+Enter 换行，输入法组字中的回车不发送；等待回复时不能再发；「新对话」清空并换会话。
 *
 * @param {object} props
 * @param {object} props.transport  { send, subscribe, request? }，见 README「transport 契约」
 * @param {object} props.labels  见 README 的 labels 一节；未知错误码按 errors.INTERNAL_ERROR 显示
 * @param {(data: object) => void} [props.onReply]
 * @param {number} [props.maxLength=500]
 * @param {number} [props.timeoutMs]
 * @param {object} [props.fabSx]  调整悬浮按钮位置，避开页面上已有的浮动元素
 * @param {boolean} [props.hidden=false]  暂时不显示（按钮和面板都收起），对话保留；要清空对话就卸载组件
 */
export default function AiAssistant({ transport, labels, onReply, maxLength = 500, timeoutMs, fabSx, hidden = false }) {
  const theme = useTheme();
  const compact = useMediaQuery(theme.breakpoints.down('sm'));
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  /* 'chat' | 'channels' | { key, platform, label }（某个渠道的记录） */
  const [view, setView] = useState('chat');
  const { messages, pending, send, reset } = useAiAssistant({ transport, timeoutMs, maxLength, onReply });
  const browsable = typeof transport.request === 'function';
  const listRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, pending, open, view]);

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
    setInput('');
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
      {!open && !hidden && (
        <Tooltip title={labels.open} placement="left">
          <Fab
            color="primary"
            aria-label={labels.open}
            onClick={() => setOpen(true)}
            sx={{
              position: 'fixed',
              right: 16,
              bottom: 'calc(16px + env(safe-area-inset-bottom))',
              zIndex: theme.zIndex.speedDial,
              boxShadow: '0 6px 20px rgba(0,0,0,0.2)',
              ...fabSx,
            }}
          >
            <AutoAwesomeRoundedIcon />
          </Fab>
        </Tooltip>
      )}
      <Drawer
        anchor={compact ? 'bottom' : 'right'}
        open={open && !hidden}
        onClose={() => setOpen(false)}
        slotProps={{ backdrop: { sx: { bgcolor: 'rgba(0,0,0,0.3)' } } }}
        PaperProps={{
          sx: {
            bgcolor: 'background.paper',
            /* 深色下 MUI 会给浮起的面板叠一层发灰的渐变，去掉：面板就是主题的面板色 */
            backgroundImage: 'none',
            boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
            overflow: 'hidden',
            ...(compact
              ? { height: '85dvh', borderTopLeftRadius: PANEL_RADIUS, borderTopRightRadius: PANEL_RADIUS }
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
                      disabled={messages.length === 0 && !pending}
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
                onClick={() => setOpen(false)}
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
                ref={listRef}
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
                {messages.length === 0 && !pending && <Welcome labels={labels} onPick={pickExample} />}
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
                    /* 16px：再小的话 iOS 聚焦输入框时会把整页放大 */
                    sx={{ py: '3px', fontSize: 16, lineHeight: 1.4 }}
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
