import { useEffect, useRef, useState } from 'react';
import {
  Box,
  CircularProgress,
  Drawer,
  Fab,
  IconButton,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import AddCommentOutlinedIcon from '@mui/icons-material/AddCommentOutlined';
import CloseIcon from '@mui/icons-material/Close';
import SendRoundedIcon from '@mui/icons-material/SendRounded';
import useAiAssistant from './useAiAssistant';

/* 本目录只依赖 React 与 MUI，不 import 宿主项目的模块（见 README.md）。 */

/* 输入法组字中按回车是在确认候选，不是发送：isComposing 覆盖多数浏览器，
   部分 Safari 在确认候选的那次 keydown 上 isComposing 已经是 false，但 keyCode 仍是 229 */
const isComposing = (event) => event.nativeEvent?.isComposing || event.keyCode === 229;

function Bubble({ message, labels }) {
  const theme = useTheme();
  if (message.role === 'error') {
    return (
      <Typography sx={{ alignSelf: 'center', maxWidth: '90%', fontSize: 13, color: 'error.main', textAlign: 'center' }}>
        {labels.errors?.[message.code] ?? labels.errors?.INTERNAL_ERROR}
      </Typography>
    );
  }
  const mine = message.role === 'user';
  return (
    <Box
      sx={{
        alignSelf: mine ? 'flex-end' : 'flex-start',
        maxWidth: '85%',
        px: '12px',
        py: '8px',
        borderRadius: '16px',
        borderBottomRightRadius: mine ? '4px' : '16px',
        borderBottomLeftRadius: mine ? '16px' : '4px',
        bgcolor: mine ? theme.palette.primary.main : theme.palette.grey[100],
        color: mine ? theme.palette.primary.contrastText : theme.palette.text.primary,
        fontSize: 15,
        lineHeight: 1.5,
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
      }}
    >
      {message.text}
    </Box>
  );
}

/**
 * 右下角悬浮按钮 + 多轮对话抽屉（宽屏从右侧滑出，窄屏是底部面板）。
 *
 * 回车发送，Shift+Enter 换行，输入法组字中的回车不发送；等待回复时不能再发；「新对话」清空并换会话。
 *
 * @param {object} props
 * @param {object} props.transport  见 useAiAssistant
 * @param {string} props.scope
 * @param {object} props.labels  { open, title, newChat, close, placeholder, send, thinking, intro,
 *   errors: { TIMEOUT, SEND_FAILED, TEXT_TOO_LONG, UNAUTHORIZED, INVALID_REQUEST, INTERNAL_ERROR } }；
 *   未知错误码按 errors.INTERNAL_ERROR 显示
 * @param {(data: object) => void} [props.onReply]
 * @param {number} [props.maxLength=500]
 * @param {number} [props.timeoutMs]
 * @param {object} [props.fabSx]  调整悬浮按钮位置，避开页面上已有的浮动元素
 */
export default function AiAssistant({ transport, scope, labels, onReply, maxLength = 500, timeoutMs, fabSx }) {
  const theme = useTheme();
  const compact = useMediaQuery(theme.breakpoints.down('sm'));
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const { messages, pending, send, reset } = useAiAssistant({ transport, scope, timeoutMs, maxLength, onReply });
  const listRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, pending, open]);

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

  return (
    <>
      {!open && (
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
              ...fabSx,
            }}
          >
            <AutoAwesomeIcon />
          </Fab>
        </Tooltip>
      )}
      <Drawer
        anchor={compact ? 'bottom' : 'right'}
        open={open}
        onClose={() => setOpen(false)}
        PaperProps={{
          sx: compact
            ? { height: '80dvh', borderTopLeftRadius: 16, borderTopRightRadius: 16 }
            : { width: 400, maxWidth: '100vw' },
        }}
      >
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              px: '16px',
              py: '8px',
              borderBottom: `1px solid ${theme.palette.divider}`,
            }}
          >
            <AutoAwesomeIcon sx={{ fontSize: 20, color: 'primary.main' }} />
            <Typography sx={{ flex: 1, ml: '4px', fontSize: 17, fontWeight: 600 }}>{labels.title}</Typography>
            <Tooltip title={labels.newChat}>
              <span>
                <IconButton
                  aria-label={labels.newChat}
                  onClick={handleNewChat}
                  disabled={messages.length === 0 && !pending}
                >
                  <AddCommentOutlinedIcon />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title={labels.close}>
              <IconButton aria-label={labels.close} onClick={() => setOpen(false)} sx={{ mr: '-8px' }}>
                <CloseIcon />
              </IconButton>
            </Tooltip>
          </Box>

          <Box
            ref={listRef}
            role="log"
            aria-live="polite"
            sx={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              px: '16px',
              py: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            {messages.length === 0 && (
              <Typography sx={{ fontSize: 14, color: 'text.secondary', whiteSpace: 'pre-line' }}>
                {labels.intro}
              </Typography>
            )}
            {messages.map((message) => (
              <Bubble key={message.id} message={message} labels={labels} />
            ))}
            {pending && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'text.secondary' }}>
                <CircularProgress size={14} />
                <Typography sx={{ fontSize: 13 }}>{labels.thinking}</Typography>
              </Box>
            )}
          </Box>

          <Box
            sx={{
              display: 'flex',
              alignItems: 'flex-end',
              gap: '8px',
              px: '12px',
              pt: '8px',
              pb: 'calc(8px + env(safe-area-inset-bottom))',
              borderTop: `1px solid ${theme.palette.divider}`,
            }}
          >
            <TextField
              inputRef={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={labels.placeholder}
              multiline
              maxRows={4}
              fullWidth
              size="small"
              autoFocus={!compact}
              slotProps={{ htmlInput: { maxLength, 'aria-label': labels.placeholder } }}
            />
            <Tooltip title={labels.send}>
              <span>
                <IconButton
                  color="primary"
                  aria-label={labels.send}
                  onClick={submit}
                  disabled={pending || !input.trim()}
                >
                  <SendRoundedIcon />
                </IconButton>
              </span>
            </Tooltip>
          </Box>
        </Box>
      </Drawer>
    </>
  );
}
