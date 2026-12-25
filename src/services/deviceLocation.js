import { requestNative } from './appBridge';
import { isAppHome } from './deviceService';
import { appOperation, webOperation } from './appOperations';
import { isAppLockModel } from './appLockSettings';
import { isBotModel } from './botScripts';
import { isBike } from './peripheralSettings';
import { modelNameByProductType } from '@/constants/sesameDeviceModel';

// 後端收的 deviceModel 是產品類型的編號；對不到的機種是 undefined。
const productTypeOf = (deviceModel) =>
  Object.keys(modelNameByProductType).find((type) => modelNameByProductType[type] === deviceModel);

// Legacy list icon taps upload location independently of command success. No permission prompts or retries.
// 上傳的畫面有兩個：
// 裝置清單點裝置圖示（傳 channel：當時指令走藍牙 'ble' 還是雲端 'iot'）——上傳手機當下的位置，殼有回精度就一起帶；
// 手ぶら解錠設定頁（傳 region：使用者設定的地點與半徑）——上傳該地點。
export async function reportDeviceLocation(device, account, { channel, region }) {
  if (
    !isAppHome ||
    !device ||
    !(isAppLockModel(device.deviceModel) || isBotModel(device.deviceModel) || isBike(device.deviceModel))
  )
    return;
  try {
    const data = region || (await requestNative('currentLocation')).data;
    if (!data || !Number.isFinite(data.latitude) || !Number.isFinite(data.longitude)) return;
    const productType = productTypeOf(device.deviceModel);
    if (productType === undefined) return;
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
  } catch (e) {
    // This optional telemetry must not affect the lock operation or disclose coordinates in logs.
    // 手ぶら解錠的地點以伺服器為準，傳不上去要讓設定頁知道。
    if (region) throw e;
  }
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
