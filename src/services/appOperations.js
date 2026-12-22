import WebSocketManager, { WS_STATUS } from '@/websocket/WebSocketManager.ts';
import { appRequestContext } from './appSession';

const action = 'biz3AppOperations';
let sequence = 0;
const localError = (message, code) => Object.assign(new Error(message), { code, local: true });

function send(message, isCurrent, queue = false) {
  const requestId = `app_${Date.now()}_${++sequence}`;
  return new Promise((resolve, reject) => {
    let offLost;
    let timer;
    const finish = (error, data) => {
      clearTimeout(timer);
      WebSocketManager.unsubscribe(action, receive);
      offLost?.();
      error ? reject(error) : resolve(data);
    };
    const receive = (message) => {
      if (message.requestId !== requestId) return;
      if (!isCurrent()) finish(new Error('Session changed'));
      // Pass on what the backend said (code and message) instead of a generic sentence.
      else if (!message.success)
        finish(Object.assign(new Error(message.message || 'App operation failed'), { code: message.code }));
      else finish(null, message.data);
    };
    WebSocketManager.subscribe(action, receive);
    if (!queue) offLost = WebSocketManager.onSocketLost(() => finish(localError('Connection changed', 'offline')));
    timer = setTimeout(() => finish(localError('App operation timed out', 'timeout')), 28000);
    WebSocketManager.sendMessage({ action, requestId, ...message }, queue).catch((error) =>
      finish(localError(error.message, 'offline'))
    );
  });
}

// Use the existing socket; never queue a BLE handshake or replay it under another account.
export async function appOperation(op, body, { account, guestIdentityId, language, deviceUUID } = {}) {
  // The legacy backend accepts language-region, without the Android script subtag.
  const locale = language ? new Intl.Locale(language.replace(/_/g, '-')) : null;
  const region = locale?.region || (locale?.script === 'Hant' ? 'TW' : locale?.script === 'Hans' ? 'CN' : '');
  const requestLanguage = locale ? `${locale.language}${region ? `-${region}` : ''}` : undefined;
  const session = await appRequestContext(account);
  if (WebSocketManager.getStatus() !== WS_STATUS.CONNECTED) throw localError('Connection unavailable', 'offline');
  return send(
    {
      op,
      body,
      account: session.subject,
      installationId: session.identityId,
      guestIdentityId,
      language: requestLanguage,
      deviceUUID,
    },
    session.isCurrent
  );
}

// Never queued: the command waiting for this signature must not run late after a reconnect.
export function signGuestKey(deviceUUID, secretKey, token) {
  return send({ op: 'signGuestKey', body: { deviceId: deviceUUID.toUpperCase(), token, secretKey } }, () => true);
}

// Read-only requests from the signed-in web page run under the socket's own user and may wait for it to connect.
export function webOperation(op, body, deviceUUID) {
  return send({ op, body, deviceUUID }, () => true, true);
}
