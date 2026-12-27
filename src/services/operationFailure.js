// Failures are shown, not hidden: the toast carries whatever the failing layer said (backend code, native
// reason, exception text), so the real problem is visible to users, support and us. Nothing is filtered here.
const ERROR_TOAST_MS = 4000;
let notifications = 0;
let reporter = null;

export function logOperationFailure(scope = 'unknown', reason = 'operationFailed') {
  console.warn('[Biz operation failed]', { scope, reason });
}

// The app-wide setSnackbarValue. An error notification is logged and shown like any other, only longer.
export function createSnackbarNotifier(showSnackbar) {
  return (notification) => {
    if (notification?.open) notifications++;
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

// How many toasts have been opened so far: a shared reply handler compares it before and after the page's own
// callback to tell whether the page already reported the failure.
export const notificationCount = () => notifications;

// Failures met outside a page (a reply nobody reported, an exception thrown while handling a reply) are toasted
// through the app-wide notifier, which GlobalContextProvider installs here.
export const setFailureReporter = (report) => {
  reporter = report;
};

export function reportFailure(logScope, error, msg) {
  if (error instanceof Error) console.error(error);
  reporter?.(logScope, error, msg);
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
// A backend reply or an SDK error carries a code next to its message; both are kept. (A DOMException's legacy
// numeric code says nothing its name does not.)
export const failureReason = (error) => {
  if (typeof error === 'string') return error || true;
  const code = typeof DOMException !== 'undefined' && error instanceof DOMException ? undefined : error?.code;
  return [code, error?.message].filter((part) => part !== undefined && part !== null && part !== '').join(' ') || true;
};

// "<translated sentence> (<underlying reason>)" when the reason is known.
export const withFailureReason = (msg, reason) => (typeof reason === 'string' && reason ? `${msg} (${reason})` : msg);

const LOCAL_SENTENCES = {
  offline: 'appHome.networkError',
  timeout: 'lockSettings.noReply',
  not_changed: 'peripheral.notChanged',
  guest_key: 'lockSettings.connectBluetooth',
  no_gateway: 'lockSettings.noBluetoothNoGateway',
  view_only: 'cs.worldMap.viewOnly',
};

// The toast text for a caught error. Biz writes the sentence, the failing layer's own words follow untouched;
// a refusal by the platform (NotAllowedError) is a permission problem, a request that never reached the backend
// or never got an answer says so, anything else is a failed operation.
export const failureMessage = (t, error, msg) =>
  withFailureReason(
    msg ||
      t(
        error?.name === 'NotAllowedError'
          ? 'appHome.permissionDenied'
          : (error?.local && LOCAL_SENTENCES[error.code]) || 'lockSettings.failed'
      ),
    failureReason(error)
  );
