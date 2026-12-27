// 客服的領収書・納品書檢索（components/cs/OrderDocumentSearch）：表單怎麼變成 searchOrderDocuments 的條件。
// 篩選都在伺服器做，這裡只整理輸入：空白的欄位不送，金額轉成數字。

// 表單一開始全部空白：畫面上看得到的條件就是送出去的條件，沒有看不到的預設日期把訂單編號的結果篩掉。
// 日期是日本時間的日曆日（YYYY-MM-DD），和書面上印的發行日同一個算法。
export const emptyOrderDocumentForm = () => ({
  dateKind: 'issued',
  from: '',
  to: '',
  minAmount: '',
  maxAmount: '',
  addressee: '',
  orderNumber: '',
});
// 開立者只有日本店，所以畫面沒有店的選擇；店的代號是伺服器認的值。
const STORE = 'jp';

const amount = (text) => (text.trim() ? Number(text) : undefined);
const valid = (value) => value === undefined || Number.isFinite(value);

/**
 * @param {{ dateKind: 'issued' | 'ordered', from: string, to: string, minAmount: string,
 *   maxAmount: string, addressee: string, orderNumber: string }} form 畫面上的值，全部是字串
 * @returns {object | null} 送給伺服器的條件；還不能查（沒有訂單編號、日期也沒填齊，或金額不是數字）時是 null
 */
export function orderDocumentQuery({ dateKind, from, to, minAmount, maxAmount, addressee, orderNumber }) {
  const number = orderNumber.trim();
  const [min, max] = [amount(minAmount), amount(maxAmount)];
  if ((!number && !(from && to)) || !valid(min) || !valid(max)) return null;
  return {
    store: STORE,
    dateKind,
    ...(from && to && { from, to }),
    ...(min !== undefined && { minAmount: min }),
    ...(max !== undefined && { maxAmount: max }),
    ...(addressee.trim() && { addressee: addressee.trim() }),
    ...(number && { orderNumber: number }),
  };
}
