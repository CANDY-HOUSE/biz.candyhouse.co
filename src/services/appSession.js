import { Auth } from '@aws-amplify/auth';
import { Signer } from '@aws-amplify/core';
import { Buffer } from 'buffer';
import i18n, { normalizeLanguage } from '../i18n';
import { envConfig } from '../env_config';
import { isAppShell, requestNative } from './appBridge';
import { reportFailure } from './operationFailure';
import { restoreSystemSession, retrySystemLogout, systemLoginId, systemLogoutId, systemSession } from './systemAuth';

let nativeState;
let nativeRefreshing;
// What the host can do does not change with the account: kept when a sign-in or sign-out drops nativeState.
let hostCapabilities = [];
let guestToken;
let guestRefreshing;
let initialToken;
let anonymous = false;
let sessionGeneration = 0;
export const appSessionRevision = () => sessionGeneration;
export const initialAppToken = () => initialToken;
export const isGuestAppSession = () => anonymous;

// 讀憑證的內容；解不開會丟出原因
const tokenPayload = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString());
// 只是要問一句的時候用：沒有憑證或解不開，都當成空的
const tokenClaims = (token) => {
  try {
    return tokenPayload(token);
  } catch (_) {
    return {};
  }
};
// 憑證屬於哪個帳號；不知道就是空字串
export const tokenSubject = (token) => String((typeof token === 'string' ? tokenClaims(token) : token)?.sub ?? '');
// 憑證還能用：離到期超過一分鐘
export const isTokenFresh = (token) => tokenClaims(token).exp * 1000 > Date.now() + 60000;

const nativeSession = () => {
  if (!nativeRefreshing) {
    const generation = sessionGeneration;
    nativeRefreshing = requestNative('session')
      .then(({ data }) => {
        if (generation !== sessionGeneration) throw new Error('Session changed');
        if (!data?.guestIdentityId) throw new Error('Installation identity unavailable');
        hostCapabilities = Array.isArray(data.capabilities) ? data.capabilities : [];
        nativeState = {
          guestIdentityId: data.guestIdentityId,
          language: data.language,
        };
        return nativeState;
      })
      .finally(() => {
        if (sessionGeneration === generation) nativeRefreshing = null;
      });
  }
  return nativeRefreshing;
};

// One call to the APP API, signed with Cognito identity credentials (guest or signed-in).
export async function postAppApi(path, body, credentials, headers = {}) {
  const request = Signer.sign(
    {
      method: 'POST',
      url: `${envConfig.getConfigAppApiUrl()}${path}`,
      headers: { 'Content-Type': 'application/json', ...headers },
      data: JSON.stringify(body),
    },
    {
      access_key: credentials.accessKeyId,
      secret_key: credentials.secretAccessKey,
      session_token: credentials.sessionToken,
    },
    { service: 'execute-api', region: 'ap-northeast-1' }
  );
  // The browser supplies Host itself, matching the host used for SigV4 signing.
  delete request.headers.host;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.data,
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store',
    });
    return { ok: response.ok, status: response.status, data: response.ok ? await response.json() : null };
  } finally {
    clearTimeout(timeout);
  }
}

const guestSession = () => {
  if (!guestRefreshing) {
    const generation = sessionGeneration;
    guestRefreshing = (async () => {
      const credentials = await Auth.currentCredentials();
      if (!credentials?.accessKeyId || !credentials.secretAccessKey || credentials.authenticated)
        throw new Error('Guest credentials unavailable');
      if (!nativeState?.guestIdentityId) throw new Error('Installation identity unavailable');
      const { ok, status, data } = await postAppApi('/web_route', { scene: 'app-session' }, credentials, {
        appidentifyid: nativeState.guestIdentityId,
      });
      if (!ok) throw new Error(`Guest session unavailable (${status})`);
      if (data.isAnonymous !== true || !isTokenFresh(data.token)) throw new Error('Invalid guest session');
      if (generation !== sessionGeneration) throw new Error('Session changed');
      guestToken = data.token;
      return guestToken;
    })().finally(() => {
      if (sessionGeneration === generation) guestRefreshing = null;
    });
  }
  return guestRefreshing;
};

export const appHostSupports = (capability) => hostCapabilities.includes(capability);

export async function prepareAppSession(signInFirst, cleanup) {
  if (isAppShell) {
    const { language } = await nativeSession();
    if (language) await i18n.changeLanguage(normalizeLanguage(language) || 'en');
    if (signInFirst && !systemLoginId() && !systemLogoutId()) await signInFirst();
  }
  initialToken = await currentAppToken(true, cleanup);
}
export async function currentUserSession() {
  try {
    return await Auth.currentSession();
  } catch (error) {
    if (error !== 'No current user' && error?.message !== 'No current user') throw error;
    return null;
  }
}

export async function currentAppToken(restore = false, cleanup) {
  const active = systemSession();
  if (active) {
    if (active.loginId !== systemLoginId()) throw new Error('Session changed');
    return active;
  }
  const generation = sessionGeneration;
  const session = await currentUserSession();
  if (generation !== sessionGeneration) throw new Error('Session changed');
  if (session) {
    anonymous = false;
    return session.getIdToken().getJwtToken();
  }
  if (restore && systemLoginId()) {
    const restored = await restoreSystemSession();
    if (restored) {
      anonymous = false;
      return restored;
    }
  }
  if (!isAppShell) throw new Error('No current user');
  if (!nativeState) await nativeSession();
  if (restore && systemLogoutId()) {
    cleanup?.retireDevices();
    await requestNative('retireSession');
    if (cleanup)
      retrySystemLogout(cleanup.clearKey).catch((error) =>
        reportFailure('services/appSession.systemLogout', error, i18n.t('pages.login.SystemLogoutPending'))
      );
  }
  const token = isTokenFresh(guestToken) ? guestToken : await guestSession();
  anonymous = true;
  return token;
}
export async function retireAppSession(revoked = false) {
  if (revoked) resetAppSession();
  if (isAppShell) await requestNative('retireSession');
  if (!revoked) resetAppSession();
}

function resetAppSession() {
  sessionGeneration++;
  nativeState = undefined;
  nativeRefreshing = null;
  guestRefreshing = null;
  guestToken = null;
  initialToken = null;
  anonymous = false;
}

// 登入只結束原會話，訪客裝置由使用者另行確認。
// 登入已經成立，這裡出錯只回報原因，不算登入失敗
export async function adoptUserSession() {
  try {
    await retireAppSession();
  } catch (error) {
    reportFailure('services/appSession.adoptUserSession', error);
  }
}

// Account binding only; business requests do not need AWS credentials or API keys.
export async function appRequestContext(expectedSub) {
  const generation = sessionGeneration;
  const token = await currentAppToken();
  const subject = anonymous ? tokenPayload(token).identity_id : tokenSubject(token);
  if (!subject || (expectedSub && subject !== expectedSub)) throw new Error('Session changed');
  if (!nativeState) await nativeSession();
  if (generation !== sessionGeneration) throw new Error('Session changed');
  return {
    subject,
    identityId: nativeState.guestIdentityId,
    isCurrent: () => generation === sessionGeneration,
  };
}
