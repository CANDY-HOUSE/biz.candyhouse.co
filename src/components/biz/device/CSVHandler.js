import React, { useContext, useRef } from 'react';
import { Box } from '@mui/material';
import { parse } from 'papaparse';
import FileUploadIcon from '@mui/icons-material/FileUpload';

import { GlobalStateContext } from '@context/GlobalContextProvider';
import { gUtils } from '@/utils/gUtils';
import * as XLSX from 'xlsx';
import { LoadingButton } from '@mui/lab';
import { capsuleButtonSx } from './tableSkin';
import { SheetAction, SheetLabel, SheetNote, sheetCardSx, useModalBar } from '@/components/Sheet';
import { useTranslation } from 'react-i18next';

// 卡片管理頁的CSV登錄功能

const transformExcelData = (excelData) => {
  if (!Array.isArray(excelData) || excelData.length === 0) {
    return [];
  }

  // 取得表头
  const headers = excelData[0];

  // 取得数据行，并转换为对象格式
  const csvData = excelData.slice(1).map((row) => {
    let rowData = {};
    headers.forEach((header, index) => {
      rowData[header] = row[index];
    });
    return rowData;
  });

  return csvData;
};

const uploadCsv = async (e, set) => {
  e.preventDefault();
  const file = e.target.files[0];
  if (!file) return;

  const fileExtension = file.name.split('.').pop().toLowerCase();
  console.log('获取当前文件名', fileExtension);
  if (fileExtension === 'csv') {
    const text = await file.text();
    let data = parse(text, { header: true, skipEmptyLines: true }).data;
    console.log('获取到的CSV数据', data);
    set(data);
  } else if (fileExtension === 'xlsx' || fileExtension === 'xls') {
    const reader = new FileReader();
    reader.onload = (e) => {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      let jsonData = XLSX.utils.sheet_to_json(worksheet, {
        header: 1,
        blankrows: false,
      });
      console.log('获取到的XLS数据', jsonData);
      let csvData = transformExcelData(jsonData);
      console.log('获取到的csvData数据', csvData);
      set(csvData);
    };
    reader.readAsArrayBuffer(file);
  } else {
    console.error('不支持的文件类型');
  }

  e.target.value = null;
};

// The popup behind 「一括登録・更新」: the templates to fill in, then the file to send. hint: what sending replaces.
function CsvUpload({ hint, setData }) {
  const { t } = useTranslation();
  const fileRef = useRef(null);
  useModalBar({ title: t('csv.upload.bulkRegister') });
  return (
    <>
      <Box>
        <SheetLabel>{t('csv.upload.template')}</SheetLabel>
        <Box sx={sheetCardSx}>
          <SheetAction onClick={() => gUtils.csvUtils.downloadExcelTemp()}>{t('csv.upload.forWindows')}</SheetAction>
          <SheetAction onClick={() => gUtils.csvUtils.downloadCsv()}>{t('csv.upload.forMac')}</SheetAction>
        </Box>
      </Box>
      <Box>
        <Box sx={sheetCardSx}>
          <SheetAction onClick={() => fileRef.current.click()}>{t('csv.upload.bulkRegister')}</SheetAction>
        </Box>
        <SheetNote>{hint && `${t('csv.upload.notice')}\n${hint}`}</SheetNote>
      </Box>
      <input ref={fileRef} type="file" accept=".csv, .xlsx, .xls" hidden onChange={(e) => uploadCsv(e, setData)} />
    </>
  );
}

// 「一括登録・更新」: opens the popup above. setData: called with the rows read from the chosen file.
export default function CSVHandler({ hint, setData, loading = false }) {
  const { setCustomModalOpen, setModalContent } = useContext(GlobalStateContext);
  const { t } = useTranslation();
  return (
    <LoadingButton
      loading={loading}
      size="small"
      variant="outlined"
      sx={capsuleButtonSx}
      startIcon={<FileUploadIcon />}
      onClick={() => {
        setModalContent(<CsvUpload hint={hint} setData={setData} />);
        setCustomModalOpen(true);
      }}
    >
      {t('csv.upload.bulkRegister')}
    </LoadingButton>
  );
}
