import { languages } from '@/i18n';
import { isAppShell } from './appBridge';
import { deviceService, isAppHome } from './deviceService';
import { autoLockSeconds, lockSettings, sensorLockSeconds, sensorIntervals } from './appLockSettings';
import {
  triggerDelayTicks,
  triggerDelaySeconds,
  bluetoothPowerRange,
  radarDistanceRange,
  hubLedRange,
} from './peripheralSettings';

const toggle = ['on', 'off'];
const settings = {
  appearance: { choices: ['dark', 'light'] },
  language: { choices: languages.map(({ code }) => code) },
  profileName: {},
  companyName: {},
  deviceRename: {},
  deviceNotifications: { app: true, choices: toggle },
  widget: { app: true, choices: toggle },
  hubLed: { choices: hubLedRange },
  autoLock: {
    ble: (device) => device.settings?.[lockSettings.autoLock.field],
    choices: ['off', ...autoLockSeconds.map(String)],
  },
  sensorLock: {
    ble: (device) => device.settings?.[lockSettings.sensorLock.field],
    choices: sensorLockSeconds.map((value) => (value === 65535 ? 'immediate' : value === 0 ? 'off' : String(value))),
  },
  sensorInterval: {
    ble: (device) => device.settings?.[lockSettings.sensorInterval.field],
    choices: sensorIntervals.map(String),
  },
  bluetoothPower: {
    choices: bluetoothPowerRange,
    ble: (device) => device.settings?.bleTxPower,
  },
  radarDistance: {
    choices: radarDistanceRange,
    ble: (device) => device.peripheral?.radar,
  },
  triggerDelay: {
    ble: (device) => device.peripheral?.triggerDelay,
    choices: triggerDelayTicks.map((ticks) => String(triggerDelaySeconds(ticks))),
  },
};
export const assistantSettings = Object.keys(settings);

export function settingChoices(targets) {
  return Object.fromEntries(
    targets.filter((target) => settings[target].choices).map((target) => [target, settings[target].choices])
  );
}
export function canAssist(target, device) {
  if (!Object.hasOwn(settings, target)) return false;
  if (device && ['sesame_2', 'sesame_4', 'ssmbot_1', 'bike_1', 'wm_2'].includes(device.deviceModel)) return false;
  return settings[target].app || settings[target].ble ? isAppHome && isAppShell : true;
}

// 發出提議與執行前都讀取裝置回報，不能以雲端快取或預設值代替。
export function bleSetting(target, device) {
  const read = settings[target]?.ble;
  if (!read) return;
  const native = deviceService.getSnapshot()[device.deviceUUID.toUpperCase()];
  if (!native?.bleConnected) return { error: 'bluetooth' };
  const value = read(native);
  return Number.isInteger(value) ? { value } : { error: 'loading' };
}

// 提議和直接指令共用畫面的選項。確認時只用本機保存的值。
export function settingValue(target, value) {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim()) return;
  const choices = settings[target]?.choices;
  const number = Number(value);
  if (Array.isArray(choices)) {
    if (!choices.includes(value)) return;
  } else if (
    choices &&
    (!Number.isSafeInteger(number) || String(number) !== value || number < choices.min || number > choices.max)
  )
    return;
  // 值的說法由模型撰寫，這裡只保留畫面接受的代碼與實際寫入的值。
  const pair = (raw) => ({ raw, code: value });
  switch (target) {
    case 'appearance':
    case 'language':
      return pair(value);
    case 'profileName':
    case 'companyName':
    case 'deviceRename':
      if (!/[\r\n\t]/.test(value)) return pair(value);
      break;
    case 'widget':
    case 'deviceNotifications':
      return pair(value === 'on');
    case 'sensorLock':
    case 'autoLock':
    case 'triggerDelay':
      if (value === 'off') return pair(0);
      if (value === 'immediate') return pair(65535);
      return pair(number);
    case 'bluetoothPower':
    case 'radarDistance':
    case 'sensorInterval':
    case 'hubLed':
      return pair(number);
    default:
      return;
  }
}
