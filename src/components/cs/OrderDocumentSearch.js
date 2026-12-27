import { useContext, useEffect, useState } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { SheetAction, SheetField, SheetNote, SheetText, sheetCardSx, useModalBar } from '@/components/Sheet';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { ios } from '@/theme/appHomeStyle';

/* 客服、查帳用：找出開立過的領収書・納品書，點一列就在新分頁打開當次交付的那一頁。
 * 打開就列出最新的；檢索框填訂單編號或宛名。條件和篩選都在伺服器（searchOrderDocuments），這裡只送條件、照回覆的順序列出；失敗的原因由請求層原樣提示。 */
const OrderDocumentSearch = ({ title }) => {
  const { t, i18n } = useTranslation();
  const { requestOrderDocuments } = useContext(GlobalStateContext).gSchedule;
  const operationFailed = useOperationFailed();
  const [keyword, setKeyword] = useState('');
  const [searching, setSearching] = useState(false);
  // 查到的結果：query 是查出這些列的字，「繼續檢索」接著同一個字往下查。
  const [found, setFound] = useState(null);

  const search = (query, cursor) => {
    if (searching) return;
    setSearching(true);
    if (!cursor) setFound(null);
    // 開立者只有日本店，所以畫面沒有店的選擇；店的代號是伺服器認的值。
    requestOrderDocuments('searchOrderDocuments', { store: 'jp', query, ...(cursor && { cursor }) }, (reply) => {
      setSearching(false);
      if (!reply.success) return;
      const { rows, cursor: next } = reply.data;
      setFound((shown) => ({ query, rows: cursor ? [...shown.rows, ...rows] : rows, cursor: next }));
    });
  };
  // 打開就列出最新的開立。
  useEffect(() => search(''), []);
  useModalBar({
    title,
    confirmLabel: t('cs.search'),
    busy: searching,
    page: true,
    onConfirm: () => search(keyword.trim()),
  });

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

  return (
    <>
      <Box sx={sheetCardSx}>
        <SheetField
          autoFocus
          label={t('cs.orderDocument.placeholder')}
          placeholder={t('cs.orderDocument.placeholder')}
          value={keyword}
          onChange={setKeyword}
          onEnter={() => search(keyword.trim())}
        />
      </Box>
      {found && (
        <Box>
          {found.rows.length > 0 || found.cursor ? (
            <Box sx={sheetCardSx}>
              {found.rows.map((row) => (
                <ButtonBase
                  key={`${row.document.PK}#${row.document.SK}#${row.issueCount}`}
                  onClick={() => open(row)}
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1fr) auto',
                    gap: '2px 12px',
                    width: '100%',
                    px: '16px',
                    py: '10px',
                    textAlign: 'left',
                    '&:active': { bgcolor: ios.pressed },
                  }}
                >
                  <Typography sx={{ fontSize: 15, color: ios.label }}>
                    {issuedAt.format(new Date(row.issuedAt))}
                  </Typography>
                  <Typography sx={{ fontSize: 15, color: ios.label, fontVariantNumeric: 'tabular-nums' }}>
                    {money(row)}
                  </Typography>
                  <Typography
                    sx={{ gridColumn: '1 / -1', fontSize: 13, color: ios.secondaryLabel, overflowWrap: 'anywhere' }}
                  >
                    {[
                      row.orderNumber,
                      t(`cs.orderDocument.type.${row.type}`),
                      t('cs.orderDocument.issueCount', { n: row.issueCount }),
                      row.addressee,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Typography>
                </ButtonBase>
              ))}
              {found.cursor && (
                <SheetAction disabled={searching} onClick={() => search(found.query, found.cursor)}>
                  {t('cs.orderDocument.more')}
                </SheetAction>
              )}
            </Box>
          ) : (
            <SheetText>{t('cs.userSearch.noResults')}</SheetText>
          )}
          <SheetNote>{t('cs.orderDocument.resultCount', { shown: found.rows.length })}</SheetNote>
        </Box>
      )}
    </>
  );
};

export default OrderDocumentSearch;
