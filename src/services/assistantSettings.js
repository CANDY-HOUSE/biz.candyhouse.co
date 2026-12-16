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
  appearance: { label: 'aiAssistant.action.appearance', choices: ['dark', 'light'] },
  language: { label: 'language.title', choices: languages.map(({ code }) => code) },
  profileName: { label: 'aiAssistant.action.profileName' },
  companyName: { label: 'company.name' },
  deviceRename: { label: 'deviceMember.editName' },
  deviceNotifications: { label: 'setting.enableNotification', app: true, choices: toggle },
  widget: { label: 'lockExtras.widget', app: true, choices: toggle },
  hubLed: { label: 'pages.sesameAccessControlDevice.index.LED', choices: hubLedRange },
  autoLock: {
    label: 'pages.sesameAccessControlDevice.index.AutoLockCountdown',
    ble: (device) => device.settings?.[lockSettings.autoLock.field],
    choices: ['off', ...autoLockSeconds.map(String)],
  },
  sensorLock: {
    label: 'pages.sesameAccessControlDevice.index.LockWithOpenSensor',
    ble: (device) => device.settings?.[lockSettings.sensorLock.field],
    choices: sensorLockSeconds.map((value) => (value === 65535 ? 'immediate' : value === 0 ? 'off' : String(value))),
  },
  sensorInterval: {
    label: 'lockSettings.frequency',
    ble: (device) => device.settings?.[lockSettings.sensorInterval.field],
    choices: sensorIntervals.map(String),
  },
  bluetoothPower: {
    label: 'lockExtras.txPower',
    choices: bluetoothPowerRange,
    ble: (device) => device.settings?.bleTxPower,
  },
  radarDistance: {
    label: 'accessCtl.auth.radarDetectionDistance',
    choices: radarDistanceRange,
    ble: (device) => device.peripheral?.radar,
  },
  triggerDelay: {
    label: 'peripheral.triggerDelay',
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
  if (!native?.bleConnected) return { error: 'lockSettings.connectBluetooth' };
  const value = read(native);
  return Number.isInteger(value) ? { value } : { error: 'aiAssistant.action.loading' };
}

export function settingLabel(target, device, t) {
  return [device?.deviceName, t(settings[target].label)].filter(Boolean).join(' · ');
}

// 提議和直接指令共用畫面的選項。確認時只用本機保存的值。
export function settingValue(target, value, t) {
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
  const pair = (raw, label) => ({ raw, label });
  switch (target) {
    case 'appearance':
      return pair(value, t(value === 'dark' ? 'aiAssistant.action.dark' : 'aiAssistant.action.light'));
    case 'language':
      return pair(value, languages.find((item) => item.code === value).label);
    case 'profileName':
    case 'companyName':
    case 'deviceRename':
      if (!/[\r\n\t]/.test(value)) return pair(value, value);
      break;
    case 'widget':
    case 'deviceNotifications':
      return pair(value === 'on', t(value === 'on' ? 'aiAssistant.action.on' : 'aiAssistant.action.off'));
    case 'sensorLock':
    case 'autoLock':
    case 'triggerDelay':
      if (value === 'off') return pair(0, t('lockSettings.off'));
      if (value === 'immediate') return pair(65535, t('lockSettings.immediate'));
      return pair(number, t('lockSettings.seconds', { count: number }));
    case 'bluetoothPower':
      return pair(number, number + ' dBm');
    case 'radarDistance':
      return pair(number, number + ' cm');
    case 'sensorInterval':
      return pair(number, number ? number + ' ms' : t('lockSettings.stopped'));
    case 'hubLed':
      return pair(number, number + '%');
    default:
      return;
  }
}
