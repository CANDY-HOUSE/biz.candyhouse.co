import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { formatDateTime } from '@/utils/dateTime';

export const PAGE_SIZE = 50;

export const formatTime = (ts) => (ts ? formatDateTime(Number(ts)) : '-');

/* 第一頁換新（雲端推來的、換了連線重讀的）：新的第一頁放最上面，畫面上已經往下接的舊紀錄留著。
   新的第一頁的最後一筆在畫面上找得到，就從那一筆後面接著留，往下接的位置（lastKey）不變；
   找不到（中間隔了沒讀過的紀錄），或雲端說整份只有這一頁（lastKey 為空），就只留新的第一頁。
   新的第一頁是空的：沒有可以接的那一筆，也沒有新紀錄要放上去，畫面上已經讀到的原樣留著。 */
export const withFirstPage = (shown, items, lastKey) => {
  if (!items.length) return shown;
  const tail = JSON.stringify(items[items.length - 1]);
  const at = lastKey ? shown.items.findIndex((item) => JSON.stringify(item) === tail) : -1;
  return at === -1 ? { items, lastKey } : { items: [...items, ...shown.items.slice(at + 1)], lastKey: shown.lastKey };
};

/* 分頁清單的狀態。query(lastKey, cb) 發一次請求：lastKey 為空是第一頁，常駐讀取（hooks/useCallbacks 的 read），
   回傳 release，之後資料變了雲端推來的新第一頁也交給同一個 cb；有 lastKey 的是往下接的舊紀錄，雲端只答一次。 */
export const usePagedLog = (query) => {
  const [shown, setShown] = useState({ items: [], lastKey: null });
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
  // 每次請求遞增。往下接的那一頁只收最後一次請求的回包；第一頁的回包（含推送）收到清單從頭重讀為止。
  // 無回應由請求層按逾時回一個失敗回包
  const reqIdRef = useRef(0);
  const firstIdRef = useRef(0);
  const releaseRef = useRef();

  useEffect(() => () => releaseRef.current?.(), []);

  const load = useCallback(
    (key) => {
      const reqId = ++reqIdRef.current;
      if (!key) {
        firstIdRef.current = reqId;
        releaseRef.current?.();
        setShown({ items: [], lastKey: null });
      }
      setLoading(true);
      setError(null);
      const release = query(key || undefined, (resp) => {
        if (reqId !== (key ? reqIdRef : firstIdRef).current) return;
        if (reqId === reqIdRef.current) setLoading(false);
        if (resp?.success === false) {
          fail(Number(resp.code) === 403 ? 'forbidden' : 'failed', resp);
          return;
        }
        const payload = resp?.data && !Array.isArray(resp.data) ? resp.data : resp || {};
        const list = Array.isArray(payload.items) ? payload.items : [];
        const next = payload.lastKey || null;
        setShown((prev) =>
          key ? { items: [...prev.items, ...list], lastKey: next } : withFirstPage(prev, list, next)
        );
      });
      if (!key) releaseRef.current = release;
    },
    [fail, query]
  );

  return { ...shown, loading, error, load };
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
