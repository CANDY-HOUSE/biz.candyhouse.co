import { isAppHome } from '@/services/deviceService';
import React, { useContext, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { PageLoading } from '@/components/deferredComponent';
import { gConfig } from '@constants/gConfig';
import { PATHS } from '@/routes/manifest';

function PrivateRoute({ children }) {
  const [loading, setLoading] = useState(true);
  const { gAuth, gStripe } = useContext(GlobalStateContext);
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const hasFetchedUserInfo = useRef(false);
  const hasAutoLoginFromApp = useRef(false);

  useEffect(() => {
    try {
      if (isAppHome) return;
      let loginStripe = localStorage.getItem('curLogin');
      let shouldFetchUserInfo = false;
      if (gAuth.loginState === gConfig.loginState.loginOut && loginStripe) {
        shouldFetchUserInfo = true;
      }
      if (shouldFetchUserInfo && !hasFetchedUserInfo.current) {
        gStripe.getCustomerInfo(loginStripe);
        gAuth.setLoginState(gConfig.loginState.login);
        hasFetchedUserInfo.current = true;
      }
    } catch (error) {
      console.error('Failed to initialize auth or fetch user info:', error);
    } finally {
      setLoading(false);
    }
  }, [gAuth.loginState]);

  useEffect(() => {
    const spaceID = searchParams.get('spaceID');
    const token = searchParams.get('token');
    const companyID = localStorage.getItem('curLogin');
    const isFromApp = gStripe.isFromApp;
    if (!spaceID || !token || gAuth.loginState !== gConfig.loginState.loginOut) {
      return;
    }
    const shouldAutoLogin = isFromApp ? !hasAutoLoginFromApp.current : !companyID;
    if (!shouldAutoLogin) return;
    if (isFromApp) {
      hasAutoLoginFromApp.current = true;
    }
    localStorage.setItem('curLogin', spaceID);
    gAuth.autoLogin(token);
    gStripe.getCustomerInfo(spaceID);
  }, [searchParams, gAuth.loginState, gStripe.isFromApp]);

  if (loading && !isAppHome) {
    return <PageLoading />;
  }

  if (gAuth.loginState === gConfig.loginState.login || gAuth.loginState === gConfig.loginState.configured) {
    return children;
  } else if (gAuth.loginState === 'tokenRefresh') {
    return <PageLoading />;
  } else {
    const spaceID = searchParams.get('spaceID');
    const token = searchParams.get('token');
    if (spaceID && token) {
      return <PageLoading />; // 自动登录中显示加载页面
    } else {
      let redirectPath = `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`;
      if (gAuth.isClearData) {
        redirectPath = PATHS.login;
      }
      return <Navigate to={redirectPath} replace />;
    }
  }
}

export default PrivateRoute;
