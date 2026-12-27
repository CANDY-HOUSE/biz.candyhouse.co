import { requestNative } from './appBridge';
import { isAppHome } from './deviceService';
import { appOperation, webOperation } from './appOperations';
import { biz3utils } from '@/utils/biz3utils';
import { modelNameByProductType } from '@/constants/sesameDeviceModel';

// 同一台裝置、同一個通道重複上傳的門檻：離上一次不到這麼久，或手機離上一次上傳的位置不到這麼遠，就不再傳。
// 目前的數值只是把結構留好，實際要用多少之後再定：改這兩個數字就行。
export const LOCATION_MIN_INTERVAL_MS = 1000;
export const LOCATION_MIN_MOVE_METERS = 0.01;
const lastUploads = new Map(); // `${大寫 UUID} ${channel}` → 上一次傳成功的 { at, latitude, longitude }
const uploading = new Set(); // 正在上傳的 `${大寫 UUID} ${channel}`：還沒傳完不再開第二次
// 門檻時間內的指令（群組指令一次好幾台、批次傳輸一包接一包）共用同一次定位，不各自問殼一次。
let fix;
const currentFix = () => {
  if (!fix || Date.now() - fix.at >= LOCATION_MIN_INTERVAL_MS)
    fix = { at: Date.now(), request: requestNative('currentLocation') };
  return fix.request;
};
const metersBetween = (a, b) => {
  const rad = Math.PI / 180;
  const x = (b.longitude - a.longitude) * rad * Math.cos(((a.latitude + b.latitude) / 2) * rad);
  const y = (b.latitude - a.latitude) * rad;
  return Math.hypot(x, y) * 6371000;
};

// 後端收的 deviceModel 是產品類型的編號；對不到的機種是 undefined。
const productTypeOf = (deviceModel) =>
  Object.keys(modelNameByProductType).find((type) => modelNameByProductType[type] === deviceModel);

// APP 對任何一台裝置下指令時，上傳手機當下的位置（指令成不成功都傳）。不跳權限詢問、不重試。
// 上傳的來源有兩個：
// 下指令（傳 channel：當時指令走藍牙 'ble' 還是雲端 'iot'）——上傳手機當下的位置，殼有回精度就一起帶；
// 手ぶら解錠設定頁（傳 region：使用者設定的地點與半徑）——上傳該地點。
export async function reportDeviceLocation(device, account, { channel, region }) {
  if (!isAppHome || !device) return;
  const productType = productTypeOf(device.deviceModel);
  if (productType === undefined) return;
  const key = `${device.deviceUUID.toUpperCase()} ${channel}`;
  if (!region) {
    const last = lastUploads.get(key);
    if (uploading.has(key) || (last && Date.now() - last.at < LOCATION_MIN_INTERVAL_MS)) return;
    uploading.add(key);
  }
  try {
    const data = region || (await currentFix()).data;
    if (!data || !Number.isFinite(data.latitude) || !Number.isFinite(data.longitude)) return;
    const last = region ? undefined : lastUploads.get(key);
    if (last && metersBetween(last, data) < LOCATION_MIN_MOVE_METERS) return;
    await appOperation(
      'deviceInfo',
      {
        deviceModel: productType,
        longitude: String(data.longitude),
        latitude: String(data.latitude),
        ...(region
          ? { source: 'autoUnlockSetting', radius: region.radius }
          : { source: 'deviceList', channel, ...(Number.isFinite(data.accuracy) && { accuracy: data.accuracy }) }),
      },
      { deviceUUID: device.deviceUUID, account }
    );
    // 傳成功才記：沒傳上去的不算，下一次指令照樣再傳。
    if (!region) lastUploads.set(key, { at: Date.now(), latitude: data.latitude, longitude: data.longitude });
  } catch (e) {
    // This optional telemetry must not affect the lock operation or disclose coordinates in logs.
    // 手ぶら解錠的地點以伺服器為準，傳不上去要讓設定頁知道。
    if (region) throw e;
  } finally {
    if (!region) uploading.delete(key);
  }
}

// 送指令的共用出口（原生指令、雲端開關鎖、雲端 IoT 指令）只知道裝置的 UUID 或 topic 裡的編號：
// 裝置清單（useManageDevice）把目前讀到的裝置和登入的使用者交到這裡，出口用 reportCommandLocation 上傳。
let known = { devices: [], account: undefined };
export const setLocationDevices = (devices, account) => {
  // 換了使用者：上一位傳過的不算這一位的
  if (account !== known.account) lastUploads.clear();
  known = { devices, account };
};
// id 是裝置 UUID，或 IoT topic 裡的裝置編號（舊 Hub 3 只帶末段 MAC，見 biz3utils.hub3TopicId）。
export function reportCommandLocation(id, channel) {
  const wanted = String(id || '').toUpperCase();
  if (!isAppHome || !wanted || !known.account) return;
  const device = known.devices.find(({ deviceUUID }) =>
    [deviceUUID, biz3utils.hub3TopicId(deviceUUID)].some((value) => String(value).toUpperCase() === wanted)
  );
  reportDeviceLocation(device, known.account, { channel });
}

// 這台裝置最後一次由使用者親手設的地點（手ぶら解錠設定頁或裝置地圖），持有鑰匙的人共用；半徑各手機自己定。沒設過是 null。
export const readAutoUnlockRegion = (deviceUUID, account) =>
  appOperation('autoUnlockRegion', {}, { deviceUUID, account }).then(({ region }) => region);

// 使用者在裝置地圖上把這一台放到的位置（和手ぶら解錠設定頁設的地點同一個優先順序，持有鑰匙的人共用）。
// 瀏覽器和 APP 都從這裡送：後端只認 WebSocket 連線自己的使用者，不需要 APP 的原生會話。失敗就丟出原因。
export const setDeviceMapLocation = (device, { latitude, longitude }) =>
  webOperation(
    'deviceInfo',
    {
      deviceModel: productTypeOf(device.deviceModel),
      longitude: String(longitude),
      latitude: String(latitude),
      source: 'deviceMap',
    },
    device.deviceUUID
  );

// 使用者在裝置地圖上把這一台的位置拿掉：雲端不再有這一台的座標（之後有人用 APP 操作這一台，手機的位置會再傳上來）。
// 各手機自己存的手ぶら解錠地點不受影響。失敗就丟出原因。
export const removeDeviceMapLocation = (device) =>
  webOperation('deviceInfo', { source: 'deviceMap', remove: true }, device.deviceUUID);
