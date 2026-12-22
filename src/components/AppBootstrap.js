import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import i18n from '@/i18n';
import { isAppShell } from '@/services/appBridge';
import { prepareAppSession } from '@/services/appSession';
import { systemLoginId, systemSession } from '@/services/systemAuth';
import { dropRestoreKey, keepRestoreKey, restoreSignIn, skipRestoreSignIn } from '@/services/restoreKey';
import {
  createSnackbarNotifier,
  failureMessage,
  failureReason,
  notifyOperationFailure,
  reportFailure,
  setFailureReporter,
} from '@/services/operationFailure';
import AppOfflineDevices, { AppOfflineStateContext } from './AppOfflineDevices';
import { PageLoading } from './deferredComponent';
import GSnackbar from './SnackBar';

export default function AppBootstrap({ children }) {
  const location = useLocation();
  const [ready, setReady] = useState(() => !isAppShell && !systemLoginId());
  const [{ devices, retired }, setOffline] = useState({ devices: null, retired: false });
  const setDevices = useCallback(
    (rows) => setOffline((state) => (state.retired === retired ? { devices: rows, retired } : state)),
    [retired]
  );
  const showOffline = isAppShell && location.pathname === '/' && !retired;
  const localState = useMemo(() => ({ devices, setDevices }), [devices, setDevices]);
  const [connecting, setConnecting] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [toast, showToast] = useState({ open: false, msg: '' });
  const sessionFailure = useRef(null);
  // GlobalContextProvider, which toasts failures, only mounts once the session is ready: until then this does.
  useEffect(() => {
    if (ready) return;
    const notify = createSnackbarNotifier(showToast);
    setFailureReporter((logScope, error, msg) =>
      notifyOperationFailure(notify, logScope, failureMessage(i18n.t, error, msg))
    );
    return () => setFailureReporter(null);
  }, [ready]);
  useEffect(() => {
    if (ready || !navigator.onLine) return;
    let active = true;
    setConnecting(true);
    prepareAppSession(restoreSignIn, {
      clearKey: dropRestoreKey,
      retireDevices() {
        setOffline({ devices: null, retired: true });
      },
    })
      .then(() => {
        if (isAppShell) {
          if (systemSession()) skipRestoreSignIn();
          keepRestoreKey();
        }
        if (active) setReady(true);
      })
      .catch((error) => {
        if (!isAppShell && !systemLoginId()) {
          if (active) setReady(true);
          return;
        }
        const reason = failureReason(error);
        // Retried every 15 seconds while it keeps failing: the same failure is reported once.
        if (sessionFailure.current === reason) return;
        sessionFailure.current = reason;
        reportFailure('components/AppBootstrap.prepareAppSession', error);
      })
      .finally(() => {
        if (active) setConnecting(false);
      });
    return () => {
      active = false;
    };
  }, [ready, attempt]);
  // Non-device routes must also reconnect without rendering the device-list fallback.
  useEffect(() => {
    if (ready || connecting || showOffline) return;
    const reconnect = () => {
      if (navigator.onLine && !document.hidden) setAttempt((value) => value + 1);
    };
    window.addEventListener('online', reconnect);
    document.addEventListener('visibilitychange', reconnect);
    const timer = window.setInterval(reconnect, 15000);
    return () => {
      window.removeEventListener('online', reconnect);
      document.removeEventListener('visibilitychange', reconnect);
      window.clearInterval(timer);
    };
  }, [ready, connecting, showOffline]);
  return (
    <AppOfflineStateContext.Provider value={localState}>
      {ready ? (
        children
      ) : showOffline ? (
        <AppOfflineDevices retry={() => setAttempt((value) => value + 1)} connecting={connecting} />
      ) : !isAppShell || connecting || retired ? (
        <PageLoading />
      ) : null}
      {!ready && <GSnackbar value={toast} />}
    </AppOfflineStateContext.Provider>
  );
}
