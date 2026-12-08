import React, { useCallback, useRef, useState } from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { formatDateTime } from '@/utils/dateTime';

export const PAGE_SIZE = 50;

export const formatTime = (ts) => (ts ? formatDateTime(Number(ts)) : '-');

// 分页查询状态；query(lastKey, cb) 发出一次请求，lastKey 为空表示从头加载
export const usePagedLog = (query) => {
  const [items, setItems] = useState([]);
  const [lastKey, setLastKey] = useState(null);
  const [loading, setLoading] = useState(false);
  // null / 'failed' / 'forbidden'
  const [error, setError] = useState(null);
  const operationFailed = useOperationFailed();
  const { t } = useTranslation();
  /* 失败弹提示；列表为空时的说明由 LogEmpty 写 */
  const fail = useCallback(
    (kind, reply) => {
      setError(kind);
      operationFailed(`pages/hub3-pro-log.${kind}`, reply, reply.local ? undefined : errorText(kind, t));
    },
    [operationFailed, t]
  );
  // 每次请求递增，丢弃过期的响应；无响应由请求层按超时回一个失败回包
  const reqIdRef = useRef(0);

  const load = useCallback(
    (key) => {
      const reqId = ++reqIdRef.current;
      if (!key) {
        setItems([]);
        setLastKey(null);
      }
      setLoading(true);
      setError(null);
      query(key || undefined, (resp) => {
        if (reqId !== reqIdRef.current) return;
        setLoading(false);
        if (resp?.success === false) {
          fail(Number(resp.code) === 403 ? 'forbidden' : 'failed', resp);
          return;
        }
        const payload = resp?.data && !Array.isArray(resp.data) ? resp.data : resp || {};
        const list = Array.isArray(payload.items) ? payload.items : [];
        setItems((prev) => (key ? [...prev, ...list] : list));
        setLastKey(payload.lastKey || null);
      });
    },
    [fail, query]
  );

  return { items, lastKey, loading, error, load };
};

const errorText = (error, t) => (error === 'forbidden' ? t('hub3ProLog.noPermission') : t('hub3ProLog.loadFailed'));

// 列表为空时的提示
export const LogEmpty = ({ error }) => {
  const { t } = useTranslation();
  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {error ? errorText(error, t) : t('bizui.table.empty')}
      </Typography>
    </Box>
  );
};

// 列表底部：加载中、加载更多
export const LogFooter = ({ loading, lastKey, onLoadMore }) => {
  const { t } = useTranslation();
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', pb: 3 }}>
      {loading && <CircularProgress />}
      {!loading && lastKey && (
        <Button variant="text" onClick={onLoadMore}>
          {t('hub3ProLog.loadMore')}
        </Button>
      )}
    </Box>
  );
};

// 时间（服务器补的时间加标注）
export const LogTime = ({ item }) => {
  const { t } = useTranslation();
  return (
    <Typography variant="body2" sx={{ color: 'info.light', textAlign: 'right' }}>
      {formatTime(item.ts)}
      {item.tsSource === 'server' && ` (${t('hub3ProLog.serverTime')})`}
    </Typography>
  );
};

// 启动次数与启动后秒数
export const LogBootInfo = ({ item }) => {
  const { t } = useTranslation();
  return (
    <Typography variant="caption" sx={{ color: 'info.light' }}>
      {t('hub3ProLog.bootInfo', { boot: item.boot ?? '-', up: item.up ?? '-' })}
    </Typography>
  );
};
