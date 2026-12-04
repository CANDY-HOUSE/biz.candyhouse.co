import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box, ButtonBase, CircularProgress, Typography, alpha, useTheme } from '@mui/material';
import AllInboxRoundedIcon from '@mui/icons-material/AllInboxRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import Bubble, { CenterNote } from './Bubble';
import { platformOf } from './platforms';

/* 对话记录的两层只读视图：渠道列表 → 单个渠道或「全部」的消息。数据经 transport.request 取（见 README「transport 契约」），
   每次进入都重新取：记录在别的渠道里随时会增加。 */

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

/** 列表里的一组：圆角卡片，行之间细分隔线 */
const groupSx = { borderRadius: '14px', overflow: 'hidden', bgcolor: 'action.hover' };

function ListRow({ icon, title, meta, divided, onClick }) {
  const theme = useTheme();
  return (
    <ButtonBase
      onClick={onClick}
      sx={{
        width: '100%',
        gap: '12px',
        px: '16px',
        py: '10px',
        fontFamily: 'inherit',
        textAlign: 'left',
        borderTop: divided ? `0.5px solid ${theme.palette.divider}` : 0,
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
        {icon}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: 16, color: 'text.primary' }}>{title}</Typography>
        {meta && <Typography sx={{ mt: '2px', fontSize: 13, color: 'text.secondary' }}>{meta}</Typography>}
      </Box>
      <ChevronRightRoundedIcon sx={{ fontSize: 20, color: 'text.disabled', flexShrink: 0 }} />
    </ButtonBase>
  );
}

/**
 * 渠道列表：Biz 网页自己的记录与名下的 LINE / X，按最近更新排在前面（服务端已排好）；下面另起一组「全部」。
 * 打开的视图：单个渠道是 { key, platform, label, ... }，「全部」是 { all: true, label, channels }
 * （channels 带序号名，用来标注每条消息来自哪个渠道）。
 * @param {object} props
 * @param {(req: object) => Promise<object>} props.request
 * @param {object} props.labels
 * @param {(view: object) => void} props.onOpen
 */
export function ChannelList({ request, labels, onOpen }) {
  const load = useCallback(() => request({ op: 'channels' }), [request]);
  const [state, retry] = useLoad(load);
  const channels = state.status === 'done' ? withLabels(state.data?.channels ?? [], labels) : [];

  return (
    <Box sx={{ ...scrollSx, gap: '24px' }}>
      {channels.length === 0 ? (
        <Status state={state} empty={labels.channelsEmpty} labels={labels} onRetry={retry} />
      ) : (
        <>
          <Box sx={groupSx}>
            {channels.map((channel, index) => {
              const { Icon } = platformOf(channel.platform);
              const meta = [
                channel.updatedAt && labels.formatTime?.(channel.updatedAt),
                labels.messageCount?.(channel.count),
              ].filter(Boolean);
              return (
                <ListRow
                  key={channel.key}
                  icon={<Icon sx={{ fontSize: 18 }} />}
                  title={channel.label}
                  meta={meta.join(' · ')}
                  divided={index > 0}
                  onClick={() => onOpen(channel)}
                />
              );
            })}
          </Box>
          <Box sx={groupSx}>
            <ListRow
              icon={<AllInboxRoundedIcon sx={{ fontSize: 18 }} />}
              title={labels.all}
              onClick={() => onOpen({ all: true, label: labels.all, channels })}
            />
          </Box>
        </>
      )}
    </Box>
  );
}

/* 本地日期，用于判断是否跨天 */
const dayOf = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toDateString();
};

/**
 * 在消息之间插入分隔与标注：
 * - 没有时间的旧消息（服务端排在最前，同一渠道的连在一起）上方一条「更早的消息」，不写时间；
 * - 带时间的消息跨天时插日期；
 * - 「全部」里渠道变了、或刚插过分隔时，在气泡上方标出渠道。
 */
function toRows(messages, { all, channelsByKey, labels }) {
  const rows = [];
  let lastDay;
  let lastKey;
  messages.forEach((message) => {
    let separated = false;
    if (!message.ts) {
      if (lastDay === undefined) {
        rows.push({ id: 'earlier', note: labels.earlier });
        lastDay = null;
        separated = true;
      }
    } else {
      const day = dayOf(message.ts);
      if (day && day !== lastDay) {
        rows.push({ id: `day-${message.id}`, note: labels.formatDate?.(message.ts) ?? day });
        separated = true;
      }
      lastDay = day;
    }
    let channel;
    if (all && (separated || message.key !== lastKey)) {
      const known = channelsByKey.get(message.key);
      const { Icon, color } = platformOf(known?.platform);
      channel = { Icon, color, label: known?.label ?? '' };
    }
    rows.push({ id: message.id, message, channel });
    lastKey = message.key;
  });
  return rows;
}

/* 离顶部这么近就加载更早的一页 */
const LOAD_MORE_THRESHOLD = 80;

/**
 * 单个渠道或「全部」的消息，只读。进入时显示最新一页并滚到底；往上滚到顶自动加载更早一页，加载后位置不跳；
 * 内容不满一屏时接着取，直到翻到头。
 * @param {object} props
 * @param {(req: object) => Promise<object>} props.request
 * @param {{ key?: string, all?: boolean, channels?: object[] }} props.channel  ChannelList 打开的视图
 * @param {object} props.labels
 */
export function ChannelDetail({ request, channel, labels }) {
  const all = channel.all === true;
  const key = all ? null : channel.key;
  /* status：最新一页 loading / done / error；more：更早一页 idle / loading / error */
  const [state, setState] = useState({ status: 'loading', messages: [], nextCursor: null, more: 'idle' });
  const [attempt, setAttempt] = useState(0);
  const listRef = useRef(null);
  /* 插入更早一页前，内容底部到可视区顶部的距离；插入后按它还原位置 */
  const anchorRef = useRef(null);
  const scrolledRef = useRef(false);
  const busyRef = useRef(false);
  /* 换视图、重试或卸载后，迟到的结果丢弃 */
  const generationRef = useRef(0);
  const seqRef = useRef(0);

  const fetchPage = useCallback(
    (cursor) =>
      Promise.resolve()
        .then(() => request({ op: 'history', ...(all ? { all: true } : { key }), ...(cursor && { cursor }) }))
        .then((data) => ({
          /* 组件内的 id：更早的页插在前面，不能用下标作 key；pageCursor 记这条所在页的游标，原件链接过期时按它重取 */
          messages: (data?.messages ?? []).map((message) => ({
            ...message,
            id: `m${(seqRef.current += 1)}`,
            pageCursor: cursor ?? null,
          })),
          nextCursor: data?.nextCursor ?? null,
        })),
    [request, all, key]
  );

  useEffect(() => {
    const generation = (generationRef.current += 1);
    busyRef.current = false;
    scrolledRef.current = false;
    anchorRef.current = null;
    setState({ status: 'loading', messages: [], nextCursor: null, more: 'idle' });
    fetchPage(null).then(
      (page) => generationRef.current === generation && setState({ status: 'done', more: 'idle', ...page }),
      () => generationRef.current === generation && setState((s) => ({ ...s, status: 'error' }))
    );
    return () => {
      generationRef.current += 1;
    };
  }, [fetchPage, attempt]);

  const loadMore = useCallback(() => {
    if (busyRef.current || state.status !== 'done' || !state.nextCursor) return;
    busyRef.current = true;
    const generation = generationRef.current;
    setState((s) => ({ ...s, more: 'loading' }));
    fetchPage(state.nextCursor).then(
      (page) => {
        if (generationRef.current !== generation) return;
        const list = listRef.current;
        if (list) anchorRef.current = list.scrollHeight - list.scrollTop;
        busyRef.current = false;
        setState((s) => ({
          ...s,
          messages: [...page.messages, ...s.messages],
          nextCursor: page.nextCursor,
          more: 'idle',
        }));
      },
      () => {
        if (generationRef.current !== generation) return;
        busyRef.current = false;
        setState((s) => ({ ...s, more: 'error' }));
      }
    );
  }, [fetchPage, state.status, state.nextCursor]);

  /* 原件加载出错（多半是签名链接过期）：重取这条所在的页，换上新链接。带原件的消息都有 ts，按「渠道 key + ts」对应 */
  const refreshMedia = useCallback(
    (target) => {
      const generation = generationRef.current;
      const idOf = (m) => `${m.key ?? ''}|${m.ts}`;
      return fetchPage(target.pageCursor).then((page) => {
        if (generationRef.current !== generation) return false;
        const fresh = new Map(page.messages.filter((m) => m.mediaUrl && m.ts).map((m) => [idOf(m), m.mediaUrl]));
        const url = fresh.get(idOf(target));
        if (!url || url === target.mediaUrl) return false;
        setState((s) => ({
          ...s,
          messages: s.messages.map((m) =>
            m.mediaUrl && fresh.has(idOf(m)) ? { ...m, mediaUrl: fresh.get(idOf(m)) } : m
          ),
        }));
        return true;
      });
    },
    [fetchPage]
  );

  const nearTop = () => {
    const list = listRef.current;
    return Boolean(list) && list.scrollTop < LOAD_MORE_THRESHOLD;
  };

  /* 最新一页滚到底；插入更早一页后还原位置；停在顶部（含内容不满一屏）时接着取。出错后不自动重试 */
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || state.status !== 'done') return;
    if (anchorRef.current !== null) {
      list.scrollTop = list.scrollHeight - anchorRef.current;
      anchorRef.current = null;
    } else if (!scrolledRef.current) {
      list.scrollTop = list.scrollHeight;
      scrolledRef.current = true;
    }
    if (state.more === 'idle' && nearTop()) loadMore();
  }, [state, loadMore]);

  const channelsByKey = new Map((channel.channels ?? []).map((c) => [c.key, c]));
  const rows = toRows(state.messages, { all, channelsByKey, labels });

  return (
    <>
      <Box
        ref={listRef}
        role="log"
        onScroll={() => state.more === 'idle' && nearTop() && loadMore()}
        sx={{
          ...scrollSx,
          gap: '8px',
          /* 同对话列表：气泡不许被压扁，靠这一列滚动 */
          '& > *': { flexShrink: 0 },
        }}
      >
        {state.messages.length === 0 ? (
          <Status state={state} empty={labels.historyEmpty} labels={labels} onRetry={() => setAttempt((n) => n + 1)} />
        ) : (
          <>
            {state.more === 'loading' && (
              <Box sx={{ alignSelf: 'center', display: 'flex', py: '4px' }}>
                <CircularProgress size={18} aria-label={labels.loading} />
              </Box>
            )}
            {state.more === 'error' && (
              <Box sx={{ alignSelf: 'center', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{labels.loadFailed}</Typography>
                <ButtonBase
                  onClick={loadMore}
                  sx={{
                    px: '8px',
                    py: '4px',
                    borderRadius: '12px',
                    fontFamily: 'inherit',
                    fontSize: 13,
                    color: 'primary.main',
                  }}
                >
                  {labels.retry}
                </ButtonBase>
              </Box>
            )}
            {rows.map((row) =>
              row.message ? (
                <Bubble
                  key={row.id}
                  message={row.message}
                  labels={labels}
                  channel={row.channel}
                  onMediaExpired={refreshMedia}
                />
              ) : (
                <CenterNote key={row.id}>{row.note}</CenterNote>
              )
            )}
          </>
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
