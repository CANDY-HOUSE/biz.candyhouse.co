import React, { useRef, useState } from 'react';
import { Box } from '@mui/material';
import { parse } from 'papaparse';
import { useTranslation } from 'react-i18next';
import { DetailRow } from '@/components/biz/device/CardDeviceInfo';
import { SheetAction, SheetLabel, SheetNote, sheetCardSx, useModalBar } from '@/components/Sheet';
import { checkRange, downloadCsv, shopifyCSV2ShippingCSV, yamatoHeaders } from './CsUtils';
import { useOperationFailed } from '@/hooks/useFailureToast';

const YamatoShippingCsv = ({ title }) => {
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();
  const fileRef = useRef(null);
  const [result, setResult] = useState(null);
  useModalBar({ title });

  const handleFile = async (file) => {
    if (!file) return;
    try {
      const text = await file.text();
      const csvArray = parse(text, { header: true, skipEmptyLines: true });
      const [start, end, startEndData] = checkRange(csvArray.data);
      const [yamatoList, inStock, exceptions, changedOrders] = shopifyCSV2ShippingCSV(startEndData);
      setResult({ yamatoList, start, end, inStock, exceptions, changedOrders });
      downloadCsv(yamatoList, 'yamato_b2.csv', yamatoHeaders);
    } catch (error) {
      operationFailed('components/cs/YamatoShippingCsv.handleFile', error);
    }
  };

  /* 每组：小标题 + 一张卡片，卡片里每行「左边是什么 … 右边是值」；没有行的组不画 */
  const groups = result
    ? [
        [
          t('cs.shipping.stats'),
          [
            ...result.inStock.map((row) => [row.product, row.productAmount]),
            [t('cs.shipping.endOrder'), result.start],
            [t('cs.shipping.startOrder'), result.end],
          ],
        ],
        [t('cs.shipping.exceptions'), result.exceptions.map((row) => [row.Name, row['Lineitem sku']])],
        [t('cs.shipping.changedOrders'), result.changedOrders.map((row) => [row.Name])],
      ].filter(([, rows]) => rows.length > 0)
    : [];

  return (
    <>
      <Box
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          handleFile(e.dataTransfer.files[0]);
        }}
      >
        <Box sx={sheetCardSx}>
          <SheetAction onClick={() => fileRef.current.click()}>{t('cs.shipping.chooseFile')}</SheetAction>
          {result?.yamatoList.length > 0 && (
            <SheetAction onClick={() => downloadCsv(result.yamatoList, 'yamato_b2.csv', yamatoHeaders)}>
              {t('cs.shipping.download')}
            </SheetAction>
          )}
        </Box>
        <SheetNote>{t('cs.shipping.dropHere')}</SheetNote>
      </Box>
      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv"
        hidden
        onChange={async (e) => {
          await handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {groups.map(([label, rows]) => (
        <Box key={label}>
          <SheetLabel>{label}</SheetLabel>
          <Box sx={sheetCardSx}>
            {rows.map(([name, value], index) => (
              <DetailRow key={index} label={name}>
                {value}
              </DetailRow>
            ))}
          </Box>
        </Box>
      ))}
    </>
  );
};

export default YamatoShippingCsv;
