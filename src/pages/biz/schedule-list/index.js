import { GlobalStateContext } from '@context/GlobalContextProvider';
import ClearIcon from '@mui/icons-material/Clear';
import { Box, ButtonBase, IconButton, Tooltip, Typography } from '@mui/material';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import BoltOutlinedIcon from '@mui/icons-material/BoltOutlined';
import { useTranslation } from 'react-i18next';
import { PcPage, PcRow, PcSection } from '@/components/PcGrouped';
import { ios, hairline } from '@/theme/appHomeStyle';
import { emptyNoteSx } from '@/components/SettingsGroup';
import { Reading } from '@/components/deferredComponent';
import CircularProgress from '@mui/material/CircularProgress';
import { useCallback, useContext, useEffect } from 'react';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { formatDateTime } from '@/utils/dateTime';
import { pickText } from '@/utils/localText';

const detail = (...parts) => parts.filter(Boolean).join(' · ');

const noteSx = { mt: '2px', fontSize: 13, color: ios.secondaryLabel, overflowWrap: 'anywhere' };

// 一筆任務：圖示、設備名、使用者的原句，定時任務再加一行時間。notes 是其下的說明行，children 是行尾的操作。開放中的任務與履歷共用。
function ScheduleRow({ item, notes, children }) {
  const { i18n } = useTranslation();
  // 圖示只看觸發方式：設備事件或時間
  const Icon = item.timingType === 'event' ? BoltOutlinedIcon : AccessTimeIcon;
  return (
    <PcRow sx={{ minHeight: 64 }}>
      <Box
        sx={{
          flexShrink: 0,
          width: 36,
          height: 36,
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: ios.tintFill,
        }}
      >
        <Icon sx={{ fontSize: 20, color: ios.tint }} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
        <Typography sx={{ fontSize: 16, color: ios.label }}>{item.deviceName}</Typography>
        <Typography sx={{ mt: '2px', fontSize: 14, color: ios.secondaryLabel, overflowWrap: 'anywhere' }}>
          {item.detail}
        </Typography>
        {[pickText(item.displayTimes, i18n.language), ...notes].filter(Boolean).map((note) => (
          <Typography key={note} sx={noteSx}>
            {note}
          </Typography>
        ))}
      </Box>
      {children}
    </PcRow>
  );
}

const ScheduleList = () => {
  const { gSchedule } = useContext(GlobalStateContext);
  const { getScheduleList, getScheduleHistory } = gSchedule;
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();
  // 個人空間的任務都是帳號本人的，不顯示姓名。公司空間的姓名由伺服器從成員表帶回，沒有姓名的人已不是成員。
  const person = (who) => (gSchedule.company ? who?.name || t('bizui.schedule.formerMember') : '');
  const booked = (item, time) => {
    const text = detail(person(item.createdBy), time);
    return text && t('bizui.schedule.booked', { detail: text });
  };

  const refresh = useCallback(() => {
    getScheduleList();
    getScheduleHistory();
  }, [getScheduleList, getScheduleHistory]);

  // 進頁時未連線也發一次：連不上會以離線或逾時收場並顯示原因，不會一直轉圈。
  // 清單與履歷第一頁是常駐讀取：之後任務變了雲端推新的來，換了連線由請求層重送，這裡不用再讀。
  useEffect(refresh, [refresh]);

  const handleCancelSchedule = (scheduleId) => {
    gSchedule.cancelSchedule(scheduleId, (res) => {
      // The backend answers success: true even when the cancel failed; the reason is in data.
      if (res.success && !res.data?.ok)
        operationFailed('pages/biz/schedule-list.cancelSchedule', { code: res.data?.reason, message: res.data?.error });
    });
  };

  const items = gSchedule.schedules.Items;
  const history = gSchedule.scheduleHistory;

  return (
    <PcPage title={t('access.scheduleList')}>
      <Reading
        page
        failed={gSchedule.schedulesFailed}
        loaded={gSchedule.schedulesLoaded}
        onRetry={getScheduleList}
        empty={
          <PcSection>
            <Box sx={emptyNoteSx}>{t('bizui.table.empty')}</Box>
          </PcSection>
        }
      >
        {items.length > 0 && (
          <PcSection>
            {items.map((item) => (
              <ScheduleRow key={item.scheduleId} item={item} notes={[booked(item)]}>
                <Tooltip title={t('bizui.schedule.cancel')}>
                  {item.isCancelling ? (
                    <CircularProgress size={18} sx={{ m: '7px' }} />
                  ) : (
                    <IconButton
                      size="small"
                      aria-label={t('bizui.schedule.cancel')}
                      sx={{ mr: '-6px' }}
                      onClick={() => handleCancelSchedule(item.scheduleId)}
                    >
                      <ClearIcon sx={{ fontSize: 20 }} />
                    </IconButton>
                  )}
                </Tooltip>
              </ScheduleRow>
            ))}
          </PcSection>
        )}
      </Reading>
      {history.Items.length > 0 && (
        <PcSection title={t('bizui.schedule.history')}>
          {history.Items.map((item) => (
            <ScheduleRow
              key={item.scheduleId}
              item={item}
              notes={[
                booked(item, formatDateTime(item.createdAt)),
                item.state === 'CANCELLED'
                  ? t('bizui.schedule.cancelled', {
                      detail: detail(person(item.cancelledBy), formatDateTime(item.cancelledAt)),
                    })
                  : t('bizui.schedule.executed', {
                      detail: detail(
                        formatDateTime(item.lastFiredAt),
                        // 模型的回覆就是執行結果，成功與失敗都照樣顯示
                        `${t(item.state === 'FAILED' ? 'bizui.schedule.failed' : 'bizui.schedule.succeeded')}${
                          item.lastFireMessage ? ` (${item.lastFireMessage})` : ''
                        }`
                      ),
                    }),
              ]}
            />
          ))}
          {history.more && (
            <ButtonBase
              disabled={history.loading}
              onClick={() => getScheduleHistory(true)}
              sx={{ width: '100%', minHeight: 48, borderTop: hairline, fontSize: 17, color: ios.tint }}
            >
              {history.loading ? <CircularProgress size={20} color="inherit" /> : t('otp.loadMore')}
            </ButtonBase>
          )}
        </PcSection>
      )}
    </PcPage>
  );
};

export default ScheduleList;
