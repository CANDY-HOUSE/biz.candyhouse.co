import React, { useCallback, useState } from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { formatDateTime } from '@/utils/dateTime';
import { usePagedLog } from '@/hooks/usePagedLog';

export const PAGE_SIZE = 50;

export const formatTime = (ts) => (ts ? formatDateTime(Number(ts)) : '-');

/* Hub3 Pro 紀錄頁的分頁清單：共用的分頁清單（hooks/usePagedLog）加上本頁自己的失敗提示。
   error：null / 'failed' / 'forbidden'，下一次請求送出時清掉。 */
export const useHub3ProLog = (query) => {
  const [error, setError] = useState(null);
  const operationFailed = useOperationFailed();
  const { t } = useTranslation();
  /* 失败弹提示；列表为空时的说明由 LogEmpty 写 */
  const fail = useCallback(
    (reply) => {
      const kind = Number(reply.code) === 403 ? 'forbidden' : 'failed';
      setError(kind);
      operationFailed(`pages/hub3-pro-log.${kind}`, reply, reply.local ? undefined : errorText(kind, t));
    },
    [operationFailed, t]
  );
  const { load, ...log } = usePagedLog(query, fail);
  const reload = useCallback(
    (key) => {
      setError(null);
      load(key);
    },
    [load]
  );
  return { ...log, error, load: reload };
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
