import { withFailureReason } from '@/services/operationFailure';

/* 有作品在转码 / 审核时隔这么久再问一次结果 */
export const WORK_POLL_MS = 4000;
/* 处理失败的原因里有专门说法的几种，其余的只说「处理失败」 */
const FAIL_KEYS = {
  bad_source: 'market.works.fail.badSource',
  too_large: 'market.works.fail.tooLarge',
  review_unavailable: 'market.works.fail.reviewUnavailable',
  timeout: 'market.works.fail.timeout',
};

/* 雲端一頁最多 20 件，從第一頁的回包 first 起一頁頁取完：{ works }（最後一頁的回包，items 換成全部）；
   哪一頁沒取到就 { failure: 那次的回包 }；dropped() 為真（不要這一輪了）就停，回 undefined */
const collect = async (first, listFace3WorksOnce, signal, official, dropped) => {
  const items = [];
  for (let res = first; ; res = await listFace3WorksOnce(signal, { official, cursor: res.data.nextCursor })) {
    if (dropped()) return undefined;
    if (!res?.success || !Array.isArray(res.data?.items)) return { failure: res };
    items.push(...res.data.items);
    if (!res.data.nextCursor) return { works: { ...res.data, items } };
  }
};

/* 只問一次的（按一次問一次、等轉碼結果時隔幾秒問一次）：signal 中止後回的結果不要用 */
export const listAllFace3Works = async (listFace3WorksOnce, signal, official) =>
  (await collect(
    await listFace3WorksOnce(signal, { official }),
    listFace3WorksOnce,
    signal,
    official,
    () => signal.aborted
  )) || {};

/* 常駐顯示的：第一頁是常駐讀取（useFace3 的 listFace3Works），這次的回包、之後作品變了雲端推來的回包都走這裡，後面各頁跟著它重新取，
   取完交給 apply。取到一半又來了新的第一頁：前一輪作廢 */
export const watchAllFace3Works = (listFace3Works, listFace3WorksOnce, apply, signal, official) => {
  let latest;
  listFace3Works(
    async (first) => {
      latest = first;
      const loaded = await collect(
        first,
        listFace3WorksOnce,
        signal,
        official,
        () => signal.aborted || latest !== first
      );
      if (loaded) apply(loaded);
    },
    signal,
    official
  );
};

/* 一件没通过审核（rejected）或处理失败（failed）的作品，给人看的说法 */
export const workProblemText = (t, work) => {
  if (work.status === 'failed')
    return withFailureReason(t(FAIL_KEYS[work.failCode] || 'market.works.fail.other'), work.failCode);
  return work.review?.reason
    ? t('market.works.rejectedReason', { reason: work.review.reason })
    : t('market.works.rejectedNote');
};
