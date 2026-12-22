import { isAppShell, onNativeEvent, requestNative } from './appBridge';
import { isAppHome } from './deviceService';
import { PATHS } from '../routes/manifest';

const origin = 'https://biz.candyhouse.co';
const issuer = 'https://auth.candyhouse.co';
const client = isAppHome ? 'app' : 'biz';
const account = 'systemLogin';
const pending = 'systemLoginPending';
const logout = 'systemLogout';
const logoutKeyName = (id) => 'systemLogoutKey.' + id;
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const random = /^[\w-]{16,128}$/;
export const systemAuthEnabled =
  process.env.REACT_APP_SYSTEM_AUTH === 'true' &&
  window.location.origin === origin &&
  window.top === window &&
  (!isAppHome || isAppShell);

let active;
let rejected;
let recheck;
export const systemSession = () => active;
export const systemLogoutId = () => systemAuthEnabled && localStorage.getItem(logout);
export const systemLoginId = () =>
  systemAuthEnabled &&
  ((!isAppHome && window.location.pathname === PATHS.root && window.sessionStorage.getItem(pending)) ||
    localStorage.getItem(account));

async function request(path, body, csrf, signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort);
  const timer = setTimeout(abort, 15000);
  try {
    const response = await fetch('/auth/' + path, {
      method: body ? 'POST' : 'GET',
      body: body && JSON.stringify(body),
      headers: body && { 'Content-Type': 'application/json', ...(csrf && { 'X-CSRF-Token': csrf }) },
      credentials: 'same-origin',
      mode: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'strict-origin',
      signal: controller.signal,
    });
    const noContent = path === 'logout' || path === 'revoke';
    if (response.status !== (noContent ? 204 : 200))
      throw Object.assign(new Error('HTTP ' + response.status), { status: response.status });
    if (!noContent) {
      try {
        return await response.json();
      } catch {
        throw new Error('Invalid authorization response');
      }
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

function validStart({ url, state, loginId }) {
  if (!uuid.test(loginId) || !random.test(state) || !url?.startsWith(issuer + '/auth?') || url.includes('#'))
    return false;
  const params = new URL(url).searchParams;
  return (
    [...params].length === 8 &&
    params.get('client_id') === client &&
    params.get('redirect_uri') === origin + (isAppHome ? '/auth/app/callback' : '/auth/callback') &&
    params.get('response_type') === 'code' &&
    params.get('scope') === 'openid email' &&
    params.get('state') === state &&
    random.test(params.get('nonce')) &&
    /^[\w-]{43}$/.test(params.get('code_challenge')) &&
    params.get('code_challenge_method') === 'S256'
  );
}

function sameLogin(data, loginId) {
  return data?.client === client && data.loginId === loginId && typeof data.csrf === 'string' && data.csrf;
}

function validSession(data, loginId) {
  return (
    sameLogin(data, loginId) &&
    !data.revoked &&
    [data.sub, data.email].every((value) => typeof value === 'string' && value)
  );
}

function rememberLogoutKey({ loginId, logoutKey }) {
  if (uuid.test(logoutKey)) localStorage.setItem(logoutKeyName(loginId), logoutKey);
}

export async function startSystemLogin(signal, clearKey, adopt) {
  if (!systemAuthEnabled || active || localStorage.getItem(account)) throw new Error('Session changed');
  await retrySystemLogout(clearKey);
  if (signal.aborted) return;
  if (active || localStorage.getItem(account) || systemLogoutId()) throw new Error('Session changed');
  try {
    return await authorize(signal, adopt);
  } catch (error) {
    if (error.status !== 409 || signal.aborted) throw error;
    const data = await readSession();
    if (!validSession(data, data?.loginId) || !uuid.test(data.loginId) || localStorage.getItem(account)) throw error;
    return {
      email: data.email,
      async signOut() {
        if (active || localStorage.getItem(account) || systemLogoutId()) throw new Error('Session changed');
        rememberLogoutKey(data);
        localStorage.setItem(logout, data.loginId);
        await retrySystemLogout(clearKey);
      },
    };
  }
}

async function authorize(signal, adopt) {
  const start = await request('start', { client }, null, signal);
  if (signal.aborted) return;
  if (!validStart(start)) throw new Error('Invalid authorization request');
  const { url, state, loginId } = start;
  if (!isAppHome) {
    window.sessionStorage.setItem(pending, loginId);
    window.location.assign(url);
    return;
  }
  const cancel = () => requestNative('auth.cancel', { state }).catch(() => {});
  signal.addEventListener('abort', cancel);
  let reply;
  try {
    reply = await requestNative('auth.open', { url, state });
  } finally {
    signal.removeEventListener('abort', cancel);
  }
  if (signal.aborted) return;
  const callback = reply.data;
  if (
    callback?.state !== state ||
    callback.iss !== issuer ||
    typeof callback.code !== 'string' ||
    !/^[\w-]{1,512}$/.test(callback.code)
  )
    throw new Error('Invalid authorization response');
  const data = await request('app/callback', { code: callback.code, state, iss: issuer });
  if (!validSession(data, loginId) || localStorage.getItem(account) || systemLogoutId())
    throw new Error('Session changed');
  rememberLogoutKey(data);
  if (signal.aborted) {
    localStorage.setItem(logout, loginId);
    await retrySystemLogout();
    return;
  }
  // 登入只結束訪客的原生會話，不認領任何裝置。
  await adopt();
  localStorage.setItem(account, loginId);
  window.location.replace(PATHS.root + '?appHome=1');
}

async function readSession() {
  try {
    return await request('session');
  } catch (error) {
    if (error.status !== 401) throw error;
  }
}

let restoring;
export function restoreSystemSession() {
  if (!restoring)
    restoring = restore().finally(() => {
      restoring = null;
    });
  return restoring;
}

async function restore() {
  const loginId = systemLoginId();
  if (!loginId) return;
  const data = await readSession();
  const owner = localStorage.getItem(account);
  if (systemLoginId() !== loginId || (owner && owner !== loginId)) {
    window.sessionStorage.removeItem(pending);
    throw new Error('Session changed');
  }
  window.sessionStorage.removeItem(pending);
  if (!validSession(data, loginId)) {
    if (data?.loginId === loginId && data.revoked !== true) throw new Error('Invalid authorization response');
    if (owner || data?.revoked === true) localStorage.setItem(logout, loginId);
    localStorage.removeItem(account);
    localStorage.removeItem('curLogin');
    return;
  }
  if (!owner) localStorage.removeItem('curLogin');
  rememberLogoutKey(data);
  localStorage.setItem(account, loginId);
  const write = async (path, body) => {
    if (active !== session || systemLoginId() !== loginId) throw new Error('Session changed');
    const result = await request(path, body, data.csrf);
    if (active !== session || systemLoginId() !== loginId) throw new Error('Session changed');
    return result;
  };
  const session = {
    loginId,
    sub: data.sub,
    email: data.email,
    expiresAt: data.expiresAt,
    recheck() {
      if (active === session) recheck?.();
    },
    async logoutAll() {
      if (!navigator.onLine) throw new Error('offline');
      try {
        await write('logout', { all: true, confirmed: true });
      } catch (error) {
        if (active === session && systemLoginId() === loginId) recheck?.();
        throw error;
      }
    },
    restore: isAppHome ? (body) => write('restore', body) : undefined,
    shopVisit: isAppHome ? (store, path) => write('shop/visit', { store, path }) : undefined,
    shopConfirm: isAppHome ? (store, visit, id) => write('shop/confirm', { store, visit, id }) : undefined,
    async ticket() {
      try {
        const { ticket } = await write('ticket', {});
        if (!ticket?.startsWith('ws.') || !uuid.test(ticket.slice(3))) throw new Error('Invalid ticket');
        return ticket;
      } catch (error) {
        if (session === active && [401, 403].includes(error.status)) rejected?.();
        throw error;
      }
    },
  };
  active = session;
  return active;
}

export function endSystemLogin(session) {
  if (session !== active || session.loginId !== systemLoginId()) throw new Error('Session changed');
  const { loginId } = session;
  active = undefined;
  localStorage.removeItem(account);
  localStorage.setItem(logout, loginId);
}

export function preserveSystemLogout(clear) {
  const id = systemLogoutId();
  const key = id && localStorage.getItem(logoutKeyName(id));
  if (systemAuthEnabled) window.sessionStorage.removeItem(pending);
  clear();
  if (id) localStorage.setItem(logout, id);
  if (key) localStorage.setItem(logoutKeyName(id), key);
}

let revoking;
export async function retrySystemLogout(clearKey, confirmedId) {
  const id = systemLogoutId();
  if (!id) return;
  if (!revoking)
    revoking = revoke(id, clearKey, confirmedId).finally(() => {
      revoking = null;
    });
  return revoking;
}

async function revoke(id, clearKey, confirmedId) {
  let localFailure;
  if (isAppHome && clearKey && !systemLoginId()) {
    try {
      await clearKey(id);
    } catch (error) {
      localFailure = error;
    }
  }
  if (confirmedId !== id) {
    const data = await readSession();
    if (systemLogoutId() !== id) return;
    if (data?.client === client && data.loginId === id) {
      if (!sameLogin(data, id)) throw new Error('Invalid authorization response');
      await request('logout', { all: false }, data.csrf);
    } else {
      const logoutKey = localStorage.getItem(logoutKeyName(id));
      if (logoutKey) await request('revoke', { loginId: id, logoutKey });
    }
  }
  localStorage.removeItem(logoutKeyName(id));
  if (localFailure) throw localFailure;
  if (systemLogoutId() === id) localStorage.removeItem(logout);
}

export function watchSystemSession(onRejected, onLogoutFailure, clearKey) {
  if (!systemAuthEnabled) return;
  rejected = onRejected;
  let checking;
  let retry = false;
  const check = async () => {
    const session = active;
    if (!session) return retrySystemLogout(clearKey).catch(onLogoutFailure);
    if (session.loginId !== systemLoginId()) return onRejected();
    const data = await readSession();
    if (rejected === onRejected && active === session && !validSession(data, session.loginId)) onRejected();
  };
  const resume = () => {
    if (checking || document.hidden || !navigator.onLine) return;
    retry = false;
    checking = check()
      .catch(() => {
        retry = true;
      })
      .finally(() => {
        checking = null;
      });
  };
  recheck = resume;
  const changed = ({ key }) => {
    if (active && (!key || key === account) && systemLoginId() !== active.loginId) onRejected();
  };
  window.addEventListener('storage', changed);
  window.addEventListener('online', resume);
  window.addEventListener('pageshow', resume);
  document.addEventListener('visibilitychange', resume);
  const off = isAppHome && onNativeEvent(({ type }) => type === 'resume' && resume());
  const timer = window.setInterval(() => {
    if (retry || systemLogoutId() || active?.expiresAt * 1000 <= Date.now()) resume();
  }, 15000);
  if (!active) resume();
  return () => {
    rejected = null;
    recheck = null;
    if (off) off();
    window.clearInterval(timer);
    window.removeEventListener('storage', changed);
    window.removeEventListener('online', resume);
    window.removeEventListener('pageshow', resume);
    document.removeEventListener('visibilitychange', resume);
  };
}
