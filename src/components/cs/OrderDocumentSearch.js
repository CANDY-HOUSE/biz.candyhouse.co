import { useContext, useEffect, useState } from 'react';
import { CircularProgress } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useModalBar } from '@/components/Sheet';
import CsResults from '@/components/cs/CsResults';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { useOperationFailed } from '@/hooks/useFailureToast';

/* 客服、查帳用：列出開立給客人的所有領収書・納品書（由新到舊），點一列就在新分頁打開當次交付的那一頁。
 * 要找哪一筆，用和ユーザー検索同一個結果清單（CsResults）的「結果内を検索」：信箱、訂單編號、金額、宛名都在列的文字裡。
 * 失敗的原因由請求層原樣提示。 */
const OrderDocumentSearch = ({ title }) => {
  const { t, i18n } = useTranslation();
  const { requestOrderDocuments } = useContext(GlobalStateContext).gSchedule;
  const operationFailed = useOperationFailed();
  // 已讀到的列；done 之前還在一頁一頁往更早讀。
  const [found, setFound] = useState({ rows: null, done: false });

  // 打開就把全部讀完：伺服器一次回一頁，有 cursor 就接著讀下一頁。
  useEffect(() => {
    let closed = false;
    const load = (cursor) =>
      // 開立者只有日本店，所以畫面沒有店的選擇；店的代號是伺服器認的值。
      requestOrderDocuments('listOrderDocuments', { store: 'jp', ...(cursor && { cursor }) }, (reply) => {
        if (closed) return;
        if (!reply.success) return setFound((shown) => ({ ...shown, done: true }));
        const { rows, cursor: next } = reply.data;
        setFound((shown) => ({ rows: [...(shown.rows ?? []), ...rows], done: !next }));
        if (next) load(next);
      });
    load();
    return () => {
      closed = true;
    };
  }, [requestOrderDocuments]);
  useModalBar({ title, busy: !found.done, page: true });

  // 新分頁要在點擊的當下開（Safari 不讓回覆到了才開），拿到連結再前往；拿不到就關掉。
  const open = ({ document, issueCount }) => {
    const tab = window.open('', '_blank');
    if (!tab) return operationFailed('components/cs/OrderDocumentSearch.open', t('cs.orderDocument.popupBlocked'));
    tab.opener = null;
    requestOrderDocuments('openOrderDocument', { document, issueCount }, (reply) => {
      if (reply.success) tab.location.href = reply.data.url;
      else tab.close();
    });
  };

  // 發行時間照書面上的算法顯示：日本時間。
  const issuedAt = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Tokyo',
  });
  const money = ({ amount, currency }) =>
    amount === undefined ? '' : new Intl.NumberFormat(i18n.language, { style: 'currency', currency }).format(amount);
  const rows =
    found.rows &&
    found.rows.map((row) => ({
      ...row,
      key: `${row.document.PK}#${row.document.SK}#${row.issueCount}`,
      text: [
        issuedAt.format(new Date(row.issuedAt)),
        row.orderNumber,
        t(`cs.orderDocument.type.${row.type}`),
        money(row),
        t('cs.orderDocument.issueCount', { n: row.issueCount }),
        row.addressee,
        row.email,
      ]
        .filter(Boolean)
        .join(' · '),
    }));

  return (
    <>
      <CsResults rows={rows} onRow={open} empty={t('cs.orderDocument.empty')} />
      {!found.done && <CircularProgress size={22} sx={{ alignSelf: 'center' }} />}
    </>
  );
};

export default OrderDocumentSearch;
