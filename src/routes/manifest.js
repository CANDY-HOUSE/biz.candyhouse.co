// Pure data only: tools/check-routes.mjs loads this file without a bundler, so it must not import anything.

// Values are permission IDs stored in customerInfo.access on the server; never translate them.
export const pageNames = {
  members: 'ユーザー',
  membersGroup: 'ユーザーグループ',
  membersRole: 'ロール',
  historys: '全体履歴',
  scheduleList: '予約一覧',
  developer: '開発者向け',
  cards: 'カード管理',
  devices: 'デバイス（ドア・認証機器）',
  touchDevices: '認証機器',
  ssmDevices: 'ドア',
  ssmDevicesGroup: 'ドアグループ',
  vision: 'Vision',
  appDevices: 'セサミ',
  appContacts: '連絡先',
  appMe: '自分',
};

export const PATHS = {
  root: '/',
  login: '/login',
  appRegister: '/app/register',
  contacts: '/contacts',
  contactAdd: '/contact-add',
  me: '/me',
  meHomepage: '/me/homepage',
  market: '/me/market',
  marketOrders: '/me/market/orders',
  marketWorks: '/me/market/works',
  marketEarnings: '/me/market/earnings',
  marketRevenue: '/me/market/revenue',
  vision: '/vision',
  bizHome: '/biz',
  settings: '/biz/settings',
  members: {
    list: '/biz/employees/list',
    item: '/biz/employees/list-item',
    group: '/biz/employees/group',
    groupItem: '/biz/employees/group-item',
    role: '/biz/employees/role',
  },
  doors: {
    list: '/biz/devices/list',
    item: '/biz/devices/list-item',
    share: '/biz/devices/device-share',
    groupShare: '/biz/devices/group-share',
    group: '/biz/devices/group',
    groupItem: '/biz/devices/group-item',
  },
  accessControl: {
    index: '/biz/access-control/index',
    region: '/biz/access-control/region',
    cards: '/biz/access-control/cards',
    passwords: '/biz/access-control/passwords',
    passwordDetails: '/biz/access-control/password-details',
  },
  ir: {
    type: '/biz/wifi-module/ir/type',
    remotes: '/biz/wifi-module/ir/remotes',
    air: '/biz/wifi-module/ir/air',
    nonAir: '/biz/wifi-module/ir/non-air',
    match: '/biz/wifi-module/ir/match',
    learn: '/biz/wifi-module/ir/learn',
  },
  cards: {
    index: '/biz/cards',
    details: '/biz/cards/details',
  },
  history: {
    index: '/biz/history',
    envSnapshot: '/biz/history/env-snapshot',
  },
  scheduleList: '/biz/schedule-list',
  developer: '/biz/developer',
  // 不放在 /biz/devices 底下：那是公司選單「ドア」那一組的網址開頭，放進去ドア會跟著亮。
  deviceMap: '/biz/device-map',
  worldMap: '/biz/world-map',
  deviceNotify: '/device-notify',
  deviceSetting: {
    index: '/device-setting',
    angle: '/device-setting/angle',
    credentials: '/device-setting/credentials',
    botScript: '/device-setting/bot-script',
    autoUnlock: '/device-setting/auto-unlock',
    user: '/device-setting/user',
    rename: '/device-setting/rename',
    share: '/device-setting/share',
    batteryTrend: '/device-setting/battery-trend',
    factoryInfo: '/device-setting/factory-info',
    hub3ProDiag: '/device-setting/hub3-pro-diag',
    hub3ProMaint: '/device-setting/hub3-pro-maint',
    hub3ProOps: '/device-setting/hub3-pro-ops',
  },
  hub: {
    index: '/biz/wifi-module/index',
    ssmUpgrade: '/biz/wifi-module/ssm-upgrade',
  },
};

/*
 * access:
 *   'fixed'  – always registered, even before customerInfo arrives
 *   'always' – registered once customerInfo.access is known
 *   'app'    – fixed, but only inside the APP shell
 *   pageNames key – registered when the space grants that page (gUtils.isContainPage)
 * appForced: also registered inside the APP shell regardless of access.
 * entry 指定詳情頁的資料識別欄位，預設取自網址，state. 開頭則取自導覽狀態。
 * Flags: nativeTheme (NativePageTheme), appHeader (page draws its own APP header), pullRefresh (APP pull to refresh),
 * pcCard（瀏覽器裡是卡片版面：灰底，頂欄下多留 8px；APP 裡無作用）, guestGate (APP guests see a sign-in prompt),
 * grouped（任何平台都在灰底上：整頁和它的標題列都是這個顏色）,
 * settingsSubPage (opened from a device's settings: inside the PC detail panel's column, as its own route elsewhere;
 * the device decides who may open it, so its access is always 'always'),
 * browserOnly（只在瀏覽器註冊，APP 裡沒有這一頁）,
 * staffOnly（只有客服帳號 customerInfo.isCS 註冊）,
 * companyOnly (a company menu's page: the personal space is granted members / ssmDevices / touchDevices for the
 * pages it shares with a company, so without this flag these would open there by typing their address).
 */
const P = PATHS;
// 設備頁第一欄是正在操作的設備。韌體更新的對象是待更新的裝置，連線的 Hub 是第二欄。
const deviceEntry = (...entry) => ({ entry, deviceEntry: true });
const devicePage = { access: 'always', nativeTheme: true, ...deviceEntry('deviceUUID') };
const irPage = { access: 'always', appHeader: true, settingsSubPage: true, ...deviceEntry('hub3DeviceId') };
export const ROUTES = [
  { path: P.root, access: 'fixed', nativeTheme: true, pcCard: true },
  { path: P.appRegister, access: 'app', nativeTheme: true },
  { path: P.bizHome, access: 'fixed', pcCard: true },
  { path: P.settings, access: 'fixed', pcCard: true },

  { path: P.contacts, access: 'appContacts', appForced: true, nativeTheme: true, pcCard: true, guestGate: true },
  { path: P.contactAdd, access: 'app', nativeTheme: true, guestGate: true, grouped: true },
  { path: P.me, access: 'appMe', appForced: true, nativeTheme: true, pcCard: true, grouped: true },
  { path: P.meHomepage, access: 'app', nativeTheme: true },
  { path: P.market, access: 'always', nativeTheme: true, appHeader: true, guestGate: true, grouped: true },
  { path: P.marketOrders, access: 'always', nativeTheme: true, appHeader: true, guestGate: true, grouped: true },
  { path: P.marketWorks, access: 'always', nativeTheme: true, appHeader: true, guestGate: true, grouped: true },
  { path: P.marketEarnings, access: 'always', nativeTheme: true, appHeader: true, guestGate: true, grouped: true },
  {
    path: P.marketRevenue,
    access: 'always',
    staffOnly: true,
    nativeTheme: true,
    appHeader: true,
    guestGate: true,
    grouped: true,
  },
  { path: P.vision, access: 'always', nativeTheme: true, pcCard: true },

  { path: P.members.list, access: 'members', pcCard: true, companyOnly: true },
  { path: P.members.item, entry: ['uid'], access: 'members', grouped: true },
  { path: P.members.group, access: 'members', pcCard: true, companyOnly: true },
  { path: P.members.groupItem, entry: ['gid'], access: 'members', pcCard: true, companyOnly: true },
  { path: P.members.role, access: 'members', pcCard: true, companyOnly: true },

  { path: P.doors.list, access: 'ssmDevices', pcCard: true, companyOnly: true },
  {
    path: P.doors.item,
    ...deviceEntry('deviceUUID'),
    access: 'ssmDevices',
    nativeTheme: true,
    appHeader: true,
    grouped: true,
    pcCard: true,
  },
  { path: P.doors.share, ...deviceEntry('dids'), access: 'ssmDevices', pcCard: true },
  { path: P.doors.groupShare, entry: ['gids'], access: 'ssmDevices', pcCard: true, companyOnly: true },
  { path: P.doors.group, access: 'ssmDevices', pcCard: true, companyOnly: true },
  { path: P.doors.groupItem, entry: ['gid'], access: 'ssmDevices', pcCard: true, companyOnly: true },
  // 個人空間和公司空間同一頁：看得到裝置清單的人就看得到；只開放給瀏覽器，APP 裡不註冊。
  { path: P.deviceMap, access: 'ssmDevices', browserOnly: true, pcCard: true, grouped: true },

  { path: P.accessControl.index, access: 'touchDevices', pcCard: true, companyOnly: true },
  {
    path: P.accessControl.region,
    ...deviceEntry('deviceUUID'),
    access: 'touchDevices',
    nativeTheme: true,
    appHeader: true,
    grouped: true,
    pcCard: true,
  },
  { path: P.accessControl.cards, ...deviceEntry('state.uuid'), access: 'always', settingsSubPage: true },
  { path: P.accessControl.passwords, ...deviceEntry('state.uuid'), access: 'always', settingsSubPage: true },
  { path: P.accessControl.passwordDetails, ...deviceEntry('uuid', 'did'), access: 'always', settingsSubPage: true },

  { path: P.cards.index, access: 'cards', pcCard: true },
  { path: P.cards.details, entry: ['did'], access: 'always', settingsSubPage: true },
  { path: P.history.index, access: 'historys', pcCard: true },
  { path: P.history.envSnapshot, access: 'historys' },
  // In the APP it is opened from the Me tab, so it is always registered there; guests see the sign-in prompt.
  { path: P.scheduleList, access: 'scheduleList', appForced: true, pcCard: true, guestGate: true, grouped: true },
  { path: P.developer, access: 'developer', pcCard: true },
  { path: P.worldMap, access: 'always', staffOnly: true, browserOnly: true, pcCard: true, grouped: true },

  { path: P.deviceNotify, ...deviceEntry('deviceUUID'), access: 'app', nativeTheme: true, grouped: true },
  { path: P.deviceSetting.index, ...devicePage, appHeader: true, grouped: true },
  { path: P.deviceSetting.angle, ...devicePage, appHeader: true, grouped: true, settingsSubPage: true },
  {
    path: P.deviceSetting.credentials,
    ...devicePage,
    entry: ['deviceUUID', 'kind'],
    appHeader: true,
    grouped: true,
    settingsSubPage: true,
  },
  {
    path: P.deviceSetting.botScript,
    ...devicePage,
    entry: ['deviceUUID', 'index'],
    appHeader: true,
    grouped: true,
    settingsSubPage: true,
  },
  { path: P.deviceSetting.autoUnlock, ...devicePage, appHeader: true, grouped: true },
  { path: P.deviceSetting.user, ...devicePage, grouped: true, settingsSubPage: true },
  { path: P.deviceSetting.rename, ...devicePage, appHeader: true, grouped: true, settingsSubPage: true },
  { path: P.deviceSetting.share, ...devicePage, grouped: true, settingsSubPage: true },
  { path: P.deviceSetting.batteryTrend, ...devicePage, settingsSubPage: true },
  { path: P.deviceSetting.factoryInfo, ...devicePage, grouped: true, settingsSubPage: true },
  { path: P.deviceSetting.hub3ProDiag, ...devicePage, appHeader: true },
  { path: P.deviceSetting.hub3ProMaint, ...devicePage, appHeader: true },
  { path: P.deviceSetting.hub3ProOps, ...devicePage, appHeader: true, grouped: true },
  { path: P.hub.index, ...devicePage, appHeader: true, grouped: true, pullRefresh: true, pcCard: true },
  {
    path: P.hub.ssmUpgrade,
    ...deviceEntry('ssmUUID', 'deviceUUID'),
    access: 'always',
    grouped: true,
    settingsSubPage: true,
  },
  { path: P.ir.type, ...irPage, grouped: true },
  { path: P.ir.remotes, ...irPage, grouped: true },
  { path: P.ir.air, ...irPage },
  { path: P.ir.nonAir, ...irPage },
  { path: P.ir.match, ...irPage },
  { path: P.ir.learn, ...irPage },
];

// Sidebar entries in sidebar order, keyed by permission; Navigator shows the ones customerInfo.access grants.
// 同一個權限可以帶出不只一項：label 是該項自己的名稱（i18n access.<label>），不寫就顯示權限的名稱。
// 兩個空間位置不同的項目各寫一項：裝置地圖的權限本來就不同（個人空間 appDevices、公司空間 ssmDevices）；
// 予約一覧兩邊是同一個權限，用 space（'personal' / 'company'）指明是哪個空間的那一項。
const deviceMap = { label: 'deviceMap', router: P.deviceMap, isRoot: true, icon: 'deviceMap' };
const scheduleList = { router: P.scheduleList, isRoot: true, icon: 'schedule' };
export const MENU = [
  { access: 'appDevices', router: P.root, isRoot: true, icon: 'sesame' },
  { access: 'vision', router: P.vision, isRoot: true, icon: 'vision' },
  { access: 'appDevices', ...deviceMap },
  { access: 'appContacts', router: P.contacts, isRoot: true, icon: 'contacts' },
  { access: 'appMe', router: P.me, isRoot: true, icon: 'me' },
  {
    access: 'members',
    router: '/biz/employees',
    icon: 'members',
    items: [
      { access: 'members', router: P.members.list },
      { access: 'membersGroup', router: P.members.group },
      { access: 'membersRole', router: P.members.role },
    ],
  },
  {
    access: 'ssmDevices',
    router: '/biz/devices',
    icon: 'ssmDevices',
    items: [
      { access: 'ssmDevices', router: P.doors.list },
      { access: 'ssmDevicesGroup', router: P.doors.group },
    ],
  },
  { access: 'touchDevices', router: P.accessControl.index, isRoot: true, icon: 'touchDevices' },
  { access: 'cards', router: P.cards.index, isRoot: true, icon: 'cards' },
  { access: 'scheduleList', space: 'company', ...scheduleList },
  { access: 'historys', router: P.history.index, isRoot: true, icon: 'history' },
  { access: 'ssmDevices', ...deviceMap },
  { access: 'scheduleList', space: 'personal', ...scheduleList },
  { access: 'developer', router: P.developer, isRoot: true, icon: 'developer' },
];

// Biz 以外已經存在的網址，必須永遠開得起來；每一條註明是誰在用
export const PERMANENT_PATHS = [
  // APP 的入口（前景、背景執行）
  '/?appHome=1',
  '/?appHome=1&background=1',
  // 已安裝、還沒更新的 APP 的入口
  '/?appHome=1&fromType=app',
  '/?appHome=1&fromType=app&background=1',
  // 低電量推播
  '/device-setting/battery-trend?deviceUUID=x&keyLevel=0&deviceModel=sesame_5&deviceName=x&setting=true',
  // 門鈴推播
  '/vision?deviceUUID=x&live=1',
  // 客服與邀請信的登入連結
  '/login?email=x&code=1',
  // 未登入時 Biz 自己導去的登入頁（可能被存成書籤）
  '/login?redirect=%2F',
];

export const routeOf = (path) => ROUTES.find((route) => route.path === path);

export function entryValues(entry, { search, state }) {
  const params = new URLSearchParams(search);
  return entry.map((key) => (key.startsWith('state.') ? state?.[key.slice(6)] : params.get(key)));
}
