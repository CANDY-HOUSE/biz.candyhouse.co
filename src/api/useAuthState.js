import { preserveGuestDevices } from '@/services/guestDevices';
import { preserveRemovedDevices } from '@/services/removedDevices';
import {
  adoptUserSession,
  currentAppToken,
  retireLegacySession,
  initialAppToken,
  isTokenFresh,
} from '@/services/appSession';
import { dropRestoreKey, keepRestoreKey, skipRestoreSignIn } from '@/services/restoreKey';
import { isAppHome } from '@/services/deviceService';
import { useEffect, useState } from 'react';
import { gConfig } from '@constants/gConfig.js';
import WebSocketManager from '../websocket/WebSocketManager.ts';
import { Auth } from '@aws-amplify/auth';
import { Hub } from '@aws-amplify/core';
import { biz3utils } from '../utils/biz3utils';
import { PATHS } from '@/routes/manifest';
import { saveAppearance } from '@/theme/appearance';
import { failureReason, reportFailure } from '@/services/operationFailure';
import i18n from '@/i18n';

// App 内桥接调用：复用 biz3utils.triggerBridge + window[callbackName] 回调机制
// 返回 false 表示不在 App 内（无 bridge），object 为 native 回调结果，null 为超时
const callAppBridge = (action, payload = {}) =>
  new Promise((resolve) => {
    const requestId = Date.now().toString();
    const callbackName = `authCallback_${requestId}`;
    const timer = setTimeout(() => {
      delete window[callbackName];
      resolve(null);
    }, 30000);
    window[callbackName] = (res) => {
      clearTimeout(timer);
      delete window[callbackName];
      resolve(res || {});
    };
    const sent = biz3utils.triggerBridge({ action, ...payload, callbackName, requestId });
    if (!sent) {
      clearTimeout(timer);
      delete window[callbackName];
      resolve(false);
    }
  });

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
  const [user, setUser] = useState({});

  useEffect(() => {
    const checkAuthStatus = async () => {
      try {
        const jwtToken = await currentAppToken();
        if (isAppHome) setLoginState(gConfig.loginState.login);
        console.log('会话有效');
        WebSocketManager.connect(jwtToken);
      } catch (error) {
        console.log('会话无效', error);
        // 退出登录
        if (!isAppHome) {
          // 'No current user' 是本来就没登录，不是失败。
          if (error !== 'No current user')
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
          console.log('用户已登录', data);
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
          console.log('托管 UI 登录成功', data);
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
    checkAuthStatus();
    WebSocketManager.setConnectionFailureCallback(handleConnectionFailure);
    return () => Hub.remove('auth', authListener);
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
    // App 内：交给 native 走 SDK 发送验证码（复用 App 的 Cognito 会话）
    const appRes = isAppHome ? false : await callAppBridge('requestSignIn', { email: loginMail });
    if (appRes !== false) {
      if (appRes && appRes.success) {
        cb && cb({ appLogin: true });
      } else {
        cb && cb(new Error((appRes && appRes.error) || 'Sign in failed'));
      }
      return;
    }
    // [aws用戶登入-2(客製化驗證)]拿註冊好的aws用戶登入
    // 並經過sign up challenge =>define auth challenge => verify auth challange的lambda
    await Auth.signIn(loginMail)
      .then((user) => {
        // console.log('驗證', user)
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

  const handleSignout = async (cb) => {
    if (isAppHome) setIsSigningOut(true);
    let failure = null;
    try {
      await dropRestoreKey();
      if (isAppHome) await retireLegacySession();
      await Auth.forgetDevice().catch(() => {});
      await Auth.signOut();
    } catch (error) {
      // console.error('Error during sign out:', error);
      failure = error;
    } finally {
      clearCache();
      skipRestoreSignIn();
      setIsClearData(true);
      if (cb) cb(failure ? { success: false, error: failureReason(failure) } : { success: true });
      else if (failure) reportFailure('api/useAuthState.handleSignout', failure);
      if (isAppHome) window.location.replace(`${PATHS.meHomepage}?appHome=1&fromType=app`);
    }
  };

  const clearCache = () => {
    setLoginState(gConfig.loginState.loginOut);
    WebSocketManager.closeConnection(true);
    if (isAppHome) preserveRemovedDevices(() => preserveGuestDevices(() => localStorage.clear()));
    else localStorage.clear();
    saveAppearance();
  };

  const autoLogin = (jwtToken) => {
    setLoginState(gConfig.loginState.login);
    WebSocketManager.connect(jwtToken);
  };

  const handleChallenge = async ({ pagePwd, cb }) => {
    // App 内：交给 native 走 SDK 提交验证码完成登录，登录成功后由 native 关闭 webview
    const appRes = isAppHome ? false : await callAppBridge('requestConfirmSignIn', { code: pagePwd });
    if (appRes !== false) {
      if (appRes && appRes.success && appRes.signedIn) {
        setIsClearData(false);
        cb && cb({ appLogin: true });
      } else {
        cb && cb(new Error((appRes && appRes.error) || 'Incorrect username or password.'));
      }
      return;
    }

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
      await adoptUserSession(session);
      keepRestoreKey();
    }
    autoLogin(session.getIdToken().getJwtToken());
    setIsClearData(false);
    setTimeout(() => {
      cb && cb(user);
    }, 0);
  };

  const currentUserInfo = async () => {
    const res = await Auth.currentUserInfo();
    return res;
  };

  return {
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
