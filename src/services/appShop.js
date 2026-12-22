import { URLs } from '@/constants/URLs';
import { requestNative } from './appBridge';
import { appHostSupports, appSessionRevision } from './appSession';
import { checkProduct } from './assistantHandoff';
import { storeForOrigin } from './storefront';
import { systemLoginId, systemSession } from './systemAuth';

const validShopId = (value) => typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(value);

// 只接受现有商城入口的只读路径。交接码留在原页片段，不能进入登录请求。
export function safeShopPath(path, origin) {
  if (typeof path !== 'string' || path.length > 2048 || !path.startsWith('/')) return false;
  const url = new URL(path, origin);
  if (![URLs.url, URLs.globalShop].includes(origin) || url.origin !== origin || url.pathname + url.search !== path)
    return false;
  const product = url.pathname.startsWith('/products/');
  if (product) {
    try {
      checkProduct(
        decodeURIComponent(url.pathname.slice('/products/'.length)),
        url.searchParams.get('variant') ?? undefined
      );
    } catch {
      return false;
    }
  } else if (!['/', '/cart', '/collections/frontpage'].includes(url.pathname)) return false;
  for (const [key, value] of url.searchParams) {
    if (url.searchParams.getAll(key).length !== 1) return false;
    if (product && key === 'variant') continue;
    if (key === 'sesameApp' && value === '1') continue;
    if (key === 'no_rule' && origin === URLs.globalShop && value === 'true') continue;
    return false;
  }
  return true;
}

export function appShop() {
  let pending;
  function cancel() {
    const visit = pending?.visit;
    pending = undefined;
    if (visit) requestNative('shop.cancel', { visit }).catch(() => {});
  }

  async function open(url, fallback) {
    if (pending?.url === url.href) return;
    cancel();
    const store = storeForOrigin(url.origin);
    const session = systemSession();
    if (!store || !session?.shopVisit || !appHostSupports('shopAuth')) return fallback();
    const path = url.pathname + url.search;
    const handoff = /^#assistant=([a-f0-9]{64})$/.exec(url.hash)?.[1];
    if (url.username || url.password || (url.hash && !handoff) || !safeShopPath(path, url.origin)) return fallback();

    const request = { url: url.href };
    pending = request;
    const revision = appSessionRevision();
    const current = () =>
      pending === request &&
      revision === appSessionRevision() &&
      session === systemSession() &&
      session.loginId === systemLoginId();
    try {
      const { visit } = await session.shopVisit(store, path);
      if (!current()) return;
      if (!validShopId(visit)) throw Error('Invalid visit');
      request.visit = visit;
      const { data } = await requestNative('shop.open', { store, visit });
      if (!current()) return;
      if (!validShopId(data?.id)) throw Error('Invalid challenge');
      const { id } = data;
      const result = await session.shopConfirm(store, visit, id);
      if (!current()) return;
      if (result?.confirmed !== true) throw Error('Unconfirmed challenge');
      const reply = await requestNative('shop.exchange', { store, visit, id, path, ...(handoff && { handoff }) });
      if (!current()) return;
      if (reply.data?.opened !== true) throw Error('Shop unavailable');
      pending = undefined;
    } catch (error) {
      if (!current() || error.message === 'shop_cancelled') return;
      if (!request.visit && error.status === 404) return fallback();
      if ([401, 403].includes(error.status)) session.recheck();
      throw error;
    } finally {
      if (pending === request) cancel();
    }
  }
  return { open, cancel };
}
