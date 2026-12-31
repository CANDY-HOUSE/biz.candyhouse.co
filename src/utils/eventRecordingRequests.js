let sequence = Date.now();

/** Correlate replies so a late response cannot replace a newer page or recording.
 * senders：{ once, write }，hooks/useCallbacks 的 sendOnce、sendWrite。
 * write(op, fields, signal)：寫入、下指令。once(op, fields, signal)：只問一次的讀取（翻頁、雲端不留訂閱的），原因寫在呼叫處。
 *   兩個都帶編號（requestId）發一次，回包按編號對，返回 Promise。規則與 hooks/useCallbacks 的 once / write 相同。
 *   常駐顯示的清單不在這裡：用 hooks/useCallbacks 的 read（常駐讀取）。 */
export function createEventRecordingRequests(senders, action, timeoutMs = 15000) {
  const pending = new Map();
  const settle = (id, message) => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimeout(entry.timer);
    entry.signal?.removeEventListener('abort', entry.cancel);
    entry.resolve(message);
  };
  const start = (send, id, message, signal) =>
    new Promise((resolve) => {
      const timer = setTimeout(() => settle(id, { success: false, message: 'timeout' }), timeoutMs);
      const cancel = () => settle(id, { success: false, message: 'cancelled' });
      pending.set(id, { resolve, timer, op: message.op, deviceId: message.deviceId, signal, cancel });
      if (signal?.aborted) {
        cancel();
        return;
      }
      signal?.addEventListener('abort', cancel, { once: true });
      const unsent = (error) => settle(id, { success: false, local: true, code: 'offline', message: error?.message });
      try {
        Promise.resolve(send(message, false)).catch(unsent);
      } catch (err) {
        unsent(err);
      }
    });
  const numbered =
    (send) =>
    (op, fields, signal, correlationField = 'requestId') => {
      const requestId = ++sequence;
      return start(send, requestId, { action, op, ...fields, [correlationField]: requestId }, signal);
    };
  return {
    once: numbered(senders.once),
    write: numbered(senders.write),
    handle(message) {
      if (message.action !== action) return;
      const entry = pending.get(message.requestId);
      if (!entry || message.op !== entry.op) return;
      if (message.data?.deviceId && message.data.deviceId.toUpperCase() !== entry.deviceId) return;
      settle(message.requestId, message);
    },
    dispose() {
      [...pending.keys()].forEach((id) => settle(id, { success: false, message: 'cancelled' }));
    },
  };
}
