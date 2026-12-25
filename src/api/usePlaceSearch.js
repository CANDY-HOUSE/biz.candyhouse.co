import { useCallback, useContext, useEffect, useState } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';

/**
 * 地圖搜尋框的地址查詢，三張地圖共用（components/MapPage）。結果只留在畫面的狀態裡，不存、不快取。
 * @param {string | null} text 要查的文字；null 就是不查
 * @returns {{ place?: { latitude: number, longitude: number, label: string, bounds: number[][] | null } | null, failed?: object, retry: () => void }}
 *   place 是 null 就是沒找到；還沒有回覆時 place 和 failed 都沒有
 */
export default function usePlaceSearch(text) {
  const { geocode } = useContext(GlobalStateContext).gManageDevice;
  const [answer, setAnswer] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!text) return;
    // 文字換了以後才到的回覆不算。
    let current = true;
    geocode(
      text,
      (reply) => current && setAnswer({ text, ...(reply.success ? { place: reply.data.place } : { failed: reply }) })
    );
    return () => {
      current = false;
    };
  }, [text, attempt, geocode]);
  const retry = useCallback(() => {
    setAnswer(null);
    setAttempt((count) => count + 1);
  }, []);
  return { ...(answer?.text === text && answer), retry };
}
