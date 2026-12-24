import { preserveGuestDevices } from '@/services/guestDevices';
import { preserveRemovedDevices } from '@/services/removedDevices';
import {
  adoptUserSession,
  appSessionRevision,
  isGuestAppSession,
  currentAppToken,
  retireAppSession,
  initialAppToken,
  tokenSubject,
  isTokenFresh,
  isSessionGone,
  isSessionRejected,
} from '@/services/appSession';
import { endLink, preserveLinkLogout, syncLink, watchLink } from '@/services/accountLink';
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

export const useAuthState = () => {
  // 有沒有登入只看登入憑證：啟動時已確認有，就是已登入
  const [loginState, setLoginState] = useState(
    initialAppToken() ? gConfig.loginState.login : gConfig.loginState.loginOut
  );
  // 這個頁面現在以哪個帳號在跑；App 的訪客不算登入
  const started = initialAppToken();
  const account = useRef(started && !isGuestAppSession() ? tokenSubject(started) : '');
  const signedOut = useRef(false);
  signedOut.current = loginState === gConfig.loginState.loginOut;
  const [isClearData, setIsClearData] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [user, setUser] = useState({});
  const temporaryFailure = useRef(null);

  useEffect(() => {
    const checkAuthStatus = async () => {
      const revision = appSessionRevision();
      try {
        const jwtToken = await currentAppToken();
        if (revision !== appSessionRevision()) return;
        temporaryFailure.current = null;
        setLoginState(gConfig.loginState.login);
        console.log('会话有效');
        WebSocketManager.connect(jwtToken);
      } catch (error) {
        if (revision !== appSessionRevision()) return;
        console.log('会话无效', error);
        // App 沒登入時是訪客；被 Cognito 拒絕由下面的 tokenRefresh_failure 登出
        if (isAppHome) return;
        if (isSessionGone(error)) {
          // 本來就沒登入：沒有東西要登出，也不清本機資料（App 裡蓋在上面的頁面和 App 共用同一份）
          if (signedOut.current && !isSessionRejected(error)) return;
          // 登入不在了：登出並清掉本機殘留。更新憑證時被拒絕的，下面已經先登出，走不到這裡
          if (isSessionRejected(error))
            reportFailure('api/useAuthState.checkAuthStatus', error, i18n.t('appHome.loginRequired'));
          handleSignout();
        } else if (temporaryFailure.current !== failureReason(error)) {
          // 其他失敗是暫時的：保留登入，把原因告訴使用者。連不上期間會一再重試，同一個原因只說一次
          temporaryFailure.current = failureReason(error);
          reportFailure('api/useAuthState.checkAuthStatus', error);
        }
      }
    };
    const handleConnectionFailure = async (currentToken) => {
      console.log('【Auth】WebSocket 重试多次失败，检查 token 有效期');
      if (isTokenFresh(currentToken)) {
        console.log('【Auth】憑證還在有效期內，繼續退避重連');
        return;
      }
      console.log('【Auth】憑證已到期或快到期，重新取得');
      await checkAuthStatus();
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
          if (isSessionRejected(data)) {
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
    const stopWatching = watchLink(
      () => handleSignout(),
      // 瀏覽器留在原網址重新載入：登入頁會照網址帶的去處走（原本要去的頁面、或回商城）
      () => (isAppHome ? window.location.replace(`${PATHS.root}?appHome=1`) : window.location.reload()),
      () => account.current
    );
    checkAuthStatus();
    WebSocketManager.setConnectionFailureCallback(handleConnectionFailure);
    return () => {
      stopWatching();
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

  // endShared：用户主动退出，商城的共用登录一起结束。登录失效或已在别处退出时只清本机
  const handleSignout = async (cb, endShared = false) => {
    if (isAppHome) setIsSigningOut(true);
    let failure = null;
    let canClear = false;
    try {
      // 瀏覽器裡沒有原生端要等，這一步只是結束原會話：還在路上的回應不再算數
      await retireAppSession();
      canClear = true;
      await dropRestoreKey();
      await Auth.forgetDevice().catch(() => {});
      await Auth.signOut();
    } catch (error) {
      failure = error;
    }
    if (canClear) {
      if (endShared) await endLink();
      clearCache();
      skipRestoreSignIn();
      setIsClearData(true);
    } else {
      setIsSigningOut(false);
    }
    const result = failure ? { success: false, error: failureReason(failure) } : { success: true };
    if (cb) cb(result);
    else if (failure) reportFailure('api/useAuthState.handleSignout', failure);
    if (isAppHome && canClear) window.location.replace(`${PATHS.meHomepage}?appHome=1`);
    return result;
  };

  const clearCache = () => {
    account.current = '';
    setLoginState(gConfig.loginState.loginOut);
    WebSocketManager.closeConnection(true);
    // 這台 App 的裝置紀錄不跟著帳號走。瀏覽器裡沒有這些資料，但 App 裡蓋在上面的頁面和 App 共用同一份
    preserveLinkLogout(() => preserveRemovedDevices(() => preserveGuestDevices(() => localStorage.clear())));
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
    account.current = session.getIdToken().payload.sub;
    autoLogin(session.getIdToken().getJwtToken());
    syncLink(true);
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
    isClearData,
    isSigningOut,
    handleSign,
    handleChallenge,
    handleSignout: (cb) => handleSignout(cb, true),
    currentUserInfo,
  };
};
