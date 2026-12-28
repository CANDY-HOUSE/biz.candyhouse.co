// 滑桿與助理共用同一份數值範圍。
export const bluetoothPowerRange = { min: -4, max: 20 };
export const radarDistanceRange = { min: 0, max: 100 };
export const hubLedRange = { min: 0, max: 100 };

// 遙控器以 0.3 秒為一格，畫面和助理使用相同的選項。
export const triggerDelayTicks = [0, 10];
export const triggerDelaySeconds = (ticks) => ticks * 0.3;

// Keep these capabilities aligned with CHProductModel / DeviceProfiles in sesameSdk.
const profiles = {
  wm_2: [],
  bike_1: [],
  bike_2: [],
  bike_3: ['fingerprint'],
  ssm_touch: ['card', 'fingerprint'],
  ssm_touch_2: ['card', 'fingerprint'],
  ssm_touch_pro: ['card', 'fingerprint', 'passcode'],
  ssm_touch_2_pro: ['card', 'fingerprint', 'passcode'],
  sesame_face: ['card', 'fingerprint', 'face', 'palm'],
  sesame_face_2: ['card', 'fingerprint', 'face', 'palm'],
  sesame_face_3: ['card', 'fingerprint', 'passcode', 'face', 'palm'],
  sesame_face_Pro: ['card', 'fingerprint', 'passcode', 'face', 'palm'],
  ssm_face_2_pro: ['card', 'fingerprint', 'passcode', 'face', 'palm'],
  sesame_face_ai: ['face', 'palm'],
  sesame_face_2_ai: ['face', 'palm'],
  sesame_face_pro_ai: ['passcode', 'face', 'palm'],
  sesame_face_2_pro_ai: ['passcode', 'face', 'palm'],
  remote: [],
  remote_nano: [],
  open_sensor_1: [],
  open_sensor_2: [],
};
export const isPeripheralModel = (model) => Object.hasOwn(profiles, model);
export const peripheralCapabilities = (model) => profiles[model] || [];
// Hub 回报这台设备已登录到它：经云端发的指令到得了设备。
export const hubReachable = (device) => device?.stateInfo?.wm2State === true;
export const isBike = (model) => ['bike_1', 'bike_2', 'bike_3'].includes(model);
export const isSleepy = (model) => ['remote_nano', 'open_sensor_1'].includes(model);
// Face3 不经 APP 的蓝牙连接，没有「蓝牙连不上」可提示。
export const connectsOverAppBle = (model) => model !== 'sesame_face_3';
const newRadar = ['sesame_face_2', 'ssm_face_2_pro', 'sesame_face_2_ai', 'sesame_face_2_pro_ai'];
export const radarCommand = (model) => (newRadar.includes(model) ? 0x53 : 0x33);
const radarTable = (model) =>
  newRadar.includes(model)
    ? [
        [30, 65],
        [60, 50],
        [80, 36],
        [100, 30],
      ]
    : [
        [30, 116],
        [60, 44],
        [80, 31],
        [100, 23],
      ];
export const radarMaximumDistanceValue = (model) => radarTable(model)[3][1];
export const shouldFixLegacyRadarValue = (model, value) => value < radarMaximumDistanceValue(model);
// Direct port of SSMBiometricSettingFG. Kotlin uses Float (32-bit), roundToInt only below 30 cm,
// and truncation (toInt) for the other segments. Preserve both directions exactly.
const f32 = Math.fround;
export function radarValue(model, distance) {
  const cm = Math.max(0, Math.min(100, distance));
  const table = radarTable(model);
  const at30 = table[0][1];
  if (cm <= 30) {
    const ratio = f32(f32(cm) / f32(30));
    return Math.round(f32(512 + f32(ratio * (at30 - 512))));
  }
  if (cm >= 100) return radarMaximumDistanceValue(model);
  for (let i = 0; i < table.length - 1; i++) {
    const [dist1, fw1] = table[i],
      [dist2, fw2] = table[i + 1];
    if (cm >= dist1 && cm <= dist2) {
      const ratio = f32(f32(cm - dist1) / (dist2 - dist1));
      return Math.trunc(f32(fw1 + f32(ratio * (fw2 - fw1))));
    }
  }
  return at30;
}
export function radarDistance(model, value) {
  if (value >= 512) return 0;
  const table = radarTable(model);
  const at30 = table[0][1];
  const clamped = Math.max(radarMaximumDistanceValue(model), Math.min(512, value));
  if (clamped >= at30) {
    const ratio = f32(f32(512 - clamped) / (512 - at30));
    return Math.max(0, Math.min(30, Math.round(f32(ratio * f32(30)))));
  }
  for (let i = 0; i < table.length - 1; i++) {
    const [dist1, fw1] = table[i],
      [dist2, fw2] = table[i + 1];
    if (clamped >= fw2 && clamped <= fw1) {
      const ratio = f32(f32(clamped - fw2) / (fw1 - fw2));
      return Math.trunc(f32(dist2 + f32(ratio * (dist1 - dist2))));
    }
  }
  return 100;
}
export const credentialLabels = {
  card: 'manageCard',
  fingerprint: 'manageFingerprint',
  passcode: 'managePasscode',
  face: 'manageFace',
  palm: 'managePalmVeins',
};
export const credentialPrefix = (kind) => (kind === 'card' ? 'nfc_card' : kind);
// 设备不区分文字和名字 UUID：固件自己也按「16 字节且符合 v4 样式」认 UUID，这里与它一致，不再加别的判断
export function credentialItem(item) {
  const raw = item.rawName || '';
  const hex = raw.replace(/-/g, '');
  const isUuid =
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(raw) ||
    /^[0-9a-f]{12}4[0-9a-f]{3}[89ab][0-9a-f]{15}$/i.test(hex);
  const nameUUID = isUuid
    ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`.toLowerCase()
    : '';
  let name = '';
  if (!isUuid && /^(?:[0-9a-f]{2})+$/i.test(raw)) {
    name = new TextDecoder().decode(Uint8Array.from(raw.match(/../g), (n) => parseInt(n, 16))).replace(/\0+$/, '');
  }
  return { credentialId: item.credentialId, nameUUID, name, type: item.type };
}

export function credentialDisplayId(kind, id) {
  if (kind === 'card') {
    const hex = id.slice(0, 32).padEnd(32, 'f').toLowerCase();
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  if (kind === 'passcode') return [...id].filter((_, index) => index % 2 === 1).join('');
  return String(parseInt(id.slice(0, 2), 16) + (kind === 'fingerprint' ? 1 : 0)).padStart(3, '0');
}

// Manual NFC card / passcode entry and JSON import, encoded as the device protocol expects.
const toHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const passcodeBytes = (digits) =>
  Array.from(digits, (char) => {
    if (!/^\d$/.test(char)) throw new Error(`Invalid password digit: ${char}`);
    return Number(char);
  });
const cardBytes = (id) => {
  if (!/^(?:[0-9a-f]{2})+$/i.test(id)) throw new Error(`Invalid card ID: ${id}`);
  return id.match(/../g).map((pair) => parseInt(pair, 16));
};
// 这两种可以导入文件，蓝牙够不到时还能经 Hub 录入、改名、删除（暗证番号还能按号码新增）
export const manualCredentialKinds = ['card', 'passcode'];
// 这两种在设备状态里各自的数量字段，和设备存得下的条数
export const credentialCountKey = { card: 'cards_num', passcode: 'keyboards_num' };
export const credentialLimit = { card: 1000, passcode: 100 };
// A passcode occupies 16 bytes on the device: 16 digits.
export const passcodeMaxLength = 16;
// 旧版 APP 的 credentialAdd 只收文字名：设备里的栏位是 20 字节，固件不检查长度，按整字截到放得下为止
export function credentialName(name) {
  const encoder = new TextEncoder();
  let size = 0;
  let kept = '';
  for (const char of name) {
    size += encoder.encode(char).length;
    if (size > 20) break;
    kept += char;
  }
  return kept;
}
/**
 * `{"nfc_cards": [{name, id}]}` or `{"passcodes": [{account, password}]}`.
 * 写进设备的名字一律是 UUID（开锁历史只认它），文字名在 `names` 里，由调用方存到云端。
 */
export function credentialImport(kind, text) {
  const json = JSON.parse(text);
  const rows = kind === 'card' ? json.nfc_cards : json.passcodes;
  if (!Array.isArray(rows)) throw new Error(`No value for ${kind === 'card' ? 'nfc_cards' : 'passcodes'}`);
  const bytes = [];
  const names = [];
  rows.forEach((row) => {
    const name = kind === 'card' ? row?.name : row?.account;
    const value = kind === 'card' ? row?.id : row?.password;
    if (typeof name !== 'string' || typeof value !== 'string') throw new Error('Invalid entry');
    const valueBytes = kind === 'card' ? cardBytes(value) : passcodeBytes(value);
    const nameUUID = crypto.randomUUID();
    const nameBytes = nameUUID
      .replace(/-/g, '')
      .match(/../g)
      .map((pair) => parseInt(pair, 16));
    bytes.push(valueBytes.length, ...valueBytes, nameBytes.length, ...nameBytes);
    // 没有名字的不用存；云端一个名字最多 256 字
    if (name) names.push({ credentialId: toHex(valueBytes).toUpperCase(), nameUUID, name: name.slice(0, 256) });
  });
  if (!bytes.length) throw new Error('Empty list');
  // The device protocol carries the total size in a signed 16-bit field.
  if (bytes.length > 32767) throw new Error('Too many entries');
  return { data: toHex(bytes), count: rows.length, names };
}
