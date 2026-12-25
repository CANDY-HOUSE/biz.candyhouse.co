import { MENU, PATHS as P, routeOf } from './manifest';
import { isAppHome } from '@/services/deviceService';

// 選單直接取自路由清單。模型只挑目的地，實際網址、查詢參數和識別碼都由目前空間提供。
const labels = {
  appDevices: 'devices',
  appContacts: 'contacts',
  appMe: 'profile',
  historys: 'history',
  ssmDevices: 'doors',
  ssmDevicesGroup: 'doorGroups',
  touchDevices: 'authenticators',
  membersGroup: 'memberGroups',
};
const menu = Object.fromEntries(
  MENU.flatMap((entry) => entry.items || [entry]).map(({ access, label = labels[access] || access, router }) => [
    label,
    router,
  ])
);
export const general = {
  ...menu,
  companyHome: P.bizHome,
  settings: P.settings,
  appearance: isAppHome ? P.meHomepage : P.settings,
  language: P.settings,
  companyName: P.settings,
  paymentMethods: P.settings,
  subscriptionPlan: P.settings,
  addDevice: P.appRegister,
  addContact: isAppHome ? P.contactAdd : P.contacts,
  myAccount: isAppHome ? P.meHomepage : P.me,
  profileName: P.me,
  loginHistory: P.me,
  deviceNotify: P.deviceNotify,
  market: P.market,
  marketOrders: P.marketOrders,
  marketWorks: P.marketWorks,
  marketEarnings: P.marketEarnings,
  marketRevenue: P.marketRevenue,
  environmentSnapshot: P.history.index,
  worldMap: P.worldMap,
};
export const records = {
  memberDetail: {
    list: P.members.list,
    page: P.members.item,
    id: 'subUUID',
    names: ['employeeName', 'employeeEmail'],
    read: (s) => s.gManageEmployee?.employees?.Items,
  },
  memberGroupDetail: {
    list: P.members.group,
    page: P.members.groupItem,
    id: 'gid',
    names: ['name'],
    read: (s) => s.gManageEmployee?.employeeGroups,
  },
  doorGroupDetail: {
    list: P.doors.group,
    page: P.doors.groupItem,
    id: 'gid',
    names: ['name'],
    read: (s) => s.gManageGroup?.deviceGroups?.Items,
  },
  cardDetail: {
    list: P.cards.index,
    page: P.cards.details,
    id: 'cardID',
    names: ['name', 'cardID'],
    read: (s) => s.gManageAuthData?.nfcCards,
  },
};
records.contactDetail = { ...records.memberDetail, list: P.contacts };
records.doorGroupShare = { ...records.doorGroupDetail, page: P.doors.groupShare };

const settings = P.deviceSetting;
const hub = P.hub.index;
const credential = (kind) => ({ kind });
const connected = { path: hub, requires: 'hub3', tab: 'connected' };

// 每個目標的路由與機型條件放在一起。產生分享碼、設定位置或選取綁定設備都留給使用者手動操作。
export const deviceTargets = {
  deviceDetail: { path: settings.index },
  deviceSetting: { path: settings.index },
  deviceRename: { path: settings.rename, requires: 'signedIn' },
  deviceUsers: { path: settings.user, requires: 'signedIn' },
  deviceNotifications: { path: P.deviceNotify },
  deviceShare: { path: settings.index, requires: 'signedIn' },
  doorShare: { path: P.doors.share, requires: 'shareable' },
  batteryTrend: { path: settings.batteryTrend, requires: 'hasBattery' },
  factoryInfo: { path: settings.factoryInfo },
  firmware: { path: settings.index },
  autoLock: { path: settings.index, requires: 'lock' },
  sensorLock: { path: settings.index, requires: 'sensorLock' },
  autoUnlock: { path: settings.index, requires: 'nativeLock' },
  lockAngle: { path: settings.angle, requires: 'lock' },
  sensorInterval: { path: settings.angle, requires: 'sensorLock' },
  bluetoothPower: { path: settings.index, requires: 'bluetooth' },
  radarDistance: { path: settings.index, requires: 'face' },
  triggerDelay: { path: settings.index, requires: 'remoteNano' },
  botScript: { path: settings.index, requires: 'scriptBot' },
  widget: { path: settings.index, requires: 'widget' },
  nfc: { path: settings.index, requires: 'nfc' },
  voiceShortcut: {
    path: settings.index,
    requires: 'voiceShortcut',
  },
  hubSettings: { path: hub, requires: 'wifi' },
  wifi: { path: hub, requires: 'wifi' },
  hubLed: { path: hub, requires: 'hub3' },
  hubMatter: { path: hub, requires: 'matter' },
  hubBind: connected,
  hubUpgrade: connected,
  hubNetwork: { path: settings.hub3ProOps, requires: 'hub3Pro' },
  hubDiagnostics: { path: settings.hub3ProDiag, requires: 'hub3Pro' },
  hubMaintenance: { path: settings.hub3ProMaint, requires: 'hub3Pro' },
  irRemotes: connected,
  irAdd: { path: P.ir.type, requires: 'hub3' },
  deviceCards: credential('card'),
  devicePasswords: credential('passcode'),
  deviceFingerprints: credential('fingerprint'),
  deviceFaces: credential('face'),
  devicePalms: credential('palm'),
};

// 官網僅傳遞可詢問的目的地，設備能力、權限與實際路由由接收端判定。客服專用的頁面不對官網的訪客公開。
export const assistantDestinations = [
  ...Object.keys(general).filter((key) => !routeOf(general[key]).staffOnly),
  ...Object.keys(records),
  ...Object.keys(deviceTargets),
];
