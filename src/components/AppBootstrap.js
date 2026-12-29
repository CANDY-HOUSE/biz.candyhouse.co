import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import i18n from '@/i18n';
import { isAppShell } from '@/services/appBridge';
import { isSessionGone, prepareAppSession } from '@/services/appSession';
import { linkSignIn } from '@/services/accountLink';
import { keepRestoreKey, restoreSignIn } from '@/services/restoreKey';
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

// APP 裡商城的登入由 watchLink 在背景查，不擋首頁
const signInFirst = isAppShell ? restoreSignIn : linkSignIn;

export default function AppBootstrap({ children }) {
  const location = useLocation();
  // 先確認這個瀏覽器有沒有登入（沒有就看商城有沒有），再進入
  const [ready, setReady] = useState(false);
  const [devices, setDevices] = useState(null);
  const showOffline = isAppShell && location.pathname === '/';
  const localState = useMemo(() => ({ devices, setDevices }), [devices]);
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
    prepareAppSession(signInFirst)
      .then(() => {
        if (isAppShell) keepRestoreKey();
        if (active) setReady(true);
      })
      .catch((error) => {
        // 瀏覽器裡確定沒登入就進入（去登入頁）。其他失敗是暫時的：不當成沒登入，回報原因後重試
        if (!isAppShell && isSessionGone(error)) {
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
      ) : !isAppShell || connecting ? (
        <PageLoading />
      ) : null}
      {!ready && <GSnackbar value={toast} />}
    </AppOfflineStateContext.Provider>
  );
}
