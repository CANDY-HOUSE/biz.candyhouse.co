import { ACTION_TYPES } from '@constants/messageConstants';
import { sendOnce, sendWrite, useWebSocket } from '@hooks/useWebSocket.ts';
import { useCallback, useEffect, useRef } from 'react';
import { createEventRecordingRequests } from '../utils/eventRecordingRequests';
import { untilAborted, useCallbacks } from '../hooks/useCallbacks.js';

/* 发布时云端同步做文字审核，比别的请求慢 */
const TIMEOUT_MS = 30000;
/* 這個 action 與遙控器（useRemoteCtrl）共用：不帶編號的回包裡，這幾個 op 是這裡的常駐讀取 */
const STANDING_READS = ['irWorkList', 'irShop', 'irItems'];

/**
 * 扩展功能里的红外码库（云端函数 Hub3WebSocketAPI_biz3IRRemote 的 irWork 部分）。只对已登录的账号开放。
 * 一件作品 = 一台自学习遥控器的快照：作者从自己管理的 Hub 3 上选一台发布；别人拿到后装到自己管理的 Hub 3 上，
 * 装好的是一台独立的自学习遥控器。定价和购买走 useMarket。
 *
 * op:irWorkCreate   发布：{ hub3DeviceId, uuid, name, desc, lang, category } → { work }；发布时审核名称、简介和按键名，
 *                   没通过回 rejected（data.review.reason 是原因），其余失败见 IrWorkPublishSheet 的 REFUSALS
 * op:irWorkList     我的作品：{ items: [work], max }，新的在前
 * op:irWorkEdit     改名称 / 简介：{ workId, name, desc, lang } → { work }；重新审核，没通过回 rejected，作品不变
 * op:irWorkDelete   删除：{ workId }；有人买过的回 has_buyers
 * op:irWorkShelf    上架 / 下架：{ workId, listed } → { work }
 * op:irShop         货架：{ source?, cursor?, limit? } → { items: [item], nextCursor }；source 为 usable 时是这个账号能装的全部
 * op:irItems        按 id 取几件：{ ids } → { items: [item] }
 * op:irWorkInstall  装到一台 Hub 3 上：{ workId, hub3DeviceId, lang } → { remote }（与遥控器列表的一项相同）
 *
 * irWorkList、irShop 的第一頁（不帶 cursor）、irItems 是常駐讀取（hooks/useCallbacks 的 read，不帶編號）：
 * 回包與之後資料變了雲端推來的回包都交給 apply。irShop 後面各頁只問一次（once）。
 *
 * work: { workId, lang, name, desc, category, keys, createdAt, listed, priceJpy, sold }
 * item: { workId, name, desc, category, keys, author, priceJpy, owned, mine }
 * name / desc 按语言给；category 是电器类别（同遥控器的 irType，0 = 其他）；keys 是按键名
 */
const useIrWork = () => {
  const requests = useRef(null);
  if (!requests.current) {
    requests.current = createEventRecordingRequests(
      { once: sendOnce, write: sendWrite },
      ACTION_TYPES.BIZ3_IR_REMOTE,
      TIMEOUT_MS
    );
  }
  useEffect(() => () => requests.current.dispose(), []);
  const { read, settleReply } = useCallbacks();
  // 帶編號的回包照編號對；不帶編號的是常駐讀取的回包與推送
  const handle = useCallback(
    (message) => {
      if (message.requestId != null) requests.current.handle(message);
      else if (STANDING_READS.includes(message.op)) settleReply(message, `api/useIrWork.${message.op}`);
    },
    [settleReply]
  );
  useWebSocket(ACTION_TYPES.BIZ3_IR_REMOTE, handle);
  const standing = useCallback(
    (op, fields, apply, signal) => {
      // signal 中止（元件卸載、重新讀取）就不再記這一筆：之後的推送不收、換了連線不重送
      const release = read(
        { action: ACTION_TYPES.BIZ3_IR_REMOTE, op, ...fields },
        untilAborted(apply, signal, `api/useIrWork.${op}`)
      );
      signal?.addEventListener('abort', release, { once: true });
    },
    [read]
  );

  const createIrWork = useCallback((fields) => requests.current.write('irWorkCreate', fields), []);
  const listIrWorks = useCallback((apply, signal) => standing('irWorkList', {}, apply, signal), [standing]);
  const editIrWork = useCallback((workId, fields) => requests.current.write('irWorkEdit', { workId, ...fields }), []);
  const deleteIrWork = useCallback((workId) => requests.current.write('irWorkDelete', { workId }), []);
  const shelfIrWork = useCallback((workId, listed) => requests.current.write('irWorkShelf', { workId, listed }), []);
  const listIrShop = useCallback((limit, apply, signal) => standing('irShop', { limit }, apply, signal), [standing]);
  const listIrShopMore = useCallback(
    // 只問一次：往下接的舊頁，接在常駐的第一頁後面（雲端對帶 cursor 的宣告了 once()）
    (cursor, limit, signal) => requests.current.once('irShop', { cursor, limit }, signal),
    []
  );
  const getIrItems = useCallback((ids, apply, signal) => standing('irItems', { ids }, apply, signal), [standing]);
  const installIrWork = useCallback(
    (workId, hub3DeviceId, lang) => requests.current.write('irWorkInstall', { workId, hub3DeviceId, lang }),
    []
  );

  return {
    createIrWork,
    listIrWorks,
    editIrWork,
    deleteIrWork,
    shelfIrWork,
    listIrShop,
    listIrShopMore,
    getIrItems,
    installIrWork,
  };
};

export default useIrWork;
