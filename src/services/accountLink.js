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
    signal: AbortSignal.timeout(wait),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

// 各标签页共用登录状态，登录、核对和退出依次进行，退出后不会被在途的请求重新登录
async function exclusive(action, task) {
  if (!enabled) return false;
  try {
    return await navigator.locks.request('accountLink', task);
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
// 這個瀏覽器存著的登入已在別處登出：等 Biz 跟著登出，不能再拿它去回商城
let endedElsewhere = false;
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
    endedElsewhere = link.signedOut === true;
    return endedElsewhere;
  });

// 商城在等的那次登入（編號 shop）：交出 Biz 的登入憑證，再回登入伺服器讓它把人帶回商城。
// 沒送出去時回 false（還沒登入、或這個登入已在別處登出），登入頁留著讓使用者登入；
// 送了卻失敗會丟出原因，由登入頁告訴使用者。
// 交出去的那一次只交一次：登入頁在載入公司資料時會重新掛上再問一次，那時拿到的是同一個結果。
// 沒交出去的不算：還沒登入時問過，登入後要能再交
const shopAnswers = new Map();
export const answerShopLogin = (shop) => {
  if (!shopAnswers.has(shop)) {
    const forget = () => shopAnswers.delete(shop);
    const answer = sendShopLogin(shop);
    shopAnswers.set(shop, answer);
    answer.then((sent) => sent || forget(), forget);
  }
  return shopAnswers.get(shop);
};
const sendShopLogin = (shop) =>
  navigator.locks.request('accountLink', async () => {
    const session = await currentUserSession();
    if (!enabled || endedElsewhere || !session || !/^[\w-]+$/.test(shop)) return false;
    const { next } = await post(`/interaction/${shop}`, { token: session.getIdToken().getJwtToken() }, 15000);
    if (new URL(next).origin !== AUTH) throw new Error(`Unexpected destination ${next}`);
    window.location.replace(next);
    return true;
  });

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

// isSignedOut：這個頁面自己還以為沒登入
export function watchLink(onSignedOut, onSignedIn, isSignedOut) {
  if (!enabled) return () => {};
  let checking = false;
  const sync = async () => {
    if (await syncLink()) onSignedOut();
  };
  const check = async () => {
    if (checking || document.hidden || !navigator.onLine) return;
    checking = true;
    try {
      if (!(await currentUserSession())) {
        if (await linkSignIn()) onSignedIn();
      } else if (isSignedOut()) {
        // 登入是在別處完成的（另一個分頁，或 App 裡蓋在上面的商城頁帶去的登入頁）：接手
        if (isAppHome) await adoptUserSession();
        onSignedIn();
      } else await sync();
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
