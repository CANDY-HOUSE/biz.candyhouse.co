import { ios } from '@/theme/appHomeStyle';
import { isAppHome } from '@/services/deviceService';
import { PATHS, routeOf } from '@/routes/manifest';
// 通知 AppHomeRuntime：app-navigate 導頁、app-back 返回、app-refresh 重新整理資料。瀏覽器裡沒有接收端，不做事
export const appEvent = (type, detail) => isAppHome && window.dispatchEvent(new CustomEvent(type, { detail }));
// 點外部連結：APP 內不離開 APP，交給 AppHomeRuntime 開；瀏覽器照連結本身的行為
export const openLinkInApp = (event, url) => {
  if (!isAppHome) return;
  event.preventDefault();
  appEvent('app-navigate', url);
};
// APP 的四個分頁：路徑、圖示、標題
export const appTabs = [
  [PATHS.root, 'sesame', 'appHome.sesame'],
  [PATHS.vision, 'vision', 'appHome.vision'],
  [PATHS.contacts, 'contacts', 'appHome.contacts'],
  [PATHS.meHomepage, 'me', 'appHome.me'],
];
export const appTabPaths = appTabs.map(([path]) => path);
// Height of the Biz-drawn app header row, part of the page viewport.
export const appTopBarHeight = 48;
export const appTabTopBarHeight = 52;
export const appTabBarHeight = 80;
// AppFrame marks itself with these: the tab header and search slide away while the user scrolls down a tab page,
// and turn translucent once content scrolls under them.
export const appHeaderHidden = '[data-app-header="hidden"] &';
const appHeaderDocked = '[data-app-docked="true"] &';
const appHeaderSlide = {
  bgcolor: ios.background,
  transition: `transform 0.3s ${ios.spring}, background-color 0.2s ease`,
  [appHeaderDocked]: {
    bgcolor: ios.dockedBar,
    backdropFilter: 'blur(8px) saturate(180%)',
    WebkitBackdropFilter: 'blur(8px) saturate(180%)',
  },
};
export const appTabHeaderSx = { ...appHeaderSlide, [appHeaderHidden]: { transform: 'translateY(-100%)' } };
// Stays under the tab header while scrolling, leaving with it. The offset counts from inside the content box's
// top padding, which already reserves the header.
export const appStickySearchSx = {
  ...appHeaderSlide,
  position: 'sticky',
  top: 0,
  zIndex: 2,
  px: '16px',
  pt: '4px',
  pb: '8px',
  [appHeaderHidden]: { transform: `translateY(calc(-100% - ${appTabTopBarHeight}px))` },
};
// The search box is the first row of a list and stays there while the list scrolls: under the tab header in the APP,
// under the page header in a browser (a translucent bar in the page's background colour).
const browserStickySearchSx = {
  position: 'sticky',
  top: 'var(--page-header-offset)',
  zIndex: 2,
  px: '16px',
  pt: '4px',
  pb: '8px',
  bgcolor: 'var(--page-bar)',
  backdropFilter: 'blur(20px) saturate(180%)',
  WebkitBackdropFilter: 'blur(20px) saturate(180%)',
};
export const listSearchSx = isAppHome ? appStickySearchSx : browserStickySearchSx;
// Open page layers (menu, QR scanner, sheets) close before system back leaves a page or the app.
const layers = [];
const layerListeners = new Set();
export function openAppLayer(close) {
  const layer = { close };
  layers.push(layer);
  layerListeners.forEach((listener) => listener());
  return () => {
    const index = layers.indexOf(layer);
    if (index < 0) return;
    layers.splice(index, 1);
    layerListeners.forEach((listener) => listener());
  };
}
export function closeTopAppLayer() {
  const layer = layers[layers.length - 1];
  if (!layer) return false;
  layer.close();
  return true;
}
export function onAppLayersChange(listener) {
  layerListeners.add(listener);
  return () => layerListeners.delete(listener);
}
export function appRouteInfo(path) {
  return {
    path,
    tab: appTabPaths.includes(path),
    pageHeader: !!routeOf(path)?.appHeader,
    modal: layers.length > 0,
  };
}
const tabKey = 'sesame.activeTab';
export function currentAppTab() {
  const path = sessionStorage.getItem(tabKey);
  return appTabPaths.includes(path) ? path : PATHS.root;
}
export function rememberAppTab(path) {
  if (appTabPaths.includes(path)) sessionStorage.setItem(tabKey, path);
}
