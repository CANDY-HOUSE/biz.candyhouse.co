import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  mergeKeyOrder,
  sameOrder,
  loadKeyOrderDraftOnEnter,
  consumeKeyOrderDraft,
  saveKeyOrderDraft,
  markKeyOrderDraftForReturn,
  clearKeyOrderDraft,
} from '../utils/keyOrder.js';
import { mapKeyIds } from '../utils/remoteKeys.js';

const PERSIST_DEBOUNCE_MS = 600;

/**
 * 遥控页的按键排序状态：非空调页、空调页、自学习页共用。
 * 雲端的順序跟著按鍵的常駐讀取（useRemoteKeys 的 keyOrder）一起來：按鍵與順序同一個回包，雲端推來新的就換，每一頁都一樣，頁面不用自己接。
 *
 * @param {object}   p.remote         当前遥控器（有 type、keyOrder）
 * @param {string}   p.savedUuid      已保存遥控器的 uuid；未保存传空串
 * @param {object[]} p.items          要顯示的按鍵（預設順序，mergeRemoteKeys 合併出來的，有 id、presetId）
 * @param {object}   p.keys           同一頁的 useRemoteKeys 回傳的那一份（用 keyOrder、stored、ensureStored）
 * @param {function} p.persist        (uuid, keyOrder, cb) => void  把顺序写到后台（已保存的遥控器拖完后调用），cb(response) 是写入结果
 * @param {function} p.onPersisted    (keyOrder) => void  可选，后台写成功后同步本地遥控器列表缓存
 *
 * 已保存的遥控器：拖完防抖后写后台，离开页面时把还没写的立即写掉。
 * 還沒全量存儲的：第一次拖時先把按鍵全量寫入（順序一起交給後台換成 keyUUID），寫完再按新的 id 寫一次順序。
 * 未保存的遥控器：拖完只写 sessionStorage 草稿，保存成功后用 persistAfterSave 写后台。
 */
export const useKeyOrder = ({ remote, savedUuid, items, keys, persist, onPersisted }) => {
  const remoteType = String(remote?.type);
  // 只有从自动匹配页返回的草稿才恢复；必须在渲染期读，StrictMode 下重复渲染读到的是同一份
  const [state, setState] = useState(() => {
    const draft = loadKeyOrderDraftOnEnter();
    return draft ? { order: draft.keyOrder, type: draft.type } : { order: [], type: null };
  });

  useEffect(() => {
    consumeKeyOrderDraft();
  }, []);

  const pending = useRef(null); // { uuid, keyOrder }
  const timer = useRef(null);
  const writing = useRef(0);

  // 已保存的遥控器以后台返回的 keyOrder 为准：按鍵的回包帶來的那一份；回包還沒到時先用 remote.keyOrder（列表里带的）
  const latestServerOrder = keys.keyOrder !== undefined ? keys.keyOrder : remote?.keyOrder;
  // 用 layout effect：和按键列表同一次渲染里就换成后台的顺序，不会先按默认顺序画一帧。
  // 自己拖完的順序還沒寫到後台（等著送、送出去還沒回來，第一次拖時的全量寫入也算）時不換：這時後台來的是寫入之前的順序，寫成功後雲端會推來寫入之後的。
  useLayoutEffect(() => {
    if (savedUuid && !pending.current && !writing.current)
      setState({ order: latestServerOrder || [], type: remoteType });
  }, [savedUuid, latestServerOrder, remoteType]);

  // 自动匹配后换成了别的品类（不会发生，保险起见）：草稿不适用
  const savedOrder = state.type === null || state.type === remoteType ? state.order : [];
  const defaultIds = useMemo(() => items.map((item) => item.id), [items]);
  const orderedIds = useMemo(() => mergeKeyOrder(items, savedOrder), [items, savedOrder]);

  const hasSavedOrder = useRef(false);
  hasSavedOrder.current = savedOrder.length > 0;
  const latest = useRef({});
  latest.current = { savedUuid, persist, onPersisted, orderedIds, remoteType, keys };

  const flush = useCallback((leaving) => {
    clearTimeout(timer.current);
    timer.current = null;
    const job = pending.current;
    if (!job) return;
    pending.current = null;
    const { persist: doPersist, onPersisted: notify } = latest.current;
    // 离开页面后收不到写入结果，只能先同步本地；页面还在时等后台写成功了再同步
    if (leaving === true) notify?.(job.keyOrder);
    writing.current += 1;
    doPersist?.(job.uuid, job.keyOrder, (response) => {
      writing.current -= 1;
      if (response.success && leaving !== true) notify?.(job.keyOrder);
    });
  }, []);

  useEffect(() => () => flush(true), [flush]); // 离开页面时写掉还没写的

  // 直接换成给定的顺序，立即写后台
  const writeNow = useCallback(
    (uuid, ids) => {
      setState({ order: ids, type: latest.current.remoteType });
      pending.current = { uuid, keyOrder: ids };
      flush();
    },
    [flush]
  );

  const handleReorder = useCallback(
    (newIds) => {
      const { savedUuid: uuid, keys: remoteKeys } = latest.current;
      if (uuid && !remoteKeys.stored) {
        // 第一次拖：先在页面上换成拖完的顺序；全量写入时后台把这份顺序一起换成 keyUUID，写完再按新的 id 写一次（防止写入排在别的操作后面）
        setState({ order: newIds, type: latest.current.remoteType });
        writing.current += 1;
        remoteKeys.ensureStored((ok, data) => {
          writing.current -= 1;
          if (ok && data?.idMap) writeNow(uuid, mapKeyIds(newIds, data.idMap));
        }, newIds);
        return;
      }
      if (sameOrder(newIds, latest.current.orderedIds)) return;
      setState({ order: newIds, type: latest.current.remoteType });
      if (uuid) {
        pending.current = { uuid, keyOrder: newIds };
        clearTimeout(timer.current);
        timer.current = setTimeout(flush, PERSIST_DEBOUNCE_MS);
      } else {
        saveKeyOrderDraft(latest.current.remoteType, newIds);
      }
    },
    [flush, writeNow]
  );

  // 保存遥控器成功后调用：拖过的话把顺序写到后台，并清掉草稿。返回写入的顺序（没拖过返回 null）。
  // remote 是页面上的遥控器对象，页面保存后会就地写入 uuid；这里同样写入 keyOrder，
  // 否则「已保存遥控器以 remote.keyOrder 为准」的同步会把刚拖的顺序冲掉。
  const persistAfterSave = useCallback(
    (uuid) => {
      const { orderedIds: ids, persist: doPersist } = latest.current;
      clearKeyOrderDraft();
      if (sameOrder(ids, defaultIds)) return null;
      remote.keyOrder = ids;
      doPersist?.(uuid, ids);
      return ids;
    },
    [defaultIds, remote]
  );

  // 删除了一个按键（自学习）：从已保存的顺序里去掉它并立即写后台；没有自定义顺序时不发请求。
  // 渲染时本来就会忽略已删除的按键，这一步只是让后台的记录保持干净。
  const removeKey = useCallback(
    (id) => {
      const { savedUuid: uuid, orderedIds: ids } = latest.current;
      if (!uuid || !hasSavedOrder.current) return;
      writeNow(
        uuid,
        ids.filter((item) => item !== id)
      );
    },
    [writeNow]
  );

  // 保存遥控器时调用：取出要随按键全量写入一起交给后台转换的顺序（没拖过返回 null），清掉草稿，不单独写后台。
  // remote 是页面上的遥控器对象，同样写入 keyOrder，免得「已保存遥控器以 remote.keyOrder 为准」的同步把刚拖的顺序冲掉。
  const takeOrderForSave = useCallback(() => {
    const { orderedIds: ids } = latest.current;
    clearKeyOrderDraft();
    if (sameOrder(ids, defaultIds)) return null;
    remote.keyOrder = ids;
    return ids;
  }, [defaultIds, remote]);

  // 跳去自动匹配页前调用：返回后恢复拖曳结果
  const keepForReturn = useCallback(() => {
    markKeyOrderDraftForReturn(latest.current.remoteType, latest.current.orderedIds);
  }, []);

  return {
    orderedIds,
    handleReorder,
    persistAfterSave,
    keepForReturn,
    removeKey,
    takeOrderForSave,
  };
};
