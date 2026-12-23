import React, { useContext } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { gConfig } from '@constants/gConfig';
import { PATHS } from '@/routes/manifest';

function PrivateRoute({ children }) {
  const { gAuth } = useContext(GlobalStateContext);
  const location = useLocation();

  if (gAuth.loginState === gConfig.loginState.login) return children;
  const redirectPath = gAuth.isClearData
    ? PATHS.login
    : `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`;
  return <Navigate to={redirectPath} replace />;
}

export default PrivateRoute;
