import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { notifyOperationFailure } from '@/services/operationFailure';
import { formatDateTime } from '@/utils/dateTime';

export const PAGE_SIZE = 50;
// 无响应（离线、路由未就绪）时停止转圈的超时
const REQUEST_TIMEOUT_MS = 15000;

export const formatTime = (ts) => (ts ? formatDateTime(Number(ts)) : '-');

// 分页查询状态；query(lastKey, cb) 发出一次请求，lastKey 为空表示从头加载
export const usePagedLog = (query) => {
  const [items, setItems] = useState([]);
  const [lastKey, setLastKey] = useState(null);
  const [loading, setLoading] = useState(false);
  // null / 'failed' / 'forbidden'
  const [error, setError] = useState(null);
  const { setSnackbarValue } = useContext(GlobalStateContext);
  const { t } = useTranslation();
  /* 失败弹提示；列表为空时的说明由 LogEmpty 写 */
  const fail = useCallback(
    (kind) => {
      setError(kind);
      notifyOperationFailure(setSnackbarValue, `pages/hub3-pro-log.${kind}`, errorText(kind, t));
    },
    [setSnackbarValue, t]
  );
  // 每次请求递增，丢弃过期或超时后的响应
  const reqIdRef = useRef(0);
  const timerRef = useRef(null);

  const load = useCallback(
    (key) => {
      const reqId = ++reqIdRef.current;
      if (!key) {
        setItems([]);
        setLastKey(null);
      }
      setLoading(true);
      setError(null);
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        if (reqId !== reqIdRef.current) return;
        reqIdRef.current++;
        setLoading(false);
        fail('failed');
      }, REQUEST_TIMEOUT_MS);

      query(key || undefined, (resp) => {
        if (reqId !== reqIdRef.current) return;
        clearTimeout(timerRef.current);
        setLoading(false);
        if (resp?.success === false) {
          fail(Number(resp?.code) === 403 ? 'forbidden' : 'failed');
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

  useEffect(() => () => clearTimeout(timerRef.current), []);

  return { items, lastKey, loading, error, load };
};

const errorText = (error, t) => (error === 'forbidden' ? t('hub3ProLog.noPermission') : t('hub3ProLog.loadFailed'));

// 列表为空时的提示
export const LogEmpty = ({ error }) => {
  const { t } = useTranslation();
  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {error ? errorText(error, t) : t('hub3ProLog.noData')}
      </Typography>
    </Box>
  );
};

// 列表底部：加载中、加载更多
export const LogFooter = ({ loading, lastKey, onLoadMore }) => {
  const { t } = useTranslation();
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', pb: 3 }}>
      {loading && <CircularProgress size={24} />}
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
