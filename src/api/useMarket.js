import { ACTION_TYPES } from '@constants/messageConstants';
import { sendMessage, useWebSocket } from '@hooks/useWebSocket.ts';
import { useCallback, useEffect, useRef } from 'react';
import { createEventRecordingRequests } from '../utils/eventRecordingRequests';

/**
 * 扩展市场的购买（云端函数 Hub3WebSocketAPI_biz3ManagePayment 的 market 部分）。按账号买，只对已登录的账号开放，买家由云端从连接取。
 * 商品目录由各类商品自己的接口给（Face3 欢迎动画：useFace3 的 listFace3Shop），这里不分商品类型。
 *
 * op:marketOrderCreate   下单：{ itemId } → { status, itemId, clientSecret?, amountJpy?, stripeAccount?, seller? }；
 *                        status 为 pending 时用 clientSecret 在页面里付款，paid 表示之前已经付过、这次直接算买到
 * op:marketOrderConfirm  付款后确认：{ itemId } → { status, itemId }；云端向 Stripe 查到已付才算买到
 *                        用户作品的付款建在作者的收款账户上，下单的回包多带 stripeAccount（付款时要用它）和
 *                        seller（给买家看的卖家：作者的账号邮箱）
 * op:marketPriceSet      定价：{ itemId, type, priceJpy }（0 = 免费）→ { itemId, priceJpy }；官方商品只有运营账号能改，
 *                        用户作品只有作者能改（要收费得先开通收款，否则回 seller_not_ready），其他人回 no_permission
 * op:marketOrderList     购买记录：{ items: [{ itemId, type, amountJpy, paidAt, status: paid / refunded, official }] }，新的在前
 * op:marketSellerStatus  我的收款账户：{ seller: null | { chargesEnabled, payoutsEnabled, detailsSubmitted, requirementsDue } }
 * op:marketSellerOnboard 开通 / 补办收款：{ returnUrl } → { url }（Stripe 托管的页面，办完回到 returnUrl）
 * op:marketSalesList     我卖出的：{ items: [{ saleId, workId, amountJpy, feeJpy, paidAt, status }] }，新的在前
 * op:marketRefund        退掉自己卖出的一笔：{ saleId } → { saleId, status: refunded }；官方商品的一笔只有运营能退，
 *                        另带明细里给的 { buyerId, itemId }
 * op:marketRevenue       平台的收入（只有运营能看）：{ month? } → { officialJpy, feeJpy, months: [{ month, officialJpy, feeJpy }], items? }，
 *                        官方商品的销售额和用户作品的抽成，累计和按月（"YYYY-MM"，日本时间，新的在前），退了款的不算；带 month 时多回
 *                        那个月的明细 items: [{ id, paidAt, name, official, seller?, buyer?, buyerId?, itemId?, amountJpy, incomeJpy }]
 *                        （id 是 Stripe 的付款编号；buyer / buyerId / itemId 只有官方商品的带：buyer 是买家的账号邮箱，
 *                        早先的单没有；buyerId / itemId 退款时原样带回）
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

  const listOrders = useCallback((signal) => requests.current.request('marketOrderList', {}, signal), []);
  const getSeller = useCallback((signal) => requests.current.request('marketSellerStatus', {}, signal), []);
  const onboardSeller = useCallback((returnUrl) => requests.current.request('marketSellerOnboard', { returnUrl }), []);
  const listSales = useCallback((signal) => requests.current.request('marketSalesList', {}, signal), []);
  const refundSale = useCallback((saleId) => requests.current.request('marketRefund', { saleId }), []);
  const refundOfficialSale = useCallback(
    (saleId, buyerId, itemId) => requests.current.request('marketRefund', { saleId, buyerId, itemId }),
    []
  );
  const getRevenue = useCallback(
    (month, signal) => requests.current.request('marketRevenue', month ? { month } : {}, signal),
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
