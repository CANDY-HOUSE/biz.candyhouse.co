import { initialAppToken } from '@/services/appSession';
import { isAppHome } from '@/services/deviceService';
import React, { useContext, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { PageLoading } from '@/components/deferredComponent';
import { gConfig } from '@constants/gConfig';
import { PATHS } from '@/routes/manifest';

function PrivateRoute({ children }) {
  const [loading, setLoading] = useState(true);
  const { gAuth, gStripe } = useContext(GlobalStateContext);
  const location = useLocation();
  const hasFetchedUserInfo = useRef(false);

  useEffect(() => {
    try {
      if (isAppHome) return;
      let loginStripe = localStorage.getItem('curLogin');
      let shouldFetchUserInfo = false;
      // curLogin 要等公司資料回來才有。啟動時已確認這個瀏覽器有登入（輸入驗證碼或免驗證碼都算）就是已登入，重新載入後也一樣
      if (gAuth.loginState === gConfig.loginState.loginOut && (loginStripe || initialAppToken())) {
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

  if (loading && !isAppHome) {
    return <PageLoading />;
  }

  if (gAuth.loginState === gConfig.loginState.login || gAuth.loginState === gConfig.loginState.configured) {
    return children;
  } else if (gAuth.loginState === 'tokenRefresh') {
    return <PageLoading />;
  } else {
    const redirectPath = gAuth.isClearData
      ? PATHS.login
      : `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`;
    return <Navigate to={redirectPath} replace />;
  }
}

export default PrivateRoute;
