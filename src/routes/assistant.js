import { general, records } from './assistantCatalog';
import { entryValues, routeOf } from './manifest';
import { routeAllowed } from './access';
import { isAppHome } from '@/services/deviceService';
import { isStaffEmail } from '@/services/staffAccount';
import {
  devicePages,
  matchesDeviceModel,
  resolveDevicePage,
  supportsDevicePage,
} from '@/services/assistantDevicePages';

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
    ...Object.keys(devicePages).filter(
      (key) =>
        allowed(devicePages[key], info) &&
        (!context.gManageDevice.devicesLoaded ||
          context.gManageDevice.companyDevices.some((d) => supportsDevicePage(key, d, context)))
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

// 同一句裡的「玄關2」只算一台，另外出現的「玄關」仍須核對。重名以 UUID 區分。
export function matchesDeviceMentions(input, device, devices) {
  const text = normalize(input);
  const selected = normalize(device.deviceName);
  for (const other of devices) {
    const name = normalize(other.deviceName);
    if (!name || other.deviceUUID === device.deviceUUID) continue;
    for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
      const start = text.lastIndexOf(selected, at);
      if (name === selected || start < 0 || start + selected.length < at + name.length) return false;
    }
  }
  return true;
}

function deviceCandidates({ target, deviceName, value, apply, confirmed }, context, current) {
  const { gManageDevice } = context;
  const name = normalize(deviceName);
  const devices = gManageDevice.companyDevices;
  // 僅需區分零台、一台與多台，無須為每個候選頁面掃完整份清單。
  if (!name && !current) {
    const candidates = [];
    for (const device of devices) {
      if (matchesDeviceModel(target, device, context)) candidates.push(device);
      if (candidates.length === 2) break;
    }
    return candidates;
  }
  let matches = name ? devices.filter((d) => normalize(d.deviceName) === name) : devices;
  // 同名時先按頁面能力區分機型，再看目前的裝置。代設、提議和確認都不能據此換台。
  if (name && matches.length > 1 && !apply && !confirmed && value == null)
    matches = matches.filter((d) => matchesDeviceModel(target, d, context));
  if (current && (!name || matches.length > 1))
    matches = matches.filter((d) => normalize(d.deviceUUID) === normalize(current));
  return matches;
}

// 即使已在裝置頁，客人也可能要切換裝置。依本頁所有候選判斷，不能用目前這台消除歧義。
export function pagesNeedingDevice(pages, context) {
  if (!context.gManageDevice.devicesLoaded) return [];
  return pages.filter(
    (target) => Object.hasOwn(devicePages, target) && deviceCandidates({ target }, context).length > 1
  );
}

// 每種裝置頁面適用哪些裝置，以清單索引回報給模型，避免替沒有該設定的裝置開頁。
export function deviceFits(pages, devices, context) {
  return Object.fromEntries(
    pages
      .filter((target) => Object.hasOwn(devicePages, target))
      .map((target) => [target, devices.flatMap((d, i) => (supportsDevicePage(target, d, context) ? [i] : []))])
  );
}

function resolveDevice(action, context) {
  const { gManageDevice, t } = context;
  if (!gManageDevice.devicesLoaded) return { error: t('aiAssistant.action.loading') };
  if (action.itemName && !action.deviceName) return { error: t('aiAssistant.action.choose') };
  const matches = deviceCandidates(action, context, currentDeviceId(context.location));
  if (matches.length !== 1) return { error: t('aiAssistant.action.choose') };
  const [device] = matches;
  const page = resolveDevicePage(action.target, device, context);
  if (!page || !allowed(page.pathname, context.gStripe.customerInfo))
    return { error: t('aiAssistant.action.unsupported') };
  return { ...page, device };
}

export function assistantPage(action, context) {
  const { target, itemName } = action;
  if (Object.hasOwn(devicePages, target)) return resolveDevice(action, context);
  if (Object.hasOwn(records, target)) return lookup(target, itemName, context);
  return {
    pathname: general[target],
    select: target === 'environmentSnapshot',
    state: target === 'loginHistory' ? { loginsOpen: true } : {},
  };
}
