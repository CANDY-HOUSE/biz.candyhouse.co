import { useMemo, useSyncExternalStore } from 'react';
import WebSocketManager from '@/websocket/WebSocketManager.ts';
import { isAppHome } from '@/services/deviceService';

// 旧分页重连时可能拿到另一账号的凭证。用户资料和连接一致时，对话和排程才可读写。
// 同一账号刷新凭证或切换空间不换 scope。异步回调执行时还要用 current() 再核对一次。
function accountScope(account) {
  let signedOut = false;
  let detached = false;
  return {
    account,
    current: () => Boolean(account && !signedOut && !detached && WebSocketManager.getAccountSubject() === account),
    subscribe(notify) {
      detached = false;
      const stop = WebSocketManager.onAccountChange(notify);
      // 网页登出会清空 localStorage。之后即使别的分页再写入 curLogin，旧连接也不能恢复旧画面。
      const onStorage = (event) => {
        if (event.storageArea === window.localStorage && event.key === null) {
          signedOut = true;
          notify();
        }
      };
      if (!isAppHome) window.addEventListener('storage', onStorage);
      return () => {
        // A → B → A 也不能复活第一次 A 的回调。
        detached = true;
        stop();
        window.removeEventListener('storage', onStorage);
      };
    },
  };
}

export default function useAccountScope(account) {
  const scope = useMemo(() => accountScope(account), [account]);
  const active = useSyncExternalStore(scope.subscribe, scope.current);
  return active ? scope : null;
}
