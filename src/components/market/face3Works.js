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

/* 云端一页最多 20 件，一页页取完：{ works }（最后一页的回包，items 换成全部）；哪一页没取到就 { failure: 那次的回包 } */
export const listAllFace3Works = async (listFace3Works, signal, official) => {
  const items = [];
  let page;
  do {
    const res = await listFace3Works(signal, { official, cursor: page?.nextCursor });
    if (signal.aborted || !res?.success || !Array.isArray(res.data?.items)) return { failure: res };
    page = res.data;
    items.push(...page.items);
  } while (page.nextCursor);
  return { works: { ...page, items } };
};

/* 一件没通过审核（rejected）或处理失败（failed）的作品，给人看的说法 */
export const workProblemText = (t, work) => {
  if (work.status === 'failed')
    return withFailureReason(t(FAIL_KEYS[work.failCode] || 'market.works.fail.other'), work.failCode);
  return work.review?.reason
    ? t('market.works.rejectedReason', { reason: work.review.reason })
    : t('market.works.rejectedNote');
};
