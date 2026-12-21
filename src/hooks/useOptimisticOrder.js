import { useCallback, useMemo, useState } from 'react';

/**
 * 拖曳排序後、結果回來前先顯示新順序。資料永遠來自 items，只有順序來自已送出的那一份；清單元件自己不存順序。
 * @param {Array} items 資料來源目前的清單
 * @param {string} idKey 每一筆用來辨識的欄位
 * @returns {[Array, (ids: Array) => () => void]} 要顯示的清單；propose(ids) 記下送出的順序，回傳的函式在結果回來時呼叫
 */
export default function useOptimisticOrder(items, idKey) {
  const [pending, setPending] = useState(null);
  const ordered = useMemo(() => {
    if (!pending || pending.length !== items.length) return null;
    const byId = new Map(items.map((item) => [item[idKey], item]));
    return pending.every((id) => byId.has(id)) ? pending.map((id) => byId.get(id)) : null;
  }, [items, idKey, pending]);
  // 清單的成員變了（增刪、換帳號），送出的那份順序就不再適用
  if (pending && !ordered) setPending(null);
  const propose = useCallback((ids) => {
    setPending(ids);
    return () => setPending((current) => (current === ids ? null : current));
  }, []);
  return [ordered ?? items, propose];
}
