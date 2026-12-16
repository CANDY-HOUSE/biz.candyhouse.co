import { URLs } from '@/constants/URLs';

const key = 'assistant.pending';
const listeners = new Set();
let pending;

// 同一入口只保留最新的導覽。等候登入、等候連線和已經送出的對話都以此判斷是否仍可換頁。
let navigation = 0;
export const navigationVersion = () => navigation;

function setPending(code) {
  if (pending === code) return;
  pending = code;
  try {
    if (code) sessionStorage.setItem(key, code);
    else sessionStorage.removeItem(key);
  } catch {
    // 停用分頁儲存時仍可在本頁完成。
  }
  listeners.forEach((notify) => notify());
}

export function receiveAssistantLink(path) {
  const code = /^\/assistant#([a-f0-9]{64})$/.exec(path)?.[1];
  navigation++;
  setPending(code ?? null);
  return !!code;
}

export function pendingAssistantLink() {
  if (pending === undefined) {
    try {
      pending = sessionStorage.getItem(key);
    } catch {
      pending = null;
    }
  }
  return pending;
}

export function subscribeAssistantLink(notify) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

export function takeAssistantLink(code) {
  if (!code || pending !== code) return false;
  setPending(null);
  return true;
}

const shopPaths = {
  shopHome: '/',
  shopCatalog: '/collections/frontpage',
  shopCart: '/cart',
  shopProduct: '/products/',
};
export const shopDestinations = Object.keys(shopPaths);

export function shopLink({ target, store, handoff, handle, variantId }) {
  if (!shopDestinations.includes(target) || !['jp', 'global'].includes(store) || !/^[a-f0-9]{64}$/.test(handoff))
    throw new Error('INVALID_HANDOFF');
  const url = new URL(shopPaths[target], store === 'jp' ? URLs.url : URLs.globalShop);
  if (target === 'shopProduct') {
    checkProduct(handle, variantId);
    url.pathname += encodeURIComponent(handle);
    if (variantId) url.searchParams.set('variant', variantId);
  }
  if (store === 'global') url.searchParams.set('no_rule', 'true');
  url.hash = 'assistant=' + handoff;
  return url.href;
}

export function checkProduct(handle, variantId) {
  if (typeof handle !== 'string' || !/^[\p{L}\p{N}\p{M}_-]+(?:\.[\p{L}\p{N}\p{M}_-]+)*$/u.test(handle))
    throw new Error('INVALID_PAGE');
  if (variantId !== undefined && (typeof variantId !== 'string' || !/^[1-9]\d{0,19}$/.test(variantId)))
    throw new Error('INVALID_PAGE');
}
