// Failures are shown, not hidden: the toast carries whatever the failing layer said (backend code, native
// reason, exception text), so the real problem is visible to users, support and us. Nothing is filtered here.
const ERROR_TOAST_MS = 4000;

export function logOperationFailure(scope = 'unknown', reason = 'operationFailed') {
  console.warn('[Biz operation failed]', { scope, reason });
}

// The app-wide setSnackbarValue. An error notification is logged and shown like any other, only longer.
export function createSnackbarNotifier(showSnackbar) {
  return (notification) => {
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

// What a failed state should remember: the underlying error's own text when there is one, otherwise just "failed".
export const failureReason = (error) => (typeof error === 'string' && error) || error?.message || true;

// "<translated sentence> (<underlying reason>)" when the reason is known.
export const withFailureReason = (msg, reason) => (typeof reason === 'string' && reason ? `${msg} (${reason})` : msg);
