import { useContext, useLayoutEffect, useRef, useState } from 'react';
import useDisplayedValue from './useDisplayedValue';
import { GlobalStateContext } from '@/context/GlobalContextProvider';

// 滑動時只預覽。每次只送一筆，若等待期間又放開滑桿，只保留最後一次手動選值。
export default function useSliderWrite(deviceUUID, value, enabled, write, fail) {
  const { gStripe, gAuth } = useContext(GlobalStateContext);
  const { companyID, subUUID } = gStripe.customerInfo;
  const pending = useRef(null);
  const [saved, setSaved] = useDisplayedValue(value, JSON.stringify([deviceUUID, companyID, subUUID]));
  const [draft, setDraft] = useState(null);

  // 只在這些值改變時撤回，離頁不會執行：已送出的仍等回執，尚未送出的最後一筆接著送完。
  useLayoutEffect(() => {
    setDraft(null);
    const request = pending.current;
    if (!request) return;
    request.cancelled = true;
    if (request.next) {
      delete request.next;
      fail(new Error('SLIDER_WRITE_CANCELLED'));
    }
  }, [deviceUUID, companyID, subUUID, gAuth.loginState, gStripe.isPending, enabled]);

  async function save(next) {
    if (!enabled || pending.current) throw new Error('DEVICE_BUSY');
    const request = {};
    pending.current = request;
    setDraft(next);
    try {
      const result = await write(next);
      if (!request.cancelled) setSaved(next);
      return result;
    } finally {
      pending.current = null;
      if (request.next) request.next();
      else if (!request.cancelled) setDraft((shown) => (shown === next ? null : shown));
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
