import React, { useRef, useState } from 'react';
import GetAppIcon from '@mui/icons-material/GetApp';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { Box, Button, Card, Divider, Typography } from '@mui/material';
import { parse } from 'papaparse';
import { useTranslation } from 'react-i18next';
import { checkRange, downloadCsv, shopifyCSV2ShippingCSV, yamatoHeaders } from './CsUtils';
import { useOperationFailed } from '@/hooks/useFailureToast';

const YamatoShippingCsv = () => {
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();
  const fileInputRef = useRef(null);
  const [csvYamatoData, setYamatoCSV] = useState([]);
  const [shippingAmount, setShippingAmount] = useState({ start: '', end: '' });
  const [exception, setException] = useState([]);
  const [inStockData, setInStockData] = useState([]);
  const [orderChangeList, setOrderChangeList] = useState([]);

  const handleFile = async (file) => {
    if (!file) return;
    try {
      const text = await file.text();
      const csvArray = parse(text, { header: true, skipEmptyLines: true });
      const [start, end, startEndData] = checkRange(csvArray.data);
      const [yamatoList, nextInStockData, nextException, nextOrderChangeList] = shopifyCSV2ShippingCSV(startEndData);
      setYamatoCSV(yamatoList);
      setShippingAmount({ start, end });
      setInStockData(nextInStockData);
      setException(nextException);
      setOrderChangeList(nextOrderChangeList);
      downloadCsv(yamatoList, 'yamato_b2.csv', yamatoHeaders);
    } catch (error) {
      operationFailed('components/cs/YamatoShippingCsv.handleFile', error);
    }
  };

  return (
    <Box sx={{ p: 2 }}>
      <Card sx={{ p: 2 }}>
        <Box
          sx={{
            p: 4,
            textAlign: 'center',
            border: '2px dashed',
            borderColor: 'primary.main',
            borderRadius: '6px',
            cursor: 'pointer',
          }}
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={async (e) => {
            e.preventDefault();
            await handleFile(Array.from(e.dataTransfer.files)[0]);
          }}
        >
          <UploadFileIcon color="primary" />
          <Typography>{t('cs.shipping.dropHere')}</Typography>
          <Typography variant="body2" sx={{ color: 'info.light' }}>
            {t('cs.shipping.chooseFile')}
          </Typography>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={async (e) => {
              await handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </Box>

        {csvYamatoData.length > 0 && (
          <Button
            sx={{ mt: 2 }}
            startIcon={<GetAppIcon />}
            onClick={() => downloadCsv(csvYamatoData, 'yamato_b2.csv', yamatoHeaders)}
          >
            {t('cs.shipping.download')}
          </Button>
        )}

        <Divider sx={{ my: 2 }} />
        <Typography sx={{ color: 'primary.main' }}>{t('cs.shipping.stats')}</Typography>
        {inStockData.map((row) => (
          <Typography key={row.product}>
            {row.product}:{row.productAmount}
          </Typography>
        ))}
        <Typography>{t('cs.shipping.endOrder', { name: shippingAmount.start })}</Typography>
        <Typography>{t('cs.shipping.startOrder', { name: shippingAmount.end })}</Typography>

        {exception.length !== 0 && (
          <Typography sx={{ mt: 2, color: 'primary.main' }}>{t('cs.shipping.exceptions')}</Typography>
        )}
        {exception.map((row, index) => (
          <Typography key={`${row.Name}-${index}`}>
            {row.Name}:{row['Lineitem sku']}
          </Typography>
        ))}

        {orderChangeList.length !== 0 && (
          <Typography sx={{ mt: 2, color: 'primary.main' }}>{t('cs.shipping.changedOrders')}</Typography>
        )}
        {orderChangeList.map((row, index) => (
          <Typography key={`${row.Name}-${index}`}>{row.Name}</Typography>
        ))}
      </Card>
    </Box>
  );
};

export default YamatoShippingCsv;
