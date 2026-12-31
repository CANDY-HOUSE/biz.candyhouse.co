import { ACTION_TYPES } from '@constants/messageConstants';
import { sendOnce, sendWrite, useWebSocket } from '@hooks/useWebSocket.ts';
import { useCallback, useEffect, useRef } from 'react';
import { createEventRecordingRequests } from '../utils/eventRecordingRequests';
import { untilAborted, useCallbacks } from '../hooks/useCallbacks.js';

/**
 * 擴展市場的購買（雲端函數 Hub3WebSocketAPI_biz3ManagePayment 的 market 部分）。按賬號買，只對已登錄的賬號開放，買家由雲端從連接取。
 * 商品目錄由各類商品自己的接口給（Face3 AI 管家的形象：useFace3 的 listFace3Shop），這裡不分商品類型。
 *
 * op:marketOrderCreate   下單：{ itemId } → { status, itemId, clientSecret?, amountJpy?, stripeAccount?, seller? }；
 *                        status 為 pending 時用 clientSecret 在頁面裡付款，paid 表示之前已經付過、這次直接算買到
 * op:marketOrderConfirm  付款後確認：{ itemId } → { status, itemId }；雲端向 Stripe 查到已付才算買到
 *                        用戶作品的付款建在作者的收款賬戶上，下單的回包多帶 stripeAccount（付款時要用它）和
 *                        seller（給買家看的賣家：作者的賬號郵箱）
 * op:marketPriceSet      定價：{ itemId, type, priceJpy }（0 = 免費）→ { itemId, priceJpy }；官方商品只有運營賬號能改，
 *                        用戶作品只有作者能改（要收費得先開通收款，否則回 seller_not_ready），其他人回 no_permission
 * marketOrderList、marketSalesList 是常駐讀取（hooks/useCallbacks 的 read，不帶編號）：回包與之後資料變了雲端推來的回包都交給 apply。
 *
 * op:marketOrderList     購買記錄：{ items: [{ itemId, type, amountJpy, paidAt, status: paid / refunded, official }] }，新的在前
 * op:marketSellerStatus  我的收款賬戶：{ seller: null | { chargesEnabled, payoutsEnabled, detailsSubmitted, requirementsDue } }
 * op:marketSellerOnboard 開通 / 補辦收款：{ returnUrl } → { url }（Stripe 托管的頁面，辦完回到 returnUrl）
 * op:marketSalesList     我賣出的：{ items: [{ saleId, workId, amountJpy, feeJpy, paidAt, status }] }，新的在前
 * op:marketRefund        退掉自己賣出的一筆：{ saleId } → { saleId, status: refunded }；官方商品的一筆只有運營能退，
 *                        另帶明細裡給的 { buyerId, itemId }
 * op:marketRevenue       平台的收入（只有運營能看）：{ month? } → { officialJpy, feeJpy, months: [{ month, officialJpy, feeJpy }], items? }，
 *                        官方商品的銷售額和用戶作品的抽成，累計和按月（"YYYY-MM"，日本時間，新的在前），退了款的不算；帶 month 時多回
 *                        那個月的明細 items: [{ id, paidAt, name, official, seller?, buyer?, buyerId?, itemId?, amountJpy, incomeJpy }]
 *                        （id 是 Stripe 的付款編號；buyer / buyerId / itemId 只有官方商品的帶：buyer 是買家的賬號郵箱，
 *                        早先的單沒有；buyerId / itemId 退款時原樣帶回）
 */
/* 這個 action 與組織的付款（useStripeInfo）共用：market 開頭的 op 是這裡的 */
export const isMarketOp = (op) => String(op).startsWith('market');

const useMarket = () => {
  const requests = useRef(null);
  if (!requests.current) {
    requests.current = createEventRecordingRequests(
      { once: sendOnce, write: sendWrite },
      ACTION_TYPES.BIZ3_MANAGE_PAYMENT
    );
  }
  useEffect(() => () => requests.current.dispose(), []);
  const { read, settleReply } = useCallbacks();
  // 帶編號的回包照編號對；不帶編號的是常駐讀取的回包與推送
  const handle = useCallback(
    (message) => {
      if (message.requestId != null) requests.current.handle(message);
      else if (isMarketOp(message.op)) settleReply(message, `api/useMarket.${message.op}`);
    },
    [settleReply]
  );
  useWebSocket(ACTION_TYPES.BIZ3_MANAGE_PAYMENT, handle);
  const standing = useCallback(
    (op, apply, signal) => {
      // signal 中止（元件卸載、重新讀取）就不再記這一筆：之後的推送不收、換了連線不重送
      const release = read(
        { action: ACTION_TYPES.BIZ3_MANAGE_PAYMENT, op },
        untilAborted(apply, signal, `api/useMarket.${op}`)
      );
      signal?.addEventListener('abort', release, { once: true });
    },
    [read]
  );

  const createOrder = useCallback(
    (itemId, signal) => requests.current.write('marketOrderCreate', { itemId }, signal),
    []
  );
  const confirmOrder = useCallback((itemId) => requests.current.write('marketOrderConfirm', { itemId }), []);

  const setPrice = useCallback(
    (itemId, type, priceJpy) => requests.current.write('marketPriceSet', { itemId, type, priceJpy }),
    []
  );

  const listOrders = useCallback((apply, signal) => standing('marketOrderList', apply, signal), [standing]);
  // 只問一次：收款賬戶的狀態每次由雲端當場向 Stripe 問（順手更新副本），不在資料表的變更裡
  const getSeller = useCallback((signal) => requests.current.once('marketSellerStatus', {}, signal), []);
  const onboardSeller = useCallback((returnUrl) => requests.current.write('marketSellerOnboard', { returnUrl }), []);
  const listSales = useCallback((apply, signal) => standing('marketSalesList', apply, signal), [standing]);
  const refundSale = useCallback((saleId) => requests.current.write('marketRefund', { saleId }), []);
  const refundOfficialSale = useCallback(
    (saleId, buyerId, itemId) => requests.current.write('marketRefund', { saleId, buyerId, itemId }),
    []
  );
  const getRevenue = useCallback(
    // 只問一次：報表掃整張表，雲端宣告了 once()（留訂閱的話每一筆變更都要重掃）
    (month, signal) => requests.current.once('marketRevenue', month ? { month } : {}, signal),
    []
  );

  return {
    createOrder,
    confirmOrder,
    setPrice,
    listOrders,
    getSeller,
    onboardSeller,
    listSales,
    refundSale,
    refundOfficialSale,
    getRevenue,
  };
};

export default useMarket;
