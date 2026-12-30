import { useContext, useEffect } from 'react';
import { GlobalStateContext } from '@/context/GlobalContextProvider';

// 卡片、暗證番號的整份清單，畫面只從這裡拿：用到的畫面一掛上（直接用網址打開的詳情頁也一樣），清單就被讀。
// 這裡不發請求：只說有畫面在看（api/useManageAuthData 的 fetchNfcCards / fetchPasscodes），讀取由那邊一處發，
// 發過的不重發；之後是常駐讀取，資料變了雲端推來。認證機器的數量變了再說一次（之前還沒有機器可問、或上一次失敗的，這時補讀）。
const useAuthList = (fetch) => {
  const { gManageAuthData, gManageDevice } = useContext(GlobalStateContext);
  useEffect(() => {
    gManageAuthData[fetch]();
  }, [gManageDevice.filteredAccessControlDevices.length]);
  return gManageAuthData;
};

export const useCardList = () => {
  const { nfcCards, cardsLoaded, cardsRead, findCardsByCardID } = useAuthList('fetchNfcCards');
  return { nfcCards, cardsLoaded, cardsRead, findCardsByCardID };
};

export const usePasscodeList = () => {
  const { passcodes, passcodesLoaded, passcodesRead, findPasscodesByPasscodeID } = useAuthList('fetchPasscodes');
  return { passcodes, passcodesLoaded, passcodesRead, findPasscodesByPasscodeID };
};
