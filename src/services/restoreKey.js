import { Auth } from '@aws-amplify/auth';
import { requestNative } from './appBridge';
import { adoptUserSession, appHostSupports, appSessionRevision, currentUserSession, postAppApi } from './appSession';
import { systemSession } from './systemAuth';

/**
 * Restore key: after the user moves to a new phone, the APP signs them in with a key the system carried over,
 * instead of asking for a verification code again. The host only stores and presents the key (capability
 * 'restoreKey'); the cloud (/restore_key) checks it and hands out a one-time ticket that answers the usual
 * custom-auth challenge in place of the emailed code.
 */

// { sub, credentialId } once this install's key is registered; { sub, failedAt } after a failed try.
const KEPT = 'restoreKey';
// A sign-in from a carried-over key was already decided on this install (or the user signed out here).
const TRIED = 'restoreKeyTried';
const RETRY_MS = 24 * 60 * 60 * 1000;
const CAPABILITY = 'restoreKey';

const api = (credentials, body) => postAppApi('/restore_key', body, credentials);
const native = async (operation, options) => {
  const { data } = await requestNative(CAPABILITY, {
    operation,
    ...(options ? { requestJson: JSON.stringify(options) } : {}),
  });
  return data.responseJson ? JSON.parse(data.responseJson) : null;
};

export const skipRestoreSignIn = () => localStorage.setItem(TRIED, '1');

let creating;

// First launch on a phone the user moved to: sign in with the carried-over key. Any failure leaves the usual sign-in.
export async function restoreSignIn() {
  if (!appHostSupports(CAPABILITY) || localStorage.getItem(TRIED)) return;
  try {
    // An install that has had a session is not a phone the user just moved to: when that session ends, they sign in again.
    if (await currentUserSession()) {
      skipRestoreSignIn();
      return;
    }
    const credentials = await Auth.currentCredentials();
    const options = await api(credentials, { op: 'restoreOptions' });
    if (!options.ok) return;
    const response = await native('get', options.data.options);
    if (!response) {
      skipRestoreSignIn();
      return;
    }
    const restored = await api(credentials, { op: 'restore', response });
    if (!restored.ok) {
      // The cloud turned the key down: it will again. Anything else (5xx, network) is worth another try next launch.
      if (restored.status < 500) skipRestoreSignIn();
      return;
    }
    const user = await Auth.signIn(restored.data.username);
    const session = (await Auth.sendCustomChallengeAnswer(user, restored.data.ticket)).signInUserSession;
    skipRestoreSignIn();
    if (!session) return;
    await adoptUserSession();
  } catch (error) {
    console.warn('[restoreKey] sign-in skipped', error);
  }
}

// Signed in: make sure this install has a key registered for the account. A phone that came over with a key
// gets one of its own, so signing out on the old phone does not take this one away.
export async function keepRestoreKey() {
  if (!appHostSupports(CAPABILITY)) return;
  try {
    const revision = appSessionRevision();
    const system = systemSession();
    const session = system || (await Auth.currentSession().catch(() => null));
    if (!session || revision !== appSessionRevision()) return;
    const sub = system ? system.sub : session.getIdToken().payload.sub;
    const loginId = system?.loginId;
    const kept = JSON.parse(localStorage.getItem(KEPT) || 'null');
    if (kept?.sub === sub && kept.loginId === loginId && (kept.credentialId || Date.now() - kept.failedAt < RETRY_MS))
      return;
    localStorage.setItem(KEPT, JSON.stringify({ sub, loginId, failedAt: Date.now() }));
    const credentials = system ? null : await Auth.currentCredentials();
    const register = async (body) => {
      if (system) return system.restore(body);
      const result = await api(credentials, body);
      if (!result.ok) throw new Error(`${body.op} ${result.status}`);
      return result.data;
    };
    const { options } = await register({ op: 'registerOptions' });
    if (revision !== appSessionRevision()) return;
    const pending = native('create', options);
    creating = pending;
    const response = await pending.finally(() => {
      if (creating === pending) creating = null;
    });
    if (revision !== appSessionRevision()) return;
    const { credentialId } = await register({ op: 'register', response });
    if (revision !== appSessionRevision() || !credentialId) return;
    localStorage.setItem(KEPT, JSON.stringify({ sub, loginId, credentialId }));
  } catch (error) {
    console.warn('[restoreKey] key not kept', error);
  }
}

// Signing out: the key must not sign this account back in, here or on a phone restored from this one.
export async function dropRestoreKey(loginId) {
  if (!appHostSupports(CAPABILITY)) return;
  const kept = JSON.parse(localStorage.getItem(KEPT) || 'null');
  if (loginId) {
    if (kept && kept.loginId !== loginId) return;
    await creating?.catch(() => {});
    await native('clear');
    localStorage.removeItem(KEPT);
    return;
  }
  await native('clear').catch((error) => console.warn('[restoreKey] key not cleared', error));
  if (!kept?.credentialId) return;
  await Auth.currentCredentials()
    .then((credentials) => api(credentials, { op: 'remove', credentialId: kept.credentialId }))
    .catch((error) => console.warn('[restoreKey] key not removed', error));
}
