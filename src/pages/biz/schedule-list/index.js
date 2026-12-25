import { GlobalStateContext } from '@context/GlobalContextProvider';
import ClearIcon from '@mui/icons-material/Clear';
import { Box, ButtonBase, IconButton, Tooltip, Typography } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import SystemUpdateAltIcon from '@mui/icons-material/SystemUpdateAlt';
import SettingsRemoteOutlinedIcon from '@mui/icons-material/SettingsRemoteOutlined';
import AcUnitOutlinedIcon from '@mui/icons-material/AcUnitOutlined';
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined';
import { useTranslation } from 'react-i18next';
import { PcPage, PcRow, PcSection } from '@/components/PcGrouped';
import { ios, hairline } from '@/theme/appHomeStyle';
import { emptyNoteSx } from '@/components/SettingsGroup';
import { FailureRetry, PageLoading } from '@/components/deferredComponent';
import CircularProgress from '@mui/material/CircularProgress';
import { useCallback, useContext, useEffect } from 'react';
import { ACTION_TYPES } from '@constants/messageConstants';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import WebSocketManager, { WS_STATUS } from '@/websocket/WebSocketManager.ts';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { formatDateTime } from '@/utils/dateTime';

const formatActionText = (action = '') => {
  const raw = String(action).trim();
  if (!raw) return '';

  return raw
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const actionIcons = {
  lock: { Icon: LockOutlinedIcon, color: ios.red, bg: ios.redFill },
  unlock: { Icon: LockOpenOutlinedIcon, color: ios.tint, bg: ios.tintFill },
  upgrade_firmware: { Icon: SystemUpdateAltIcon, color: ios.secondaryLabel, bg: ios.fill },
  ir_send: { Icon: SettingsRemoteOutlinedIcon, color: ios.tint, bg: ios.tintFill },
  ir_ac_set: { Icon: AcUnitOutlinedIcon, color: ios.tint, bg: ios.tintFill },
  ai_analysis_start: { Icon: SmartToyOutlinedIcon, color: ios.tint, bg: ios.tintFill },
  ai_analysis_stop: { Icon: SmartToyOutlinedIcon, color: ios.secondaryLabel, bg: ios.fill },
};

const noteSx = { mt: '2px', fontSize: 13, color: ios.secondaryLabel, overflowWrap: 'anywhere' };

// 一筆任務：圖示、設備名、動作與時間，notes 是其下的說明行，children 是行尾的操作。開放中的任務與履歷共用。
function ScheduleRow({ item, notes, children }) {
  const { t } = useTranslation();
  const action = String(item.action || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const { Icon, color, bg } = actionIcons[action] || actionIcons.upgrade_firmware;
  const actionText = actionIcons[action] ? t(`bizui.schedule.action.${action}`) : formatActionText(item.action);
  // 红外任务的 detail 写明遥控器与按键 / 空调设置（服务端生成，英文）；其他动作的 detail 只是「动作 + 设备名」，与上两行重复
  const detail = action.startsWith('ir_') ? item.detail : '';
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
          bgcolor: bg,
        }}
      >
        <Icon sx={{ fontSize: 20, color }} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
        <Typography sx={{ fontSize: 16, color: ios.label }}>{item.deviceName}</Typography>
        <Typography sx={{ mt: '2px', fontSize: 14, color: ios.secondaryLabel }}>
          {actionText}
          {item.displayTime ? ` · ${item.displayTime}` : ''}
        </Typography>
        {detail && (
          <Typography
            sx={{
              mt: '2px',
              fontSize: 13,
              color: ios.secondaryLabel,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {detail}
          </Typography>
        )}
        {notes.filter(Boolean).map((note) => (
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
  const detail = (...parts) => parts.filter(Boolean).join(' · ');
  const booked = (item, time) => {
    const text = detail(person(item.createdBy), time);
    return text && t('bizui.schedule.booked', { detail: text });
  };

  const refresh = useCallback(() => {
    getScheduleList();
    getScheduleHistory();
  }, [getScheduleList, getScheduleHistory]);

  useEffect(() => {
    // 订阅时立即收到当前状态。断线期间可能错过推送，恢复后重新拉取。
    // 進頁時未連線也發一次：連不上會以離線或逾時收場並顯示原因，不會一直轉圈。
    let entered = false;
    return WebSocketManager.onStatusChange((status) => {
      if (status === WS_STATUS.CONNECTED || !entered) refresh();
      entered = true;
    });
  }, [refresh]);

  // 创建、取消只推送单项变更。收到 AI 回复时同步列表，补上订阅登记前错过的变化。
  const refreshOnAiReply = useCallback(
    (message) => {
      if (message?.op === 'reply') refresh();
    },
    [refresh]
  );
  useWebSocket(ACTION_TYPES.BIZ3_AI_CHAT, refreshOnAiReply);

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
      {items.length > 0 ? (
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
      ) : gSchedule.schedulesFailed ? (
        <FailureRetry error={gSchedule.schedulesFailed} onRetry={getScheduleList} />
      ) : gSchedule.schedulesLoaded ? (
        <PcSection>
          <Box sx={emptyNoteSx}>{t('bizui.table.empty')}</Box>
        </PcSection>
      ) : (
        <PageLoading />
      )}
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
                        item.state === 'FAILED'
                          ? `${t('bizui.schedule.failed')}${item.lastFireMessage ? ` (${item.lastFireMessage})` : ''}`
                          : t('bizui.schedule.succeeded')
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
