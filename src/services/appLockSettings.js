// Lock-only settings; Bot and Bike share some legacy list routing but have different controls.
export const isAppLockModel = (model) =>
  [
    'sesame_2',
    'sesame_4',
    'sesame_5',
    'sesame_5_pro',
    'sesame_5_us',
    'sesame_6',
    'sesame_6_pro',
    'sesame_6_pro_slidingdoor',
    'BLE_Connector_1',
    'sesame_miwa',
  ].includes(model);
export const hasSensorLock = (model) => isAppLockModel(model) && !['sesame_2', 'sesame_4'].includes(model);

// 提議時讀取的原值與寫入後核對的回執，必須指向同一個原生欄位。
export const lockSettings = {
  autoLock: { field: 'autoLockSeconds', error: 'AUTO_LOCK_NOT_CONFIRMED' },
  sensorLock: { field: 'sensorLockSeconds', error: 'SENSOR_LOCK_NOT_CONFIRMED' },
  sensorInterval: { field: 'sensorInterval', error: 'SENSOR_INTERVAL_NOT_CONFIRMED' },
};

// 關閉是獨立的開關狀態，倒數選項不包含 0 秒。
export const autoLockSeconds = [3, 5, 7, 10, 15, 30, 60, 120, 180, 240, 300, 600, 900, 1800, 3600];
export const sensorLockSeconds = [65535, 0, 1, 2, 3, 4, ...autoLockSeconds.slice(1)];
export const sensorIntervals = [0, 1000, 500, 300, 250, 200, 150, 100, 50];
