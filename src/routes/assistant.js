import { general, records } from './assistantCatalog';
import { entryValues, routeOf } from './manifest';
import { routeAllowed } from './access';
import { isAppHome } from '@/services/deviceService';
import { isStaffEmail } from '@/services/staffAccount';
import { devicePages, resolveDevicePage, supportsDevicePage } from '@/services/assistantDevicePages';

const normalize = (value) =>
  String(value ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase();
const allowed = (path, info) => routeAllowed(routeOf(path), info);

// 詳情頁和追問共用同一份識別欄位；桌面版列表則以 deviceUUID 選取右側設備。
export function currentDeviceId(location) {
  const route = routeOf(location.pathname);
  return entryValues(route?.deviceEntry ? route.entry : ['deviceUUID'], location)[0];
}

function generalAllowed(target, { gStripe, gManageEmployee }) {
  const info = gStripe.customerInfo;
  if (!allowed(general[target], info)) return false;
  switch (target) {
    case 'companyHome':
      return !info.isSesameApp;
    case 'devices':
      return isAppHome || info.isSesameApp;
    case 'contacts':
    case 'addContact':
      return info.isSesameApp;
    case 'language':
      return !isAppHome;
    case 'companyName':
      return !!gStripe.isOwner && gStripe.priorityCompany?.companyID === info.companyID;
    case 'subscriptionPlan':
    case 'paymentMethods':
      return !!gStripe.isOwner && !gStripe.priorityCompany?.isRootUser;
    case 'marketRevenue':
      if (!info.isCS) return false;
      break;
    default:
      break;
  }
  if (target.startsWith('market') && isAppHome)
    return isStaffEmail(gManageEmployee?.currentUserProfile?.email || info.employeeEmail);
  return true;
}

export function assistantPages(context) {
  const info = context.gStripe.customerInfo;
  return [
    ...Object.keys(general).filter((key) => generalAllowed(key, context)),
    ...Object.keys(records).filter((key) => {
      const { list, page } = records[key];
      return (key !== 'contactDetail' || info.isSesameApp) && allowed(list, info) && allowed(page, info);
    }),
    ...Object.keys(devicePages).filter((key) =>
      context.gManageDevice.devicesLoaded
        ? context.gManageDevice.companyDevices.some((d) => supportsDevicePage(key, d, context))
        : allowed(devicePages[key], info)
    ),
  ];
}

function lookup(target, name, context) {
  const { page, list, read, id, names } = records[target];
  const items = new Map(
    (read(context) || [])
      .filter((row) => row[id] && normalize(name) && names.some((field) => normalize(row[field]) === normalize(name)))
      .map((row) => [row[id], row])
  );
  if (items.size !== 1) return { pathname: list, select: true };
  const [row] = items.values();
  const [key] = routeOf(page).entry;
  const params = new URLSearchParams({ [key]: row[id] });
  if (target === 'contactDetail' && row.employeeEmail) params.set('email', row.employeeEmail);
  return { pathname: page, search: params.toString() };
}

// 首頁自動預覽第一台不代表客人已選擇那一台。
const selectedId = (location) => (location.state?.defaultFor ? undefined : currentDeviceId(location));

// 清單與網址的 UUID 大小寫可能不同。實際寫入仍使用清單內原始的識別碼。
function currentDevice({ location, gManageDevice }) {
  const id = normalize(selectedId(location));
  if (id) return gManageDevice.companyDevices.find((d) => normalize(d.deviceUUID) === id);
}

// 直接寫入才核對裝置名稱。確認既有提議時只核對原本的 UUID、權限與控制項。
export function deviceNeedsConfirmation(action, device, context, input) {
  const selected = normalize(device.deviceName);
  const text = normalize(input);
  if (
    !action.deviceName &&
    context.gManageDevice.companyDevices.length > 1 &&
    currentDevice(context)?.deviceUUID !== device.deviceUUID
  )
    return true;
  for (const other of context.gManageDevice.companyDevices) {
    const name = normalize(other.deviceName);
    if (!name || other.deviceUUID === device.deviceUUID) continue;
    if (name === selected) return true;
    // 「玄關２」只算一台；句中另有「玄關」時仍須確認。
    for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
      const start = text.lastIndexOf(selected, at);
      if (start < 0 || start + selected.length < at + name.length) return true;
    }
  }
  return false;
}

// 同一份清單同時決定哪些頁面需要選擇裝置，及哪些名稱可供模型使用。
export function deviceContext(pages, context) {
  const { devicesLoaded, companyDevices } = context.gManageDevice;
  const needsDevice = [];
  if (!devicesLoaded) return { needsDevice };
  const named = companyDevices.filter((d) => d.deviceName);
  const fits = {};
  for (const target of pages) {
    if (!Object.hasOwn(devicePages, target)) continue;
    const compatible = new Set(companyDevices.filter((d) => supportsDevicePage(target, d, context)));
    if (compatible.size > 1) needsDevice.push(target);
    fits[target] = named.flatMap((d, index) => (compatible.has(d) ? [index] : []));
  }
  return {
    needsDevice,
    fits,
    devices: named.map((d) => d.deviceName),
    currentDevice: currentDevice(context)?.deviceName,
  };
}

function resolveDevice(action, context) {
  const { gManageDevice, location } = context;
  if (!gManageDevice.devicesLoaded) return { error: 'loading' };
  if (action.itemName && !action.deviceName) return { error: 'choose' };
  const name = normalize(action.deviceName);
  const devices = gManageDevice.companyDevices;
  let candidates = devices;
  if (name) {
    // 清單編號對應原始名稱，不能把「玄關１」重新解讀成目前的「玄關1」。
    candidates = devices.filter((d) => d.deviceName === action.deviceName);
    if (!candidates.length) candidates = devices.filter((d) => normalize(d.deviceName) === name);
    if (!candidates.length) return { error: 'choose' };
  }
  // 站內明確選取的 UUID 可區分完全同名的設備。官網交接不能沿用先前畫面的選擇。
  if (!action.handoff && selectedId(location)) {
    const current = currentDevice(context);
    if (!current && !name) return { error: 'choose' };
    if (
      current &&
      (!name || current.deviceName === action.deviceName) &&
      supportsDevicePage(action.target, current, context)
    )
      candidates = [current];
  }
  let match;
  for (const device of candidates) {
    const page = resolveDevicePage(action.target, device, context);
    if (!page) continue;
    if (match) return { error: 'choose' };
    match = { ...page, device };
  }
  return match || { error: 'unsupported' };
}

export function assistantPage(action, context) {
  const { target, itemName } = action;
  if (Object.hasOwn(devicePages, target)) return resolveDevice(action, context);
  if (Object.hasOwn(records, target)) return lookup(target, itemName, context);
  return {
    pathname: general[target],
    state: target === 'loginHistory' ? { loginsOpen: true } : {},
  };
}
