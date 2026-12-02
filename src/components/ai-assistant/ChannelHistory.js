import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, ButtonBase, CircularProgress, Typography, alpha, useTheme } from '@mui/material';
import AutoAwesomeRoundedIcon from '@mui/icons-material/AutoAwesomeRounded';
import ChatBubbleRoundedIcon from '@mui/icons-material/ChatBubbleRounded';
import AlternateEmailRoundedIcon from '@mui/icons-material/AlternateEmailRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import Bubble from './Bubble';

/* 对话记录的两层只读视图：渠道列表 → 单个渠道的消息。数据经 transport.request 取（见 README「transport 契约」），
   每次进入都重新取：记录在别的渠道里随时会增加。 */

const PLATFORM_ICONS = { BIZ: AutoAwesomeRoundedIcon, LINE: ChatBubbleRoundedIcon, X: AlternateEmailRoundedIcon };

/* 进入时取一次，失败可重试；离开后迟到的结果丢弃 */
function useLoad(load) {
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setState({ status: 'loading' });
    Promise.resolve()
      .then(load)
      .then(
        (data) => alive && setState({ status: 'done', data }),
        () => alive && setState({ status: 'error' })
      );
    return () => {
      alive = false;
    };
  }, [load, attempt]);
  return [state, () => setAttempt((n) => n + 1)];
}

/** 加载中 / 出错（带重试）/ 空，居中显示在列表区域里 */
function Status({ state, empty, labels, onRetry }) {
  if (state.status === 'loading') {
    return (
      <Box sx={{ m: 'auto', display: 'flex' }}>
        <CircularProgress size={24} aria-label={labels.loading} />
      </Box>
    );
  }
  const failed = state.status === 'error';
  return (
    <Box sx={{ m: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', py: '12px' }}>
      <Typography sx={{ maxWidth: 300, fontSize: 15, lineHeight: 1.45, color: 'text.secondary', textAlign: 'center' }}>
        {failed ? labels.loadFailed : empty}
      </Typography>
      {failed && (
        <ButtonBase
          onClick={onRetry}
          sx={{
            px: '14px',
            py: '6px',
            borderRadius: '16px',
            fontFamily: 'inherit',
            fontSize: 15,
            color: 'primary.main',
          }}
        >
          {labels.retry}
        </ButtonBase>
      )}
    </Box>
  );
}

const scrollSx = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  px: '16px',
  py: '12px',
  display: 'flex',
  flexDirection: 'column',
};

/* 同一平台绑了多个账号时，名字后面加序号区分（服务端不下发账号名） */
const withLabels = (channels, labels) => {
  const totals = {};
  channels.forEach((c) => {
    totals[c.platform] = (totals[c.platform] || 0) + 1;
  });
  const seen = {};
  return channels.map((c) => {
    seen[c.platform] = (seen[c.platform] || 0) + 1;
    const name = labels.platforms?.[c.platform] ?? c.platform;
    return { ...c, label: totals[c.platform] > 1 ? `${name} ${seen[c.platform]}` : name };
  });
};

/**
 * 渠道列表：Biz 网页自己的记录与绑定的 LINE / X，按最近更新排在前面（服务端已排好）。
 * @param {object} props
 * @param {(req: object) => Promise<object>} props.request
 * @param {object} props.labels
 * @param {(channel: { key: string, platform: string, label: string }) => void} props.onOpen
 */
export function ChannelList({ request, labels, onOpen }) {
  const theme = useTheme();
  const load = useCallback(() => request({ op: 'channels' }), [request]);
  const [state, retry] = useLoad(load);
  const channels = state.status === 'done' ? withLabels(state.data?.channels ?? [], labels) : [];

  return (
    <Box sx={scrollSx}>
      {channels.length === 0 ? (
        <Status state={state} empty={labels.channelsEmpty} labels={labels} onRetry={retry} />
      ) : (
        <Box sx={{ borderRadius: '14px', overflow: 'hidden', bgcolor: 'action.hover' }}>
          {channels.map((channel, index) => {
            const Icon = PLATFORM_ICONS[channel.platform] ?? ChatBubbleRoundedIcon;
            const meta = [
              channel.updatedAt && labels.formatTime?.(channel.updatedAt),
              labels.messageCount?.(channel.count),
            ].filter(Boolean);
            return (
              <ButtonBase
                key={channel.key}
                onClick={() => onOpen(channel)}
                sx={{
                  width: '100%',
                  gap: '12px',
                  px: '16px',
                  py: '10px',
                  fontFamily: 'inherit',
                  textAlign: 'left',
                  borderTop: index ? `0.5px solid ${theme.palette.divider}` : 0,
                }}
              >
                <Box
                  sx={{
                    flexShrink: 0,
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    bgcolor: alpha(theme.palette.primary.main, 0.14),
                    color: 'primary.main',
                  }}
                >
                  <Icon sx={{ fontSize: 18 }} />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontSize: 16, color: 'text.primary' }}>{channel.label}</Typography>
                  {meta.length > 0 && (
                    <Typography sx={{ mt: '2px', fontSize: 13, color: 'text.secondary' }}>
                      {meta.join(' · ')}
                    </Typography>
                  )}
                </Box>
                <ChevronRightRoundedIcon sx={{ fontSize: 20, color: 'text.disabled', flexShrink: 0 }} />
              </ButtonBase>
            );
          })}
        </Box>
      )}
    </Box>
  );
}

/**
 * 单个渠道的消息，只读。
 * @param {object} props
 * @param {(req: object) => Promise<object>} props.request
 * @param {{ key: string }} props.channel
 * @param {object} props.labels
 */
export function ChannelDetail({ request, channel, labels }) {
  const load = useCallback(() => request({ op: 'history', key: channel.key }), [request, channel.key]);
  const [state, retry] = useLoad(load);
  const messages = state.status === 'done' ? (state.data?.messages ?? []) : [];
  const listRef = useRef(null);

  /* 和对话一样从最新的一句看起 */
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [state]);

  return (
    <>
      <Box
        ref={listRef}
        role="log"
        sx={{
          ...scrollSx,
          gap: '8px',
          /* 同对话列表：气泡不许被压扁，靠这一列滚动 */
          '& > *': { flexShrink: 0 },
        }}
      >
        {messages.length === 0 ? (
          <Status state={state} empty={labels.historyEmpty} labels={labels} onRetry={retry} />
        ) : (
          messages.map((message, index) => <Bubble key={index} message={message} labels={labels} />)
        )}
      </Box>
      <Typography
        sx={{
          px: '16px',
          pt: '6px',
          pb: 'calc(12px + env(safe-area-inset-bottom))',
          fontSize: 13,
          color: 'text.secondary',
          textAlign: 'center',
        }}
      >
        {labels.readOnly}
      </Typography>
    </>
  );
}
