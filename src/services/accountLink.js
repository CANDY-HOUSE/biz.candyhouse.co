import { Auth } from '@aws-amplify/auth';
import { isAppShell, onNativeEvent } from './appBridge';
import { adoptUserSession, currentUserSession } from './appSession';
import { isAppHome } from './deviceService';

/**
 * 与商城共用一次登录。Biz 的登录方式不变，只在后台让 auth.candyhouse.co 记住或结束这次登录：
 * 登录后商城免登录；先在商城登录时，用一次性票据代替验证码登录 Biz；在商城退出后，Biz 回到前台时跟着退出。
 * 任何一步失败都不影响 Biz 自己的登录和退出。
 */
const ENDPOINT = 'https://auth.candyhouse.co/link';
// 本机登录对应的共用登录编号
const LINK = 'accountLink';
// 已在本机退出、尚未通知到服务端的编号，不知道编号时为空字符串
const LOGOUT = 'accountLinkLogout';
const FAILED = 'accountLinkFailed';
const enabled =
  window.location.origin === 'https://biz.candyhouse.co' && window.top === window && (!isAppHome || isAppShell);

let signedIn = false;
// 本次打开是免验证码登录的，此时还没有 curLogin
export const linkSignedIn = () => signedIn;

async function post(path, body) {
  const response = await fetch(ENDPOINT + path, {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(3000),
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
  await post('/logout', id ? { id } : {});
  localStorage.removeItem(LOGOUT);
}

export const linkSignIn = () =>
  exclusive('sign-in', async () => {
    if (window.sessionStorage.getItem(FAILED) || (await currentUserSession())) return false;
    await sendLogout();
    const { id, username, ticket } = await post('', {});
    if (!ticket) return false;
    // 票据没被认出时服务端会改发验证码邮件，同一标签页不再重试
    window.sessionStorage.setItem(FAILED, '1');
    const user = await Auth.signIn(username);
    const { signInUserSession } = await Auth.sendCustomChallengeAnswer(user, ticket);
    if (!signInUserSession) return false;
    window.sessionStorage.removeItem(FAILED);
    localStorage.setItem(LINK, id);
    if (isAppHome) await adoptUserSession();
    signedIn = true;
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
    const link = await post('', { token, fresh, ...(id && { id }) });
    // 伺服端回了編號才是已改以這次登入為準，之前待補送的登出才作廢；否則留著，下次照樣補送
    if (fresh && link.id) localStorage.removeItem(LOGOUT);
    if (link.id) localStorage.setItem(LINK, link.id);
    return link.signedOut === true;
  });

export const endLink = () =>
  exclusive('logout', () => {
    localStorage.setItem(LOGOUT, localStorage.getItem(LINK) ?? '');
    return sendLogout();
  });

export function preserveLinkLogout(clear) {
  const id = localStorage.getItem(LOGOUT);
  signedIn = false;
  clear();
  if (id !== null) localStorage.setItem(LOGOUT, id);
}

export function watchLink(onSignedOut, onSignedIn) {
  if (!enabled) return () => {};
  let checking = false;
  const sync = async () => {
    if (await syncLink()) onSignedOut();
  };
  const check = async () => {
    if (checking || document.hidden || !navigator.onLine) return;
    checking = true;
    try {
      if (await currentUserSession()) await sync();
      else if (await linkSignIn()) onSignedIn();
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
