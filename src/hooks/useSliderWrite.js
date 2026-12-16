import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import useDisplayedValue from './useDisplayedValue';
import { GlobalStateContext } from '@/context/GlobalContextProvider';

// 滑動時只預覽。每次只送一筆，若等待期間又放開滑桿，只保留最後一次手動選值。
export default function useSliderWrite(deviceUUID, value, enabled, write, fail) {
  const { gStripe, gAuth } = useContext(GlobalStateContext);
  const { companyID, subUUID } = gStripe.customerInfo;
  // 助理在原頁聚焦欄位也會更換路由 key，這時仍須完成客人的手動操作。
  const { pathname } = useLocation();
  const pending = useRef(null);
  const [saved, setSaved] = useDisplayedValue(value, JSON.stringify([deviceUUID, companyID, subUUID]));
  const [draft, setDraft] = useState(null);

  useLayoutEffect(() => {
    setDraft(null);
    return () => {
      pending.current = null;
    };
  }, [deviceUUID, pathname, companyID, subUUID, gAuth.loginState, gStripe.isPending, enabled]);

  async function save(next) {
    if (!enabled || pending.current) throw new Error('DEVICE_BUSY');
    const request = {};
    pending.current = request;
    setDraft(next);
    try {
      const result = await write(next);
      if (pending.current === request) setSaved(next);
      return result;
    } finally {
      if (pending.current === request) {
        pending.current = null;
        if (request.next) request.next();
        else setDraft((shown) => (shown === next ? null : shown));
      }
    }
  }

  function commit(next) {
    const send = () => save(next).catch(fail);
    if (pending.current) {
      setDraft(next);
      pending.current.next = send;
    } else send();
  }

  return {
    value: draft ?? saved,
    preview: setDraft,
    commit,
    editing: draft !== null,
    save: enabled && draft === null ? save : null,
  };
}
