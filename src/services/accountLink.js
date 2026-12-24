import { Auth } from '@aws-amplify/auth';
import { isAppShell, onNativeEvent } from './appBridge';
import { adoptUserSession, currentUserSession } from './appSession';
import { isAppHome } from './deviceService';

/**
 * 与商城共用一次登录。Biz 的登录方式不变，只在后台让 auth.candyhouse.co 记住或结束这次登录：
 * 登录后商城免登录；先在商城登录时，用一次性票据代替验证码登录 Biz；在商城退出后，Biz 回到前台时跟着退出。
 * 任何一步失败都不影响 Biz 自己的登录和退出。
 * 商城自己沒有登入頁：要登入時被帶來 Biz 的登入頁，登入後由 answerShopLogin 把結果交回去。
 */
const AUTH = 'https://auth.candyhouse.co';
// 本机登录对应的共用登录编号
const LINK = 'accountLink';
// 已在本机退出、尚未通知到服务端的编号，不知道编号时为空字符串
const LOGOUT = 'accountLinkLogout';
const FAILED = 'accountLinkFailed';
const enabled =
  window.location.origin === 'https://biz.candyhouse.co' && window.top === window && (!isAppHome || isAppShell);

// wait：等多久算失敗。背景同步不讓使用者等；使用者正在等的那一步給到伺服器自己的時限
async function post(path, body, wait = 3000) {
  const response = await fetch(AUTH + path, {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    // 舊瀏覽器沒有這個方法：不設時限，照瀏覽器自己的
    signal: AbortSignal.timeout?.(wait),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

// 各标签页共用登录状态，登录、核对和退出依次进行，退出后不会被在途的请求重新登录。舊瀏覽器沒有鎖就直接做
const locked = (task) => (navigator.locks ? navigator.locks.request('accountLink', task) : task());

// 背景同步：失敗不影響 Biz 自己的登入和登出
async function exclusive(action, task) {
  if (!enabled) return false;
  try {
    return await locked(task);
  } catch (error) {
    console.warn(`[accountLink] ${action} skipped`, error);
    return false;
  }
}

async function sendLogout() {
  const id = localStorage.getItem(LOGOUT);
  if (id === null) return;
  await post('/link/logout', id ? { id } : {});
  localStorage.removeItem(LOGOUT);
}

export const linkSignIn = () =>
  exclusive('sign-in', async () => {
    if (window.sessionStorage.getItem(FAILED) || (await currentUserSession())) return false;
    await sendLogout();
    const { id, username, ticket } = await post('/link', {});
    if (!ticket) return false;
    // 票据没被认出时服务端会改发验证码邮件，同一标签页不再重试
    window.sessionStorage.setItem(FAILED, '1');
    const user = await Auth.signIn(username);
    const { signInUserSession } = await Auth.sendCustomChallengeAnswer(user, ticket);
    if (!signInUserSession) return false;
    window.sessionStorage.removeItem(FAILED);
    localStorage.setItem(LINK, id);
    if (isAppHome) await adoptUserSession();
    return true;
  });

// fresh：刚输完验证码，以这次登录为准。返回 true 表示这次登录已在别处退出
export const syncLink = (fresh = false) =>
  exclusive('sync', async () => {
    const session = await currentUserSession();
    if (!session) return false;
    if (!fresh) await sendLogout();
    const id = localStorage.getItem(LINK);
    const token = session.getIdToken().getJwtToken();
    const link = await post('/link', { token, fresh, ...(id && { id }) });
    // 伺服端回了編號才是已改以這次登入為準，之前待補送的登出才作廢；否則留著，下次照樣補送
    if (fresh && link.id) localStorage.removeItem(LOGOUT);
    if (link.id) localStorage.setItem(LINK, link.id);
    return link.signedOut === true;
  });

// 這個登入已在別處登出時要做的事（Biz 跟著登出），由 watchLink 登記
let signOutHere = () => {};

// 商城在等的那次登入（編號 shop）：交出 Biz 的登入憑證，再回登入伺服器讓它把人帶回商城。
// 這個登入還算不算由伺服器在同一個請求裡判斷：已在別處登出就不收，Biz 跟著登出，使用者重新登入後再交。
// 回 false 表示沒有東西可交（不在正式站、還沒登入）；交了卻失敗會丟出原因。
export async function answerShopLogin(shop) {
  if (!enabled || !/^[\w-]+$/.test(shop)) return false;
  const answer = await locked(async () => {
    const session = await currentUserSession();
    const id = localStorage.getItem(LINK);
    const token = session?.getIdToken().getJwtToken();
    return token && post(`/interaction/${shop}`, { token, ...(id && { id }) }, 15000);
  });
  if (!answer) return false;
  if (answer.signedOut) signOutHere();
  else if (new URL(answer.next).origin !== AUTH) throw new Error(`Unexpected destination ${answer.next}`);
  else window.location.replace(answer.next);
  return true;
}

export const endLink = () =>
  exclusive('logout', () => {
    localStorage.setItem(LOGOUT, localStorage.getItem(LINK) ?? '');
    return sendLogout();
  });

export function preserveLinkLogout(clear) {
  const id = localStorage.getItem(LOGOUT);
  clear();
  if (id !== null) localStorage.setItem(LOGOUT, id);
}

// account：這個頁面現在以哪個帳號在跑（沒登入、訪客為空字串）。
// 回到前台時本機存的登入和它不一樣，就是登入在別處變了（另一個分頁，或 App 裡蓋在上面的商城頁）：照本機存的走
export function watchLink(onSignedOut, onSignedIn, account) {
  if (!enabled) return () => {};
  signOutHere = onSignedOut;
  let checking = false;
  const sync = async () => {
    if (await syncLink()) onSignedOut();
  };
  const check = async () => {
    if (checking || document.hidden || !navigator.onLine) return;
    checking = true;
    try {
      const stored = (await currentUserSession())?.getIdToken().payload.sub ?? '';
      if (stored === account()) {
        if (stored) await sync();
        else if (await linkSignIn()) onSignedIn();
      } else if (stored) {
        if (isAppHome) await adoptUserSession();
        onSignedIn();
      } else onSignedOut();
    } catch (error) {
      console.warn('[accountLink] check skipped', error);
    } finally {
      checking = false;
    }
  };
  window.addEventListener('focus', check);
  document.addEventListener('visibilitychange', check);
  // iOS 盖在上面的商城页关闭时，页面收不到 focus
  const unsubscribe = onNativeEvent(({ type }) => type === 'webPageClosed' && check());
  sync();
  return () => {
    unsubscribe();
    window.removeEventListener('focus', check);
    document.removeEventListener('visibilitychange', check);
  };
}
