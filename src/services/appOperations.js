import WebSocketManager from '@/websocket/WebSocketManager.ts';
import { appRequestContext } from './appSession';

const action = 'biz3AppOperations';
let sequence = 0;
const localError = (message, code) => Object.assign(new Error(message), { code, local: true });

function send(message, isCurrent) {
  const requestId = `app_${Date.now()}_${++sequence}`;
  const outgoing = { action, requestId, ...message };
  return new Promise((resolve, reject) => {
    let offLost;
    let timer;
    const finish = (error, data) => {
      clearTimeout(timer);
      WebSocketManager.unsubscribe(action, receive);
      offLost?.();
      // A request that already reported its result must not be sent after a reconnect.
      WebSocketManager.dropQueued(outgoing);
      error ? reject(error) : resolve(data);
    };
    const receive = (message) => {
      if (message.requestId !== requestId) return;
      if (!isCurrent()) finish(new Error('Session changed'));
      // Pass on what the backend said (code, reason code and message) instead of a generic sentence.
      else if (!message.success)
        finish(
          Object.assign(new Error(message.message || 'App operation failed'), {
            code: message.code,
            reason: message.reason,
          })
        );
      else finish(null, message.data);
    };
    WebSocketManager.subscribe(action, receive);
    // A request still waiting in the queue goes out on the next socket; one already sent gets no reply.
    offLost = WebSocketManager.onSocketLost(() => {
      if (!WebSocketManager.isQueued(outgoing)) finish(localError('Connection changed', 'offline'));
    });
    timer = setTimeout(() => finish(localError('App operation timed out', 'timeout')), 28000);
    WebSocketManager.sendMessage(outgoing).catch((error) => finish(localError(error.message, 'offline')));
  });
}

// With no usable socket the request opens one and waits in the queue, at most until its own timeout (the
// shells give up at 30 s); the queue never replays it under another account.
export async function appOperation(op, body, { account, guestIdentityId, language, deviceUUID } = {}) {
  // The legacy backend accepts language-region, without the Android script subtag.
  const locale = language ? new Intl.Locale(language.replace(/_/g, '-')) : null;
  const region = locale?.region || (locale?.script === 'Hant' ? 'TW' : locale?.script === 'Hans' ? 'CN' : '');
  const requestLanguage = locale ? `${locale.language}${region ? `-${region}` : ''}` : undefined;
  const session = await appRequestContext(account);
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

// Requests from the signed-in web page run under the socket's own user.
export function webOperation(op, body, deviceUUID) {
  return send({ op, body, deviceUUID }, () => true);
}
