import { ACTION_TYPES } from '@constants/messageConstants';
import { sendMessage, useWebSocket } from '@hooks/useWebSocket.ts';
import { useCallback, useEffect, useRef } from 'react';
import { createEventRecordingRequests } from '../utils/eventRecordingRequests';

/**
 * 扩展市场的购买（云端函数 Hub3WebSocketAPI_biz3ManagePayment 的 market 部分）。按账号买，只对已登录的账号开放，买家由云端从连接取。
 * 商品目录由各类商品自己的接口给（Face3 欢迎动画：useFace3 的 listFace3Shop），这里不分商品类型。
 *
 * op:marketOrderCreate   下单：{ itemId } → { status, itemId, clientSecret?, amountJpy? }；
 *                        status 为 pending 时用 clientSecret 在页面里付款，paid 表示之前已经付过、这次直接算买到
 * op:marketOrderConfirm  付款后确认：{ itemId } → { status, itemId }；云端向 Stripe 查到已付才算买到
 * op:marketPriceSet      定价：{ itemId, type, priceJpy }（0 = 免费）→ { itemId, priceJpy }；只有运营账号能改，其他人回 no_permission
 */
const useMarket = () => {
  const requests = useRef(null);
  if (!requests.current) {
    requests.current = createEventRecordingRequests(
      (message) => sendMessage(message, false),
      ACTION_TYPES.BIZ3_MANAGE_PAYMENT
    );
  }
  useEffect(() => () => requests.current.dispose(), []);
  useWebSocket(ACTION_TYPES.BIZ3_MANAGE_PAYMENT, requests.current.handle);

  const createOrder = useCallback(
    (itemId, signal) => requests.current.request('marketOrderCreate', { itemId }, signal),
    []
  );
  const confirmOrder = useCallback((itemId) => requests.current.request('marketOrderConfirm', { itemId }), []);

  const setPrice = useCallback(
    (itemId, type, priceJpy) => requests.current.request('marketPriceSet', { itemId, type, priceJpy }),
    []
  );

  return { createOrder, confirmOrder, setPrice };
};

export default useMarket;
