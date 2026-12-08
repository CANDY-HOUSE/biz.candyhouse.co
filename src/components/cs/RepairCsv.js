import React, { useState } from 'react';
import { Box, Link } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { DetailRow } from '@/components/biz/device/CardDeviceInfo';
import { SheetAction, SheetField, sheetCardSx, useModalBar } from '@/components/Sheet';
import { downloadCsv, fetchRepairData, yamatoHeaders } from './CsUtils';
import { useOperationFailed } from '@/hooks/useFailureToast';

const RepairCsv = ({ title, gManageEmployee }) => {
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();
  const [ticket, setTicket] = useState('');
  const [found, setFound] = useState(null);
  const [loading, setLoading] = useState(false);

  const handleCreateRepairCsv = async () => {
    if (!ticket || loading) return;
    setLoading(true);
    gManageEmployee.getRepairAuthKey(async (res) => {
      if (res?.success === false) {
        setLoading(false);
        operationFailed('components/cs/RepairCsv.handleCreateRepairCsv', res);
        return;
      }
      try {
        const { authorizationKey = null } = res.data || {};
        setFound(await fetchRepairData(ticket, authorizationKey));
      } catch (error) {
        operationFailed('components/cs/RepairCsv.handleCreateRepairCsv', error, error?.sentence);
      } finally {
        setLoading(false);
      }
    });
  };
  useModalBar({
    title,
    confirmLabel: t('cs.search'),
    canConfirm: Boolean(ticket),
    busy: loading,
    onConfirm: handleCreateRepairCsv,
  });

  const data = found?.tableData;
  return (
    <>
      <Box sx={sheetCardSx}>
        <SheetField
          autoFocus
          label={t('cs.repair.ticketLabel')}
          placeholder={t('cs.repair.ticketLabel')}
          value={ticket}
          onChange={(value) => setTicket(value.trim())}
          onEnter={handleCreateRepairCsv}
        />
      </Box>
      {data && (
        <>
          <Box sx={sheetCardSx}>
            {[
              [
                'ticketNo',
                <Link
                  key="ticket"
                  href={`https://candyhouseinc.freshdesk.com/a/tickets/${data.ticket}`}
                  target="_blank"
                  underline="none"
                >
                  {data.ticket}
                </Link>,
              ],
              ['phone', data.mobile],
              ['zip', data.zip],
              ['address', data.address],
              ['building', data.addressDetail],
              ['recipient', data.name],
              ['items', `${data.ticket}:${data.products}${data.otherProducts}`],
            ].map(([column, value]) => (
              <DetailRow key={column} label={t(`cs.repair.columns.${column}`)}>
                {value}
              </DetailRow>
            ))}
          </Box>
          <Box sx={sheetCardSx}>
            <SheetAction onClick={() => downloadCsv([found.row], `${data.ticket}.csv`, yamatoHeaders)}>
              {t('cs.repair.download')}
            </SheetAction>
          </Box>
        </>
      )}
    </>
  );
};

export default RepairCsv;
