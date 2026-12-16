import { voiceShortcutOperations } from '@/components/AppVoiceShortcut';
import { deviceDetailPath, devicePage } from '@/hooks/useNavigateUtils';
import { credentialPage, credentialPath } from '@/hooks/useOpenCredential';
import { deviceTargets } from '@/routes/assistantCatalog';
import { routeAllowed } from '@/routes/access';
import { PATHS, routeOf } from '@/routes/manifest';
import { gUtils } from '@/utils/gUtils';
import { isAppShell } from './appBridge';
import { hasSensorLock, isAppLockModel } from './appLockSettings';
import { appHostSupports } from './appSession';
import { isBotModel, isScriptBotModel } from './botScripts';
import { isAppHome } from './deviceService';
import { isBike, isPeripheralModel, peripheralCapabilities } from './peripheralSettings';

const settings = PATHS.deviceSetting;
const hub = PATHS.hub.index;
const isHub3 = (model) => gUtils.isWifiModel(model) && model !== 'wm_2';
const native = isAppHome && isAppShell;
const hasPreference = (key) => (model) =>
  native && appHostSupports(key) && (isAppLockModel(model) || isBotModel(model) || isBike(model));
const signedIn = (model, { gStripe }) => model !== 'wm_2' && !gStripe.customerInfo.isAnonymous;
const shareable = (model, { gStripe, gManageDevice }, device) => {
  const { isAnonymous, isSesameApp } = gStripe.customerInfo;
  return (
    !isAnonymous &&
    (isSesameApp || gManageDevice.filteredSsmDevices?.some((item) => item.deviceUUID === device.deviceUUID))
  );
};

const requirements = {
  signedIn,
  shareable,
  hasBattery: (model) => model !== 'wm_2',
  lock: isAppLockModel,
  sensorLock: hasSensorLock,
  nativeLock: (model) => native && isAppLockModel(model),
  bluetooth: (model) => !gUtils.isWifiModel(model),
  face: (model) => peripheralCapabilities(model).includes('face'),
  remoteNano: (model) => model === 'remote_nano',
  scriptBot: isScriptBotModel,
  widget: hasPreference('widget'),
  nfc: hasPreference('nfc'),
  voiceShortcut: (model) => native && appHostSupports('voiceShortcut') && voiceShortcutOperations(model).length,
  wifi: gUtils.isWifiModel,
  hub3: isHub3,
  matter: (model) => model === 'hub_3',
  hub3Pro: gUtils.isHub3Pro,
};

export const devicePages = Object.fromEntries(
  Object.entries(deviceTargets).map(([target, { path, kind }]) => [target, kind ? credentialPath(kind) : path])
);

export function matchesDeviceModel(target, device, context) {
  if (typeof target !== 'string' || !Object.hasOwn(deviceTargets, target) || !device?.deviceUUID) return false;
  const model = device.deviceModel;
  if (!(gUtils.isWifiModel(model) || isAppLockModel(model) || isPeripheralModel(model) || isBotModel(model)))
    return false;
  const { requires, kind } = deviceTargets[target];
  if (requires && !requirements[requires](model, context, device)) return false;
  return !kind || peripheralCapabilities(model).includes(kind);
}

function destination(target, device, context) {
  if (!matchesDeviceModel(target, device, context) || ![0, 1, '0', '1'].includes(device.keyLevel)) return null;
  const wifi = gUtils.isWifiModel(device.deviceModel);
  let pathname = devicePages[target];
  if (target === 'deviceDetail') pathname = deviceDetailPath(device);
  else if (pathname === settings.index && wifi) pathname = hub;
  return routeAllowed(routeOf(pathname), context.gStripe.customerInfo) ? pathname : null;
}

export function supportsDevicePage(target, device, context) {
  return !!destination(target, device, context);
}

export function resolveDevicePage(target, device, context) {
  const pathname = destination(target, device, context);
  if (!pathname) return null;
  const { deviceUUID, deviceModel, deviceName = '' } = device;
  if (target === 'doorShare') return { pathname, search: new URLSearchParams({ dids: deviceUUID }).toString() };
  if (target === 'irAdd') {
    return { pathname, search: new URLSearchParams({ hub3DeviceId: deviceUUID, deviceModel, deviceName }).toString() };
  }
  const page = devicePage(pathname, device);
  const { kind, tab } = deviceTargets[target];
  if (kind) return credentialPage({ ...device, kind }, page.search);
  if (target === 'deviceUsers') page.search += '&type=manage&setting=true';
  if (pathname === hub && target !== 'deviceDetail') {
    page.state = { deviceTab: tab || 'settings' };
  }
  return page;
}
