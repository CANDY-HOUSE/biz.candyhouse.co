import { createContext, useContext } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';

// 開詳情的頁面自己查到、不在使用者裝置清單上的那一台（客服的世界地圖）：由那個頁面提供。
export const ViewedDevice = createContext(null);

/**
 * 用裝置 ID 找裝置。網址只指出是哪一台，名稱、型號、狀態都是資料，詳情的元件一律從這裡拿。
 * 頁面提供了這一台（ViewedDevice）就是它，否則在使用者的裝置清單裡找；找不到是 undefined。
 */
export function useDevice(deviceUUID) {
  const { companyDevices } = useContext(GlobalStateContext).gManageDevice;
  const viewed = useContext(ViewedDevice);
  const id = deviceUUID?.toUpperCase();
  const same = (device) => Boolean(id) && device?.deviceUUID?.toUpperCase() === id;
  return same(viewed) ? viewed : companyDevices.find(same);
}
