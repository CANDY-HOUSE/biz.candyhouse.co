import { useContext, useState } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import Segmented from '@/components/Segmented';
import { SheetAction, SheetField, SheetNote, SheetText, sheetCardSx, useModalBar } from '@/components/Sheet';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { emptyOrderDocumentForm, orderDocumentQuery } from '@/services/orderDocumentSearch';
import { ios } from '@/theme/appHomeStyle';

/* 卡片裡的一行：左邊是欄位名稱，右邊是輸入框（靠右） */
function Field({ label, ...field }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', pl: '16px' }}>
      <Typography sx={{ flexShrink: 0, fontSize: 17, color: ios.label }}>{label}</Typography>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <SheetField label={label} inputProps={{ style: { textAlign: 'right' } }} {...field} />
      </Box>
    </Box>
  );
}

/* 客服、查帳用：找出開立過的領収書・納品書，點一列就在新分頁打開當次交付的那一頁。
 * 條件和篩選都在伺服器（searchOrderDocuments），這裡只送條件、照回覆的順序列出；失敗的原因由請求層原樣提示。 */
const OrderDocumentSearch = ({ title }) => {
  const { t, i18n } = useTranslation();
  const { requestOrderDocuments } = useContext(GlobalStateContext).gSchedule;
  const operationFailed = useOperationFailed();
  const [form, setForm] = useState(emptyOrderDocumentForm);
  const [searching, setSearching] = useState(false);
  // 查到的結果：query 是查出這些列的條件，「繼續檢索」接著同一個條件往下查。
  const [found, setFound] = useState(null);
  const set = (name) => (value) => setForm((shown) => ({ ...shown, [name]: value }));
  const query = orderDocumentQuery(form);

  const search = (criteria, cursor) => {
    if (!criteria || searching) return;
    setSearching(true);
    if (!cursor) setFound(null);
    requestOrderDocuments('searchOrderDocuments', { ...criteria, ...(cursor && { cursor }) }, (reply) => {
      setSearching(false);
      if (!reply.success) return;
      const { rows, cursor: next } = reply.data;
      setFound((shown) => ({ query: criteria, rows: cursor ? [...shown.rows, ...rows] : rows, cursor: next }));
    });
  };
  useModalBar({
    title,
    confirmLabel: t('cs.search'),
    canConfirm: Boolean(query),
    busy: searching,
    page: true,
    onConfirm: () => search(query),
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
      <Segmented
        fill
        value={form.dateKind}
        options={[
          { value: 'issued', label: t('cs.orderDocument.issuedDate') },
          { value: 'ordered', label: t('cs.orderDocument.orderedDate') },
        ]}
        onChange={set('dateKind')}
      />
      <Box>
        <Box sx={sheetCardSx}>
          <Field label={t('cs.orderDocument.from')} type="date" value={form.from} onChange={set('from')} />
          <Field label={t('cs.orderDocument.to')} type="date" value={form.to} onChange={set('to')} />
          <Field
            label={t('cs.orderDocument.minAmount')}
            type="number"
            value={form.minAmount}
            onChange={set('minAmount')}
          />
          <Field
            label={t('cs.orderDocument.maxAmount')}
            type="number"
            value={form.maxAmount}
            onChange={set('maxAmount')}
          />
          <Field label={t('cs.orderDocument.addressee')} value={form.addressee} onChange={set('addressee')} />
          <Field
            label={t('cs.orderDocument.orderNumber')}
            placeholder="JP#"
            value={form.orderNumber}
            onChange={set('orderNumber')}
            onEnter={() => search(query)}
          />
        </Box>
        <SheetNote>{t('cs.orderDocument.note')}</SheetNote>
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
          <SheetNote>
            {[
              t('cs.orderDocument.resultCount', { shown: found.rows.length }),
              found.cursor && t('cs.orderDocument.partial'),
            ]
              .filter(Boolean)
              .join(' ')}
          </SheetNote>
        </Box>
      )}
    </>
  );
};

export default OrderDocumentSearch;
