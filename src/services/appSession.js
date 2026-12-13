import { Auth } from '@aws-amplify/auth';
import { Signer } from '@aws-amplify/core';
import { Buffer } from 'buffer';
import i18n, { normalizeLanguage } from '../i18n';
import { envConfig } from '../env_config';
import { isAppShell, requestNative } from './appBridge';
import { claimGuestDevices } from './guestDevices';
import { reportFailure } from './operationFailure';

let nativeState;
let nativeRefreshing;
// What the host can do does not change with the account: kept when a sign-in or sign-out drops nativeState.
let hostCapabilities;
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
    nativeRefreshing = requestNative('session')
      .then(({ data }) => {
        if (!data || (data.signedIn !== true && data.signedIn !== false) || (data.signedIn && !data.token))
          throw new Error('Session unavailable');
        // Older H5 shells return a guest token instead of a separate installation identity.
        const guestIdentityId =
          data.guestIdentityId || (!data.signedIn && data.token ? tokenPayload(data.token).identity_id : null);
        hostCapabilities = Array.isArray(data.capabilities) ? data.capabilities : null;
        nativeState = {
          token: data.signedIn ? data.token : null,
          signedIn: data.signedIn,
          guestIdentityId,
          language: data.language,
        };
        return nativeState;
      })
      .finally(() => {
        nativeRefreshing = null;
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
      if (!nativeState?.guestIdentityId) throw new Error('Installation identity unavailable; update the app');
      const { ok, status, data } = await postAppApi('/web_route', { scene: 'app-session' }, credentials, {
        appidentifyid: nativeState.guestIdentityId,
      });
      if (!ok) throw new Error(`Guest session unavailable (${status})`);
      if (data.isAnonymous !== true || !isTokenFresh(data.token)) throw new Error('Invalid guest session');
      if (generation !== sessionGeneration) throw new Error('Session changed');
      guestToken = data.token;
      return guestToken;
    })().finally(() => {
      guestRefreshing = null;
    });
  }
  return guestRefreshing;
};

// Shells that predate the capabilities field support NFC binding and the notification widget.
const LEGACY_CAPABILITIES = ['nfc', 'widget'];
export const appHostSupports = (capability) => (hostCapabilities ?? LEGACY_CAPABILITIES).includes(capability);

// signInFirst: a chance to sign in before the session is decided, when native hands over no session of its own.
export async function prepareAppSession(signInFirst) {
  // Native only hands over existing sessions/keys; new guest credentials belong to Biz.
  if (isAppShell) {
    const { language, signedIn } = await nativeSession();
    if (language) await i18n.changeLanguage(normalizeLanguage(language) || 'en');
    if (signInFirst && !signedIn) await signInFirst();
  }
  initialToken = await currentAppToken();
}
export async function currentAppToken() {
  try {
    const token = (await Auth.currentSession()).getIdToken().getJwtToken();
    anonymous = false;
    return token;
  } catch (error) {
    if (!isAppShell) throw error;
    if (!nativeState || (nativeState.signedIn && !isTokenFresh(nativeState.token))) await nativeSession();
    if (nativeState.signedIn) {
      if (!isTokenFresh(nativeState.token)) throw new Error('User session unavailable');
      anonymous = false;
      return nativeState.token;
    }
    const token = isTokenFresh(guestToken) ? guestToken : await guestSession();
    anonymous = true;
    return token;
  }
}
export async function retireLegacySession() {
  sessionGeneration++;
  nativeState = undefined;
  guestToken = null;
  initialToken = null;
  anonymous = false;
  if (isAppShell) await requestNative('retireSession');
}

// 剛登入成功：把訪客時加的裝置記到這個帳號，並結束訪客的工作階段。
// 登入已經成立，這裡出錯只回報原因，不算登入失敗
export async function adoptUserSession(session) {
  try {
    claimGuestDevices(session.getIdToken().payload.sub);
    await retireLegacySession();
  } catch (error) {
    reportFailure('services/appSession.adoptUserSession', error);
  }
}

// Account binding only; business requests do not need AWS credentials or API keys.
export async function appRequestContext(expectedSub) {
  const token = await currentAppToken();
  const payload = tokenPayload(token);
  const subject = anonymous ? payload.identity_id : payload.sub;
  if (!subject || (expectedSub && subject !== expectedSub)) throw new Error('Session changed');
  if (!nativeState) await nativeSession();
  const generation = sessionGeneration;
  return {
    subject,
    identityId: nativeState.guestIdentityId,
    isCurrent: () => generation === sessionGeneration,
  };
}
