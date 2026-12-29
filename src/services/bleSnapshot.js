import { isAppShell } from './appBridge';
import { appOperation } from './appOperations';
import { isPeripheralModel } from './peripheralSettings';
import { failureReason, logOperationFailure } from './operationFailure';

const settingKeys = [
  'lockPosition',
  'unlockPosition',
  'switchPoint',
  'autoLockSeconds',
  'sensorLockSeconds',
  'sensorInterval',
  'bleTxPower',
  'magnet',
  'position',
  'botMode',
];
const peripheralKeys = ['triggerDelay', 'radar', 'bound'];
const pick = (source, keys) =>
  Object.fromEntries(keys.filter((key) => source?.[key] != null).map((key) => [key, source[key]]));

const sections = new Map();
const sent = new Map();
const timers = new Map();

function upload(key, deviceUUID, section) {
  timers.delete(key);
  const data = sections.get(key);
  const text = JSON.stringify(data);
  if (sent.get(key) === text) return;
  sent.set(key, text);
  appOperation('bleSnapshot', { section, data }, { deviceUUID }).catch((error) => {
    logOperationFailure('services/bleSnapshot.upload', failureReason(error));
    if (sent.get(key) === text) sent.delete(key);
  });
}

// Values read over BLE in the APP are kept in the cloud so the web page can show them read-only.
export function rememberBleSnapshot(deviceUUID, section, data) {
  if (!isAppShell || !deviceUUID || !data) return;
  const key = `${deviceUUID.toUpperCase()}:${section}`;
  const merge = section === 'settings' || section === 'peripheral';
  const value = merge
    ? { ...sections.get(key), ...pick(data, section === 'settings' ? settingKeys : peripheralKeys) }
    : data;
  if (merge && !Object.keys(value).length) return;
  sections.set(key, value);
  clearTimeout(timers.get(key));
  timers.set(
    key,
    setTimeout(() => upload(key, deviceUUID, section), 2000)
  );
}

export function rememberBleSnapshotRows(rows) {
  rows.forEach((row) => {
    if (!row.bleConnected) return;
    rememberBleSnapshot(row.deviceUUID, 'settings', row.settings);
    const model = row.settings?.deviceModel;
    if (isPeripheralModel(model) && model !== 'wm_2') rememberBleSnapshot(row.deviceUUID, 'peripheral', row.peripheral);
    if (row.scripts?.length === 10)
      rememberBleSnapshot(row.deviceUUID, 'bot', {
        scriptIndex: row.scriptIndex ?? 0,
        scripts: row.scripts.map(({ id, name }) => ({ id, name })),
      });
  });
}
