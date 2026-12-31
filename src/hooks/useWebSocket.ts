// hooks/useWebSocket.ts
import { useEffect } from 'react';
import WebSocketManager from '../websocket/WebSocketManager.ts';

export const useWebSocket = (key: string, handler: Function) => {
  useEffect(() => {
    WebSocketManager.subscribe(key, handler);
    return () => WebSocketManager.unsubscribe(key, handler);
  }, [key, handler]);
};

// 不經 hooks/useCallbacks、自己對回包的請求層（utils/eventRecordingRequests、services/appOperations、裝置指令、AI 對話）用這兩個送，
// 和 useCallbacks 的 once / write 是同一種宣告（規則見那裡）：sendWrite 改資料、下指令；sendOnce 只問一次的讀取，呼叫處寫「只問一次：原因」。
// 發不出去就 reject，回包由呼叫的那一層自己收。WebSocketManager.sendMessage 只在這裡和 useCallbacks 裡呼叫。
export const sendWrite = (message: any, allowQueue = true) => WebSocketManager.sendMessage(message, allowQueue);
export const sendOnce = sendWrite;
