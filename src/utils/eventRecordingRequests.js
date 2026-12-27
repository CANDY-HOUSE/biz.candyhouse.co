import { reportFailure } from '../services/operationFailure.js';
import { createStandingReads } from '../services/replySettle.js';

let sequence = Date.now();

/** Correlate replies so a late response cannot replace a newer page or recording.
 * request(op, fields, signal)：帶編號（requestId）發一次，回包按編號對，返回 Promise。寫入、翻頁、只問一次的讀取用它。
 * read(op, fields, apply, signal)：常駐讀取（services/replySettle 的 createStandingReads）。常駐顯示的清單用它：內容固定、不帶編號，
 *   同樣的請求在雲端是同一條訂閱。自己的回包（或逾時、發不出去的失敗）與之後資料變了雲端推來的回包都交給 apply；
 *   推送裡讀取失敗的、同一個 op 換了內容之前那一筆的不收；signal 中止後不再交。apply 拋出的例外照 settleReply 的方式回報。
 *   不帶編號的回包按 op、先發的先對。 */
export function createEventRecordingRequests(send, action, timeoutMs = 15000) {
  // 鍵：帶編號的請求是編號；常駐讀取是 Symbol（不送出去）
  const pending = new Map();
  const standing = createStandingReads();
  const settle = (id, message) => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimeout(entry.timer);
    entry.signal?.removeEventListener('abort', entry.cancel);
    entry.resolve(message);
  };
  const start = (id, message, signal) =>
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
        Promise.resolve(send(message)).catch(unsent);
      } catch (err) {
        unsent(err);
      }
    });
  return {
    request(op, fields, signal, correlationField = 'requestId') {
      const requestId = ++sequence;
      return start(requestId, { action, op, ...fields, [correlationField]: requestId }, signal);
    },
    read(op, fields, apply, signal) {
      const message = { action, op, ...fields };
      const deliver = async (reply) => {
        if (signal?.aborted) return;
        try {
          await apply(reply);
        } catch (error) {
          reportFailure(`${action}.${op}`, error);
        }
      };
      standing.sent(message, deliver);
      start(Symbol(op), message, signal).then(deliver);
    },
    handle(message) {
      if (message.action !== action) return;
      if (message.liveRequest) {
        standing.callback(message)?.(message);
        return;
      }
      const id =
        message.requestId ??
        [...pending.keys()].find((key) => typeof key === 'symbol' && pending.get(key).op === message.op);
      const entry = pending.get(id);
      if (!entry || message.op !== entry.op) return;
      if (message.data?.deviceId && message.data.deviceId.toUpperCase() !== entry.deviceId) return;
      settle(id, message);
    },
    dispose() {
      [...pending.keys()].forEach((id) => settle(id, { success: false, message: 'cancelled' }));
    },
  };
}
