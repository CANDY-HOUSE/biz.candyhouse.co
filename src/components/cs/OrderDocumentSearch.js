import { useContext, useEffect, useState } from 'react';
import { CircularProgress } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { SheetAction, SheetField, useModalBar } from '@/components/Sheet';
import CsResults from '@/components/cs/CsResults';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { useOperationFailed } from '@/hooks/useFailureToast';

/* 客服、查帳用：列出開立給客人的領収書・納品書（由新到舊），點一列就在新分頁打開當次交付的那一頁。
 * 打開先列出最新的一頁；檢索框填購買信箱或訂單編號，按檢索由伺服器精確比對。兩種都是伺服器分頁，「顯示更多」讀下一頁。
 * 結果清單和ユーザー検索共用 CsResults。失敗的原因由請求層原樣提示。
 * 整個功能的說明與圖：candyhouse-aws 的 lambda/ai_mcp-server-stack/docs/architecture/order-document.md。 */
const OrderDocumentSearch = ({ title }) => {
  const { t, i18n } = useTranslation();
  const { requestOrderDocuments } = useContext(GlobalStateContext).gSchedule;
  const operationFailed = useOperationFailed();
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(false);
  // 查到的結果：keyword 是查出這些列的字，「顯示更多」接著同一個字往下讀。
  const [found, setFound] = useState(null);

  const load = (asked, cursor) => {
    if (loading) return;
    setLoading(true);
    // 開立者只有日本店，所以畫面沒有店的選擇；店的代號是伺服器認的值。
    const fields = { store: 'jp', ...(asked && { keyword: asked }), ...(cursor && { cursor }) };
    requestOrderDocuments('listOrderDocuments', fields, (reply) => {
      setLoading(false);
      if (!reply.success) return;
      const { rows, cursor: next } = reply.data;
      setFound((shown) => ({ keyword: asked, rows: cursor ? [...shown.rows, ...rows] : rows, cursor: next }));
    });
  };
  // 打開就列出最新的一頁。
  useEffect(() => load(''), []);
  useModalBar({
    title,
    confirmLabel: t('cs.search'),
    busy: loading,
    page: true,
    onConfirm: () => load(keyword.trim()),
  });

  // 新分頁要在點擊的當下開（Safari 不讓回覆到了才開），拿到連結再前往；拿不到就關掉。
  const open = ({ document, issueCount }) => {
    const tab = window.open('', '_blank');
    if (!tab)
      return operationFailed('components/cs/OrderDocumentSearch.open', undefined, t('cs.orderDocument.popupBlocked'));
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
    found &&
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
      <CsResults
        paged
        rows={rows}
        keyword={found?.keyword}
        onRow={open}
        empty={found?.keyword ? undefined : t('cs.orderDocument.empty')}
        search={
          <SheetField
            label={t('cs.orderDocument.placeholder')}
            placeholder={t('cs.orderDocument.placeholder')}
            value={keyword}
            onChange={setKeyword}
            onEnter={() => load(keyword.trim())}
          />
        }
        more={
          found?.cursor && (
            <SheetAction disabled={loading} onClick={() => load(found.keyword, found.cursor)}>
              {t('cs.orderDocument.more')}
            </SheetAction>
          )
        }
      />
      {loading && !found && <CircularProgress size={22} sx={{ alignSelf: 'center' }} />}
    </>
  );
};

export default OrderDocumentSearch;
