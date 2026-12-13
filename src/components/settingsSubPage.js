import { createContext, useContext } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { routeOf } from '@/routes/manifest';
import { usePageBack } from '@/hooks/usePageBack';

export const SettingsSubPageContext = createContext(null);

export function useSettingsNavigate() {
  const subPage = useContext(SettingsSubPageContext);
  const navigate = useNavigate();
  return (to, options) => {
    const [pathname, search = ''] =
      typeof to === 'string' ? to.split('?') : [to.pathname, (to.search || '').replace(/^\?/, '')];
    // 路由標了 settingsSubPage 的頁面，在桌面面板的欄位裡開，不換網址
    if (subPage && routeOf(pathname)?.settingsSubPage) subPage.open(pathname, search, options?.state);
    else navigate(to, options);
  };
}

export function useSettingsBack() {
  const subPage = useContext(SettingsSubPageContext);
  const pageBack = usePageBack();
  return subPage?.page ? subPage.close : pageBack;
}

// A page opened in the column reads the query and state it was opened with, not the list page's URL.
export function useSettingsSearchParams() {
  const subPage = useContext(SettingsSubPageContext);
  const router = useSearchParams();
  return subPage?.page ? [subPage.page.params, subPage.replaceParams] : router;
}

export function useSettingsLocationState() {
  const subPage = useContext(SettingsSubPageContext);
  const location = useLocation();
  return (subPage?.page ? subPage.page.state : location.state) || {};
}
