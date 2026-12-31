import { isBotModel, isScriptBotModel } from '@/services/botScripts';
import { appPromotion } from '@/services/appPromotion';
import { receiveAssistantLink } from '@/services/assistantHandoff';
import { appOperation, uploadBattery } from '@/services/appOperations';
import { isPeripheralModel } from '@/services/peripheralSettings';
import usePeripheralSettings from '@/hooks/usePeripheralSettings';
import { setEnvId } from '@/utils/envIdentity';
import { carryInstallationKeys, rememberGuestDevices } from '@/services/guestDevices';
import { useTranslation } from 'react-i18next';
import { gConfig } from '@/constants/gConfig';
import { URLs } from '@/constants/URLs';
import { cloudCallback } from '@/services/cloudCallback';
import { useContext, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { deviceService, isAppHome } from '@/services/deviceService';
import { onNativeEvent, requestNative, notifyNative, takeEarlyNavigate } from '@/services/appBridge';
import { appQrScanner } from '@/services/appQrScanner';
import { currentAppToken, isGuestAppSession } from '@/services/appSession';
import { rememberBleSnapshotRows } from '@/services/bleSnapshot';
import { biz3utils } from '@/utils/biz3utils';
import { qrMode } from '@/constants/qrType';
import WebSocketManager from '@/websocket/WebSocketManager.ts';
import {
  appRouteInfo,
  appTabPaths,
  closeTopAppLayer,
  currentAppTab,
  onAppLayersChange,
  rememberAppTab,
} from '@/services/appNavigation';
import { PATHS } from '@/routes/manifest';
import {
  failureMessage,
  failureReason,
  hasReasonSentence,
  isCloudVerdict,
  notifyOperationFailure,
} from '@/services/operationFailure';

export default function AppHomeRuntime() {
  const navigate = useNavigate();
  const background = new URLSearchParams(window.location.search).get('background') === '1';
  const { t } = useTranslation();
  const location = useLocation();
  const context = useContext(GlobalStateContext);
  const current = useRef({ context, location });
  current.current = { context, location };
  const settingParams = new URLSearchParams(location.search);
  const settingId = settingParams.get('deviceUUID');
  const settingModel =
    context.gManageDevice.companyDevices.find((d) => d.deviceUUID?.toUpperCase() === settingId?.toUpperCase())
      ?.deviceModel || settingParams.get('deviceModel');
  // The parent setting and credentials page own their watches. Keep the same BLE connection across other child pages.
  const peripheralChild =
    location.pathname.startsWith(`${PATHS.deviceSetting.index}/`) &&
    location.pathname !== PATHS.deviceSetting.credentials &&
    isPeripheralModel(settingModel);
  usePeripheralSettings(peripheralChild ? settingId : undefined, settingModel === 'wm_2');
  // APP 整頁文字不能選（App.js），點在不能選的地方不會自己取消選取：點一下任何非輸入處就取消
  useEffect(() => {
    if (!isAppHome) return;
    const clear = ({ target }) => {
      if (!target.closest?.('input, textarea, [contenteditable]')) window.getSelection()?.removeAllRanges();
    };
    document.addEventListener('click', clear);
    return () => document.removeEventListener('click', clear);
  }, []);
  useEffect(() => {
    if (!isAppHome || background) return;
    appPromotion.clear();
    const account = context.gStripe.customerInfo.subUUID;
    if (!account) return;
    const refresh = () => appPromotion.refresh(account).catch(() => {});
    refresh();
    const offConnection = WebSocketManager.onConnectionIdChange(refresh);
    const offNative = onNativeEvent(({ type }) => {
      if (type === 'resume' || type === 'push') refresh();
    });
    return () => {
      offConnection();
      offNative();
      appPromotion.clear();
    };
  }, [context.gStripe.customerInfo.subUUID]);
  const tabIndex = useRef(null);
  const devicesFailure = useRef(null);
  // 殼層重問的訪客鑰匙、帶進帳號沒做成的鑰匙：同一裝置的同一原因每次啟動只說一次；本機原因（離線、逾時）不分裝置只說一次。
  const toldFailures = useRef(new Set());
  const firstFailure = (deviceUUID, error) => {
    const key = `${error?.local ? '' : deviceUUID}:${failureReason(error)}`;
    if (toldFailures.current.has(key)) return false;
    toldFailures.current.add(key);
    return true;
  };
  const loadingAccount = useRef(false);
  useEffect(() => {
    if (!isAppHome) return;
    if (context.gAuth.loginState === gConfig.loginState.loginOut) {
      loadingAccount.current = false;
      notifyNative('devices', { devices: [] });
      return;
    }
    if (
      context.gAuth.loginState === gConfig.loginState.login &&
      !context.gStripe.customerInfo.companyID &&
      !loadingAccount.current
    ) {
      loadingAccount.current = true;
      context.gStripe.getCustomerInfo('ch_CandyhouseMobile');
    }
  }, [context.gAuth.loginState, context.gStripe.customerInfo.companyID]);
  useEffect(() => {
    if (!isAppHome) return;
    const go = (target, replace = false) => {
      const url = new URL(target, window.location.origin);
      if (url.origin !== window.location.origin) {
        // 外部網址在 APP 的網頁檢視開；開不了就交給系統瀏覽器
        const external = url.href;
        if ([URLs.url, URLs.globalShop].includes(url.origin)) url.searchParams.set('sesameApp', '1');
        requestNative('openWebPage', { url: url.href })
          .catch(() => requestNative('external', { url: external }))
          .catch(showError);
        return;
      }
      navigate({ pathname: url.pathname, search: url.search }, { replace });
    };
    // 只有新收到的原生連結或推播能取代待接續的對話，App 內的按鈕只負責導頁。
    const navigateFromNative = (target) => {
      if (!receiveAssistantLink(target)) go(target);
    };
    const back = () => {
      if (closeTopAppLayer()) return;
      const path = current.current.location.pathname;
      const index = window.history.state?.idx ?? 0;
      if (path === PATHS.appRegister || path === PATHS.login) go(currentAppTab(), true);
      else if (index > (tabIndex.current ?? 0)) navigate(-1);
      else go(currentAppTab(), true);
    };
    const showError = (error, msg, values) =>
      notifyOperationFailure(
        current.current.context.setSnackbarValue,
        'components/AppHomeRuntime.showError',
        failureMessage(t, error, msg, values)
      );
    // The shell asks again on every reconnect: one device's same reason is told once, an offline reason once for all.
    const showGuestKeyFailure = (deviceUUID, error) => {
      // The page's own socket is being re-established while the phone is online; the shell asks again right after.
      if (error?.code === 'offline' && navigator.onLine) return;
      if (!firstFailure(deviceUUID, error)) return;
      const device = current.current.context.gManageDevice.companyDevices.find(
        (item) => item.deviceUUID.toUpperCase() === deviceUUID?.toUpperCase()
      );
      // 雲端給了原因碼的（失效、未到開始時間、過期…）由原因碼的句子說明；其餘是這一次沒能確認。
      const name = device?.deviceName || '';
      showError(error, hasReasonSentence(error) ? undefined : t('appHome.guestKeyUnverified', { name }), { name });
    };
    const showNotice = (msg) => current.current.context.setSnackbarValue({ open: true, msg, severity: 'warning' });
    const refresh = async () => {
      const ctx = current.current.context;
      if (ctx.gAuth.loginState !== gConfig.loginState.login) return;
      try {
        await currentAppToken();
        WebSocketManager.connect();
        ctx.gManageDevice.getCompanyDevices();
        if (!isGuestAppSession() && ctx.gStripe.customerInfo.isAnonymous === false) {
          ctx.gManageEmployee.getEmployees();
        }
      } catch (error) {
        showError(error);
      }
    };
    // Biz 自己畫的掃描器；掃到的是聯絡人或鑰匙的 QR
    const startScan = () => {
      if (appQrScanner.getSnapshot()) return;
      appQrScanner
        .open()
        .then((value) => value !== null && scan(value))
        .catch(showError);
    };
    const scan = (value) => {
      const ctx = current.current.context;
      try {
        const url = new URL(value);
        const friend = url.searchParams.get(qrMode.QR_FRIEND);
        if (url.searchParams.get('t') === qrMode.QR_FRIEND && friend) {
          if (isGuestAppSession() || ctx.gStripe.customerInfo.isAnonymous) {
            showNotice(t('appHome.loginRequired'));
            return;
          }
          ctx.gManageEmployee.addEmployee(
            [{ friendID: friend.toLowerCase(), companyID: ctx.gStripe.customerInfo.companyID }],
            (response) => {
              // useManageEmployee displays the localized contact error.
              if (!response.success) return;
              ctx.gManageEmployee.getEmployees();
              go(PATHS.contacts);
            }
          );
          return;
        }
        if (url.searchParams.get('t') !== 'sk' || !url.searchParams.get('sk')) throw new Error();
      } catch (_) {
        showNotice(t('appHome.unsupportedQr'));
        return;
      }
      ctx.gManageGroup.redeemQRToken(value, (response) => {
        if (!response.success) {
          showError(response, t('appHome.qrRedeemFailed'));
          return;
        }
        // 兌換時伺服器已經把裝置綁好：重新讀裝置清單，機型只用來決定去哪一頁
        ctx.gManageDevice.getCompanyDevices();
        const model = biz3utils.parseDeviceKeyFromUrl(response.data)?.deviceModel;
        if (model === gConfig.sesameDeviceModel.sesame_face_3) {
          go(PATHS.vision);
        } else go('/');
      });
    };
    const unsubscribe = onNativeEvent(({ type, data }) => {
      if (type === 'cloudRequest') {
        // The shell hands this reason on to whoever asked, so the cloud's own words reach the screen.
        const fail = (error) => {
          const reason = failureReason(error);
          notifyNative('cloudResponse', {
            requestId: data.requestId,
            success: false,
            error: reason === true ? 'failed' : reason,
          });
        };
        if (data.op === 'widgetCommand') {
          const device = current.current.context.gManageDevice.companyDevices.find(
            (item) => item.deviceUUID.toUpperCase() === data.deviceUUID?.toUpperCase()
          );
          const operation = data.body?.operation;
          if (!device) {
            fail('no_device');
            return;
          }
          if (!['toggle', 'lock', 'unlock'].includes(operation)) {
            fail('unsupported_operation');
            return;
          }
          current.current.context.gIot
            .sendCommandToWM2({
              device_id: device.deviceUUID,
              sescretKey: device.secretKey,
              cmd: isScriptBotModel(device.deviceModel)
                ? 170 + Number(device.stateInfo?.scriptList?.find((row) => row.isDefault === 1)?.actionIndex || 0)
                : isBotModel(device.deviceModel)
                  ? 89
                  : operation === 'lock'
                    ? 82
                    : operation === 'unlock'
                      ? 83
                      : 88,
            })
            .then(({ settled }) => settled)
            .then(() => notifyNative('cloudResponse', { requestId: data.requestId, success: true }))
            .catch(fail);
          return;
        }
        const allowed = ['registerOs2', 'registerOs3', 'signGuestKey', 'history', 'firmware', 'battery'];
        if (!allowed.includes(data.op)) {
          fail('unsupported_op');
          return;
        }
        (data.op === 'battery'
          ? uploadBattery(
              data.body,
              data.deviceUUID,
              current.current.context.gManageDevice.companyDevices.find(
                (device) => device.deviceUUID?.toUpperCase() === data.deviceUUID?.toUpperCase()
              )?.stateInfo?.isRechargeBattery
            )
          : appOperation(data.op, data.body, { deviceUUID: data.deviceUUID })
        )
          .then((result) => notifyNative('cloudResponse', { requestId: data.requestId, success: true, data: result }))
          .catch((error) => {
            fail(error);
            if (data.op === 'signGuestKey') showGuestKeyFailure(data.body?.deviceId, error);
          });
      } else if (type === 'snapshot') {
        deviceService.receiveSnapshot(data);
        rememberBleSnapshotRows(data);
      } else if (type === 'discovery') deviceService.receiveDiscovery(data);
      // Pushes carrying a route (e.g. a Face3 doorbell opening /vision) navigate inside the page.
      else if (type === 'navigate') navigateFromNative(data);
      else if (type === 'back') back();
      else if (type === 'resume' || type === 'push') refresh();
      else if (type === 'error') showError(data);
      else if (type === 'permissionDenied') showError(data, t('appHome.permissionDenied'));
    });
    const navigateTo = ({ detail }) => go(detail);
    window.addEventListener('app-refresh', refresh);
    window.addEventListener('app-navigate', navigateTo);
    window.addEventListener('app-back', back);
    window.addEventListener('app-scan-qr', startScan);
    notifyNative('ready');
    // A navigate that arrived before this subscription (cold start from a push) would be lost.
    const early = takeEarlyNavigate();
    if (early) navigateFromNative(early);
    return () => {
      unsubscribe();
      window.removeEventListener('app-refresh', refresh);
      window.removeEventListener('app-navigate', navigateTo);
      window.removeEventListener('app-back', back);
      window.removeEventListener('app-scan-qr', startScan);
    };
  }, [navigate, t]);
  // 離線重新載入需要 appHome。只更新瀏覽器的網址，不能再導頁一次而清掉原本的路由狀態。
  useEffect(() => {
    if (!isAppHome) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('appHome') !== '1') {
      url.searchParams.set('appHome', '1');
      window.history.replaceState(window.history.state, '', url);
    }
  }, [location.key]);
  useEffect(() => {
    if (!isAppHome || background || !context.gStripe.customerInfo.subUUID) return;
    let active = true;
    let running = false;
    let retry;
    let attempts = 0;
    const account = context.gStripe.customerInfo.subUUID;
    const guest = context.gStripe.customerInfo.isAnonymous === true;
    const sameAccount = () =>
      active && current.current.context.gStripe.customerInfo.subUUID === account && isGuestAppSession() === guest;
    const syncPush = async () => {
      if (running || !sameAccount()) return;
      running = true;
      clearTimeout(retry);
      try {
        const { data } = await requestNative('pushInfo');
        if (!sameAccount()) return;
        if (!guest) await appOperation('bindPush', { pushToken: data.pushToken, platform: data.platform }, { account });
        if (!sameAccount()) return;
        const response = await appOperation(
          'subscribePush',
          {
            action: 'subscribeToTopic',
            topicName: 'app_announcements',
            pushToken: data.pushToken,
            appIdentifyId: data.appIdentifyId,
            platform: data.platform,
            env: data.env,
          },
          { account, language: data.language }
        );
        const result = typeof response?.body === 'string' ? JSON.parse(response.body) : response;
        if (!result?.success || !result.envId) throw new Error('Push subscription failed');
        if (!sameAccount()) return;
        setEnvId(result.envId);
        current.current.context.gStripe.setCustomerInfo((previous) =>
          previous.subUUID === account ? { ...previous, envId: result.envId } : previous
        );
        attempts = 0;
      } catch (error) {
        if (sameAccount()) {
          if (++attempts < 3) retry = setTimeout(syncPush, attempts * 5000);
          else
            notifyOperationFailure(
              current.current.context.setSnackbarValue,
              'components/AppHomeRuntime.syncPush',
              failureMessage(t, error)
            );
        }
      } finally {
        running = false;
      }
    };
    const retryPush = () => {
      attempts = 0;
      syncPush();
    };
    syncPush();
    const off = onNativeEvent(({ type }) => {
      if (type === 'resume' || type === 'push') retryPush();
    });
    window.addEventListener('online', retryPush);
    return () => {
      active = false;
      clearTimeout(retry);
      off();
      window.removeEventListener('online', retryPush);
    };
  }, [context.gStripe.customerInfo.subUUID, context.gStripe.customerInfo.isAnonymous, t]);
  const uploading = useRef(false);
  useEffect(() => {
    if (!isAppHome || !context.gManageDevice.devicesLoaded || !context.gStripe.customerInfo.companyID) return;
    const account = context.gStripe.customerInfo.subUUID;
    const guest = context.gStripe.customerInfo.isAnonymous === true;
    if (guest && isGuestAppSession()) rememberGuestDevices(account, context.gManageDevice.companyDevices);
    let active = true;
    const sameAccount = () =>
      current.current.context.gStripe.customerInfo.subUUID === account &&
      current.current.context.gAuth.loginState === gConfig.loginState.login &&
      isGuestAppSession() === guest;
    const sync = async () => {
      if (!active || uploading.current || !sameAccount() || current.current.location.pathname === PATHS.appRegister)
        return;
      uploading.current = true;
      try {
        const { data: keys } = await requestNative('localKeys');
        for (const key of keys) {
          if (!sameAccount()) return;
          // 一把鑰匙的失敗只說那一把，其餘照常進行
          try {
            await cloudCallback((cb) => current.current.context.gManageDevice.addSesameDevicesToBiz3([key], cb));
            if (!sameAccount()) return;
            await requestNative('keysUploaded', { deviceUUID: key.deviceUUID });
          } catch (error) {
            if (!sameAccount()) return;
            notifyOperationFailure(
              current.current.context.setSnackbarValue,
              'components/AppHomeRuntime.sync',
              failureMessage(t, error, undefined, { name: key.deviceName || '' })
            );
            // 雲端的定論（例如訪客鑰匙已作廢）：這把鑰匙的交接到此為止，向原生確認，之後不再重送。
            if (isCloudVerdict(error)) await requestNative('keysUploaded', { deviceUUID: key.deviceUUID });
          }
        }
      } catch (error) {
        if (sameAccount())
          notifyOperationFailure(
            current.current.context.setSnackbarValue,
            'components/AppHomeRuntime.sync',
            failureMessage(t, error)
          );
      } finally {
        uploading.current = false;
        if (!active) window.dispatchEvent(new Event('app-keys-sync'));
      }
    };
    sync();
    const off = onNativeEvent(({ type }) => {
      if (type === 'resume') sync();
    });
    window.addEventListener('online', sync);
    window.addEventListener('app-keys-sync', sync);
    return () => {
      active = false;
      off();
      window.removeEventListener('online', sync);
      window.removeEventListener('app-keys-sync', sync);
    };
  }, [
    context.gManageDevice.devicesLoaded,
    context.gManageDevice.companyDevices,
    context.gStripe.customerInfo.companyID,
    context.gStripe.customerInfo.subUUID,
    context.gStripe.customerInfo.isAnonymous,
    location.pathname,
  ]);
  // 登入後把安裝身份（未登入時）持有的鑰匙帶進帳號。帳號的裝置清單載入後跑一次；
  // 這一次沒做成的（留在帳本）在回到前景、恢復連線時再送。雲端對一把鑰匙的定論不重問：那一列已不在帳本。
  useEffect(() => {
    const { subUUID: account, companyID, isAnonymous } = context.gStripe.customerInfo;
    if (!isAppHome || !context.gManageDevice.devicesLoaded || !companyID || isAnonymous === true) return;
    let active = true;
    let carrying = false;
    const sameAccount = () =>
      active &&
      current.current.context.gStripe.customerInfo.subUUID === account &&
      current.current.context.gAuth.loginState === gConfig.loginState.login &&
      !isGuestAppSession();
    // 同一把鑰匙的同一原因每次啟動只說一次
    const tell = (deviceUUID, error, values) => {
      if (sameAccount() && firstFailure(deviceUUID, error))
        notifyOperationFailure(
          current.current.context.setSnackbarValue,
          'components/AppHomeRuntime.carry',
          failureMessage(t, error, undefined, values)
        );
    };
    const carry = async () => {
      if (carrying || !sameAccount()) return;
      carrying = true;
      try {
        const { carried, rejected, failed, error } = await carryInstallationKeys({
          account,
          deviceKey: async (deviceUUID) => (await requestNative('deviceKey', { deviceUUID })).data,
          upload: (batch, source) => appOperation('uploadKeys', batch, { account, guestIdentityId: source }),
          isCurrent: sameAccount,
        });
        if (carried && sameAccount()) current.current.context.gManageDevice.getCompanyDevices();
        [...rejected, ...failed].forEach(({ item, error }) =>
          tell(item.deviceUUID, error, { name: item.deviceName || '' })
        );
        if (error) tell('', error);
      } catch (error) {
        tell('', error);
      } finally {
        carrying = false;
      }
    };
    carry();
    const off = onNativeEvent(({ type }) => {
      if (type === 'resume') carry();
    });
    window.addEventListener('online', carry);
    return () => {
      active = false;
      off();
      window.removeEventListener('online', carry);
    };
  }, [
    context.gManageDevice.devicesLoaded,
    context.gStripe.customerInfo.companyID,
    context.gStripe.customerInfo.subUUID,
    context.gStripe.customerInfo.isAnonymous,
  ]);
  useEffect(() => {
    if (!isAppHome) return;
    if (appTabPaths.includes(location.pathname)) {
      rememberAppTab(location.pathname);
      tabIndex.current = window.history.state?.idx ?? 0;
    }
    const report = () => notifyNative('route', appRouteInfo(location.pathname));
    report();
    // System back closes an open menu, scanner or sheet first; the host learns that from the route.
    return onAppLayersChange(report);
  }, [location.pathname]);
  const signedIn = context.gStripe.customerInfo.isAnonymous === false && !isGuestAppSession();
  const profile = context.gManageEmployee.currentUserProfile;
  const profileLoaded = !!(profile?.name || profile?.email);
  useEffect(() => {
    // OS2 BLE history tags carry the account name, so load the profile once for signed-in users.
    if (isAppHome && signedIn && !profileLoaded) context.gManageEmployee.getCurrentUserInfo(undefined, true);
  }, [signedIn, profileLoaded, context.gStripe.customerInfo.subUUID]);
  // Same as the native app: account name, otherwise the "unlogin user" tag; omitted until a signed-in profile loads.
  const historyName = signedIn
    ? profileLoaded
      ? profile.name || t('appHome.unloginHistoryTag')
      : undefined
    : t('appHome.unloginHistoryTag');
  useEffect(() => {
    if (!isAppHome || !context.gManageDevice.devicesLoaded) return;
    requestNative('devices', {
      devices: context.gManageDevice.companyDevices,
      historyTag: context.gStripe.customerInfo.envId,
      historyName,
    })
      .then(() => {
        devicesFailure.current = null;
      })
      .catch((error) => {
        const reason = failureReason(error);
        // Runs on every list change: the same failure is reported once, not on each retry.
        if (devicesFailure.current === reason) return;
        devicesFailure.current = reason;
        notifyOperationFailure(
          current.current.context.setSnackbarValue,
          'components/AppHomeRuntime.devices',
          failureMessage(t, error)
        );
      });
  }, [
    context.gManageDevice.companyDevices,
    context.gManageDevice.devicesLoaded,
    context.gStripe.customerInfo.envId,
    historyName,
  ]);
  return null;
}
