import { routeAllowed } from './routes/access';
import { Amplify } from '@aws-amplify/core';
import { PageLoading } from './components/deferredComponent';
import Layout from '@components/biz/layout';
import { Box } from '@mui/material';
import CssBaseline from '@mui/material/CssBaseline';
import GlobalStyles from '@mui/material/GlobalStyles';
import NotFoundPage from '@pages/404';
import LoginIndex, { ShopReturn } from '@pages/login';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Route, BrowserRouter as Router, Routes, useLocation } from 'react-router-dom';
import awsconfig from './aws-exports';
import GlobalContextProvider, { GlobalStateContext } from './context/GlobalContextProvider';
import { Face3Provider } from './components/vision/face3Context';
import './i18n';
import { pageRoutes } from './routes/routes';
import RoutePage from './routes/RoutePage';
import { PATHS, routeOf } from './routes/manifest';
import { gConfig } from '@constants/gConfig';
import './styles/global.css';
import NativePageTheme from './theme/NativePageTheme';
import { iosColorStyles } from './theme/appHomeStyle';
import { groupedSurfaceSx } from './components/SettingsGroup';
import AppPullRefresh from './components/AppPullRefresh';
import AppGuestGate from './components/AppGuestGate';
import { ContactsEmpty } from './components/MobileContactList';
import AppBootstrap from './components/AppBootstrap';
import AppUpdateRuntime from './components/AppUpdateRuntime';
import AppStartupReady from './components/AppStartupReady';
import AppNavigation from './components/AppNavigation';
import AppTopBar from './components/AppTopBar';
import usePageColors from './hooks/usePageColors';
import AppQrScanner from './components/AppQrScanner';
import AppInternalTest from './components/AppInternalTest';
import AppGuestTransfer from './components/AppGuestTransfer';
import AppOfflineDevices, { AppOfflineStateContext } from './components/AppOfflineDevices';
import { currentAppToken } from './services/appSession';
import { appRouteInfo, appTabTopBarHeight, appTopBarHeight } from './services/appNavigation';
import AppHomeRuntime from './components/AppHomeRuntime';
import AppLocationDisclosure from './components/AppLocationDisclosure';
import BizAiAssistant from './components/BizAiAssistant';
import { isAppHome } from './services/deviceService';

Amplify.configure(awsconfig);

const AppContent = () => {
  const { gStripe, gManageDevice, gAuth } = useContext(GlobalStateContext);
  const { setDevices: clearStartupDevices } = useContext(AppOfflineStateContext);
  useEffect(() => {
    if (gManageDevice.devicesLoaded) clearStartupDevices(null);
  }, [gManageDevice.devicesLoaded, clearStartupDevices]);
  const [allowedRoutes, setAllowedRoutes] = useState([]);
  const location = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  useEffect(() => {
    const loginInfo = gStripe.customerInfo;
    if (loginInfo && loginInfo.access?.length > 0) {
      setAllowedRoutes(
        pageRoutes.filter((route) => !['fixed', 'app'].includes(route.access) && routeAllowed(route, loginInfo))
      );
    }
  }, [gStripe.customerInfo]);

  const renderRoute = (route) => {
    const page = <RoutePage route={route} account={gStripe.customerInfo} />;
    return (
      <Route
        key={route.path}
        path={route.path}
        element={
          isAppHome && route.guestGate ? (
            <AppGuestGate fallback={route.path === PATHS.contacts ? <ContactsEmpty /> : null}>{page}</AppGuestGate>
          ) : (
            page
          )
        }
      />
    );
  };

  if (isAppHome && gAuth.isSigningOut) return <PageLoading />;

  if (isAppHome && !gManageDevice.devicesLoaded && location.pathname === PATHS.root) {
    return (
      <AppOfflineDevices
        retry={async () => {
          const token = await currentAppToken();
          gAuth.autoLogin(token);
          gStripe.getCustomerInfo('ch_CandyhouseMobile');
          if (gStripe.customerInfo.companyID) gManageDevice.getCompanyDevices();
        }}
      />
    );
  }

  if (isAppHome && !allowedRoutes.length && location.pathname !== PATHS.login) return <PageLoading />;

  // 從商城被帶來登入、而且已登入：直接回商城，不必等 Biz 的公司資料
  const shop = !isAppHome && location.pathname === PATHS.login && new URLSearchParams(location.search).get('shop');
  if (shop && gAuth.loginState === gConfig.loginState.login) return <ShopReturn shop={shop} />;

  if (!isAppHome && gStripe.isPending) return <PageLoading />;

  return (
    <>
      {isAppHome && routeOf(location.pathname)?.pullRefresh && <AppPullRefresh key={location.pathname} />}
      <Routes>
        <Route path={PATHS.login} element={<LoginIndex />} />
        <Route element={<Layout />}>
          {pageRoutes
            .filter((route) => route.access === 'fixed' || (route.access === 'app' && isAppHome))
            .map(renderRoute)}
          {allowedRoutes.map(renderRoute)}
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </>
  );
};

// Keep the tab bar mounted while session and device data initialize.
const AppFrame = ({ children }) => {
  const location = useLocation();
  const contentRef = useRef(null);
  const homeScrollTop = useRef(0);
  const frameRef = useRef(null);
  const lastScrollTop = useRef(0);
  const { tab: tabPage, pageHeader } = appRouteInfo(location.pathname);
  usePageColors(contentRef, location.pathname);
  const setHeaderHidden = (hidden) => {
    frameRef.current.dataset.appHeader = hidden ? 'hidden' : 'shown';
  };
  const setHeaderDocked = (top) => {
    frameRef.current.dataset.appDocked = String(top > 0);
  };
  useLayoutEffect(() => {
    if (contentRef.current) {
      contentRef.current.scrollTop = location.pathname === '/' ? homeScrollTop.current : 0;
      lastScrollTop.current = contentRef.current.scrollTop;
      setHeaderHidden(false);
      setHeaderDocked(contentRef.current.scrollTop);
    }
  }, [location.pathname]);
  if (!isAppHome) return children;
  return (
    // Pages scroll inside the content box, never the document: the WebView moves even fixed elements while the
    // document scrolls, which drags the title bar along.
    <Box
      ref={frameRef}
      sx={{
        position: 'fixed',
        inset: '0 0 var(--assistant-inset, 0px)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      <AppTopBar />
      <Box
        ref={contentRef}
        onScroll={(event) => {
          if (location.pathname === '/') homeScrollTop.current = event.currentTarget.scrollTop;
          if (!tabPage) return;
          const top = event.currentTarget.scrollTop;
          const delta = top - lastScrollTop.current;
          lastScrollTop.current = top;
          setHeaderDocked(top);
          if (top <= appTabTopBarHeight) setHeaderHidden(false);
          else if (Math.abs(delta) >= 1) setHeaderHidden(delta > 0);
        }}
        sx={{
          /* 頁面可見高度扣除標題列和導覽抽屜，讓頁尾的控制項也能捲進可見區。 */
          '--page-viewport-height': `calc(100dvh - var(--assistant-inset, 0px) - ${tabPage ? appTabTopBarHeight : pageHeader ? 0 : appTopBarHeight}px)`,
          flex: 1,
          minHeight: 0,
          minWidth: 0,
          position: 'relative',
          overflowY: 'auto',
          overflowX: 'hidden',
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
          overscrollBehaviorX: 'none',
          ...(tabPage && {
            // The tab header floats over the content like an iOS navigation bar.
            pt: `${appTabTopBarHeight}px`,
            scrollPaddingTop: `${appTabTopBarHeight}px`,
            ...groupedSurfaceSx,
          }),
        }}
      >
        {children}
      </Box>
      {isAppHome && <AppNavigation />}
    </Box>
  );
};

const App = () => {
  return (
    <Router>
      <NativePageTheme>
        <CssBaseline />
        <GlobalStyles styles={iosColorStyles} />
        {isAppHome && (
          <GlobalStyles
            styles={{
              // Include dialogs rendered into body through portals; keep text editing available.
              body: { WebkitUserSelect: 'none', userSelect: 'none' },
              // The WebView's own overscroll stretch moves the whole page, title bar included.
              'html, body': { overscrollBehavior: 'none' },
              // Scroll areas show no bar in the APP, as the Android WebView never draws one.
              '*': { scrollbarWidth: 'none' },
              '*::-webkit-scrollbar': { display: 'none' },
              'input, textarea, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]': {
                WebkitUserSelect: 'text',
                userSelect: 'text',
              },
            }}
          />
        )}
        <AppFrame>
          <AppStartupReady />
          <AppUpdateRuntime />
          {/* Outside AppBootstrap: the offline device list can trigger the first location prompt before it is ready. */}
          {isAppHome && <AppLocationDisclosure />}
          <AppBootstrap>
            <GlobalContextProvider>
              <AppHomeRuntime />
              {/* Face3 共享环境挂在路由之外（见 face3Context）：实时画面在 Vision 首页点进详情页时不断开 */}
              <Face3Provider>
                <AppContent />
              </Face3Provider>
              {/* AI 对话框挂在路由之外：切换空间时整棵路由会换成加载页，挂在 Layout 里对话会丢 */}
              <BizAiAssistant />
              {isAppHome && <AppQrScanner />}
              {isAppHome && <AppInternalTest />}
              {isAppHome && <AppGuestTransfer />}
            </GlobalContextProvider>
          </AppBootstrap>
        </AppFrame>
      </NativePageTheme>
    </Router>
  );
};

export default App;
