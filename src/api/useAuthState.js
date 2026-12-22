import { preserveGuestDevices } from '@/services/guestDevices';
import { preserveRemovedDevices } from '@/services/removedDevices';
import {
  adoptUserSession,
  appHostSupports,
  appSessionRevision,
  currentAppToken,
  currentUserSession,
  isGuestAppSession,
  retireAppSession,
  initialAppToken,
  isTokenFresh,
} from '@/services/appSession';
import {
  endSystemLogin,
  preserveSystemLogout,
  retrySystemLogout,
  startSystemLogin,
  systemAuthEnabled,
  systemLoginId,
  systemSession,
  watchSystemSession,
} from '@/services/systemAuth';
import { dropRestoreKey, keepRestoreKey, skipRestoreSignIn } from '@/services/restoreKey';
import { isAppHome } from '@/services/deviceService';
import { useEffect, useRef, useState } from 'react';
import { gConfig } from '@constants/gConfig.js';
import WebSocketManager from '../websocket/WebSocketManager.ts';
import { Auth } from '@aws-amplify/auth';
import { Hub } from '@aws-amplify/core';
import { PATHS } from '@/routes/manifest';
import { saveAppearance } from '@/theme/appearance';
import { failureReason, reportFailure } from '@/services/operationFailure';
import i18n from '@/i18n';

const AUTH_EVENTS = {
  SIGN_IN: 'signIn',
  SIGN_UP: 'signUp',
  SIGN_OUT: 'signOut',
  TOKEN_REFRESH: 'tokenRefresh',
  TOKEN_REFRESH_FAILURE: 'tokenRefresh_failure',
  MFA_REQUIRED: 'mfaRequired',
  COGNITO_HOSTED_UI: 'cognitoHostedUI',
  COGNITO_HOSTED_UI_FAILURE: 'cognitoHostedUI_failure',
  CONFIGURED: 'configured',
  USER_DELETED: 'userDeleted',
};

// Cognito rejected the session itself; any other refresh failure (offline, throttling) is temporary.
const SESSION_REJECTED = ['NotAuthorizedException', 'UserNotFoundException', 'PasswordResetRequiredException'];

export const useAuthState = () => {
  const [loginState, setLoginState] = useState(
    isAppHome && initialAppToken() ? gConfig.loginState.login : gConfig.loginState.loginOut
  );
  const [isClearData, setIsClearData] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [logoutAll, setLogoutAll] = useState(null);
  const submittingAll = useRef(false);
  const pendingRetirement = useRef(null);
  const [user, setUser] = useState({});

  const clearSystemKey = async (id) => {
    if (pendingRetirement.current === id) {
      await retireAppSession(true);
      pendingRetirement.current = null;
    }
    await dropRestoreKey(id);
  };

  useEffect(() => {
    const checkAuthStatus = async () => {
      const revision = appSessionRevision();
      try {
        const jwtToken = await currentAppToken();
        if (revision !== appSessionRevision()) return;
        if (isAppHome) setLoginState(gConfig.loginState.login);
        console.log('会话有效');
        WebSocketManager.connect(jwtToken);
      } catch (error) {
        if (revision !== appSessionRevision()) return;
        console.log('会话无效', error);
        // 退出登录
        if (!isAppHome) {
          if (systemAuthEnabled && error?.message === 'No current user' && !localStorage.getItem('curLogin')) return;
          // 'No current user' 是本来就没登录，不是失败。
          if (error !== 'No current user' && error?.message !== 'No current user')
            reportFailure('api/useAuthState.checkAuthStatus', error, i18n.t('appHome.loginRequired'));
          handleSignout();
        }
        // A failed refresh is not a sign-out: retain the native offline device scope.
      }
    };
    const handleConnectionFailure = async (currentToken) => {
      console.log('【Auth】WebSocket 重试多次失败，检查 token 有效期');
      if (isTokenFresh(currentToken)) {
        console.log('【Auth】憑證還在有效期內，繼續退避重連');
        return false;
      }
      console.log('【Auth】憑證已到期或快到期，重新取得');
      await checkAuthStatus();
      return true;
    };
    const authListener = ({ payload }) => {
      const { event, data } = payload;
      switch (event) {
        case AUTH_EVENTS.SIGN_IN:
          console.log('用户已登录');
          // 处理登录成功事件
          break;

        case AUTH_EVENTS.SIGN_OUT:
          console.log('用户已登出');
          WebSocketManager.closeConnection(true);
          break;

        case AUTH_EVENTS.TOKEN_REFRESH:
          console.log('令牌已刷新');
          // 处理令牌刷新事件
          break;

        case AUTH_EVENTS.TOKEN_REFRESH_FAILURE:
          console.log('令牌刷新失败', data);
          // 处理令牌刷新失败
          if (!isAppHome || SESSION_REJECTED.includes(data?.code)) {
            reportFailure('api/useAuthState.tokenRefresh', data, i18n.t('appHome.loginRequired'));
            handleSignout();
          }
          break;

        case AUTH_EVENTS.COGNITO_HOSTED_UI:
          console.log('托管 UI 登录成功');
          // 处理托管 UI 登录
          break;

        case AUTH_EVENTS.COGNITO_HOSTED_UI_FAILURE:
          console.log('托管 UI 登录失败', data);
          // 处理托管 UI 登录失败
          break;

        case AUTH_EVENTS.CONFIGURED:
          console.log('Auth 模块已配置');
          break;

        default:
          break;
      }
    };
    Hub.listen('auth', authListener);
    const stopWatching = watchSystemSession(
      () => {
        WebSocketManager.closeConnection(true);
        if (systemSession()?.loginId !== systemLoginId()) {
          window.location.replace(isAppHome ? PATHS.root + '?appHome=1' : PATHS.login);
          return;
        }
        handleSignout(undefined, systemSession());
      },
      (error) => reportFailure('api/useAuthState.systemLogout', error, i18n.t('pages.login.SystemLogoutPending')),
      clearSystemKey
    );
    checkAuthStatus();
    WebSocketManager.setConnectionFailureCallback(handleConnectionFailure);
    return () => {
      stopWatching?.();
      Hub.remove('auth', authListener);
    };
  }, []);

  const handleSign = async ({ loginMail, cb }) => {
    // 已注册的账号每次都会报 UsernameExistsException，属于正常；其他原因留着，登录也失败时一并报出。
    let signUpError = null;
    await Auth.signUp({
      username: loginMail,
      password: 'Aa123456',
    })
      .then((_user) => {})
      .catch((err) => {
        console.log(err);
        if (err?.code !== 'UsernameExistsException') signUpError = err;
      });
    // [aws用戶登入-2(客製化驗證)]拿註冊好的aws用戶登入
    // 並經過sign up challenge =>define auth challenge => verify auth challange的lambda
    await Auth.signIn(loginMail)
      .then((user) => {
        if (user.challengeName === 'CUSTOM_CHALLENGE' && typeof window !== 'undefined') {
          setUser(user);
          cb && cb(user);
        } else {
          cb && cb(Object.assign(new Error(`${user.challengeName}`), { code: 'unexpected_challenge' }));
        }
      })
      .catch((err) => {
        console.log(err);
        if (signUpError && signUpError.code !== err?.code) {
          const reason = `${failureReason(err)}; signUp: ${failureReason(signUpError)}`;
          cb && cb(new Error(reason));
          return;
        }
        cb && cb(err);
      });
  };

  const handleSignout = async (cb, revokedSession, confirmed = false) => {
    const system = systemSession();
    if (revokedSession && revokedSession !== system) throw new Error('Session changed');
    if (isAppHome) setIsSigningOut(true);
    let failure = null;
    let canClear = !isAppHome && !system;
    try {
      if (system && system.loginId !== systemLoginId()) throw new Error('Session changed');
      if (isAppHome || system) {
        if (isAppHome && revokedSession) pendingRetirement.current = system.loginId;
        else await retireAppSession();
        if (system) endSystemLogin(system);
        canClear = true;
      }
      if (!system) {
        await dropRestoreKey();
        await Auth.forgetDevice().catch(() => {});
        await Auth.signOut();
      }
    } catch (error) {
      failure = error;
    }
    if (canClear) {
      clearCache();
      skipRestoreSignIn();
      setIsClearData(true);
      if (system) {
        try {
          await retrySystemLogout(clearSystemKey, confirmed ? system.loginId : undefined);
        } catch (error) {
          failure = error;
        }
      }
    } else {
      setIsSigningOut(false);
    }
    const result = failure ? { success: false, error: failureReason(failure) } : { success: true };
    if (cb) cb(result);
    else if (failure) reportFailure('api/useAuthState.handleSignout', failure);
    if (isAppHome && canClear) window.location.replace(`${PATHS.meHomepage}?appHome=1`);
    return result;
  };

  const confirmLogoutAll = async () => {
    if (!logoutAll || submittingAll.current) return;
    submittingAll.current = true;
    setLogoutAll({ ...logoutAll, busy: true });
    try {
      await logoutAll.session.logoutAll();
      await handleSignout(undefined, logoutAll.session, true);
    } catch (error) {
      reportFailure('api/useAuthState.logoutAll', error, i18n.t('setting.logoutAllFailed'));
    } finally {
      submittingAll.current = false;
      setLogoutAll(null);
    }
  };

  const clearCache = () => {
    setLoginState(gConfig.loginState.loginOut);
    WebSocketManager.closeConnection(true);
    preserveSystemLogout(() => {
      if (isAppHome) preserveRemovedDevices(() => preserveGuestDevices(() => localStorage.clear()));
      else localStorage.clear();
    });
    saveAppearance();
  };

  const autoLogin = (jwtToken) => {
    setLoginState(gConfig.loginState.login);
    WebSocketManager.connect(jwtToken);
  };

  const handleChallenge = async ({ pagePwd, cb }) => {
    // 只有送出驗證碼這一步決定登入成不成功；拿到工作階段之後的事出錯，不算登入失敗
    let session;
    try {
      session = (await Auth.sendCustomChallengeAnswer(user, pagePwd)).signInUserSession; // 先經過create challenge的lambda
    } catch (error) {
      cb && cb(error instanceof Error ? error : new Error(`${error}`));
      return;
    }
    // 验证码不对时 Cognito 不报错，而是再出一题：没有拿到会话。
    if (!session) {
      cb && cb(Object.assign(new Error(''), { wrongCode: true }));
      return;
    }
    if (isAppHome) {
      await adoptUserSession();
      keepRestoreKey();
    }
    autoLogin(session.getIdToken().getJwtToken());
    setIsClearData(false);
    setTimeout(() => {
      cb && cb(user);
    }, 0);
  };

  const currentUserInfo = async () => {
    if (systemSession()) return { attributes: { email: systemSession().email } };
    const res = await Auth.currentUserInfo();
    return res;
  };

  const canSystemLogin =
    systemAuthEnabled && !systemSession() && (!isAppHome || (appHostSupports('systemAuth') && isGuestAppSession()));
  const handleSystemLogin = async (signal) => {
    if (!canSystemLogin || (await currentUserSession())) throw new Error('Session changed');
    if (!signal.aborted) return startSystemLogin(signal, dropRestoreKey, adoptUserSession);
  };

  return {
    systemSignedIn: Boolean(systemSession()),
    requestLogoutAll: () => systemSession() && setLogoutAll({ session: systemSession() }),
    logoutAll: logoutAll && {
      email: logoutAll.session.email,
      busy: logoutAll.busy,
      onClose: () => setLogoutAll(null),
      onConfirm: confirmLogoutAll,
    },
    canSystemLogin,
    handleSystemLogin,
    autoLogin,
    loginState,
    setLoginState,
    isClearData,
    isSigningOut,
    handleSign,
    handleChallenge,
    handleSignout,
    currentUserInfo,
  };
};
