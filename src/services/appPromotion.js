import { appPlatform } from './appBridge';
import { appOperation, webOperation } from './appOperations';
import { ensureIdentifyId } from '@/utils/envIdentity';

let promotion = null;
let revision = 0;
const listeners = new Set();
const update = (value) => {
  promotion = value;
  listeners.forEach((listener) => listener());
};
export const appPromotion = {
  getSnapshot: () => promotion,
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  clear() {
    revision++;
    update(null);
  },
  async refresh(account) {
    const request = ++revision;
    const result = await appOperation('getActivePromotion', {}, { account });
    if (result?.success && request === revision) update(result.promotion);
    return promotion;
  },
  async markRead(promotionId, targetUrl) {
    const request = ++revision;
    if (promotion?.promotionId === promotionId) update({ ...promotion, visible: false });
    const result = await appOperation('markPromotionRead', { promotionId, targetUrl, platform: appPlatform });
    if (result?.success && request === revision) update(result.promotion);
    return promotion;
  },
};

export const webPromotion = {
  async get() {
    const identifyId = await ensureIdentifyId();
    const result = await webOperation('getActivePromotion', { identifyId });
    return result?.success ? result.promotion : null;
  },
  async markRead(promotionId, targetUrl) {
    const identifyId = await ensureIdentifyId();
    await webOperation('markPromotionRead', { identifyId, promotionId, targetUrl });
  },
};
