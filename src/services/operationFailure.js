// Failures are shown, not hidden: the toast carries whatever the failing layer said (backend code, native
// reason, exception text), so the real problem is visible to users, support and us. Nothing is filtered here.
const ERROR_TOAST_MS = 4000;
let reporter = null;
// 共用的回覆處理正在等頁面自己提示的失敗回覆，每一筆一個標記。
const awaitingPage = new Set();
let standardReport = false;

export function logOperationFailure(scope = 'unknown', reason = 'operationFailed') {
  console.warn('[Biz operation failed]', { scope, reason });
}

// The app-wide setSnackbarValue. An error notification is logged and shown like any other, only longer.
export function createSnackbarNotifier(showSnackbar) {
  return (notification) => {
    if (notification?.open && !standardReport) awaitingPage.forEach((mark) => (mark.told = true));
    if (notification?.severity === 'error' && notification.open) {
      logOperationFailure(notification.logScope, notification.logReason || notification.msg);
      showSnackbar({ duration: ERROR_TOAST_MS, ...notification });
      return;
    }
    showSnackbar(notification);
  };
}

// Telling the user an operation failed.
export function notifyOperationFailure(notify, logScope, msg) {
  notify({ open: true, severity: 'error', logScope, msg });
}

// Failures met outside a page (a reply nobody reported, an exception thrown while handling a reply) are toasted
// through the app-wide notifier, which GlobalContextProvider installs here.
export const setFailureReporter = (report) => {
  reporter = report;
};

export function reportFailure(logScope, error, msg) {
  if (error instanceof Error) console.error(error);
  reporter?.(logScope, error, msg);
}

// 共用的回覆處理（hooks/useCallbacks、hooks/useOperateIoT）收到一筆失敗的回覆：run 執行頁面的 callback，
// 頁面沒有自己提示的話按標準格式提示。標記是這一筆自己的：別筆回覆在這裡補的標準提示不算這一筆提示過。
export function reportUnlessTold(run, logScope, reply, msg) {
  const mark = { told: false };
  awaitingPage.add(mark);
  run();
  // 等這一輪結束再看：callback 包成 Promise 時，頁面的 catch 要到微任務裡才提示。
  setTimeout(() => {
    awaitingPage.delete(mark);
    if (mark.told) return;
    standardReport = true;
    try {
      reportFailure(logScope, reply, msg);
    } finally {
      standardReport = false;
    }
  });
}

// A request that got no backend reply (could not be sent, timed out, lacked what it needs) is handed back as a
// failed reply of the same shape, so every caller's failure path sees it. code: offline / timeout / no_company / ...
export const localFailure = (request, code) => ({
  action: request.action,
  op: request.op,
  reqContext: request.reqContext,
  success: false,
  code,
  local: true,
  request,
});

// What a failed state should remember: the underlying error's own text when there is one, otherwise just "failed".
// A backend reply or an SDK error carries a code next to its message, a cloud refusal also its reason code; all
// are kept. (A DOMException's legacy numeric code says nothing its name does not.)
export const failureReason = (error) => {
  if (typeof error === 'string') return error || true;
  const code = typeof DOMException !== 'undefined' && error instanceof DOMException ? undefined : error?.code;
  return (
    [code, error?.reason, error?.message]
      .filter((part) => part !== undefined && part !== null && part !== '')
      .join(' ') || true
  );
};

// "<translated sentence> (<underlying reason>)" when the reason is known.
export const withFailureReason = (msg, reason) => (typeof reason === 'string' && reason ? `${msg} (${reason})` : msg);

const LOCAL_SENTENCES = {
  offline: 'appHome.networkError',
  timeout: 'lockSettings.noReply',
  not_changed: 'peripheral.notChanged',
  guest_key: 'lockSettings.connectBluetooth',
  view_only: 'cs.worldMap.viewOnly',
};

// 雲端回覆的 reason（大寫蛇形原因碼）對到句子；沒有列在這裡的原因碼顯示「操作失敗」，括號內照樣帶出原因碼與原文。
// 原因碼只在這一張表對到句子。句子裡有 {{name}} 的是關於某一台裝置的：知道是哪一台的呼叫端經 values 給名稱，
// 不知道的（全域回報者）由 failureMessage 填上「這台裝置」，畫面不會出現字面的 {{name}}。
const REASON_SENTENCES = {
  NO_GATEWAY: 'lockSettings.noGateway',
  GUEST_KEY_BLUETOOTH_ONLY: 'lockSettings.connectBluetooth',
  GUEST_KEY_NOT_FOUND: 'appHome.guestKeyRejected',
  GUEST_KEY_NOT_STARTED: 'appHome.guestKeyNotStarted',
  GUEST_KEY_EXPIRED: 'appHome.guestKeyExpired',
  KEY_MISMATCH: 'appHome.keyTransferMismatch',
  REGISTRATION_INCOMPLETE: 'appHome.registrationIncomplete',
};
export const hasReasonSentence = (error) => Object.hasOwn(REASON_SENTENCES, error?.reason);

// 雲端對這個請求本身的定論（4xx 加原因碼，例如鑰匙已作廢）：同樣的請求重送也一樣，不必再送。
// 5xx、本機原因（離線、逾時）是這一次沒做成，可以再送。
export const isCloudVerdict = (error) => !error?.local && error?.code >= 400 && error?.code < 500 && !!error?.reason;

// The toast text for a caught error. Biz writes the sentence, the failing layer's own words follow untouched;
// a refusal by the platform (NotAllowedError) is a permission problem, a request that never reached the backend
// or never got an answer says so, a cloud refusal is told by its reason code, anything else is a failed operation.
// values 是句子裡的變數（例如裝置名稱）。
export const failureMessage = (t, error, msg, values) =>
  withFailureReason(
    msg ||
      t(
        error?.name === 'NotAllowedError'
          ? 'appHome.permissionDenied'
          : (error?.local && LOCAL_SENTENCES[error.code]) || REASON_SENTENCES[error?.reason] || 'lockSettings.failed',
        { ...values, name: values?.name || t('appHome.thisDevice') }
      ),
    failureReason(error)
  );
