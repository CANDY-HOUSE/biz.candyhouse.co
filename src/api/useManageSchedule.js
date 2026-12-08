import { ACTION_TYPES } from '@constants/messageConstants';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { useCallback, useState } from 'react';
import { useCallbacks } from '../hooks/useCallbacks.js';

const useManageSchedule = (gStripe) => {
  const init = { count: 0, Items: [] };
  const [schedules, setSchedules] = useState(init);
  const { request, refuse, settleReply } = useCallbacks();

  const getScheduleList = useCallback(
    (cb) => {
      const subUUID = gStripe.customerInfo.subUUID;
      if (!subUUID) return;
      const messageData = {
        action: ACTION_TYPES.BIZ3_SCHEDULE,
        userId: subUUID,
        op: 'getScheduleList',
      };
      request(messageData, cb);
    },
    [gStripe.customerInfo.subUUID, request]
  );

  const handleScheduleResponse = useCallback(
    (message) => {
      settleReply(message, `api/useManageSchedule.${message.op}`);
      if (!message.success) return;
      switch (message.action) {
        case ACTION_TYPES.BIZ3_SCHEDULE:
          switch (message.op) {
            case 'getScheduleList':
              const data = {
                count: message.data.length,
                Items: message.data,
              };
              setSchedules(data);
              break;
            default:
              break;
          }
          break;
        default:
          break;
      }
    },
    [settleReply]
  );

  const cancelSchedule = useCallback(
    (scheduleId, cb) => {
      const subUUID = gStripe.customerInfo.subUUID;
      const messageData = {
        action: ACTION_TYPES.BIZ3_SCHEDULE,
        userId: subUUID,
        scheduleId,
        op: 'cancelSchedule',
      };
      if (!subUUID) return refuse(messageData, cb, 'no_user');
      request(messageData, cb);
    },
    [gStripe.customerInfo.subUUID, request, refuse]
  );

  useWebSocket(ACTION_TYPES.BIZ3_SCHEDULE, handleScheduleResponse);

  return { schedules, setSchedules, getScheduleList, cancelSchedule };
};

export default useManageSchedule;
