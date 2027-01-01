import React, { useEffect } from 'react';
import { Box, IconButton } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { useTranslation } from 'react-i18next';
import HistoryStatsChart from '@/components/HistoryStatsChart';
import { useHistoryStats } from '@/hooks/useHistoryStats';
import { formatWeekdayDate } from '@/utils/dateTime';
import { ios } from '@/theme/appHomeStyle';

/* 履歷的分析：每天的操作次數。全部裝置的履歷頁、單台裝置的履歷分頁共用這一份。
   targets 與履歷清單的相同；deviceNames：Map（裝置 → 名稱），按門那張圖的圖例用。
   佔滿外層（直排的 flex）給的高度。問不到就不顯示並叫 onFailed（原因由請求層照常顯示）。
   onDayClick(day)：點了某一天，外層把清單帶到那一天（useDeviceHistory 的 startAt 給 day.to，上面放 HistoryDayChip）。 */
export default function HistoryAnalytics({ targets, deviceNames, onDayClick, onFailed }) {
  const { stats, loadEarlier } = useHistoryStats(targets);
  const failed = stats === null;
  useEffect(() => {
    if (failed) onFailed();
  }, [failed, onFailed]);
  if (failed) return null;
  return (
    <HistoryStatsChart stats={stats} deviceNames={deviceNames} onDayClick={onDayClick} onLoadEarlier={loadEarlier} />
  );
}

// 清單正從這一天往舊的看：日期＋回到最新的 ✕
export function HistoryDayChip({ day, onClose }) {
  const { t } = useTranslation();
  return (
    <Box
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        height: 22,
        pl: '10px',
        borderRadius: '11px',
        fontSize: 13,
        fontWeight: 600,
        color: ios.tint,
        bgcolor: ios.tintFill,
      }}
    >
      {formatWeekdayDate(day.from)}
      <IconButton aria-label={t('bizui.history.backToLatest')} onClick={onClose} sx={{ p: '3px', color: 'inherit' }}>
        <CloseRoundedIcon sx={{ fontSize: 16 }} />
      </IconButton>
    </Box>
  );
}
