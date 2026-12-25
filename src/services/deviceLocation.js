import { requestNative } from './appBridge';
import { isAppHome } from './deviceService';
import { appOperation } from './appOperations';
import { isAppLockModel } from './appLockSettings';
import { isBotModel } from './botScripts';
import { isBike } from './peripheralSettings';
import { modelNameByProductType } from '@/constants/sesameDeviceModel';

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
    const productType = Object.keys(modelNameByProductType).find(
      (type) => modelNameByProductType[type] === device.deviceModel
    );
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

// 這台裝置最後一次在手ぶら解錠設定頁設的地點，持有鑰匙的人共用；半徑各手機自己定。沒設過是 null。
export const readAutoUnlockRegion = (deviceUUID, account) =>
  appOperation('autoUnlockRegion', {}, { deviceUUID, account }).then(({ region }) => region);
