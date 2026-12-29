import { Auth } from '@aws-amplify/auth';
import { Signer } from '@aws-amplify/core';
import { Buffer } from 'buffer';
import i18n, { normalizeLanguage } from '../i18n';
import { envConfig } from '../env_config';
import { isAppShell, requestNative } from './appBridge';
import { forgetGuestEmpty } from './guestDevices';
import { reportFailure } from './operationFailure';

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
export const tokenSubject = (token) => String(tokenClaims(token).sub ?? '');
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

// signInFirst：确定身份前先尝试免验证码登录
export async function prepareAppSession(signInFirst) {
  if (isAppShell) {
    const { language } = await nativeSession();
    if (language) await i18n.changeLanguage(normalizeLanguage(language) || 'en');
  }
  await signInFirst?.();
  initialToken = await currentAppToken();
}
// 登入不在了只有兩種：本來就沒登入，或 Cognito 拒絕了這個登入。其他失敗（離線、限流）是暫時的，不算登出
const SESSION_REJECTED = ['NotAuthorizedException', 'UserNotFoundException', 'PasswordResetRequiredException'];
// 這個瀏覽器沒有可用的登入：完全沒有，或登入庫發現本機存的登入不完整（它不經網路就下的結論，重試也一樣）
const NO_USER = [
  'No current user',
  'Local storage is missing an ID Token, Please authenticate',
  'Cannot retrieve a new session. Please authenticate.',
];
const isNoUser = (error) => NO_USER.includes(typeof error === 'string' ? error : error?.message);
export const isSessionRejected = (error) => SESSION_REJECTED.includes(error?.code);
export const isSessionGone = (error) => isNoUser(error) || isSessionRejected(error);

export async function currentUserSession() {
  try {
    return await Auth.currentSession();
  } catch (error) {
    if (!isNoUser(error)) throw error;
    return null;
  }
}

export async function currentAppToken() {
  const generation = sessionGeneration;
  const session = await currentUserSession();
  if (generation !== sessionGeneration) throw new Error('Session changed');
  if (session) {
    anonymous = false;
    return session.getIdToken().getJwtToken();
  }
  if (!isAppShell) throw new Error('No current user');
  if (!nativeState) await nativeSession();
  const token = isTokenFresh(guestToken) ? guestToken : await guestSession();
  anonymous = true;
  return token;
}
export async function retireAppSession() {
  if (isAppShell) await requestNative('retireSession');
  sessionGeneration++;
  nativeState = undefined;
  nativeRefreshing = null;
  guestRefreshing = null;
  guestToken = null;
  initialToken = null;
  anonymous = false;
}

// 用雲端發的一次性票據登入（與商城共用登入、換手機後恢復）。
// 聲明這次是票據登入：票據不被接受時雲端以原因失敗（拋出），不算答錯、不出下一題。沒登入就拋出，呼叫端不必再判斷
export async function ticketSignIn(username, ticket) {
  const user = await Auth.signIn(username);
  const { signInUserSession } = await Auth.sendCustomChallengeAnswer(user, ticket, { signIn: 'ticket' });
  if (!signInUserSession) throw new Error('ticket sign-in returned no session');
  forgetGuestEmpty();
}

// 登入只結束原會話；未登入時持有的鑰匙由 AppHomeRuntime 在登入後帶進帳號（carryInstallationKeys）。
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
